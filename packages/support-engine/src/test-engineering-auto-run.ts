import assert from 'assert/strict';
import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

import { runEngineeringAutoPipeline } from './engineering-auto-run.js';
import { EMPTY_TRIAGE_REPORT, type TriageReport } from './triage-types.js';

const execFileAsync = promisify(execFile);

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd });
}

async function createTempRepo(): Promise<{ repoRoot: string; worktreeRoot: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'example-mobile-auto-run-test-'));
  const repoRoot = path.join(root, 'repo');
  const worktreeRoot = path.join(root, 'worktrees');
  const files = [
    'app/lib/services/friends_service.dart',
    'app/lib/services/friend_competition_service.dart',
    'app/lib/widgets/competitions_section_widget.dart',
    'supabase/functions/manage-competition/index.ts',
  ];

  for (const file of files) {
    await fs.mkdir(path.dirname(path.join(repoRoot, file)), { recursive: true });
    await fs.writeFile(path.join(repoRoot, file), `// ${file}\n`, 'utf-8');
  }

  await git(root, ['init', repoRoot]);
  await git(repoRoot, ['config', 'user.email', 'auto-run-test@example.com']);
  await git(repoRoot, ['config', 'user.name', 'Auto Run Test']);
  await git(repoRoot, ['add', '.']);
  await git(repoRoot, ['commit', '-m', 'initial']);
  return { repoRoot, worktreeRoot };
}

async function writeMockFixAgent(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'example-mobile-auto-fix-agent-'));
  const mockPath = path.join(root, 'mock-fix-agent.mjs');
  await fs.writeFile(mockPath, `
import { appendFileSync } from 'fs';
appendFileSync('app/lib/services/friends_service.dart', '\\n// guarded engineer fix\\n');
console.log('mock engineer fix agent completed');
`, 'utf-8');
  return mockPath;
}

function report(overrides: Partial<TriageReport> = {}): TriageReport {
  return {
    ...EMPTY_TRIAGE_REPORT,
    run_id: 'auto-run-triage-test',
    trace_id: 'auto-run-trace-test',
    title: 'Friend leaderboard stale after refresh',
    issue_type: 'bug',
    affected_area: 'friends',
    severity: 'medium',
    status: 'ready_for_investigation',
    confidence: 'medium',
    customer_summary: 'Customer reports stale leaderboard values.',
    technical_summary: 'Leaderboard refresh appears not to update friend competition values.',
    expected_behavior: 'Leaderboard should show fresh friend values after pull-to-refresh.',
    actual_behavior: 'Leaderboard still shows old values after refresh.',
    steps_to_reproduce: ['Open Friends.', 'Pull to refresh.', 'Compare leaderboard values.'],
    user_environment: {
      platform: 'ios',
      app_version: '1.4.2',
      device: 'iPhone 15',
      os_version: '18.5',
      timezone: 'America/New_York',
    },
    escalation_required: true,
    escalation_target: 'engineering',
    suggested_next_action: 'Automatically route to engineering investigation.',
    ...overrides,
  };
}

async function main(): Promise<void> {
  const billing = await runEngineeringAutoPipeline(report({
    issue_type: 'billing',
    affected_area: 'billing',
    escalation_target: 'billing',
    status: 'ready_for_investigation',
  }), { saveArtifacts: false });
  assert.equal(billing.status, 'not_engineering_candidate');
  assert.equal(billing.investigation, undefined);

  const tempRepo = await createTempRepo();
  const investigationOnly = await runEngineeringAutoPipeline(report(), {
    allowToolActions: false,
    saveArtifacts: false,
    repoRoot: tempRepo.repoRoot,
    actor: 'test',
  });
  assert.equal(investigationOnly.status, 'investigation_created');
  assert.equal(investigationOnly.investigation?.status, 'queued_for_investigation');
  assert.equal(investigationOnly.worker, undefined);
  assert.equal(investigationOnly.final_review_required, true);

  const fullAuto = await runEngineeringAutoPipeline(report(), {
    allowToolActions: true,
    saveArtifacts: false,
    repoRoot: tempRepo.repoRoot,
    worktreeRoot: tempRepo.worktreeRoot,
    actor: 'test',
  });
  assert.equal(fullAuto.status, 'code_investigation_ready');
  assert.equal(fullAuto.tool_actions_performed, true);
  assert.equal(fullAuto.investigation?.status, 'queued_for_investigation');
  assert.equal(fullAuto.worker?.status, 'worker_ready');
  assert.equal(fullAuto.code_run?.status, 'code_investigation_ready');
  assert.equal(fullAuto.artifacts.code_run_report?.approval.pr_creation_approved, false);

  const tempRepoWithFix = await createTempRepo();
  const mockFixAgent = await writeMockFixAgent();
  const fullFixAuto = await runEngineeringAutoPipeline(report(), {
    allowToolActions: true,
    executeFixAgent: true,
    fixAgentCommand: [process.execPath, mockFixAgent],
    saveArtifacts: false,
    repoRoot: tempRepoWithFix.repoRoot,
    worktreeRoot: tempRepoWithFix.worktreeRoot,
    actor: 'test',
  });
  assert.equal(fullFixAuto.status, 'patch_ready_for_review');
  assert.equal(fullFixAuto.tool_actions_performed, true);
  assert.equal(fullFixAuto.code_run?.status, 'code_investigation_ready');
  assert.equal(fullFixAuto.fix_run?.status, 'patch_ready_for_review');
  assert.equal(fullFixAuto.artifacts.fix_run_report?.approval.fix_execution_approved, true);
  assert.equal(fullFixAuto.artifacts.fix_run_report?.approval.pr_creation_approved, false);

  console.log('engineering auto-run tests passed');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
