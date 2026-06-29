import { NextResponse } from 'next/server';
import type { SupportConfigPolicyDraftInput } from '@/lib/triage';
import {
  localMutationGuard,
  publishSupportConfigPolicyDraft,
  supportEngineDir,
} from '@/lib/local-triage-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    const input = await request.json() as SupportConfigPolicyDraftInput;
    const response = await publishSupportConfigPolicyDraft(supportEngineDir(), input);
    return NextResponse.json(response);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to publish support config policy', { status: 400 });
  }
}
