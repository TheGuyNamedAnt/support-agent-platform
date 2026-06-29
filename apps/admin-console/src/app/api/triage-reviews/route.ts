import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type { EscalationTarget, TriageReport, TriageReview, TriageReviewInput, TriageSeverity } from '@/lib/triage';
import { artifactPath, localMutationGuard, readActiveCompanyProfile, supportEngineDir } from '@/lib/local-triage-server';
import { runSupportRagSyncAfterMutation } from '@/lib/support-rag-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const REVIEW_STATUSES = new Set(['not_required', 'pending', 'approved', 'corrected', 'escalated']);
const SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);
const RESOLUTION_STATUSES = new Set(['not_started', 'ai_replied', 'waiting_customer', 'ai_resolved_confirmed', 'ai_resolved_silent', 'reopened', 'escalated']);
const RESOLUTION_OUTCOMES = new Set(['unknown', 'resolved', 'not_resolved', 'reopened', 'human_takeover']);

function cleanString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function cleanBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function cleanRating(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(5, Math.max(1, Math.round(value)));
}

function cleanEnum(value: unknown, allowed: Set<string>): string | undefined {
  return typeof value === 'string' && allowed.has(value) ? value : undefined;
}

function cleanProfileValue(value: unknown, allowed: string[], label: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !allowed.includes(value)) {
    throw new Error(`${label} is invalid for the active profile`);
  }
  return value;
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

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    let input: TriageReviewInput;
    try {
      input = await request.json() as TriageReviewInput;
    } catch {
      return new NextResponse('Request body must be valid JSON', { status: 400 });
    }

    const dir = supportEngineDir();
    const profilePath = cleanString(input.profilePath);
    const activeProfile = await readActiveCompanyProfile(dir, profilePath);

    const runId = cleanString(input.run_id);
    const traceId = cleanString(input.trace_id);
    if (!runId || !traceId) {
      return new NextResponse('run_id and trace_id are required', { status: 400 });
    }

    const report = await findReport(dir, runId, traceId, profilePath);
    if (!report) {
      return new NextResponse('triage report not found for run_id and trace_id', { status: 404 });
    }

    if (!REVIEW_STATUSES.has(input.human_review_status)) {
      return new NextResponse('human_review_status is invalid', { status: 400 });
    }

    if (input.corrected_severity !== undefined && !SEVERITIES.has(input.corrected_severity)) {
      return new NextResponse('corrected_severity is invalid', { status: 400 });
    }

    const review: TriageReview = {
      review_id: crypto.randomUUID(),
      reviewed_at: new Date().toISOString(),
      profile_path: activeProfile.profile_path,
      run_id: runId,
      trace_id: traceId,
      human_review_status: input.human_review_status,
      corrected_issue_type: cleanProfileValue(input.corrected_issue_type, activeProfile.issue_types, 'corrected_issue_type'),
      corrected_severity: cleanEnum(input.corrected_severity, SEVERITIES) as TriageSeverity | undefined,
      corrected_affected_area: cleanProfileValue(input.corrected_affected_area, activeProfile.affected_areas, 'corrected_affected_area'),
      corrected_escalation_required: cleanBoolean(input.corrected_escalation_required),
      corrected_escalation_target: cleanProfileValue(input.corrected_escalation_target, activeProfile.escalation_targets, 'corrected_escalation_target') as EscalationTarget | undefined,
      corrected_resolution_status: cleanEnum(input.corrected_resolution_status, RESOLUTION_STATUSES) as TriageReview['corrected_resolution_status'],
      confirmed_resolution_outcome: cleanEnum(input.confirmed_resolution_outcome, RESOLUTION_OUTCOMES) as TriageReview['confirmed_resolution_outcome'],
      false_deflection: cleanBoolean(input.false_deflection),
      customer_confirmation_needed: cleanBoolean(input.customer_confirmation_needed),
      response_quality_rating: cleanRating(input.response_quality_rating),
      marked_for_investigation: cleanBoolean(input.marked_for_investigation),
      notes: cleanString(input.notes),
    };

    const reviewPath = await artifactPath(dir, 'human_reviews', profilePath);
    await fs.mkdir(path.dirname(reviewPath), { recursive: true });
    await fs.appendFile(reviewPath, `${JSON.stringify(review)}\n`, 'utf-8');

    const ragSync = await runSupportRagSyncAfterMutation({
      reason: 'triage_review_saved',
      source: 'triage-reviews',
      profilePath: activeProfile.profile_path,
      runId,
      traceId,
      artifactId: review.review_id,
    });

    return NextResponse.json({ review, rag_sync: ragSync });
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to save review', { status: 400 });
  }
}
