import { NextResponse } from 'next/server';
import type { RoutingRuleFixtureApiInput } from '@/lib/triage';
import {
  localMutationGuard,
  localTriageDisabledResponse,
  readRoutingRuleFixtures,
  runRoutingRuleFixtures,
  saveRoutingRuleFixture,
  supportEngineDir,
} from '@/lib/local-triage-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const disabled = localTriageDisabledResponse();
  if (disabled) return disabled;

  try {
    const url = new URL(request.url);
    const profilePath = url.searchParams.get('profile') || undefined;
    const response = await readRoutingRuleFixtures(supportEngineDir(), profilePath);
    return NextResponse.json(response);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to read routing fixtures', { status: 400 });
  }
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    const input = await request.json() as RoutingRuleFixtureApiInput;
    if (input.action === 'save') {
      const response = await saveRoutingRuleFixture(supportEngineDir(), input);
      return NextResponse.json(response);
    }
    if (input.action === 'run') {
      const response = await runRoutingRuleFixtures(supportEngineDir(), input);
      return NextResponse.json(response);
    }
    return new NextResponse('Unsupported routing fixture action', { status: 400 });
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to process routing fixture request', { status: 400 });
  }
}
