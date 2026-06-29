import fs from 'fs/promises';
import path from 'path';
import type { ObservabilityEvent } from './triage-types.js';
import { getArtifactPath } from './artifacts.js';
import { loadProjectProfile } from './profile.js';

const OBSERVABILITY_DIR = path.resolve(process.cwd(), 'local-observability');
const OBSERVABILITY_FILE = path.join(OBSERVABILITY_DIR, 'triage-runs.jsonl');

export async function appendObservabilityEvent(
  event: ObservabilityEvent,
  filePath = OBSERVABILITY_FILE
): Promise<string> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.appendFile(filePath, `${JSON.stringify(event)}\n`, 'utf-8');
  return filePath;
}

export async function getObservabilityFilePath(profilePath?: string): Promise<string> {
  try {
    const profile = await loadProjectProfile(profilePath || process.env.TRIAGE_PROFILE_PATH);
    return getArtifactPath(profile, 'observability');
  } catch {
    return OBSERVABILITY_FILE;
  }
}
