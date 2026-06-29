import { NextResponse } from 'next/server';
import type { SupportConfigPolicyRollbackInput } from '@/lib/triage';
import {
  localMutationGuard,
  rollbackSupportConfigPolicy,
  supportEngineDir,
} from '@/lib/local-triage-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    const input = await request.json() as SupportConfigPolicyRollbackInput;
    const response = await rollbackSupportConfigPolicy(supportEngineDir(), input);
    return NextResponse.json(response);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to rollback support config policy', { status: 400 });
  }
}
