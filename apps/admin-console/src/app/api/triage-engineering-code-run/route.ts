import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type {
  EngineeringCodeRunStartInput,
  EngineeringCodeRunStartResponse,
  EngineeringWorkerReport,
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
    const filePath = path.join(queueDir, name);
    try {
      const investigation = normalizeTriageInvestigationArtifact(
        JSON.parse(await fs.readFile(filePath, 'utf-8'))
      );
      if (investigation?.investigation_id === investigationId) return investigation;
    } catch {
      // Ignore malformed local artifacts and keep scanning.
    }
  }

  return null;
}

async function findWorkerReport(
  dir: string,
  workerRunId: string,
  requestedProfilePath?: string
): Promise<EngineeringWorkerReport | null> {
  const workerDir = await artifactPath(dir, 'engineering_worker_runs', requestedProfilePath);
  let names: string[];
  try {
    names = await fs.readdir(workerDir);
  } catch {
    return null;
  }

  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const filePath = path.join(workerDir, name);
    try {
      const workerReport = JSON.parse(await fs.readFile(filePath, 'utf-8')) as EngineeringWorkerReport;
      if (workerReport?.worker_run_id === workerRunId) return workerReport;
    } catch {
      // Ignore malformed local artifacts and keep scanning.
    }
  }

  return null;
}

async function findExistingCodeRun(
  dir: string,
  investigationId: string,
  workerRunId: string,
  runId: string,
  traceId: string,
  requestedProfilePath?: string
): Promise<{ codeRunReport: EngineeringCodeRunStartResponse['code_run_report']; filePath: string } | null> {
  const codeRunDir = await artifactPath(dir, 'engineering_code_runs', requestedProfilePath);
  let names: string[];
  try {
    names = await fs.readdir(codeRunDir);
  } catch {
    return null;
  }

  const matches: Array<{ codeRunReport: EngineeringCodeRunStartResponse['code_run_report']; filePath: string }> = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const filePath = path.join(codeRunDir, name);
    try {
      const codeRunReport = JSON.parse(await fs.readFile(filePath, 'utf-8')) as EngineeringCodeRunStartResponse['code_run_report'];
      if (
        codeRunReport?.investigation_id === investigationId &&
        codeRunReport.worker_run_id === workerRunId &&
        codeRunReport.source_triage_run_id === runId &&
        codeRunReport.trace_id === traceId &&
        codeRunReport.status !== 'failed' &&
        codeRunReport.status !== 'preflight_failed'
      ) {
        matches.push({ codeRunReport, filePath });
      }
    } catch {
      // Ignore malformed local artifacts and keep scanning.
    }
  }

  return matches.sort((a, b) =>
    new Date(b.codeRunReport.created_at).getTime() - new Date(a.codeRunReport.created_at).getTime()
  )[0] || null;
}

async function runEngineeringCodeRun(
  dir: string,
  payload: unknown,
  input: EngineeringCodeRunStartInput
): Promise<EngineeringCodeRunStartResponse> {
  const tsxPath = path.join(dir, 'node_modules', '.bin', 'tsx');
  const args = ['src/engineering-code-runner.ts'];
  if (input.profilePath) args.push('--profile', input.profilePath);
  if (input.approve_code_edits) args.push('--approve-code-edits');
  if (input.actor) args.push('--actor', input.actor);
  if (input.reason) args.push('--reason', input.reason);

  return new Promise((resolve, reject) => {
    const child = spawn(tsxPath, args, {
      cwd: dir,
      env: localTriageProcessEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Engineering code run timed out after 90 seconds'));
    }, 90_000);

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
        reject(new Error(localSubprocessError(stderr, `Engineering code run exited with code ${code}`)));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as {
          code_run_report?: EngineeringCodeRunStartResponse['code_run_report'];
          saved_path?: string;
        };
        if (!parsed.code_run_report || !parsed.saved_path) {
          reject(new Error('Engineering code run returned an incomplete report'));
          return;
        }
        resolve({ code_run_report: parsed.code_run_report, file_path: parsed.saved_path });
      } catch {
        reject(new Error('Engineering code run returned invalid JSON'));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  let input: EngineeringCodeRunStartInput;
  try {
    input = await request.json() as EngineeringCodeRunStartInput;
  } catch {
    return new NextResponse('Request body must be valid JSON', { status: 400 });
  }

  const investigationId = cleanString(input.investigation_id);
  const workerRunId = cleanString(input.worker_run_id);
  const runId = cleanString(input.run_id);
  const traceId = cleanString(input.trace_id);
  const profilePath = cleanString(input.profilePath);

  if (!investigationId || !workerRunId || !runId || !traceId) {
    return new NextResponse('investigation_id, worker_run_id, run_id, and trace_id are required', { status: 400 });
  }

  const dir = supportEngineDir();
  const ops = await readAgentOps(dir, profilePath);
  if (ops.state.kill_switch_enabled) {
    return new NextResponse('Engineering code run is disabled by the agent kill switch', { status: 423 });
  }
  if (!ops.state.tool_actions_enabled) {
    return new NextResponse('Engineering code run is disabled in Agent Ops controls', { status: 423 });
  }

  const [investigation, workerReport] = await Promise.all([
    findInvestigation(dir, investigationId, profilePath),
    findWorkerReport(dir, workerRunId, profilePath),
  ]);
  if (!investigation) {
    return new NextResponse('engineering investigation not found', { status: 404 });
  }
  if (!workerReport) {
    return new NextResponse('engineering worker report not found', { status: 404 });
  }
  if (investigation.run_id !== runId || investigation.trace_id !== traceId) {
    return new NextResponse('run_id or trace_id does not match engineering investigation', { status: 409 });
  }
  if (workerReport.investigation_id !== investigationId || workerReport.source_triage_run_id !== runId || workerReport.trace_id !== traceId) {
    return new NextResponse('worker report does not match engineering investigation', { status: 409 });
  }
  if (workerReport.status !== 'worker_ready') {
    return new NextResponse('engineering worker report is not ready for code investigation', { status: 409 });
  }

  const existingCodeRun = await findExistingCodeRun(dir, investigationId, workerRunId, runId, traceId, profilePath);
  if (existingCodeRun) {
    return NextResponse.json({
      code_run_report: existingCodeRun.codeRunReport,
      file_path: existingCodeRun.filePath,
      idempotent: true,
    });
  }

  try {
    const result = await runEngineeringCodeRun(dir, {
      worker_report: workerReport,
      profilePath,
      actor: input.actor || 'operator',
      reason: input.reason || 'Human-approved engineering code investigation run',
    }, {
      ...input,
      profilePath,
      actor: input.actor || 'operator',
      reason: input.reason || 'Human-approved engineering code investigation run',
    });
    const ragSync = await runSupportRagSyncAfterMutation({
      reason: 'engineering_code_run_saved',
      source: 'triage-engineering-code-run',
      profilePath,
      runId,
      traceId,
      artifactId: result.code_run_report.code_run_id,
    });
    return NextResponse.json({ ...result, rag_sync: ragSync });
  } catch (error) {
    console.error('Engineering code run failed:', error instanceof Error ? error.message : error);
    return new NextResponse(error instanceof Error ? error.message : 'Engineering code run failed', { status: 500 });
  }
}
