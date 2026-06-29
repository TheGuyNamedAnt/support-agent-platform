import assert from 'assert/strict';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import { buildEngineeringInvestigationQueueItem } from './engineering-investigation.js';
import { EMPTY_TRIAGE_REPORT, type TriageReport } from './triage-types.js';

async function createTempRepo(): Promise<string> {
  const repoRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'support-agent-investigation-repo-'));
  await fs.mkdir(path.join(repoRoot, 'app/lib/services'), { recursive: true });
  await fs.writeFile(
    path.join(repoRoot, 'app/lib/services/platform_blocking_service.dart'),
    'class PlatformBlockingService { void blockSelectedApp() {} }\n',
    'utf-8'
  );
  return repoRoot;
}

function report(overrides: Partial<TriageReport> = {}): TriageReport {
  return {
    ...EMPTY_TRIAGE_REPORT,
    run_id: 'triage-investigation-test',
    trace_id: 'trace-investigation-test',
    title: 'Blocking did not start',
    issue_type: 'bug',
    affected_area: 'blocking',
    severity: 'high',
    confidence: 'medium',
    customer_summary: 'Customer says TikTok opened during a block window.',
    technical_summary: 'Android blocking did not start for selected app.',
    expected_behavior: 'Selected app should be blocked during the active block window.',
    actual_behavior: 'Selected app opened during the block window.',
    steps_to_reproduce: ['Start a block window.', 'Open TikTok while selected for blocking.'],
    suggested_next_action: 'Investigate blocking service path.',
    user_environment: {
      platform: 'android',
      app_version: '1.4.2',
      device: 'Pixel 6a',
      os_version: '16',
      timezone: 'America/New_York',
    },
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
  const ready = await buildEngineeringInvestigationQueueItem({
    report: report(),
    sourceReportFile: '/tmp/source-report.json',
    humanReview: { actor: 'operator' },
    correctedFields: { severity: 'high', notes: 'Looks like an engineering candidate.' },
    repoRoot,
  });

  assert.equal(ready.run_id, 'triage-investigation-test');
  assert.equal(ready.status, 'queued_for_investigation');
  assert.equal(ready.engineering_report.engineering_status, 'ready_to_investigate');
  assert.equal(ready.execution_preview.status, 'dry_run');
  assert.equal(ready.execution_preview.approval.branch_creation_approved, false);
  assert.equal(ready.safety_boundary.allowed_action_class, 'read_only');
  assert.equal(ready.report.customer_summary.includes('TikTok'), true);
  assert.equal(ready.engineering_report.code_findings.some((finding) => finding.exists), true);

  const forbidden = await buildEngineeringInvestigationQueueItem({
    report: report({
      issue_type: 'billing',
      affected_area: 'billing',
      severity: 'critical',
      privacy_or_data_risk: true,
    }),
  });

  assert.equal(forbidden.status, 'forbidden_for_engineering_agent');
  assert.equal(forbidden.engineering_report.pr_candidate, false);
  assert.equal(forbidden.execution_preview.status, 'blocked');

  console.log('engineering investigation queue tests passed');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
