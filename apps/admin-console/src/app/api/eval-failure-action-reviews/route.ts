import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import { artifactPath, localMutationGuard, readActiveCompanyProfile, supportEngineDir } from '@/lib/local-triage-server';
import type { EvalFailureActionReview, EvalFailureActionReviewInput, EvalSummary } from '@/lib/triage';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const DECISIONS = new Set(['accepted', 'dismissed']);
const LAYERS = new Set(['prompt', 'profile_routing', 'retrieval_docs', 'deterministic_policy']);
const SEVERITIES = new Set(['low', 'medium', 'high']);

function cleanString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function cleanDecision(value: unknown): EvalFailureActionReview['decision'] | undefined {
  return typeof value === 'string' && DECISIONS.has(value)
    ? value as EvalFailureActionReview['decision']
    : undefined;
}

function cleanLayer(value: unknown): EvalFailureActionReview['layer'] | undefined {
  return typeof value === 'string' && LAYERS.has(value) ? value : undefined;
}

function cleanSeverity(value: unknown): EvalFailureActionReview['severity'] | undefined {
  return typeof value === 'string' && SEVERITIES.has(value) ? value : undefined;
}

async function readReviews(filePath: string): Promise<EvalFailureActionReview[]> {
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ filePath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as EvalFailureActionReview);
  } catch {
    return [];
  }
}

async function findFailureAction(
  dir: string,
  profilePath: string | undefined,
  evalFileName: string,
  actionId: string
): Promise<NonNullable<EvalSummary['failure_actions']>[number] | null> {
  const evalDir = await artifactPath(dir, 'eval_results', profilePath);
  const safeFileName = path.basename(evalFileName);
  if (safeFileName !== evalFileName || !safeFileName.endsWith('.json')) {
    throw new Error('eval_file_name is invalid');
  }

  const filePath = path.join(evalDir, safeFileName);
  const payload = JSON.parse(await fs.readFile(/* turbopackIgnore: true */ filePath, 'utf-8')) as Pick<EvalSummary, 'failure_actions'>;
  return (payload.failure_actions || []).find((action) => action.action_id === actionId) || null;
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  let input: EvalFailureActionReviewInput;
  try {
    input = await request.json() as EvalFailureActionReviewInput;
  } catch {
    return new NextResponse('Request body must be valid JSON', { status: 400 });
  }

  try {
    const dir = supportEngineDir();
    const profilePath = cleanString(input.profilePath);
    const activeProfile = await readActiveCompanyProfile(dir, profilePath);
    const evalFileName = cleanString(input.eval_file_name);
    const actionId = cleanString(input.action_id);
    const decision = cleanDecision(input.decision);
    const idempotencyKey = cleanString(input.idempotency_key) || crypto.randomUUID();

    if (!evalFileName || !actionId) {
      return new NextResponse('eval_file_name and action_id are required', { status: 400 });
    }
    if (!decision) {
      return new NextResponse('decision must be accepted or dismissed', { status: 400 });
    }

    const action = await findFailureAction(dir, profilePath, evalFileName, actionId);
    if (!action) {
      return new NextResponse('failure action not found in eval result', { status: 404 });
    }

    const reviewPath = await artifactPath(dir, 'eval_failure_action_reviews', profilePath);
    const existing = (await readReviews(reviewPath)).find((review) => review.idempotency_key === idempotencyKey);
    if (existing) {
      return NextResponse.json({ review: existing, idempotent: true });
    }

    const review: EvalFailureActionReview = {
      review_id: crypto.randomUUID(),
      created_at: new Date().toISOString(),
      profile_path: activeProfile.profile_path,
      eval_file_name: evalFileName,
      action_id: action.action_id,
      case_id: action.case_id,
      layer: cleanLayer(input.layer) || action.layer,
      severity: cleanSeverity(input.severity) || action.severity,
      decision,
      actor: cleanString(input.actor) || 'operator',
      reason: cleanString(input.reason),
      idempotency_key: idempotencyKey,
      source_ticket: input.source_ticket || action.source_ticket,
    };

    await fs.mkdir(path.dirname(reviewPath), { recursive: true });
    await fs.appendFile(reviewPath, `${JSON.stringify(review)}\n`, 'utf-8');

    return NextResponse.json({ review });
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to save failure action review', { status: 400 });
  }
}
