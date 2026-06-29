import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type {
  EngineeringCodeRunReport,
  EngineeringFixRunReport,
  EngineeringFixRunStartInput,
  EngineeringFixRunStartResponse,
  TriageInvestigationHandoff,
} from '@/lib/triage';
import { normalizeTriageInvestigationArtifact } from '@/lib/triage';
import { readAgentOps } from '@/lib/agent-ops-server';
import { artifactPath, localMutationGuard, localTriageProcessEnv, localSubprocessError, supportEngineDir } from '@/lib/local-triage-server';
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

async function findInvestigation(
  dir: string,
  investigationId: string,
  requestedProfilePath?: string
): Promise<TriageInvestigationHandoff | null> {
  const queueDir = await artifactPath(dir, 'investigation_queue', requestedProfilePath);
  let names: string[];
  try {
    names = await fs.readdir(queueDir);
  } catch {
    return null;
  }

  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const investigation = normalizeTriageInvestigationArtifact(
      await readJsonFile<unknown>(path.join(queueDir, name))
    );
    if (investigation?.investigation_id === investigationId) return investigation;
  }

  return null;
}

async function findCodeRunReport(
  dir: string,
  codeRunId: string,
  requestedProfilePath?: string
): Promise<EngineeringCodeRunReport | null> {
  const codeRunDir = await artifactPath(dir, 'engineering_code_runs', requestedProfilePath);
  let names: string[];
  try {
    names = await fs.readdir(codeRunDir);
  } catch {
    return null;
  }

  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const codeRunReport = await readJsonFile<EngineeringCodeRunReport>(path.join(codeRunDir, name));
    if (codeRunReport?.code_run_id === codeRunId) return codeRunReport;
  }

  return null;
}

function reusableExistingFixRun(
  report: EngineeringFixRunReport,
  input: EngineeringFixRunStartInput
): boolean {
  if (report.status === 'failed' || report.status === 'blocked') return false;
  if (input.execute_agent) {
    return report.status === 'patch_ready_for_review' || report.status === 'no_code_changes';
  }
  return report.status === 'agent_prompt_ready' || report.status === 'patch_ready_for_review' || report.status === 'no_code_changes';
}

async function findExistingFixRun(
  dir: string,
  input: EngineeringFixRunStartInput,
  requestedProfilePath?: string
): Promise<{ fixRunReport: EngineeringFixRunReport; filePath: string } | null> {
  const fixRunDir = await artifactPath(dir, 'engineering_fix_runs', requestedProfilePath);
  let names: string[];
  try {
    names = await fs.readdir(fixRunDir);
  } catch {
    return null;
  }

  const matches: Array<{ fixRunReport: EngineeringFixRunReport; filePath: string }> = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const filePath = path.join(fixRunDir, name);
    const fixRunReport = await readJsonFile<EngineeringFixRunReport>(filePath);
    if (
      fixRunReport?.code_run_id === input.code_run_id &&
      fixRunReport.worker_run_id === input.worker_run_id &&
      fixRunReport.investigation_id === input.investigation_id &&
      fixRunReport.source_triage_run_id === input.run_id &&
      fixRunReport.trace_id === input.trace_id &&
      reusableExistingFixRun(fixRunReport, input)
    ) {
      matches.push({ fixRunReport, filePath });
    }
  }

  return matches.sort((a, b) =>
    new Date(b.fixRunReport.created_at).getTime() - new Date(a.fixRunReport.created_at).getTime()
  )[0] || null;
}

async function runEngineeringFixRun(
  dir: string,
  payload: unknown,
  input: EngineeringFixRunStartInput,
  envOverrides: Record<string, string> = {}
): Promise<EngineeringFixRunStartResponse> {
  const tsxPath = path.join(dir, 'node_modules', '.bin', 'tsx');
  const args = ['src/engineering-fix-runner.ts'];
  if (input.profilePath) args.push('--profile', input.profilePath);
  if (input.approve_fix_execution) args.push('--approve-fix-execution');
  if (input.execute_agent) args.push('--execute-agent');
  if (input.actor) args.push('--actor', input.actor);
  if (input.reason) args.push('--reason', input.reason);

  return new Promise((resolve, reject) => {
    const child = spawn(tsxPath, args, {
      cwd: dir,
      env: localTriageProcessEnv(envOverrides),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Engineering fix run timed out after 10 minutes'));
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
        reject(new Error(localSubprocessError(stderr, `Engineering fix run exited with code ${code}`)));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as {
          fix_run_report?: EngineeringFixRunReport;
          saved_path?: string;
        };
        if (!parsed.fix_run_report || !parsed.saved_path) {
          reject(new Error('Engineering fix run returned an incomplete report'));
          return;
        }
        resolve({ fix_run_report: parsed.fix_run_report, file_path: parsed.saved_path });
      } catch {
        reject(new Error('Engineering fix run returned invalid JSON'));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  let input: EngineeringFixRunStartInput;
  try {
    input = await request.json() as EngineeringFixRunStartInput;
  } catch {
    return new NextResponse('Request body must be valid JSON', { status: 400 });
  }

  const investigationId = cleanString(input.investigation_id);
  const workerRunId = cleanString(input.worker_run_id);
  const codeRunId = cleanString(input.code_run_id);
  const runId = cleanString(input.run_id);
  const traceId = cleanString(input.trace_id);
  const profilePath = cleanString(input.profilePath);

  if (!investigationId || !workerRunId || !codeRunId || !runId || !traceId) {
    return new NextResponse('investigation_id, worker_run_id, code_run_id, run_id, and trace_id are required', { status: 400 });
  }

  const dir = supportEngineDir();
  const ops = await readAgentOps(dir, profilePath);
  if (ops.state.kill_switch_enabled) {
    return new NextResponse('Engineering fix run is disabled by the agent kill switch', { status: 423 });
  }
  if (!ops.state.tool_actions_enabled) {
    return new NextResponse('Engineering fix run is disabled in Agent Ops controls', { status: 423 });
  }

  const [investigation, codeRunReport] = await Promise.all([
    findInvestigation(dir, investigationId, profilePath),
    findCodeRunReport(dir, codeRunId, profilePath),
  ]);
  if (!investigation) {
    return new NextResponse('engineering investigation not found', { status: 404 });
  }
  if (!codeRunReport) {
    return new NextResponse('engineering code-run report not found', { status: 404 });
  }
  if (investigation.run_id !== runId || investigation.trace_id !== traceId) {
    return new NextResponse('run_id or trace_id does not match engineering investigation', { status: 409 });
  }
  if (
    codeRunReport.investigation_id !== investigationId ||
    codeRunReport.worker_run_id !== workerRunId ||
    codeRunReport.source_triage_run_id !== runId ||
    codeRunReport.trace_id !== traceId
  ) {
    return new NextResponse('code-run report does not match engineering investigation', { status: 409 });
  }
  if (codeRunReport.status !== 'code_investigation_ready') {
    return new NextResponse('engineering code-run report is not ready for fix execution', { status: 409 });
  }

  const effectiveInput = {
    ...input,
    profilePath,
    investigation_id: investigationId,
    worker_run_id: workerRunId,
    code_run_id: codeRunId,
    run_id: runId,
    trace_id: traceId,
    approve_fix_execution: Boolean(input.approve_fix_execution),
    execute_agent: Boolean(input.execute_agent),
    actor: input.actor || 'operator',
    reason: input.reason || 'Operator-approved engineer-fix execution inside prepared worktree',
  };

  const existingFixRun = await findExistingFixRun(dir, effectiveInput, profilePath);
  if (existingFixRun) {
    return NextResponse.json({
      fix_run_report: existingFixRun.fixRunReport,
      file_path: existingFixRun.filePath,
      idempotent: true,
    });
  }

  try {
    const result = await runEngineeringFixRun(dir, {
      code_run_report: codeRunReport,
      profilePath,
      actor: effectiveInput.actor,
      reason: effectiveInput.reason,
    }, effectiveInput, {
      ENGINEERING_LLM_PROVIDER: ops.state.engineering_model_provider,
      ENGINEERING_LLM_MODEL: ops.state.engineering_model,
      OLLAMA_API_KEY: process.env.OLLAMA_API_KEY ||
        process.env.ENGINEERING_LLM_API_KEY ||
        process.env.TRIAGE_LLM_API_KEY ||
        process.env.LLM_API_KEY ||
        '',
    });
    const ragSync = await runSupportRagSyncAfterMutation({
      reason: 'engineering_fix_run_saved',
      source: 'triage-engineering-fix-run',
      profilePath,
      runId,
      traceId,
      artifactId: result.fix_run_report.fix_run_id,
    });
    return NextResponse.json({ ...result, rag_sync: ragSync });
  } catch (error) {
    console.error('Engineering fix run failed:', error instanceof Error ? error.message : error);
    return new NextResponse(error instanceof Error ? error.message : 'Engineering fix run failed', { status: 500 });
  }
}
