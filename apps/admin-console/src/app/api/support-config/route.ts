import { NextResponse } from 'next/server';
import {
  localTriageDisabledResponse,
  readActiveCompanyProfile,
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
    const dir = supportEngineDir();
    const activeProfile = await readActiveCompanyProfile(dir, profilePath);

    return NextResponse.json({
      support_engine_dir: dir,
      profile_path: activeProfile.profile_path,
      active_profile: activeProfile,
      control_plane: {
        horizontal_dimensions: [
          'company',
          'product',
          'platform',
          'environment',
          'support_channel',
          'customer_segment',
        ],
        vertical_dimensions: [
          'department',
          'queue',
          'owner',
          'priority',
          'SLA',
          'approval_gate',
          'allowed_action_class',
        ],
        read_model: 'local_file',
        write_model: 'draft_publish_required',
      },
    });
  } catch (error) {
    return new NextResponse(error instanceof Error ? error.message : 'Unable to read support config', {
      status: 500,
    });
  }
}
