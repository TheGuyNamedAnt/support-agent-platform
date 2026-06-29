import { NextResponse } from 'next/server';
import type { AgentOpsReleasePerformanceSnapshotInput } from '@/lib/triage';
import { localMutationGuard, supportEngineDir } from '@/lib/local-triage-server';
import { captureAgentOpsReleasePerformanceSnapshot } from '@/lib/agent-ops-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    const input = await request.json() as AgentOpsReleasePerformanceSnapshotInput;
    const response = await captureAgentOpsReleasePerformanceSnapshot(supportEngineDir(), input);
    return NextResponse.json(response);
  } catch (error) {
    return new NextResponse(
      error instanceof Error ? error.message : 'Failed to capture release performance snapshot',
      { status: 400 }
    );
  }
}
