import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type {
  KnowledgeAudience,
  ReplyApproval,
  ReplyApprovalDecision,
  ReplyApprovalDeliveryMode,
  ReplyApprovalEvidence,
  ReplyApprovalInput,
  ReplyDeliveryMode,
  ReplyGate,
  TriageReport,
} from '@/lib/triage';
import { readAgentOps } from '@/lib/agent-ops-server';
import { artifactPath, localMutationGuard, readActiveCompanyProfile, supportEngineDir } from '@/lib/local-triage-server';
import { runSupportRagSyncAfterMutation } from '@/lib/support-rag-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const DECISIONS = new Set<ReplyApprovalDecision>(['approved_to_send', 'held', 'needs_revision']);

function cleanString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function cleanDecision(value: unknown): ReplyApprovalDecision | undefined {
  return typeof value === 'string' && DECISIONS.has(value as ReplyApprovalDecision)
    ? value as ReplyApprovalDecision
    : undefined;
}

async function findReport(
  dir: string,
  runId: string,
  traceId: string,
  requestedProfilePath?: string
): Promise<TriageReport | null> {
  const reportsDir = await artifactPath(dir, 'triage_reports', requestedProfilePath);
  let names: string[];
  try {
    names = await fs.readdir(/* turbopackIgnore: true */ reportsDir);
  } catch {
    return null;
  }

  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    try {
      const report = JSON.parse(
        await fs.readFile(/* turbopackIgnore: true */ path.join(reportsDir, name), 'utf-8')
      ) as TriageReport;
      if (report.run_id === runId && report.trace_id === traceId) return report;
    } catch {
      // Ignore malformed local artifacts and keep scanning.
    }
  }

  return null;
}

function sourceAudience(source: TriageReport['evidence_sources'][number]): KnowledgeAudience {
  if (source.audience) return source.audience;
  if (source.type === 'code_reference') return 'engineering_only';
  if (source.type === 'human_note' || source.type === 'support_history') return 'internal_only';
  return 'customer_safe';
}

function toEvidence(source: TriageReport['evidence_sources'][number]): ReplyApprovalEvidence {
  return {
    type: source.type,
    reference: source.reference,
    summary: source.summary,
    audience: sourceAudience(source),
  };
}

function fallbackReplyGate(report: TriageReport): ReplyGate {
  const unsafeRefs = report.evidence_sources
    .map(toEvidence)
    .filter((source) => source.audience !== 'customer_safe')
    .map((source) => source.reference);
  const decision: ReplyDeliveryMode = report.escalation_required ? 'blocked' : report.reply_delivery_mode || 'draft_for_human';
  return {
    decision,
    can_send_to_customer: decision === 'auto_send_eligible' && Boolean(report.customer_reply_allowed),
    requires_human_approval: decision !== 'auto_send_eligible',
    allowed_next_action: decision === 'auto_send_eligible'
      ? 'send_customer_reply'
      : decision === 'blocked'
        ? 'escalate_to_human'
        : 'save_draft_for_human',
    reason: report.deflection_reason || report.unsafe_to_resolve_reason || report.internal_action_needed || 'Derived from report fields.',
    blockers: [
      report.escalation_required ? 'Human escalation is required.' : '',
      report.customer_reply_allowed ? '' : 'Automatic customer send is not allowed on this report.',
      report.false_deflection_risk === 'high' ? 'False-deflection risk is high.' : '',
      report.customer_safe_knowledge_only ? '' : 'Knowledge needs review before customer send.',
      unsafeRefs.length > 0 ? 'The answer used internal-only or engineering-only knowledge.' : '',
    ].filter(Boolean),
    customer_confirmation_required: Boolean(report.requires_customer_confirmation),
    customer_confirmation_question: report.customer_confirmation_question || '',
    success_criteria: report.resolution_success_criteria || [],
    source_policy: {
      customer_safe_source_count: report.evidence_sources.filter((source) => sourceAudience(source) === 'customer_safe').length,
      internal_source_count: report.evidence_sources.filter((source) => sourceAudience(source) === 'internal_only').length,
      engineering_source_count: report.evidence_sources.filter((source) => sourceAudience(source) === 'engineering_only').length,
      unsafe_source_refs: unsafeRefs,
    },
    handoff_summary: report.handoff_summary || report.suggested_next_action || '',
  };
}

function hardApprovalBlockers(report: TriageReport, gate: ReplyGate, customerRepliesEnabled: boolean): string[] {
  const blockers = [
    customerRepliesEnabled ? '' : 'Customer replies are disabled in Agent Ops.',
    report.escalation_required ? 'Human escalation is required.' : '',
    report.trust_or_safety_risk ? 'Trust or safety risk is present.' : '',
    report.privacy_or_data_risk ? 'Privacy or data risk is present.' : '',
    report.allowed_action_class === 'forbidden' ? 'The requested action class is forbidden.' : '',
    gate.decision === 'blocked' ? 'Reply gate is blocked.' : '',
    report.resolution_mode === 'blocked' ? 'Resolution mode is blocked.' : '',
    report.resolution_mode === 'needs_human' ? 'Resolution requires human support.' : '',
    report.resolution_mode === 'needs_investigation' ? 'Resolution requires investigation.' : '',
    report.customer_response_draft.trim() ? '' : 'No customer response draft exists.',
  ].filter(Boolean);

  return [...new Set(blockers)];
}

function deliveryModeForDecision(
  decision: ReplyApprovalDecision,
  gate: ReplyGate,
  blockers: string[]
): ReplyApprovalDeliveryMode {
  if (decision !== 'approved_to_send') return 'no_delivery';
  if (blockers.length > 0) return 'blocked';
  if (gate.decision === 'shadow_only') return 'shadow_only';
  if (gate.decision === 'auto_send_eligible' || gate.decision === 'draft_for_human') {
    return 'customer_send_after_approval';
  }
  return 'blocked';
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    let input: ReplyApprovalInput;
    try {
      input = await request.json() as ReplyApprovalInput;
    } catch {
      return new NextResponse('Request body must be valid JSON', { status: 400 });
    }

    const dir = supportEngineDir();
    const profilePath = cleanString(input.profilePath);
    const activeProfile = await readActiveCompanyProfile(dir, profilePath);
    const ops = await readAgentOps(dir, profilePath);
    const runId = cleanString(input.run_id);
    const traceId = cleanString(input.trace_id);
    const decision = cleanDecision(input.decision);

    if (!runId || !traceId) {
      return new NextResponse('run_id and trace_id are required', { status: 400 });
    }
    if (!decision) {
      return new NextResponse('decision is invalid', { status: 400 });
    }

    const report = await findReport(dir, runId, traceId, profilePath);
    if (!report) {
      return new NextResponse('triage report not found for run_id and trace_id', { status: 404 });
    }

    const gate = report.reply_gate || fallbackReplyGate(report);
    const hardBlockers = hardApprovalBlockers(report, gate, ops.state.customer_replies_enabled && !ops.state.kill_switch_enabled);
    const allowedDeliveryMode = deliveryModeForDecision(decision, gate, hardBlockers);
    const finalSendAllowed = decision === 'approved_to_send' && allowedDeliveryMode === 'customer_send_after_approval';

    if (decision === 'approved_to_send' && !finalSendAllowed) {
      return new NextResponse(
        `Reply cannot be approved for send: ${hardBlockers[0] || `delivery mode ${allowedDeliveryMode} is not sendable`}`,
        { status: 409 }
      );
    }

    const evidence = report.evidence_sources.map(toEvidence);
    const approval: ReplyApproval = {
      approval_id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      profile_path: activeProfile.profile_path,
      run_id: runId,
      trace_id: traceId,
      approver: cleanString(input.approver) || 'operator',
      decision,
      allowed_delivery_mode: allowedDeliveryMode,
      final_send_allowed: finalSendAllowed,
      send_not_performed: true,
      gate_decision: gate.decision,
      gate_allowed_next_action: gate.allowed_next_action,
      gate_reason: gate.reason,
      draft: report.customer_response_draft,
      customer_safe_evidence: evidence.filter((source) => source.audience === 'customer_safe'),
      internal_or_unsafe_evidence: evidence.filter((source) => source.audience !== 'customer_safe'),
      blockers: [...new Set([...hardBlockers, ...gate.blockers])],
      notes: cleanString(input.notes),
    };

    const approvalPath = await artifactPath(dir, 'reply_approvals', profilePath);
    await fs.mkdir(path.dirname(approvalPath), { recursive: true });
    await fs.appendFile(approvalPath, `${JSON.stringify(approval)}\n`, 'utf-8');

    const ragSync = await runSupportRagSyncAfterMutation({
      reason: 'reply_approval_saved',
      source: 'reply-approvals',
      profilePath: activeProfile.profile_path,
      runId,
      traceId,
      artifactId: approval.approval_id,
    });

    return NextResponse.json({ approval, rag_sync: ragSync });
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to save reply approval', { status: 400 });
  }
}
