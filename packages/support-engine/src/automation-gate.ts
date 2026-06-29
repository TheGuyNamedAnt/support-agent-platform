import { getSupabase } from './supabase.js';

export const LIVE_SUPPORT_ENGINE_ENV = 'LIVE_SUPPORT_ENGINE_ENABLED';
export const LEGACY_SUPPORT_PROCESSOR_ENV = 'LEGACY_SUPPORT_PROCESSOR_ENABLED';

let cachedEnabled: boolean | null = null;
let checkedAt = 0;
const CACHE_MS = 30_000;

function enabledEnv(value: string | undefined): boolean {
  const normalized = (value || '').trim().toLowerCase();
  return normalized === 'true' || normalized === '1' || normalized === 'yes';
}

export function isLiveSupportBotExplicitlyEnabled(): boolean {
  return enabledEnv(process.env[LIVE_SUPPORT_ENGINE_ENV]);
}

export function isLegacySupportProcessorExplicitlyEnabled(): boolean {
  return enabledEnv(process.env[LEGACY_SUPPORT_PROCESSOR_ENV]);
}

export function isLegacyLiveSupportAutomationExplicitlyEnabled(): boolean {
  return isLiveSupportBotExplicitlyEnabled() && isLegacySupportProcessorExplicitlyEnabled();
}

export function liveSupportBotGateReason(): string {
  return `${LIVE_SUPPORT_ENGINE_ENV} must be true before any live support automation can run.`;
}

export function legacySupportProcessorGateReason(): string {
  return `${LEGACY_SUPPORT_PROCESSOR_ENV} must also be true before the legacy Supabase listener can create conversations or send replies.`;
}

export function supportAutomationGateReason(): string {
  if (!isLiveSupportBotExplicitlyEnabled()) return liveSupportBotGateReason();
  if (!isLegacySupportProcessorExplicitlyEnabled()) return legacySupportProcessorGateReason();
  return 'Live support automation also requires bot_config.enabled=true for id=support-engine.';
}

export function resetSupportAutomationGateForTests(): void {
  cachedEnabled = null;
  checkedAt = 0;
}

export async function isSupportAutomationEnabled(): Promise<boolean> {
  const now = Date.now();

  if (!isLegacyLiveSupportAutomationExplicitlyEnabled()) {
    cachedEnabled = false;
    checkedAt = now;
    return false;
  }

  if (cachedEnabled !== null && now - checkedAt < CACHE_MS) {
    return cachedEnabled;
  }

  try {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('bot_config')
      .select('enabled')
      .eq('id', 'support-engine')
      .maybeSingle();

    if (error) {
      console.warn('[automation-gate] Failed to read bot_config; live automation is disabled:', error.message);
      cachedEnabled = false;
    } else {
      cachedEnabled = data?.enabled === true;
      if (!data) {
        console.warn('[automation-gate] Missing bot_config row for support-engine; live automation is disabled.');
      }
    }
  } catch (err) {
    console.warn('[automation-gate] Error checking live automation gate; live automation is disabled:', err);
    cachedEnabled = false;
  }

  checkedAt = now;
  return cachedEnabled;
}
