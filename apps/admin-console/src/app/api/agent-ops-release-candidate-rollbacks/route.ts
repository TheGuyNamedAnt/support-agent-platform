import { NextResponse } from 'next/server';
import type { AgentOpsReleaseCandidateRollbackInput } from '@/lib/triage';
import { rollbackAgentOpsReleaseCandidate } from '@/lib/agent-ops-server';
import { localMutationGuard, supportEngineDir } from '@/lib/local-triage-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    let input: AgentOpsReleaseCandidateRollbackInput;
    try {
      input = await request.json() as AgentOpsReleaseCandidateRollbackInput;
    } catch {
      return new NextResponse('Request body must be valid JSON', { status: 400 });
    }

    const response = await rollbackAgentOpsReleaseCandidate(supportEngineDir(), input);
    return NextResponse.json(response);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to rollback release candidate', { status: 400 });
  }
}
