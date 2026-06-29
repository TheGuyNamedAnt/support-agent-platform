import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

import { getArtifactPath } from './artifacts.js';
import {
  buildEngineeringInvestigationQueueItem,
  saveEngineeringInvestigationQueueItem,
  type EngineeringInvestigationQueueItem,
} from './engineering-investigation.js';
import {
  runEngineeringWorker,
  saveEngineeringWorkerReport,
  type EngineeringWorkerReport,
} from './engineering-worker.js';
import {
  runEngineeringCodeRun,
  saveEngineeringCodeRunReport,
  type EngineeringCodeRunReport,
} from './engineering-code-run.js';
import {
  runEngineeringFixRun,
  saveEngineeringFixRunReport,
  type EngineeringFixRunReport,
} from './engineering-fix-run.js';
import { loadProjectProfile } from './profile.js';
import type { TriageReport } from './triage-types.js';

export type EngineeringAutoRunStatus =
  | 'not_engineering_candidate'
  | 'investigation_created'
  | 'needs_customer_clarification'
  | 'blocked'
  | 'worktree_ready'
  | 'code_investigation_ready'
  | 'patch_ready_for_review'
  | 'no_code_changes'
  | 'fix_needs_customer_clarification'
  | 'fix_cannot_reproduce'
  | 'fix_unsafe_to_change'
  | 'failed';

export interface EngineeringAutoRunOptions {
  profilePath?: string;
  sourceReportFile?: string;
  allowToolActions?: boolean;
  actor?: string;
  reason?: string;
  repoRoot?: string;
  worktreeRoot?: string;
  baseRef?: string;
  executeFixAgent?: boolean;
  fixAgentCommand?: string[];
  fixAgentTimeoutMs?: number;
  saveArtifacts?: boolean;
}

export interface EngineeringAutoRunReport {
  auto_run_id: string;
  created_at: string;
  actor: string;
  reason: string;
  run_id: string;
  trace_id: string;
  status: EngineeringAutoRunStatus;
  outcome_summary: string;
  tool_actions_requested: boolean;
  tool_actions_performed: boolean;
  final_review_required: boolean;
  source_report_file?: string;
  investigation?: {
    investigation_id: string;
    status: EngineeringInvestigationQueueItem['status'];
    file_path?: string;
  };
  worker?: {
    worker_run_id: string;
    status: EngineeringWorkerReport['status'];
    worktree_path: string;
    file_path?: string;
  };
  code_run?: {
    code_run_id: string;
    status: EngineeringCodeRunReport['status'];
    file_path?: string;
  };
  fix_run?: {
    fix_run_id: string;
    status: EngineeringFixRunReport['status'];
    file_path?: string;
  };
  next_actions: string[];
  errors: string[];
  artifacts: {
    investigation?: EngineeringInvestigationQueueItem;
    worker_report?: EngineeringWorkerReport;
    code_run_report?: EngineeringCodeRunReport;
    fix_run_report?: EngineeringFixRunReport;
  };
}

const ENGINEERING_TYPES = new Set(['bug', 'crash', 'performance']);
const FORBIDDEN_TYPES = new Set(['billing', 'account_help', 'feature_request']);

function shouldAutoEngineer(report: TriageReport): boolean {
  if (report.trust_or_safety_risk || report.privacy_or_data_risk) return false;
  if (FORBIDDEN_TYPES.has(report.issue_type)) return false;
  return report.escalation_target === 'engineering' ||
    report.status === 'ready_for_investigation' ||
    ENGINEERING_TYPES.has(report.issue_type);
}

function statusFromInvestigation(item: EngineeringInvestigationQueueItem): EngineeringAutoRunStatus {
  if (item.status === 'queued_for_investigation') return 'investigation_created';
  if (item.status === 'needs_customer_clarification') return 'needs_customer_clarification';
  return 'blocked';
}

function summarize(report: EngineeringAutoRunReport): string {
  if (report.status === 'not_engineering_candidate') {
    return 'Ticket is not an eligible engineering candidate, so it stays in support review.';
  }
  if (report.status === 'investigation_created') {
    return report.tool_actions_requested
      ? 'Engineering investigation was created, but tool actions were not available to prepare the worktree.'
      : 'Engineering investigation was created automatically; tool actions were not requested.';
  }
  if (report.status === 'needs_customer_clarification') {
    return 'Engineering needs more customer detail before code investigation can run safely.';
  }
  if (report.status === 'worktree_ready') {
    return 'Engineering worktree was prepared automatically; code investigation did not reach ready state.';
  }
  if (report.status === 'code_investigation_ready') {
    return report.tool_actions_requested
      ? 'Engineering investigation and code-investigation gate completed automatically; final Operator review is required before PR or release work.'
      : 'Engineering investigation reached code-investigation readiness; final Operator review is required before PR or release work.';
  }
  if (report.status === 'patch_ready_for_review') {
    return 'Engineer agent produced a local patch in the guarded worktree; Operator review is required before any commit, PR, merge, deploy, or customer message.';
  }
  if (report.status === 'no_code_changes') {
    return 'Engineer agent completed without code changes; review its findings before deciding whether to ask the customer for more detail or close the engineering lane.';
  }
  if (report.status === 'fix_needs_customer_clarification') {
    return 'Engineer agent needs more customer detail before it can produce a safe fix.';
  }
  if (report.status === 'fix_cannot_reproduce') {
    return 'Engineer agent could not reproduce or confirm the issue from the available code and evidence.';
  }
  if (report.status === 'fix_unsafe_to_change') {
    return 'Engineer agent stopped because the requested change crossed a safety or approval boundary.';
  }
  if (report.status === 'failed') {
    return 'Automatic engineering pipeline failed; review errors before retrying.';
  }
  return 'Automatic engineering pipeline blocked this ticket from code work.';
}

function nextActions(report: EngineeringAutoRunReport): string[] {
  if (report.status === 'not_engineering_candidate') {
    return ['Handle with the normal support resolution path.'];
  }
  if (report.status === 'needs_customer_clarification') {
    return [
      'Ask the saved follow-up questions before engineering code work.',
      'Re-run triage after the customer provides the missing details.',
    ];
  }
  if (report.status === 'investigation_created') {
    return report.tool_actions_requested
      ? [
          'Enable Agent Ops tool actions if automatic worktree/code investigation should run.',
          'Open the Engineering tab to inspect the queued investigation.',
        ]
      : [
          'Open the Engineering tab to inspect the queued investigation.',
          'Tool actions were not requested for this run.',
        ];
  }
  if (report.status === 'code_investigation_ready') {
    return [
      'Open the Engineering tab and review the code-run artifact.',
      'Run or review the engineer-fix worker only inside the prepared worktree.',
      'Do not create a PR, merge, deploy, or message the customer until Operator reviews the final output.',
    ];
  }
  if (report.status === 'patch_ready_for_review') {
    return [
      'Review the patch diff, changed files, and agent output in the ticket.',
      'Run focused verification before creating a commit or draft PR.',
      'Do not merge, deploy, or message the customer until Operator approves the final fix path.',
    ];
  }
  if (report.status === 'no_code_changes') {
    return [
      'Review the engineer agent output and confirm why no code changed.',
      'Ask follow-up questions or close as cannot reproduce if the evidence supports that outcome.',
    ];
  }
  if (report.status === 'fix_needs_customer_clarification') {
    return [
      'Ask the engineer agent follow-up questions from the fix-run artifact.',
      'Re-run the pipeline after the customer provides the missing detail.',
    ];
  }
  if (report.status === 'fix_cannot_reproduce') {
    return [
      'Review the code evidence and reproduction gap.',
      'Ask for logs, screenshots, or exact steps before attempting another fix.',
    ];
  }
  if (report.status === 'fix_unsafe_to_change') {
    return [
      'Review the safety stop reason before taking any code action.',
      'Escalate to Operator or a senior engineer if the issue remains urgent.',
    ];
  }
  if (report.status === 'worktree_ready') {
    return [
      'Open the prepared worktree and inspect the worker report.',
      'Retry code investigation after resolving worker/code-run blockers.',
    ];
  }
  return [
    'Review errors and blocked reasons in the Engineering tab.',
    'Retry only if the ticket remains an engineering candidate.',
  ];
}

function statusFromFixRun(report: EngineeringFixRunReport): EngineeringAutoRunStatus {
  if (report.status === 'patch_ready_for_review') return 'patch_ready_for_review';
  if (report.status === 'no_code_changes') return 'no_code_changes';
  if (report.status === 'needs_customer_clarification') return 'fix_needs_customer_clarification';
  if (report.status === 'cannot_reproduce') return 'fix_cannot_reproduce';
  if (report.status === 'unsafe_to_change' || report.status === 'blocked' || report.status === 'approval_required') {
    return 'fix_unsafe_to_change';
  }
  return 'failed';
}

export async function runEngineeringAutoPipeline(
  report: TriageReport,
  options: EngineeringAutoRunOptions = {}
): Promise<EngineeringAutoRunReport> {
  const autoRun: EngineeringAutoRunReport = {
    auto_run_id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    actor: options.actor || 'support-agent-auto',
    reason: options.reason || 'Automatic engineering lane for eligible support ticket',
    run_id: report.run_id,
    trace_id: report.trace_id,
    status: 'not_engineering_candidate',
    outcome_summary: '',
    tool_actions_requested: Boolean(options.allowToolActions),
    tool_actions_performed: false,
    final_review_required: true,
    source_report_file: options.sourceReportFile,
    next_actions: [],
    errors: [],
    artifacts: {},
  };

  if (!shouldAutoEngineer(report)) {
    autoRun.outcome_summary = summarize(autoRun);
    autoRun.next_actions = nextActions(autoRun);
    return autoRun;
  }

  try {
    const investigation = await buildEngineeringInvestigationQueueItem({
      report,
      sourceReportFile: options.sourceReportFile,
      correctedFields: {},
      profilePath: options.profilePath,
      repoRoot: options.repoRoot,
    });
    autoRun.artifacts.investigation = investigation;
    if (options.saveArtifacts !== false) {
      autoRun.investigation = {
        investigation_id: investigation.investigation_id,
        status: investigation.status,
        file_path: await saveEngineeringInvestigationQueueItem(investigation, options.profilePath),
      };
    } else {
      autoRun.investigation = {
        investigation_id: investigation.investigation_id,
        status: investigation.status,
      };
    }
    autoRun.status = statusFromInvestigation(investigation);

    if (investigation.status !== 'queued_for_investigation') {
      autoRun.outcome_summary = summarize(autoRun);
      autoRun.next_actions = nextActions(autoRun);
      return autoRun;
    }

    if (!options.allowToolActions) {
      autoRun.outcome_summary = summarize(autoRun);
      autoRun.next_actions = nextActions(autoRun);
      return autoRun;
    }

    const workerReport = await runEngineeringWorker(investigation, {
      approveBranch: true,
      actor: autoRun.actor,
      reason: autoRun.reason,
      repoRoot: options.repoRoot,
      worktreeRoot: options.worktreeRoot,
      baseRef: options.baseRef,
    });
    autoRun.artifacts.worker_report = workerReport;
    autoRun.tool_actions_performed = true;
    if (options.saveArtifacts !== false) {
      autoRun.worker = {
        worker_run_id: workerReport.worker_run_id,
        status: workerReport.status,
        worktree_path: workerReport.worktree.path,
        file_path: await saveEngineeringWorkerReport(workerReport, options.profilePath),
      };
    } else {
      autoRun.worker = {
        worker_run_id: workerReport.worker_run_id,
        status: workerReport.status,
        worktree_path: workerReport.worktree.path,
      };
    }

    if (workerReport.status !== 'worker_ready') {
      autoRun.status = workerReport.status === 'failed' ? 'failed' : 'blocked';
      autoRun.errors.push(...workerReport.errors);
      autoRun.outcome_summary = summarize(autoRun);
      autoRun.next_actions = nextActions(autoRun);
      return autoRun;
    }

    autoRun.status = 'worktree_ready';
    const codeRunReport = await runEngineeringCodeRun(workerReport, {
      approveCodeEdits: true,
      actor: autoRun.actor,
      reason: autoRun.reason,
    });
    autoRun.artifacts.code_run_report = codeRunReport;
    if (options.saveArtifacts !== false) {
      autoRun.code_run = {
        code_run_id: codeRunReport.code_run_id,
        status: codeRunReport.status,
        file_path: await saveEngineeringCodeRunReport(codeRunReport, options.profilePath),
      };
    } else {
      autoRun.code_run = {
        code_run_id: codeRunReport.code_run_id,
        status: codeRunReport.status,
      };
    }
    autoRun.status = codeRunReport.status === 'code_investigation_ready'
      ? 'code_investigation_ready'
      : codeRunReport.status === 'failed'
        ? 'failed'
        : 'blocked';
    autoRun.errors.push(...codeRunReport.errors);

    if (autoRun.status !== 'code_investigation_ready' || !options.executeFixAgent) {
      autoRun.outcome_summary = summarize(autoRun);
      autoRun.next_actions = nextActions(autoRun);
      return autoRun;
    }

    const fixRunReport = await runEngineeringFixRun(codeRunReport, {
      approveFixExecution: true,
      executeAgent: true,
      actor: autoRun.actor,
      reason: autoRun.reason,
      agentCommand: options.fixAgentCommand,
      timeoutMs: options.fixAgentTimeoutMs,
    });
    autoRun.artifacts.fix_run_report = fixRunReport;
    if (options.saveArtifacts !== false) {
      autoRun.fix_run = {
        fix_run_id: fixRunReport.fix_run_id,
        status: fixRunReport.status,
        file_path: await saveEngineeringFixRunReport(fixRunReport, options.profilePath),
      };
    } else {
      autoRun.fix_run = {
        fix_run_id: fixRunReport.fix_run_id,
        status: fixRunReport.status,
      };
    }
    autoRun.status = statusFromFixRun(fixRunReport);
    autoRun.errors.push(...fixRunReport.errors);
  } catch (error) {
    autoRun.status = 'failed';
    autoRun.errors.push(error instanceof Error ? error.message : String(error));
  }

  autoRun.outcome_summary = summarize(autoRun);
  autoRun.next_actions = nextActions(autoRun);
  return autoRun;
}

export async function saveEngineeringAutoRunReport(
  report: EngineeringAutoRunReport,
  profilePath?: string
): Promise<string> {
  const profile = await loadProjectProfile(profilePath);
  const outDir = getArtifactPath(profile, 'engineering_auto_runs');
  await fs.mkdir(outDir, { recursive: true });
  const stamp = report.created_at.replace(/[:.]/g, '-');
  const filePath = path.join(outDir, `${stamp}-${report.run_id}.json`);
  await fs.writeFile(filePath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
  return filePath;
}
