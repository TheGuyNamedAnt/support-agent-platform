import { NextResponse } from 'next/server';
import type { AgentOpsUpdateInput } from '@/lib/triage';
import { localMutationGuard, localTriageDisabledResponse, supportEngineDir } from '@/lib/local-triage-server';
import { readAgentOps, writeAgentOps } from '@/lib/agent-ops-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const disabled = localTriageDisabledResponse();
  if (disabled) return disabled;

  const profilePath = new URL(request.url).searchParams.get('profile') || undefined;
  const response = await readAgentOps(supportEngineDir(), profilePath);
  return NextResponse.json(response);
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    const input = await request.json() as AgentOpsUpdateInput;
    const response = await writeAgentOps(supportEngineDir(), input);
    return NextResponse.json(response);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to update agent ops', { status: 400 });
  }
}
