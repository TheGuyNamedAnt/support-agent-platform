import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type {
  EngineeringCodeRunReport,
  EngineeringAutoRunReport,
  EngineeringAutoRunStartInput,
  EngineeringAutoRunStartResponse,
  EngineeringFixRunReport,
  TriageReport,
} from '@/lib/triage';
import { readAgentOps } from '@/lib/agent-ops-server';
import { activeProfilePath, artifactPath, localMutationGuard, localTriageProcessEnv, localSubprocessError, supportEngineDir } from '@/lib/local-triage-server';
import { runSupportRagSyncAfterMutation } from '@/lib/support-rag-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function cleanString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

async function readDirFiles(dirPath: string): Promise<string[]> {
  try {
    const names = await fs.readdir(dirPath);
    return names.map((name) => path.join(dirPath, name));
  } catch {
    return [];
  }
}

function runTraceKey(runId: string, traceId: string): string {
  return `${runId}:${traceId}`;
}

async function findTriageReport(
  dir: string,
  runId: string,
  traceId: string,
  requestedProfilePath?: string
): Promise<{ report: TriageReport; filePath: string } | null> {
  const reportDir = await artifactPath(dir, 'triage_reports', requestedProfilePath);
  const files = await readDirFiles(reportDir);

  for (const filePath of files.filter((candidate) => candidate.endsWith('.json'))) {
    const report = await readJsonFile<TriageReport>(filePath);
    if (report?.run_id === runId && report.trace_id === traceId) {
      return { report, filePath };
    }
  }

  return null;
}

function reusableExistingAutoRun(report: EngineeringAutoRunReport, allowToolActions: boolean, executeFixAgent: boolean): boolean {
  if (report.status === 'failed' || report.status === 'blocked') return false;
  if (report.status === 'not_engineering_candidate' || report.status === 'needs_customer_clarification') return true;
  if (
    report.status === 'patch_ready_for_review' ||
    report.status === 'no_code_changes' ||
    report.status === 'fix_needs_customer_clarification' ||
    report.status === 'fix_cannot_reproduce' ||
    report.status === 'fix_unsafe_to_change'
  ) return true;
  if (executeFixAgent) return false;
  if (report.status === 'code_investigation_ready' || report.status === 'worktree_ready') return true;
  if (report.status === 'investigation_created') {
    return !allowToolActions || report.tool_actions_performed;
  }
  return false;
}

type EngineeringAutoRunArtifact = EngineeringAutoRunReport & {
  artifacts?: {
    code_run_report?: EngineeringCodeRunReport;
    fix_run_report?: EngineeringFixRunReport;
    [key: string]: unknown;
  };
};

async function findExistingAutoRun(
  dir: string,
  runId: string,
  traceId: string,
  allowToolActions: boolean,
  executeFixAgent: boolean,
  requestedProfilePath?: string
): Promise<{ engineeringAutorun: EngineeringAutoRunReport; filePath: string } | null> {
  const autoRunDir = await artifactPath(dir, 'engineering_auto_runs', requestedProfilePath);
  const files = await readDirFiles(autoRunDir);
  const matches: Array<{ engineeringAutorun: EngineeringAutoRunReport; filePath: string }> = [];

  for (const filePath of files.filter((candidate) => candidate.endsWith('.json'))) {
    const engineeringAutorun = await readJsonFile<EngineeringAutoRunReport>(filePath);
    if (
      engineeringAutorun?.run_id === runId &&
      engineeringAutorun.trace_id === traceId &&
      reusableExistingAutoRun(engineeringAutorun, allowToolActions, executeFixAgent)
    ) {
      matches.push({ engineeringAutorun, filePath });
    }
  }

  return matches.sort((a, b) =>
    new Date(b.engineeringAutorun.created_at).getTime() - new Date(a.engineeringAutorun.created_at).getTime()
  )[0] || null;
}

async function findLatestAutoRun(
  dir: string,
  runId: string,
  traceId: string,
  requestedProfilePath?: string
): Promise<{ engineeringAutorun: EngineeringAutoRunArtifact; filePath: string } | null> {
  const autoRunDir = await artifactPath(dir, 'engineering_auto_runs', requestedProfilePath);
  const files = await readDirFiles(autoRunDir);
  const matches: Array<{ engineeringAutorun: EngineeringAutoRunArtifact; filePath: string }> = [];

  for (const filePath of files.filter((candidate) => candidate.endsWith('.json'))) {
    const engineeringAutorun = await readJsonFile<EngineeringAutoRunArtifact>(filePath);
    if (engineeringAutorun?.run_id === runId && engineeringAutorun.trace_id === traceId) {
      matches.push({ engineeringAutorun, filePath });
    }
  }

  return matches.sort((a, b) =>
    new Date(b.engineeringAutorun.created_at).getTime() - new Date(a.engineeringAutorun.created_at).getTime()
  )[0] || null;
}

async function codeRunReportFromAutoRun(autoRun: EngineeringAutoRunArtifact): Promise<EngineeringCodeRunReport | null> {
  if (autoRun.artifacts?.code_run_report) return autoRun.artifacts.code_run_report;
  if (!autoRun.code_run?.file_path) return null;
  return readJsonFile<EngineeringCodeRunReport>(autoRun.code_run.file_path);
}

function statusFromFixRun(report: EngineeringFixRunReport): EngineeringAutoRunReport['status'] {
  if (report.status === 'patch_ready_for_review') return 'patch_ready_for_review';
  if (report.status === 'no_code_changes') return 'no_code_changes';
  if (report.status === 'needs_customer_clarification') return 'fix_needs_customer_clarification';
  if (report.status === 'cannot_reproduce') return 'fix_cannot_reproduce';
  if (report.status === 'unsafe_to_change' || report.status === 'blocked' || report.status === 'approval_required') {
    return 'fix_unsafe_to_change';
  }
  return 'failed';
}

function summaryFromFixStatus(status: EngineeringAutoRunReport['status']): string {
  if (status === 'patch_ready_for_review') {
    return 'Engineer agent produced a local patch from the existing code-run artifact; Operator review is required before any commit, PR, merge, deploy, or customer message.';
  }
  if (status === 'no_code_changes') {
    return 'Engineer agent completed from the existing code-run artifact without code changes; review its findings before deciding the next ticket action.';
  }
  if (status === 'fix_needs_customer_clarification') {
    return 'Engineer agent needs more customer detail before it can produce a safe fix.';
  }
  if (status === 'fix_cannot_reproduce') {
    return 'Engineer agent could not reproduce or confirm the issue from the available code and evidence.';
  }
  if (status === 'fix_unsafe_to_change') {
    return 'Engineer agent stopped because the requested change crossed a safety or approval boundary.';
  }
  return 'Automatic engineer-fix resume failed; review errors before retrying.';
}

function nextActionsFromFixStatus(status: EngineeringAutoRunReport['status']): string[] {
  if (status === 'patch_ready_for_review') {
    return [
      'Review the patch diff, changed files, and agent output in the ticket.',
      'Run focused verification before creating a commit or draft PR.',
      'Do not merge, deploy, or message the customer until Operator approves the final fix path.',
    ];
  }
  if (status === 'no_code_changes') {
    return [
      'Review the engineer agent output and confirm why no code changed.',
      'Ask follow-up questions or close as cannot reproduce if the evidence supports that outcome.',
    ];
  }
  if (status === 'fix_needs_customer_clarification') {
    return [
      'Ask the engineer agent follow-up questions from the fix-run artifact.',
      'Re-run the pipeline after the customer provides the missing detail.',
    ];
  }
  if (status === 'fix_cannot_reproduce') {
    return [
      'Review the code evidence and reproduction gap.',
      'Ask for logs, screenshots, or exact steps before attempting another fix.',
    ];
  }
  return [
    'Review the safety stop reason before taking any code action.',
    'Retry only after the ticket and Agent Ops gates are still valid.',
  ];
}

async function saveAutoRunArtifact(
  dir: string,
  report: EngineeringAutoRunArtifact,
  requestedProfilePath?: string
): Promise<string> {
  const autoRunDir = await artifactPath(dir, 'engineering_auto_runs', requestedProfilePath);
  await fs.mkdir(autoRunDir, { recursive: true });
  const stamp = report.created_at.replace(/[:.]/g, '-');
  const filePath = path.join(autoRunDir, `${stamp}-${report.run_id}.json`);
  await fs.writeFile(filePath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
  return filePath;
}

function runEngineeringFixFromCodeRun(input: {
  codeRunReport: EngineeringCodeRunReport;
  profilePath: string;
  actor: string;
  reason: string;
  envOverrides?: Record<string, string>;
}): Promise<{ fix_run_report: EngineeringFixRunReport; file_path: string }> {
  const cwd = supportEngineDir();
  const tsxPath = path.join(cwd, 'node_modules', '.bin', 'tsx');
  const args = [
    'src/engineering-fix-runner.ts',
    '--profile',
    input.profilePath,
    '--approve-fix-execution',
    '--execute-agent',
    '--actor',
    input.actor,
    '--reason',
    input.reason,
  ];

  return new Promise((resolve, reject) => {
    const child = spawn(tsxPath, args, {
      cwd,
      env: localTriageProcessEnv(input.envOverrides),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Engineer-fix resume timed out after 10 minutes'));
    }, 10 * 60_000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        reject(new Error(localSubprocessError(stderr, `Engineer-fix resume exited with code ${code}`)));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as {
          fix_run_report?: EngineeringFixRunReport;
          saved_path?: string;
        };
        if (!parsed.fix_run_report || !parsed.saved_path) {
          reject(new Error('Engineer-fix resume returned an incomplete artifact'));
          return;
        }
        resolve({ fix_run_report: parsed.fix_run_report, file_path: parsed.saved_path });
      } catch {
        reject(new Error('Engineer-fix resume returned invalid JSON'));
      }
    });

    child.stdin.write(JSON.stringify({
      code_run_report: input.codeRunReport,
      profilePath: input.profilePath,
      actor: input.actor,
      reason: input.reason,
    }));
    child.stdin.end();
  });
}

function runEngineeringAutoRun(input: {
  report: TriageReport;
  profilePath: string;
  sourceReportFile: string;
  allowToolActions: boolean;
  executeFixAgent: boolean;
  actor: string;
  reason: string;
  envOverrides?: Record<string, string>;
}): Promise<EngineeringAutoRunStartResponse> {
  const cwd = supportEngineDir();
  const tsxPath = path.join(cwd, 'node_modules', '.bin', 'tsx');
  const args = [
    'src/engineering-auto-runner.ts',
    '--profile',
    input.profilePath,
    '--source-report',
    input.sourceReportFile,
    '--actor',
    input.actor,
    '--reason',
    input.reason,
  ];
  if (input.allowToolActions) args.push('--allow-tool-actions');
  if (input.executeFixAgent) args.push('--execute-fix-agent');

  return new Promise((resolve, reject) => {
    const child = spawn(tsxPath, args, {
      cwd,
      env: localTriageProcessEnv(input.envOverrides),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Automatic engineering run timed out after ${input.executeFixAgent ? 10 : 2} minutes`));
    }, input.executeFixAgent ? 10 * 60_000 : 120_000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0) {
        reject(new Error(localSubprocessError(stderr, `Automatic engineering run exited with code ${code}`)));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as {
          engineering_autorun?: EngineeringAutoRunReport;
          saved_path?: string;
        };
        if (!parsed.engineering_autorun || !parsed.saved_path) {
          reject(new Error('Automatic engineering run returned an incomplete artifact'));
          return;
        }
        resolve({ engineering_autorun: parsed.engineering_autorun, file_path: parsed.saved_path });
      } catch {
        reject(new Error('Automatic engineering run returned invalid JSON'));
      }
    });

    child.stdin.write(JSON.stringify({
      report: input.report,
      profilePath: input.profilePath,
      sourceReportFile: input.sourceReportFile,
    }));
    child.stdin.end();
  });
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  let input: EngineeringAutoRunStartInput;
  try {
    input = await request.json() as EngineeringAutoRunStartInput;
  } catch {
    return new NextResponse('Request body must be valid JSON', { status: 400 });
  }

  const runId = cleanString(input.run_id);
  const traceId = cleanString(input.trace_id);
  const profilePath = cleanString(input.profilePath);
  if (!runId || !traceId) {
    return new NextResponse('run_id and trace_id are required', { status: 400 });
  }

  const dir = supportEngineDir();
  const ops = await readAgentOps(dir, profilePath);
  if (ops.state.kill_switch_enabled) {
    return new NextResponse('Engineering auto-run is disabled by the agent kill switch', { status: 423 });
  }
  if (!ops.state.engineering_autorun_enabled) {
    return new NextResponse('Engineering auto-run is disabled in Agent Ops controls', { status: 423 });
  }

  const triageReport = await findTriageReport(dir, runId, traceId, profilePath);
  if (!triageReport) {
    return new NextResponse('triage report not found', { status: 404 });
  }
  if (runTraceKey(triageReport.report.run_id, triageReport.report.trace_id) !== runTraceKey(runId, traceId)) {
    return new NextResponse('run_id or trace_id does not match triage report', { status: 409 });
  }

  const allowToolActions = Boolean(input.allow_tool_actions !== false && ops.state.tool_actions_enabled);
  const executeFixAgent = Boolean(input.execute_fix_agent && allowToolActions);
  const envOverrides = {
    ENGINEERING_LLM_PROVIDER: ops.state.engineering_model_provider,
    ENGINEERING_LLM_MODEL: ops.state.engineering_model,
    OLLAMA_API_KEY: process.env.OLLAMA_API_KEY ||
      process.env.ENGINEERING_LLM_API_KEY ||
      process.env.TRIAGE_LLM_API_KEY ||
      process.env.LLM_API_KEY ||
      '',
  };
  const existing = await findExistingAutoRun(dir, runId, traceId, allowToolActions, executeFixAgent, profilePath);
  if (existing) {
    return NextResponse.json({
      engineering_autorun: existing.engineeringAutorun,
      file_path: existing.filePath,
      idempotent: true,
    });
  }

  try {
    if (executeFixAgent) {
      const latest = await findLatestAutoRun(dir, runId, traceId, profilePath);
      const existingCodeRun = latest?.engineeringAutorun.status === 'code_investigation_ready'
        ? await codeRunReportFromAutoRun(latest.engineeringAutorun)
        : null;
      if (latest && existingCodeRun?.status === 'code_investigation_ready') {
        const fixResult = await runEngineeringFixFromCodeRun({
          codeRunReport: existingCodeRun,
          profilePath: activeProfilePath(dir, profilePath),
          actor: input.actor || 'operator',
          reason: input.reason || 'Operator-requested engineer-fix resume from existing code-run artifact',
          envOverrides,
        });
        const resumedStatus = statusFromFixRun(fixResult.fix_run_report);
        const resumedAutoRun: EngineeringAutoRunArtifact = {
          ...latest.engineeringAutorun,
          auto_run_id: crypto.randomUUID(),
          created_at: new Date().toISOString(),
          actor: input.actor || 'operator',
          reason: input.reason || 'Operator-requested engineer-fix resume from existing code-run artifact',
          status: resumedStatus,
          outcome_summary: summaryFromFixStatus(resumedStatus),
          tool_actions_requested: true,
          tool_actions_performed: true,
          final_review_required: true,
          fix_run: {
            fix_run_id: fixResult.fix_run_report.fix_run_id,
            status: fixResult.fix_run_report.status,
            file_path: fixResult.file_path,
          },
          next_actions: nextActionsFromFixStatus(resumedStatus),
          errors: fixResult.fix_run_report.errors,
          artifacts: {
            ...latest.engineeringAutorun.artifacts,
            code_run_report: existingCodeRun,
            fix_run_report: fixResult.fix_run_report,
          },
        };
        const savedPath = await saveAutoRunArtifact(dir, resumedAutoRun, profilePath);
        const ragSync = await runSupportRagSyncAfterMutation({
          reason: 'engineering_auto_run_saved',
          source: 'triage-engineering-auto-run',
          profilePath,
          runId,
          traceId,
          artifactId: resumedAutoRun.auto_run_id,
        });
        return NextResponse.json({
          engineering_autorun: resumedAutoRun,
          file_path: savedPath,
          idempotent: false,
          rag_sync: ragSync,
        });
      }
    }

    const result = await runEngineeringAutoRun({
      report: triageReport.report,
      profilePath: activeProfilePath(dir, profilePath),
      sourceReportFile: triageReport.filePath,
      allowToolActions,
      executeFixAgent,
      actor: input.actor || 'operator',
      reason: input.reason || (allowToolActions
        ? 'Operator-requested same-ticket engineering pipeline with tool actions enabled'
        : 'Operator-requested same-ticket engineering pipeline without tool actions'),
      envOverrides,
    });
    const ragSync = await runSupportRagSyncAfterMutation({
      reason: 'engineering_auto_run_saved',
      source: 'triage-engineering-auto-run',
      profilePath,
      runId,
      traceId,
      artifactId: result.engineering_autorun.auto_run_id,
    });
    return NextResponse.json({ ...result, rag_sync: ragSync });
  } catch (error) {
    console.error('Engineering auto-run failed:', error instanceof Error ? error.message : error);
    return new NextResponse(error instanceof Error ? error.message : 'Engineering auto-run failed', { status: 500 });
  }
}
