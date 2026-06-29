import assert from 'node:assert/strict';
import {
  isLegacyLiveSupportAutomationExplicitlyEnabled,
  isLegacySupportProcessorExplicitlyEnabled,
  isLiveSupportBotExplicitlyEnabled,
  isSupportAutomationEnabled,
  LEGACY_SUPPORT_PROCESSOR_ENV,
  LIVE_SUPPORT_ENGINE_ENV,
  resetSupportAutomationGateForTests,
} from './automation-gate.js';

const originalEnv = {
  live: process.env[LIVE_SUPPORT_ENGINE_ENV],
  legacy: process.env[LEGACY_SUPPORT_PROCESSOR_ENV],
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseKey: process.env.SUPABASE_SERVICE_ROLE_KEY,
};

async function run(): Promise<void> {
  try {
    delete process.env[LIVE_SUPPORT_ENGINE_ENV];
    resetSupportAutomationGateForTests();
    assert.equal(isLiveSupportBotExplicitlyEnabled(), false);
    assert.equal(isLegacySupportProcessorExplicitlyEnabled(), false);
    assert.equal(isLegacyLiveSupportAutomationExplicitlyEnabled(), false);
    assert.equal(await isSupportAutomationEnabled(), false);

    process.env[LIVE_SUPPORT_ENGINE_ENV] = 'true';
    process.env.SUPABASE_URL = '';
    process.env.SUPABASE_SERVICE_ROLE_KEY = '';
    resetSupportAutomationGateForTests();
    assert.equal(isLiveSupportBotExplicitlyEnabled(), true);
    assert.equal(isLegacySupportProcessorExplicitlyEnabled(), false);
    assert.equal(isLegacyLiveSupportAutomationExplicitlyEnabled(), false);
    assert.equal(await isSupportAutomationEnabled(), false);

    process.env[LEGACY_SUPPORT_PROCESSOR_ENV] = 'true';
    resetSupportAutomationGateForTests();
    assert.equal(isLegacySupportProcessorExplicitlyEnabled(), true);
    assert.equal(isLegacyLiveSupportAutomationExplicitlyEnabled(), true);
    assert.equal(await isSupportAutomationEnabled(), false);

    process.env[LIVE_SUPPORT_ENGINE_ENV] = '1';
    assert.equal(isLiveSupportBotExplicitlyEnabled(), true);

    process.env[LIVE_SUPPORT_ENGINE_ENV] = 'yes';
    assert.equal(isLiveSupportBotExplicitlyEnabled(), true);

    process.env[LIVE_SUPPORT_ENGINE_ENV] = 'false';
    assert.equal(isLiveSupportBotExplicitlyEnabled(), false);
    assert.equal(isLegacyLiveSupportAutomationExplicitlyEnabled(), false);

    console.log('automation gate tests passed');
  } finally {
    if (originalEnv.live === undefined) delete process.env[LIVE_SUPPORT_ENGINE_ENV];
    else process.env[LIVE_SUPPORT_ENGINE_ENV] = originalEnv.live;

    if (originalEnv.legacy === undefined) delete process.env[LEGACY_SUPPORT_PROCESSOR_ENV];
    else process.env[LEGACY_SUPPORT_PROCESSOR_ENV] = originalEnv.legacy;

    if (originalEnv.supabaseUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = originalEnv.supabaseUrl;

    if (originalEnv.supabaseKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = originalEnv.supabaseKey;

    resetSupportAutomationGateForTests();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
