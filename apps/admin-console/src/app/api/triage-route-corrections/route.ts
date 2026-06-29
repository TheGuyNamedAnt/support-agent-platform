import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import { readAgentOps } from '@/lib/agent-ops-server';
import {
  artifactPath,
  localMutationGuard,
  localTriageDisabledResponse,
  readActiveCompanyProfile,
  resolveSupportRoute,
  supportEngineDir,
} from '@/lib/local-triage-server';
import { runSupportRagSyncAfterMutation } from '@/lib/support-rag-sync';
import type {
  RouteResolutionInput,
  SupportRouteApplyInput,
  SupportRouteCorrectionEvent,
  SupportRouteResolution,
  TriageReport,
  TriageSeverity,
} from '@/lib/triage';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);

function cleanString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function cleanBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function cleanSeverity(value: unknown): TriageSeverity | undefined {
  return typeof value === 'string' && SEVERITIES.has(value) ? value as TriageSeverity : undefined;
}

async function findReport(
  dir: string,
  runId: string,
  traceId: string,
  requestedProfilePath?: string
): Promise<{ report: TriageReport; filePath: string } | null> {
  const reportsDir = await artifactPath(dir, 'triage_reports', requestedProfilePath);
  let names: string[];
  try {
    names = await fs.readdir(/* turbopackIgnore: true */ reportsDir);
  } catch {
    return null;
  }

  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const filePath = path.join(reportsDir, name);
    try {
      const report = JSON.parse(await fs.readFile(/* turbopackIgnore: true */ filePath, 'utf-8')) as TriageReport;
      if (report.run_id === runId && report.trace_id === traceId) return { report, filePath };
    } catch {
      // Ignore malformed local artifacts and keep scanning.
    }
  }

  return null;
}

function sameRoute(left?: SupportRouteResolution | null, right?: SupportRouteResolution | null): boolean {
  if (!left || !right) return false;
  return left.config_version === right.config_version &&
    left.matched_rule_id === right.matched_rule_id &&
    left.queue.id === right.queue.id &&
    left.department.id === right.department.id &&
    left.sla_policy.id === right.sla_policy.id &&
    left.route_to.priority === right.route_to.priority &&
    left.route_to.allowed_action_class === right.route_to.allowed_action_class;
}

function routeInputFromReview(input: SupportRouteApplyInput, report: TriageReport): RouteResolutionInput {
  return {
    profilePath: input.profilePath,
    issue_type: cleanString(input.corrected_issue_type) || report.issue_type,
    affected_area: cleanString(input.corrected_affected_area) || report.affected_area,
    severity: cleanSeverity(input.corrected_severity) || report.severity,
    escalation_required: cleanBoolean(input.corrected_escalation_required) ?? report.escalation_required,
    escalation_target: cleanString(input.corrected_escalation_target) || report.escalation_target,
    platform: report.user_environment.platform,
    trust_or_safety_risk: report.trust_or_safety_risk,
    privacy_or_data_risk: report.privacy_or_data_risk,
    text: [
      report.replay_input?.complaint || '',
      report.replay_input?.diagnostic_report || '',
      report.replay_input?.conversation_history || '',
      report.customer_summary,
      report.technical_summary,
    ].join('\n'),
  };
}

async function readCorrectionEvents(auditPath: string): Promise<SupportRouteCorrectionEvent[]> {
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ auditPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as SupportRouteCorrectionEvent);
  } catch {
    return [];
  }
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  let input: SupportRouteApplyInput;
  try {
    input = await request.json() as SupportRouteApplyInput;
  } catch {
    return new NextResponse('Request body must be valid JSON', { status: 400 });
  }

  const runId = cleanString(input.run_id);
  const traceId = cleanString(input.trace_id);
  const reason = cleanString(input.reason);

  if (!runId || !traceId) {
    return new NextResponse('run_id and trace_id are required', { status: 400 });
  }

  if (!reason) {
    return new NextResponse('reason is required to apply a corrected route', { status: 400 });
  }

  const dir = supportEngineDir();
  const ops = await readAgentOps(dir, input.profilePath);
  if (ops.state.kill_switch_enabled) {
    return new NextResponse('Route correction is disabled by the agent kill switch', { status: 423 });
  }
  const auditPath = await artifactPath(dir, 'route_corrections', input.profilePath);
  const idempotencyKey = cleanString(input.idempotency_key) || crypto.randomUUID();
  const existingEvent = (await readCorrectionEvents(auditPath))
    .find((event) => event.idempotency_key === idempotencyKey);
  if (existingEvent) {
    return NextResponse.json({
      event: existingEvent,
      report: null,
      file_path: existingEvent.source_report_file,
      audit_path: auditPath,
      idempotent: true,
    });
  }

  const found = await findReport(dir, runId, traceId, input.profilePath);
  if (!found) {
    return new NextResponse('triage report not found for run_id and trace_id', { status: 404 });
  }

  const activeProfile = await readActiveCompanyProfile(dir, input.profilePath);
  const resolved = await resolveSupportRoute(routeInputFromReview(input, found.report), dir);
  const nextRoute: SupportRouteResolution = {
    config_version: activeProfile.config_lifecycle?.active_version || activeProfile.schema_version,
    matched_rule_id: resolved.matched_rule_id,
    matched_rule_description: resolved.matched_rule_description,
    queue: resolved.queue,
    department: resolved.department,
    sla_policy: resolved.sla_policy,
    route_to: resolved.route_to,
    fallback_used: resolved.fallback_used,
  };

  if (sameRoute(found.report.support_route, nextRoute)) {
    return new NextResponse('corrected route already matches the stored route', { status: 409 });
  }

  const nextReport: TriageReport = {
    ...found.report,
    support_route: nextRoute,
    suggested_internal_priority: nextRoute.route_to.priority,
    allowed_action_class: nextRoute.route_to.allowed_action_class,
  };

  const event: SupportRouteCorrectionEvent = {
    event_id: crypto.randomUUID(),
    event_type: 'support_route_applied',
    created_at: new Date().toISOString(),
    actor: cleanString(input.actor) || 'operator',
    reason,
    idempotency_key: idempotencyKey,
    run_id: runId,
    trace_id: traceId,
    profile_path: activeProfile.profile_path,
    source_report_file: found.filePath,
    corrected_fields: {
      issue_type: cleanString(input.corrected_issue_type),
      severity: cleanSeverity(input.corrected_severity),
      affected_area: cleanString(input.corrected_affected_area),
      escalation_required: cleanBoolean(input.corrected_escalation_required),
      escalation_target: cleanString(input.corrected_escalation_target),
    },
    previous_route: found.report.support_route || null,
    next_route: nextRoute,
    previous_allowed_action_class: found.report.allowed_action_class,
    next_allowed_action_class: nextReport.allowed_action_class,
    previous_suggested_internal_priority: found.report.suggested_internal_priority,
    next_suggested_internal_priority: nextReport.suggested_internal_priority,
  };

  await fs.writeFile(found.filePath, `${JSON.stringify(nextReport, null, 2)}\n`, 'utf-8');

  await fs.mkdir(path.dirname(auditPath), { recursive: true });
  await fs.appendFile(auditPath, `${JSON.stringify(event)}\n`, 'utf-8');

  const ragSync = await runSupportRagSyncAfterMutation({
    reason: 'triage_route_correction_saved',
    source: 'triage-route-corrections',
    profilePath: activeProfile.profile_path,
    runId,
    traceId,
    artifactId: event.event_id,
  });

  return NextResponse.json({
    event,
    report: nextReport,
    file_path: found.filePath,
    audit_path: auditPath,
    rag_sync: ragSync,
  });
}
