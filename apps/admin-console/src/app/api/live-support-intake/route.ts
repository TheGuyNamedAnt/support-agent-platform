import { NextResponse } from 'next/server';
import type { LiveSupportIntakeResponse } from '@/lib/triage';
import { localTriageDisabledResponse, readActiveCompanyProfile, supportEngineDir } from '@/lib/local-triage-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const disabled = localTriageDisabledResponse();
  if (disabled) return disabled;

  const profilePath = new URL(request.url).searchParams.get('profile') || undefined;
  const activeProfile = await readActiveCompanyProfile(supportEngineDir(), profilePath);

  const response: LiveSupportIntakeResponse = {
    generated_at: new Date().toISOString(),
    profile_path: activeProfile.profile_path,
    conversations: [],
    tickets: [],
    summary: {
      total: 0,
      untriaged: 0,
      waiting_admin: 0,
      waiting_customer: 0,
      closed: 0,
      with_diagnostics: 0,
      with_media: 0,
      high_priority: 0,
    },
  };

  return NextResponse.json(response);
}
