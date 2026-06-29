import { loadProjectProfile } from './profile.js';
import { buildDeterministicRetrievalPlan, buildFallbackRetrievalPlan, normalizeRetrievalPlan } from './retrieval-plan.js';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function includesAll(values: string[], expected: string[]): boolean {
  return expected.every((value) => values.includes(value));
}

async function main(): Promise<void> {
  const profile = await loadProjectProfile();
  const exampleSaasProfile = await loadProjectProfile('profiles/example-saas.profile.json');

  const unsafePlan = normalizeRetrievalPlan({
    platform: 'android',
    likely_affected_area: 'blocking',
    search_queries: ['TikTok opened during active Android block'],
    source_ids: ['customer_docs', 'repo_context', 'production_database', 'secrets'],
    include_internal: false,
    include_engineering: false,
    confidence: 'high',
    reason: 'Need Android blocking docs.',
  }, profile);

  assert(unsafePlan.platform === 'android', 'expected android platform');
  assert(unsafePlan.likely_affected_area === 'blocking', 'expected blocking affected area');
  assert(
    includesAll(unsafePlan.source_ids, ['customer_docs', 'product_docs', 'support_policy']),
    `expected default safe sources, got ${unsafePlan.source_ids.join(', ')}`
  );
  assert(!unsafePlan.source_ids.includes('production_database'), 'unexpected invalid production_database source');
  assert(!unsafePlan.source_ids.includes('secrets'), 'unexpected invalid secrets source');
  assert(!unsafePlan.source_ids.includes('repo_context'), 'repo_context should require include_engineering=true');

  const engineeringPlan = normalizeRetrievalPlan({
    platform: 'ios',
    likely_affected_area: 'screen_time_tracking',
    search_queries: ['iOS usage report spinner Family Controls authorized'],
    source_ids: ['customer_docs'],
    include_internal: true,
    include_engineering: true,
    confidence: 'medium',
    reason: 'Likely needs engineering context.',
  }, profile);

  assert(engineeringPlan.source_ids.includes('known_bugs'), 'include_internal should add known_bugs');
  assert(engineeringPlan.source_ids.includes('release_notes'), 'include_internal should add release_notes');
  assert(!engineeringPlan.source_ids.includes('repo_context'), 'repo_context should stay unavailable until the profile gives it a retrieval path');

  const fallback = buildFallbackRetrievalPlan(
    profile,
    'Google Play says my Android subscription is active but free days did not apply'
  );
  assert(fallback.platform === 'android', `expected fallback android platform, got ${fallback.platform}`);
  assert(fallback.search_queries.length > 0, 'fallback should include at least one search query');

  const deterministicBlocking = buildDeterministicRetrievalPlan(profile, {
    complaint: 'Android TikTok opened during my active block even though permissions are enabled',
  });
  assert(deterministicBlocking.platform === 'android', 'expected deterministic Android platform');
  assert(deterministicBlocking.likely_affected_area === 'blocking', 'expected deterministic blocking area');
  assert(deterministicBlocking.confidence === 'high', `expected high deterministic confidence, got ${deterministicBlocking.confidence}`);
  assert(deterministicBlocking.source_ids.includes('known_bugs'), 'blocking failure should include internal known bug context');

  const deterministicSupportMedia = buildDeterministicRetrievalPlan(profile, {
    complaint: 'i tried sending a screen recording in support and it just spins forever',
    diagnosticReport: 'Platform: Android 15. App Version: 1.4.2. Storage Permission: granted. Notification Permission: true.',
  });
  assert(deterministicSupportMedia.platform === 'android', 'expected support media Android platform');
  assert(deterministicSupportMedia.likely_affected_area === 'settings', `expected support media settings area, got ${deterministicSupportMedia.likely_affected_area}`);

  const deterministicOnboardingPermission = buildDeterministicRetrievalPlan(profile, {
    complaint: 'screen time permission says not allowed in settings',
    diagnosticReport: 'Platform: iOS 18.5. App Version: 1.4.2. Family Controls Authorized: false. Notifications Authorized: true. Onboarding Step: app_selection.',
    conversationHistory: 'Customer: im stuck on setup. it says choose apps but nothing shows up',
  });
  assert(deterministicOnboardingPermission.platform === 'ios', 'expected onboarding permission iOS platform');
  assert(deterministicOnboardingPermission.likely_affected_area === 'onboarding', `expected onboarding area, got ${deterministicOnboardingPermission.likely_affected_area}`);
  assert(deterministicOnboardingPermission.source_ids.includes('known_bugs'), 'onboarding permission plan should include internal context');

  const exampleSaasPlan = buildDeterministicRetrievalPlan(exampleSaasProfile, {
    complaint: 'The web dashboard is stuck loading in Chrome and our API webhook sync failed for this workspace',
  });
  assert(exampleSaasPlan.platform === 'web', `expected Example SaaS web platform, got ${exampleSaasPlan.platform}`);
  assert(exampleSaasPlan.likely_affected_area === 'dashboard', `expected Example SaaS dashboard area, got ${exampleSaasPlan.likely_affected_area}`);
  assert(!['blocking', 'streaks', 'screen_time_tracking', 'friends'].includes(exampleSaasPlan.likely_affected_area), 'Example SaaS plan leaked a ExampleApp affected area');
  assert(exampleSaasPlan.source_ids.includes('support_policy'), 'Example SaaS plan should include configured default source');

  console.log('PASS retrieval plan normalizes unsafe source requests');
  console.log('PASS retrieval plan expands available internal sources and blocks unavailable engineering sources');
  console.log('PASS fallback retrieval plan infers Android from complaint');
  console.log('PASS deterministic retrieval plan handles obvious Android blocking failure');
  console.log('PASS deterministic retrieval plan keeps support media separate from notification diagnostics');
  console.log('PASS deterministic retrieval plan keeps setup permissions in onboarding');
  console.log('PASS deterministic retrieval plan uses non-ExampleApp profile rules');
  console.log('\n7 retrieval plan tests passed.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
