import { NextResponse } from 'next/server';
import type { AgentOpsReleaseCandidateApprovalInput } from '@/lib/triage';
import { approveAgentOpsReleaseCandidate } from '@/lib/agent-ops-server';
import { localMutationGuard, supportEngineDir } from '@/lib/local-triage-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    let input: AgentOpsReleaseCandidateApprovalInput;
    try {
      input = await request.json() as AgentOpsReleaseCandidateApprovalInput;
    } catch {
      return new NextResponse('Request body must be valid JSON', { status: 400 });
    }

    const response = await approveAgentOpsReleaseCandidate(supportEngineDir(), input);
    return NextResponse.json(response);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to approve release candidate', { status: 400 });
  }
}
