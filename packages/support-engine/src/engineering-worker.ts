import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { promisify } from 'util';

import { getArtifactPath } from './artifacts.js';
import {
  executeEngineeringRun,
  saveEngineeringExecutionManifest,
  type EngineeringExecutionManifest,
} from './engineering-execution.js';
import type { EngineeringInvestigationQueueItem } from './engineering-investigation.js';
import { loadProjectProfile } from './profile.js';

const execFileAsync = promisify(execFile);

export type EngineeringWorkerStatus =
  | 'blocked'
  | 'approval_required'
  | 'worker_ready'
  | 'preflight_failed'
  | 'failed';

export interface EngineeringWorkerOptions {
  approveBranch?: boolean;
  actor?: string;
  reason?: string;
  repoRoot?: string;
  worktreeRoot?: string;
  baseRef?: string;
  saveExecutionManifest?: boolean;
}

export interface EngineeringWorkerPathCheck {
  path: string;
  exists: boolean;
  kind: 'file' | 'directory' | 'missing' | 'invalid' | 'other';
  note: string;
}

export interface EngineeringWorkerReport {
  worker_run_id: string;
  investigation_id: string;
  engineering_run_id: string;
  source_triage_run_id: string;
  trace_id: string;
  created_at: string;
  actor: string;
  reason: string;
  status: EngineeringWorkerStatus;
  outcome_summary: string;
  approval: {
    branch_creation_approved: boolean;
    code_edits_approved: boolean;
    pr_creation_approved: boolean;
  };
  investigation_status: EngineeringInvestigationQueueItem['status'];
  execution_manifest: EngineeringExecutionManifest;
  execution_manifest_path?: string;
  worktree: {
    path: string;
    branch_name: string;
    base_ref: string;
    git_status_short: string;
    path_checks: EngineeringWorkerPathCheck[];
    missing_paths: string[];
  };
  gates: {
    gitnexus_impact_required: boolean;
    code_edits_allowed: boolean;
    pr_creation_allowed: boolean;
    next_required_approval: 'branch_creation' | 'code_edits' | 'pr_creation' | 'none';
  };
  next_actions: string[];
  errors: string[];
}

function workerStatusFor(manifest: EngineeringExecutionManifest, pathChecks: EngineeringWorkerPathCheck[], errors: string[]): EngineeringWorkerStatus {
  if (manifest.status === 'blocked') return 'blocked';
  if (manifest.status === 'approval_required' || manifest.status === 'dry_run') return 'approval_required';
  if (manifest.status === 'failed') return 'failed';
  if (errors.length > 0 || pathChecks.some((check) => !check.exists)) return 'preflight_failed';
  return 'worker_ready';
}

function nextRequiredApproval(status: EngineeringWorkerStatus): EngineeringWorkerReport['gates']['next_required_approval'] {
  if (status === 'approval_required') return 'branch_creation';
  if (status === 'worker_ready') return 'code_edits';
  return 'none';
}

function outcomeSummary(status: EngineeringWorkerStatus, manifest: EngineeringExecutionManifest): string {
  if (status === 'blocked') return manifest.blocked_reason || 'Engineering worker is blocked for this investigation.';
  if (status === 'approval_required') return 'Branch/worktree creation requires policy or operator approval.';
  if (status === 'preflight_failed') return 'Engineering worktree was prepared, but preflight checks found missing paths or errors.';
  if (status === 'failed') return manifest.error || 'Engineering worker failed while preparing the worktree.';
  return 'Engineering worktree is prepared for code investigation; code edits and PR creation remain controlled by separate gates.';
}

function nextActions(status: EngineeringWorkerStatus, manifest: EngineeringExecutionManifest): string[] {
  if (status === 'blocked') {
    return [
      'Review the engineering status and reason before taking action.',
      'If this is missing customer detail, ask the saved follow-up questions instead of creating a branch.',
      'If this is forbidden or not an engineering issue, keep it in the support resolution path.',
    ];
  }
  if (status === 'approval_required') {
    return [
      'Allow branch/worktree creation only if the ticket is still a valid engineering candidate.',
      'Do not approve code edits from this step.',
      'After policy/operator approval, run the worker again with branch creation approved.',
    ];
  }
  if (status === 'preflight_failed' || status === 'failed') {
    return [
      'Review errors and missing paths before any code investigation.',
      'Refresh the source map or engineering profile if mapped paths are stale.',
      'Stop the engineer-agent run if the worktree or source map cannot be trusted; Operator must review before retrying.',
    ];
  }
  return [
    `Open the worktree: ${manifest.worktree_path}`,
    'Run GitNexus impact analysis before editing any existing symbol.',
    'Inspect suspected paths and confirm the bug exists before changing code.',
    'Continue only under the configured code-edit gate; Operator reviews the final output before PR work.',
  ];
}

async function gitStatusShort(worktreePath: string): Promise<string> {
  try {
    const result = await execFileAsync('git', ['status', '--short'], { cwd: worktreePath });
    return result.stdout.trim();
  } catch (error) {
    return `git status failed: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function isSafeRelativePath(relativePath: string): boolean {
  return Boolean(relativePath) &&
    !path.isAbsolute(relativePath) &&
    !relativePath.split(/[\\/]+/).includes('..');
}

async function checkPath(worktreePath: string, relativePath: string): Promise<EngineeringWorkerPathCheck> {
  if (!isSafeRelativePath(relativePath)) {
    return {
      path: relativePath,
      exists: false,
      kind: 'invalid',
      note: 'Path is not a safe relative path inside the prepared worktree.',
    };
  }

  const target = path.resolve(worktreePath, relativePath);
  try {
    const stat = await fs.stat(target);
    return {
      path: relativePath,
      exists: true,
      kind: stat.isFile() ? 'file' : stat.isDirectory() ? 'directory' : 'other',
      note: 'Mapped path exists in the prepared worktree.',
    };
  } catch {
    return {
      path: relativePath,
      exists: false,
      kind: 'missing',
      note: 'Mapped path is missing in the prepared worktree; source map may be stale.',
    };
  }
}

async function preflightWorktree(manifest: EngineeringExecutionManifest): Promise<EngineeringWorkerReport['worktree']> {
  if (manifest.status !== 'worktree_ready') {
    return {
      path: manifest.worktree_path,
      branch_name: manifest.branch_name,
      base_ref: manifest.base_ref,
      git_status_short: '',
      path_checks: [],
      missing_paths: [],
    };
  }

  const pathChecks = await Promise.all(
    manifest.suspected_paths.slice(0, 12).map((relativePath) => checkPath(manifest.worktree_path, relativePath))
  );
  return {
    path: manifest.worktree_path,
    branch_name: manifest.branch_name,
    base_ref: manifest.base_ref,
    git_status_short: await gitStatusShort(manifest.worktree_path),
    path_checks: pathChecks,
    missing_paths: pathChecks.filter((check) => !check.exists).map((check) => check.path),
  };
}

export async function runEngineeringWorker(
  investigation: EngineeringInvestigationQueueItem,
  options: EngineeringWorkerOptions = {}
): Promise<EngineeringWorkerReport> {
  const workerRunId = crypto.randomUUID();
  const errors: string[] = [];

  if (!investigation.engineering_report?.engineering_run_id) {
    throw new Error('An investigation with engineering_report is required');
  }

  const manifest = await executeEngineeringRun(investigation.engineering_report, {
    approveBranch: options.approveBranch,
    repoRoot: options.repoRoot,
    worktreeRoot: options.worktreeRoot,
    baseRef: options.baseRef,
  });
  if (manifest.error) errors.push(manifest.error);

  let executionManifestPath: string | undefined;
  if (options.saveExecutionManifest !== false) {
    executionManifestPath = await saveEngineeringExecutionManifest(manifest);
  }

  const worktree = await preflightWorktree(manifest);
  const status = workerStatusFor(manifest, worktree.path_checks, errors);

  return {
    worker_run_id: workerRunId,
    investigation_id: investigation.investigation_id,
    engineering_run_id: investigation.engineering_report.engineering_run_id,
    source_triage_run_id: investigation.run_id,
    trace_id: investigation.trace_id,
    created_at: new Date().toISOString(),
    actor: options.actor || 'unknown',
    reason: options.reason || 'Policy/operator-approved engineering worker run',
    status,
    outcome_summary: outcomeSummary(status, manifest),
    approval: {
      branch_creation_approved: manifest.approval.branch_creation_approved,
      code_edits_approved: false,
      pr_creation_approved: false,
    },
    investigation_status: investigation.status,
    execution_manifest: manifest,
    execution_manifest_path: executionManifestPath,
    worktree,
    gates: {
      gitnexus_impact_required: true,
      code_edits_allowed: false,
      pr_creation_allowed: false,
      next_required_approval: nextRequiredApproval(status),
    },
    next_actions: nextActions(status, manifest),
    errors,
  };
}

export async function saveEngineeringWorkerReport(
  report: EngineeringWorkerReport,
  profilePath?: string
): Promise<string> {
  const profile = await loadProjectProfile(profilePath);
  const outDir = getArtifactPath(profile, 'engineering_worker_runs');
  await fs.mkdir(outDir, { recursive: true });
  const stamp = report.created_at.replace(/[:.]/g, '-');
  const filePath = path.join(outDir, `${stamp}-${report.investigation_id}.json`);
  await fs.writeFile(filePath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
  return filePath;
}
