import { NextResponse } from 'next/server';
import {
  activeProfilePath,
  listAvailableCompanyProfiles,
  localTriageDisabledResponse,
  supportEngineDir,
} from '@/lib/local-triage-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const disabled = localTriageDisabledResponse();
  if (disabled) return disabled;

  const dir = supportEngineDir();
  const profiles = await listAvailableCompanyProfiles(dir);

  return NextResponse.json({
    support_engine_dir: dir,
    active_profile_path: activeProfilePath(dir).replace(`${dir}/`, ''),
    profiles,
  });
}
