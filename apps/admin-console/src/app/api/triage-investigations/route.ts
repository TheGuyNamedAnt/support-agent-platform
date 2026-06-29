import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type {
  EscalationTarget,
  TriageInvestigationHandoff,
  TriageReport,
  TriageReviewInput,
  TriageSeverity,
} from '@/lib/triage';
import { normalizeTriageInvestigationArtifact } from '@/lib/triage';
import { readAgentOps } from '@/lib/agent-ops-server';
import { artifactPath, localMutationGuard, localTriageProcessEnv, localSubprocessError, readActiveCompanyProfile, readSafetyBoundary, supportEngineDir } from '@/lib/local-triage-server';
import { runSupportRagSyncAfterMutation } from '@/lib/support-rag-sync';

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

function cleanEscalationTarget(value: unknown): EscalationTarget | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function cleanRating(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(5, Math.max(1, Math.round(value)));
}

function reportWithCorrections(
  report: TriageReport,
  correctedFields: TriageInvestigationHandoff['corrected_fields']
): TriageReport {
  return {
    ...report,
    issue_type: correctedFields.issue_type || report.issue_type,
    severity: correctedFields.severity || report.severity,
    affected_area: correctedFields.affected_area || report.affected_area,
    escalation_required: correctedFields.escalation_required ?? report.escalation_required,
    escalation_target: correctedFields.escalation_target || report.escalation_target,
  };
}

async function runEngineeringInvestigation(
  dir: string,
  payload: unknown,
  profilePath?: string
): Promise<{ investigation: TriageInvestigationHandoff; saved_path: string }> {
  const tsxPath = path.join(dir, 'node_modules', '.bin', 'tsx');
  const args = ['src/engineering-from-triage.ts'];
  if (profilePath) args.push('--profile', profilePath);

  return new Promise((resolve, reject) => {
    const child = spawn(tsxPath, args, {
      cwd: dir,
      env: localTriageProcessEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Engineering investigation timed out after 60 seconds'));
    }, 60_000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        reject(new Error(localSubprocessError(stderr, `Engineering investigation exited with code ${code}`)));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as { investigation?: TriageInvestigationHandoff; saved_path?: string };
        if (!parsed.investigation || !parsed.saved_path) {
          reject(new Error('Engineering investigation returned an incomplete artifact'));
          return;
        }
        resolve({ investigation: parsed.investigation, saved_path: parsed.saved_path });
      } catch {
        reject(new Error('Engineering investigation returned invalid JSON'));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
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
    names = await fs.readdir(reportsDir);
  } catch {
    return null;
  }

  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const filePath = path.join(reportsDir, name);
    try {
      const report = JSON.parse(await fs.readFile(filePath, 'utf-8')) as TriageReport;
      if (report.run_id === runId && report.trace_id === traceId) return { report, filePath };
    } catch {
      // Ignore malformed local artifacts and keep scanning.
    }
  }

  return null;
}

async function findExistingInvestigation(
  dir: string,
  runId: string,
  traceId: string,
  requestedProfilePath?: string
): Promise<TriageInvestigationHandoff | null> {
  const queueDir = await artifactPath(dir, 'investigation_queue', requestedProfilePath);
  let names: string[];
  try {
    names = await fs.readdir(queueDir);
  } catch {
    return null;
  }

  const matches: TriageInvestigationHandoff[] = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    try {
      const investigation = normalizeTriageInvestigationArtifact(JSON.parse(
        await fs.readFile(path.join(queueDir, name), 'utf-8')
      ));
      if (investigation?.run_id === runId && investigation.trace_id === traceId) {
        matches.push(investigation);
      }
    } catch {
      // Ignore malformed local artifacts and keep scanning.
    }
  }

  return matches.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())[0] || null;
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  let input: TriageReviewInput;
  try {
    input = await request.json() as TriageReviewInput;
  } catch {
    return new NextResponse('Request body must be valid JSON', { status: 400 });
  }

  const runId = cleanString(input.run_id);
  const traceId = cleanString(input.trace_id);
  const profilePath = cleanString(input.profilePath);

  if (!runId || !traceId) {
    return new NextResponse('run_id and trace_id are required', { status: 400 });
  }

  const dir = supportEngineDir();
  const ops = await readAgentOps(dir, profilePath);
  if (ops.state.kill_switch_enabled) {
    return new NextResponse('Investigation handoff is disabled by the agent kill switch', { status: 423 });
  }
  if (!ops.state.tool_actions_enabled) {
    return new NextResponse('Investigation handoff is disabled in Agent Ops controls', { status: 423 });
  }

  const activeProfile = await readActiveCompanyProfile(dir, profilePath);
  const found = await findReport(dir, runId, traceId, profilePath);
  if (!found) {
    return new NextResponse('triage report not found for run_id and trace_id', { status: 404 });
  }
  const forbiddenWithoutApproval = await readSafetyBoundary(dir, profilePath);
  const existingInvestigation = await findExistingInvestigation(dir, runId, traceId, profilePath);
  if (existingInvestigation) {
    return NextResponse.json({ investigation: existingInvestigation, file_path: '', idempotent: true });
  }

  const correctedSeverity = cleanSeverity(input.corrected_severity);
  const correctedEscalationTarget = cleanEscalationTarget(input.corrected_escalation_target);
  const correctedIssueType = cleanString(input.corrected_issue_type);
  const correctedAffectedArea = cleanString(input.corrected_affected_area);
  const correctedEscalationRequired = cleanBoolean(input.corrected_escalation_required);
  const responseQualityRating = cleanRating(input.response_quality_rating);
  const notes = cleanString(input.notes);

  if (correctedIssueType && !activeProfile.issue_types.includes(correctedIssueType)) {
    return new NextResponse('corrected_issue_type is invalid for the active profile', { status: 400 });
  }
  if (correctedAffectedArea && !activeProfile.affected_areas.includes(correctedAffectedArea)) {
    return new NextResponse('corrected_affected_area is invalid for the active profile', { status: 400 });
  }
  if (correctedEscalationTarget && !activeProfile.escalation_targets.includes(correctedEscalationTarget)) {
    return new NextResponse('corrected_escalation_target is invalid for the active profile', { status: 400 });
  }

  const correctedFields: TriageInvestigationHandoff['corrected_fields'] = {
    issue_type: correctedIssueType,
    severity: correctedSeverity,
    affected_area: correctedAffectedArea,
    escalation_required: correctedEscalationRequired,
    escalation_target: correctedEscalationTarget,
    response_quality_rating: responseQualityRating,
    notes,
  };
  const correctedReport = reportWithCorrections(found.report, correctedFields);
  try {
    const result = await runEngineeringInvestigation(dir, {
      report: correctedReport,
      source_report_file: found.filePath,
      human_review: input,
      corrected_fields: correctedFields,
      safety_boundary: {
        allowed_action_class: correctedReport.allowed_action_class,
        forbidden_without_human_approval: forbiddenWithoutApproval,
      },
      profilePath,
    }, profilePath);

    const ragSync = await runSupportRagSyncAfterMutation({
      reason: 'triage_investigation_saved',
      source: 'triage-investigations',
      profilePath: activeProfile.profile_path,
      runId,
      traceId,
      artifactId: result.investigation.investigation_id,
    });

    return NextResponse.json({ investigation: result.investigation, file_path: result.saved_path, rag_sync: ragSync });
  } catch (error) {
    console.error('Engineering investigation failed:', error instanceof Error ? error.message : error);
    return new NextResponse(error instanceof Error ? error.message : 'Engineering investigation failed', { status: 500 });
  }
}
