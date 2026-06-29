import { NextResponse } from 'next/server';
import {
  localMutationGuard,
  resolveSupportRoute,
  supportEngineDir,
} from '@/lib/local-triage-server';
import type { RouteResolutionInput } from '@/lib/triage';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    const input = await request.json() as RouteResolutionInput;
    const result = await resolveSupportRoute(input, supportEngineDir());
    return NextResponse.json(result);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Unable to resolve support route', {
      status: 400,
    });
  }
}
