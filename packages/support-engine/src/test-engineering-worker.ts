import assert from 'assert/strict';
import { execFile } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { promisify } from 'util';

import { runEngineeringWorker } from './engineering-worker.js';
import type { EngineeringInvestigationQueueItem } from './engineering-investigation.js';
import { EMPTY_TRIAGE_REPORT, type TriageReport } from './triage-types.js';

const execFileAsync = promisify(execFile);

function investigation(overrides: Partial<EngineeringInvestigationQueueItem> = {}): EngineeringInvestigationQueueItem {
  const report: TriageReport = {
    ...EMPTY_TRIAGE_REPORT,
    run_id: 'triage-worker-test',
    trace_id: 'trace-worker-test',
    title: 'Blocking did not start',
    issue_type: 'bug',
    affected_area: 'blocking',
    severity: 'high',
    confidence: 'medium',
    customer_summary: 'Customer says blocking did not start.',
    technical_summary: 'Blocking failed during an active block window.',
    expected_behavior: 'Selected app should be blocked.',
    actual_behavior: 'Selected app opened.',
    steps_to_reproduce: ['Start block window.', 'Open selected app.'],
    user_environment: {
      platform: 'android',
      app_version: '1.4.2',
      device: 'Pixel',
      os_version: '16',
      timezone: 'America/New_York',
    },
  };

  return {
    investigation_id: 'investigation-worker-test',
    created_at: new Date().toISOString(),
    run_id: report.run_id,
    trace_id: report.trace_id,
    status: 'queued_for_investigation',
    report,
    corrected_fields: {},
    investigation_summary: {
      title: report.title,
      affected_area: report.affected_area,
      severity: report.severity,
      escalation_target: report.escalation_target,
      customer_summary: report.customer_summary,
      technical_summary: report.technical_summary,
      suggested_next_action: report.suggested_next_action,
    },
    safety_boundary: {
      allowed_action_class: 'read_only',
      forbidden_without_human_approval: ['app code edits', 'PR creation', 'deployment'],
    },
    engineering_report: {
      engineering_run_id: 'engineering-worker-test',
      source_triage_run_id: report.run_id,
      trace_id: report.trace_id,
      created_at: new Date().toISOString(),
      repo_target: 'example-app-repo',
      engineering_status: 'ready_to_investigate',
      recommended_action: 'draft_branch_after_approval',
      engineering_ready: true,
      pr_candidate: true,
      safe_to_create_branch: true,
      safe_to_edit_code: false,
      human_approval_required: true,
      issue_type: report.issue_type,
      affected_area: report.affected_area,
      severity: report.severity,
      platform: 'android',
      confidence: report.confidence,
      reproduction_quality: 'high',
      risk_level: report.severity,
      branch_name: 'codex/support-worker-test',
      draft_pr_title: 'Fix blocking worker test',
      reason: 'Ready worker test.',
      missing_debug_info: [],
      follow_up_questions: [],
      suspected_components: [{
        label: 'Blocking',
        reason: 'Test mapped component',
        paths: ['app/lib/services/platform_blocking_service.dart'],
      }],
      code_findings: [{
        path: 'app/lib/services/platform_blocking_service.dart',
        exists: true,
        line_count: 1,
        matched_terms: ['blocking'],
        note: 'test',
      }],
      root_cause_hypothesis: 'test',
      investigation_plan: ['inspect mapped file'],
      test_plan: ['run focused test'],
      escalation_required: false,
      escalation_reason: '',
      customer_follow_up_draft: '',
    },
    execution_preview: undefined as unknown as EngineeringInvestigationQueueItem['execution_preview'],
    ...overrides,
  };
}

async function git(cwd: string, args: string[]): Promise<void> {
  await execFileAsync('git', args, { cwd });
}

async function createTempRepo(): Promise<{ repoRoot: string; worktreeRoot: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'example-mobile-worker-test-'));
  const repoRoot = path.join(root, 'repo');
  const worktreeRoot = path.join(root, 'worktrees');
  await fs.mkdir(path.join(repoRoot, 'app/lib/services'), { recursive: true });
  await fs.writeFile(path.join(repoRoot, 'app/lib/services/platform_blocking_service.dart'), 'class PlatformBlockingService {}\n', 'utf-8');
  await git(root, ['init', repoRoot]);
  await git(repoRoot, ['config', 'user.email', 'worker-test@example.com']);
  await git(repoRoot, ['config', 'user.name', 'Worker Test']);
  await git(repoRoot, ['add', '.']);
  await git(repoRoot, ['commit', '-m', 'initial']);
  return { repoRoot, worktreeRoot };
}

async function main(): Promise<void> {
  const approvalRequired = await runEngineeringWorker(investigation(), {
    actor: 'test',
    saveExecutionManifest: false,
  });
  assert.equal(approvalRequired.status, 'approval_required');
  assert.equal(approvalRequired.gates.next_required_approval, 'branch_creation');
  assert.equal(approvalRequired.approval.code_edits_approved, false);
  assert.equal(approvalRequired.approval.pr_creation_approved, false);

  const blocked = await runEngineeringWorker(investigation({
    status: 'not_engineering_issue',
    engineering_report: {
      ...investigation().engineering_report,
      engineering_status: 'not_engineering_issue',
      recommended_action: 'close_not_bug',
      pr_candidate: false,
      safe_to_create_branch: false,
    },
  }), {
    approveBranch: true,
    actor: 'test',
    saveExecutionManifest: false,
  });
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.approval.branch_creation_approved, false);

  const tempRepo = await createTempRepo();
  const ready = await runEngineeringWorker(investigation(), {
    approveBranch: true,
    actor: 'test',
    repoRoot: tempRepo.repoRoot,
    worktreeRoot: tempRepo.worktreeRoot,
    saveExecutionManifest: false,
  });
  assert.equal(ready.status, 'worker_ready');
  assert.equal(ready.approval.branch_creation_approved, true);
  assert.equal(ready.approval.code_edits_approved, false);
  assert.equal(ready.gates.gitnexus_impact_required, true);
  assert.equal(ready.gates.next_required_approval, 'code_edits');
  assert.equal(ready.worktree.path_checks[0].exists, true);
  assert.equal(ready.worktree.missing_paths.length, 0);

  const unsafePathInvestigation = investigation({
    engineering_report: {
      ...investigation().engineering_report,
      suspected_components: [{
        label: 'Blocking',
        reason: 'Test mapped component',
        paths: ['../outside.txt', '/tmp/outside.txt', 'app/lib/services/platform_blocking_service.dart'],
      }],
      code_findings: [{
        path: '../outside.txt',
        exists: true,
        line_count: 1,
        matched_terms: ['blocking'],
        note: 'unsafe test path',
      }, {
        path: 'app/lib/services/platform_blocking_service.dart',
        exists: true,
        line_count: 1,
        matched_terms: ['blocking'],
        note: 'test',
      }],
    },
  });
  const unsafeFiltered = await runEngineeringWorker(unsafePathInvestigation, {
    approveBranch: true,
    actor: 'test',
    repoRoot: tempRepo.repoRoot,
    worktreeRoot: tempRepo.worktreeRoot,
    saveExecutionManifest: false,
  });
  assert.equal(unsafeFiltered.status, 'worker_ready');
  assert.deepEqual(unsafeFiltered.execution_manifest.suspected_paths, ['app/lib/services/platform_blocking_service.dart']);
  assert.deepEqual(unsafeFiltered.execution_manifest.impact_targets.map((target) => target.path), ['app/lib/services/platform_blocking_service.dart']);
  assert.doesNotMatch(unsafeFiltered.execution_manifest.fixer_prompt, /\.\.\/outside|\/tmp\/outside/);

  console.log('engineering worker tests passed');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
