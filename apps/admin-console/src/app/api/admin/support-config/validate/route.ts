import { NextResponse } from 'next/server';
import type { SupportConfigPolicyDraftInput } from '@/lib/triage';
import {
  localMutationGuard,
  supportEngineDir,
  validateSupportConfigPolicyDraft,
} from '@/lib/local-triage-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    const input = await request.json() as SupportConfigPolicyDraftInput;
    const validation = await validateSupportConfigPolicyDraft(supportEngineDir(), input);
    return NextResponse.json(validation);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to validate support config policy', { status: 400 });
  }
}
