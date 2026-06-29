import { NextResponse } from 'next/server';
import {
  localTriageDisabledResponse,
  readSupportConfigPolicyAudit,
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
    const response = await readSupportConfigPolicyAudit(supportEngineDir(), profilePath);
    return NextResponse.json(response);
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Failed to read support config audit', { status: 400 });
  }
}
