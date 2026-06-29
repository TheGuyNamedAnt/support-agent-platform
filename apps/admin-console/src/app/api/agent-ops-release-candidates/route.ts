import { NextResponse } from 'next/server';
import type { AgentOpsReleaseCandidateInput } from '@/lib/triage';
import { createAgentOpsReleaseCandidate } from '@/lib/agent-ops-server';
import { localMutationGuard, supportEngineDir } from '@/lib/local-triage-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    let input: AgentOpsReleaseCandidateInput;
    try {
      input = await request.json() as AgentOpsReleaseCandidateInput;
    } catch {
      return new NextResponse('Request body must be valid JSON', { status: 400 });
    }

    const response = await createAgentOpsReleaseCandidate(supportEngineDir(), input);
    return NextResponse.json(response);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to create release candidate', { status: 400 });
  }
}
