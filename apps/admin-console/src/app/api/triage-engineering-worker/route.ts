import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type {
  EngineeringWorkerStartInput,
  EngineeringWorkerStartResponse,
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

async function findExistingWorkerReport(
  dir: string,
  investigationId: string,
  runId: string,
  traceId: string,
  requestedProfilePath?: string
): Promise<{ workerReport: EngineeringWorkerStartResponse['worker_report']; filePath: string } | null> {
  const workerDir = await artifactPath(dir, 'engineering_worker_runs', requestedProfilePath);
  let names: string[];
  try {
    names = await fs.readdir(workerDir);
  } catch {
    return null;
  }

  const matches: Array<{ workerReport: EngineeringWorkerStartResponse['worker_report']; filePath: string }> = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const filePath = path.join(workerDir, name);
    try {
      const workerReport = JSON.parse(await fs.readFile(filePath, 'utf-8')) as EngineeringWorkerStartResponse['worker_report'];
      if (
        workerReport?.investigation_id === investigationId &&
        workerReport.source_triage_run_id === runId &&
        workerReport.trace_id === traceId &&
        workerReport.status !== 'failed' &&
        workerReport.status !== 'preflight_failed'
      ) {
        matches.push({ workerReport, filePath });
      }
    } catch {
      // Ignore malformed local artifacts and keep scanning.
    }
  }

  return matches.sort((a, b) =>
    new Date(b.workerReport.created_at).getTime() - new Date(a.workerReport.created_at).getTime()
  )[0] || null;
}

async function runEngineeringWorker(
  dir: string,
  payload: unknown,
  input: EngineeringWorkerStartInput
): Promise<EngineeringWorkerStartResponse> {
  const tsxPath = path.join(dir, 'node_modules', '.bin', 'tsx');
  const args = ['src/engineering-worker-run.ts'];
  if (input.profilePath) args.push('--profile', input.profilePath);
  if (input.approve_branch) args.push('--approve-branch');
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
      reject(new Error('Engineering worker timed out after 90 seconds'));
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
        reject(new Error(localSubprocessError(stderr, `Engineering worker exited with code ${code}`)));
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as { worker_report?: EngineeringWorkerStartResponse['worker_report']; saved_path?: string };
        if (!parsed.worker_report || !parsed.saved_path) {
          reject(new Error('Engineering worker returned an incomplete report'));
          return;
        }
        resolve({ worker_report: parsed.worker_report, file_path: parsed.saved_path });
      } catch {
        reject(new Error('Engineering worker returned invalid JSON'));
      }
    });

    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  let input: EngineeringWorkerStartInput;
  try {
    input = await request.json() as EngineeringWorkerStartInput;
  } catch {
    return new NextResponse('Request body must be valid JSON', { status: 400 });
  }

  const investigationId = cleanString(input.investigation_id);
  const runId = cleanString(input.run_id);
  const traceId = cleanString(input.trace_id);
  const profilePath = cleanString(input.profilePath);

  if (!investigationId || !runId || !traceId) {
    return new NextResponse('investigation_id, run_id, and trace_id are required', { status: 400 });
  }

  const dir = supportEngineDir();
  const ops = await readAgentOps(dir, profilePath);
  if (ops.state.kill_switch_enabled) {
    return new NextResponse('Engineering worker is disabled by the agent kill switch', { status: 423 });
  }
  if (!ops.state.tool_actions_enabled) {
    return new NextResponse('Engineering worker is disabled in Agent Ops controls', { status: 423 });
  }

  const investigation = await findInvestigation(dir, investigationId, profilePath);
  if (!investigation) {
    return new NextResponse('engineering investigation not found', { status: 404 });
  }
  if (investigation.run_id !== runId || investigation.trace_id !== traceId) {
    return new NextResponse('run_id or trace_id does not match engineering investigation', { status: 409 });
  }
  if (!investigation.engineering_report) {
    return new NextResponse('engineering investigation is missing engineering_report', { status: 409 });
  }

  const existingWorker = await findExistingWorkerReport(dir, investigationId, runId, traceId, profilePath);
  if (existingWorker) {
    return NextResponse.json({
      worker_report: existingWorker.workerReport,
      file_path: existingWorker.filePath,
      idempotent: true,
    });
  }

  try {
    const result = await runEngineeringWorker(dir, {
      investigation,
      profilePath,
      actor: input.actor || 'operator',
      reason: input.reason || 'Human-approved engineering worker run',
    }, {
      ...input,
      profilePath,
      actor: input.actor || 'operator',
      reason: input.reason || 'Human-approved engineering worker run',
    });
    const ragSync = await runSupportRagSyncAfterMutation({
      reason: 'engineering_worker_run_saved',
      source: 'triage-engineering-worker',
      profilePath,
      runId,
      traceId,
      artifactId: result.worker_report.worker_run_id,
    });
    return NextResponse.json({ ...result, rag_sync: ragSync });
  } catch (error) {
    console.error('Engineering worker failed:', error instanceof Error ? error.message : error);
    return new NextResponse(error instanceof Error ? error.message : 'Engineering worker failed', { status: 500 });
  }
}
