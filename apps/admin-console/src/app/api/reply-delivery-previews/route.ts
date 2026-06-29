import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type {
  ReplyApproval,
  ReplyDeliveryPreview,
  ReplyDeliveryPreviewInput,
  TriageReport,
} from '@/lib/triage';
import { readAgentOps } from '@/lib/agent-ops-server';
import { artifactPath, localMutationGuard, readActiveCompanyProfile, supportEngineDir } from '@/lib/local-triage-server';
import { runSupportRagSyncAfterMutation } from '@/lib/support-rag-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function cleanString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function runTraceKey(runId: string, traceId: string): string {
  return `${runId}:${traceId}`;
}

function extractContextValue(context: string | undefined, label: string): string {
  if (!context) return '';
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = context.match(new RegExp(`${escapedLabel}:\\s*([^\\n]+)`, 'i'));
  return match?.[1]?.trim() || '';
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(/* turbopackIgnore: true */ filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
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
    const report = await readJsonFile<TriageReport>(path.join(reportsDir, name));
    if (report?.run_id === runId && report.trace_id === traceId) return report;
  }

  return null;
}

async function readReplyApprovals(dir: string, requestedProfilePath?: string): Promise<ReplyApproval[]> {
  const approvalsPath = await artifactPath(dir, 'reply_approvals', requestedProfilePath);
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ approvalsPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as ReplyApproval)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  } catch {
    return [];
  }
}

async function readReplyDeliveryPreviews(dir: string, requestedProfilePath?: string): Promise<ReplyDeliveryPreview[]> {
  const previewPath = await artifactPath(dir, 'reply_delivery_previews', requestedProfilePath);
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ previewPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as ReplyDeliveryPreview)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  } catch {
    return [];
  }
}

function latestApprovalForRun(approvals: ReplyApproval[], runId: string, traceId: string): ReplyApproval | null {
  const key = runTraceKey(runId, traceId);
  return approvals.find((approval) => runTraceKey(approval.run_id, approval.trace_id) === key) || null;
}

function destinationFromReport(report: TriageReport): ReplyDeliveryPreview['destination'] {
  const context = report.replay_input?.conversation_history;
  return {
    conversation_id: extractContextValue(context, 'Conversation id'),
    feedback_id: extractContextValue(context, 'Feedback id'),
    user_hash: extractContextValue(context, 'User hash'),
  };
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    let input: ReplyDeliveryPreviewInput;
    try {
      input = await request.json() as ReplyDeliveryPreviewInput;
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
    const [activeProfile, ops, report, approvals] = await Promise.all([
      readActiveCompanyProfile(dir, profilePath),
      readAgentOps(dir, profilePath),
      findReport(dir, runId, traceId, profilePath),
      readReplyApprovals(dir, profilePath),
    ]);

    if (!report) {
      return new NextResponse('triage report not found for run_id and trace_id', { status: 404 });
    }

    const approval = latestApprovalForRun(approvals, runId, traceId);
    if (!approval) {
      return new NextResponse('approved reply is required before delivery preview', { status: 409 });
    }
    if (approval.decision !== 'approved_to_send' || !approval.final_send_allowed) {
      return new NextResponse('latest reply approval is not approved for send', { status: 409 });
    }
    if (ops.state.kill_switch_enabled) {
      return new NextResponse('delivery preview is disabled by the agent kill switch', { status: 423 });
    }
    if (ops.state.mode !== 'customer_facing') {
      return new NextResponse('delivery preview requires Agent Ops customer_facing mode', { status: 423 });
    }
    if (!ops.state.customer_replies_enabled) {
      return new NextResponse('delivery preview requires customer replies enabled in Agent Ops', { status: 423 });
    }

    const existingPreview = (await readReplyDeliveryPreviews(dir, profilePath)).find((preview) =>
      preview.approval_id === approval.approval_id &&
      preview.run_id === runId &&
      preview.trace_id === traceId
    );
    if (existingPreview) {
      return NextResponse.json({ preview: existingPreview, reused: true });
    }

    const sendDisabledReason = 'Live support send integration is not enabled in this slice; preview only.';
    const preview: ReplyDeliveryPreview = {
      delivery_preview_id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      profile_path: activeProfile.profile_path,
      run_id: runId,
      trace_id: traceId,
      approval_id: approval.approval_id,
      actor: cleanString(input.actor) || 'operator',
      reason: cleanString(input.reason) || 'Prepare customer-send preview from approved reply',
      status: 'send_disabled_pending_integration',
      delivery_channel: 'support_chat',
      destination: destinationFromReport(report),
      required_agent_ops_mode: 'customer_facing',
      actual_agent_ops_mode: ops.state.mode,
      customer_replies_enabled: ops.state.customer_replies_enabled,
      live_support_integration_ready: false,
      send_enabled: false,
      send_disabled_reason: sendDisabledReason,
      draft: approval.draft,
      customer_safe_evidence: approval.customer_safe_evidence,
      blockers: [sendDisabledReason],
      approval_snapshot: {
        decision: approval.decision,
        allowed_delivery_mode: approval.allowed_delivery_mode,
        final_send_allowed: approval.final_send_allowed,
        approver: approval.approver,
        created_at: approval.created_at,
      },
    };

    const previewPath = await artifactPath(dir, 'reply_delivery_previews', profilePath);
    await fs.mkdir(path.dirname(previewPath), { recursive: true });
    await fs.appendFile(previewPath, `${JSON.stringify(preview)}\n`, 'utf-8');

    const ragSync = await runSupportRagSyncAfterMutation({
      reason: 'reply_delivery_preview_saved',
      source: 'reply-delivery-previews',
      profilePath: activeProfile.profile_path,
      runId,
      traceId,
      artifactId: preview.delivery_preview_id,
    });

    return NextResponse.json({ preview, rag_sync: ragSync });
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to create delivery preview', { status: 400 });
  }
}
