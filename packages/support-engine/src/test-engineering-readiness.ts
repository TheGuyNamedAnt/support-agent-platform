import assert from 'assert/strict';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import { assessEngineeringReadiness } from './engineering-readiness.js';
import { EMPTY_TRIAGE_REPORT, type TriageReport } from './triage-types.js';

async function createTempRepo(): Promise<string> {
  const repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'support-agent-readiness-repo-'));
  await fs.mkdir(path.join(repoRoot, 'app/lib/services'), { recursive: true });
  await fs.writeFile(
    path.join(repoRoot, 'app/lib/services/platform_blocking_service.dart'),
    'class PlatformBlockingService { void blockSelectedApp() {} }\n',
    'utf-8'
  );
  return repoRoot;
}

function report(overrides: Partial<TriageReport>): TriageReport {
  return {
    ...EMPTY_TRIAGE_REPORT,
    run_id: 'test-run',
    trace_id: 'test-trace',
    title: 'Test report',
    issue_type: 'bug',
    affected_area: 'blocking',
    severity: 'high',
    confidence: 'medium',
    expected_behavior: 'The selected app should be blocked.',
    actual_behavior: 'The selected app opened during the block window.',
    steps_to_reproduce: ['Start a block window.', 'Open the selected app.'],
    user_environment: {
      platform: 'android',
      app_version: '1.4.2',
      device: 'Pixel 6a',
      os_version: '16',
      timezone: 'America/New_York',
    },
    missing_information: [],
    replay_input: {
      complaint: 'Blocking did not start.',
      diagnostic_report: 'Platform: Android. App Version: 1.4.2.',
      conversation_history: '',
    },
    ...overrides,
  };
}

async function main(): Promise<void> {
  const repoRoot = await createTempRepo();
  const blocking = await assessEngineeringReadiness(report({}), { repoRoot });
  assert.equal(blocking.engineering_status, 'ready_to_investigate');
  assert.equal(blocking.pr_candidate, true);
  assert.equal(blocking.branch_name.startsWith('codex/support-'), true);
  assert.equal(blocking.code_findings.some((finding) => finding.path.includes('platform_blocking_service')), true);
  assert.equal(
    blocking.code_findings.some((finding) =>
      finding.path === 'app/lib/services/platform_blocking_service.dart' &&
      finding.exists
    ),
    true
  );

  const missingCodeContext = await assessEngineeringReadiness(report({}), {
    repoRoot: await fs.mkdtemp(path.join(os.tmpdir(), 'support-agent-empty-repo-')),
  });
  assert.equal(missingCodeContext.engineering_status, 'needs_human_engineer');
  assert.equal(missingCodeContext.pr_candidate, false);
  assert.match(missingCodeContext.reason, /SUPPORT_AGENT_TARGET_REPO_ROOT/);

  const lowInfo = await assessEngineeringReadiness(report({
    user_environment: {
      platform: 'unknown',
      app_version: '',
      device: '',
      os_version: '',
      timezone: '',
    },
    expected_behavior: '',
    actual_behavior: '',
    steps_to_reproduce: [],
    missing_information: ['platform', 'steps to reproduce'],
  }), { repoRoot });
  assert.equal(lowInfo.engineering_status, 'needs_customer_clarification');
  assert.equal(lowInfo.recommended_action, 'ask_customer');
  assert.equal(lowInfo.customer_follow_up_draft.length > 0, true);

  const billing = await assessEngineeringReadiness(report({
    issue_type: 'billing',
    affected_area: 'billing',
    severity: 'critical',
  }), { repoRoot });
  assert.equal(billing.engineering_status, 'forbidden_for_engineering_agent');
  assert.equal(billing.pr_candidate, false);

  const featureRequest = await assessEngineeringReadiness(report({
    issue_type: 'feature_request',
    affected_area: 'blocking',
    severity: 'low',
  }), { repoRoot });
  assert.equal(featureRequest.engineering_status, 'not_engineering_issue');
  assert.equal(featureRequest.recommended_action, 'close_not_bug');

  console.log('engineering readiness tests passed');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
