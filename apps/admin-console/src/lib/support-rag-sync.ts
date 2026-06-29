import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import {
  localSubprocessError,
  localTriageProcessEnv,
  redactLocalSecrets,
  supportEngineDir,
} from '@/lib/local-triage-server';

export type SupportRagSyncStatus = 'completed' | 'failed' | 'skipped';

export interface SupportRagSyncInput {
  reason: string;
  profilePath?: string;
  runId?: string;
  traceId?: string;
  artifactId?: string;
  source?: string;
  supportRoot?: string;
}

export interface SupportRagSyncResult {
  status: SupportRagSyncStatus;
  reason: string;
  source?: string;
  profile_path?: string;
  run_id?: string;
  trace_id?: string;
  artifact_id?: string;
  started_at: string;
  finished_at: string;
  duration_ms: number;
  exit_code?: number | null;
  error?: string;
  stdout_tail?: string;
  stderr_tail?: string;
}

interface ProcessResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

const AUDIT_RELATIVE_PATH = path.join('local-rag-support-sync', 'sync-runs.jsonl');
const DEFAULT_TIMEOUT_MS = 120_000;
const MAX_TAIL_LENGTH = 3000;

let syncQueue: Promise<void> = Promise.resolve();

export function runSupportRagSyncAfterMutation(input: SupportRagSyncInput): Promise<SupportRagSyncResult> {
  const task = syncQueue.then(
    () => runSupportRagSyncOnce(input),
    () => runSupportRagSyncOnce(input)
  );
  syncQueue = task.then(() => undefined, () => undefined);
  return task;
}

async function runSupportRagSyncOnce(input: SupportRagSyncInput): Promise<SupportRagSyncResult> {
  const startedAt = new Date();
  const startedAtIso = startedAt.toISOString();
  const root = input.supportRoot || supportEngineDir();
  const base = resultBase(input, startedAtIso);

  if (process.env.SUPPORT_AGENT_DISABLE_RAG_SYNC === 'true' || process.env.SUPPORT_AGENT_AUTO_RAG_SYNC === 'false') {
    const result = finishResult(base, startedAt, {
      status: 'skipped',
      error: 'Automatic RAG sync disabled by environment.',
    });
    await appendSyncAudit(root, result);
    return result;
  }

  try {
    const processResult = await runProcess(root);
    const status: SupportRagSyncStatus = processResult.exitCode === 0 && !processResult.timedOut
      ? 'completed'
      : 'failed';
    const stdoutTail = tail(redactLocalSecrets(processResult.stdout));
    const stderrTail = tail(redactLocalSecrets(processResult.stderr));
    const result = finishResult(base, startedAt, {
      status,
      exit_code: processResult.exitCode,
      ...(status === 'failed'
        ? {
            error: processResult.timedOut
              ? timeoutMessage()
              : localSubprocessError(processResult.stderr || processResult.stdout, 'RAG sync failed'),
            stdout_tail: stdoutTail,
            stderr_tail: stderrTail,
          }
        : {}),
    });
    await appendSyncAudit(root, result);
    return result;
  } catch (error) {
    const result = finishResult(base, startedAt, {
      status: 'failed',
      error: error instanceof Error ? redactLocalSecrets(error.message) : 'RAG sync failed',
    });
    await appendSyncAudit(root, result);
    return result;
  }
}

function resultBase(input: SupportRagSyncInput, startedAt: string): Omit<SupportRagSyncResult, 'finished_at' | 'duration_ms'> {
  return {
    status: 'completed',
    reason: input.reason,
    source: input.source,
    profile_path: input.profilePath,
    run_id: input.runId,
    trace_id: input.traceId,
    artifact_id: input.artifactId,
    started_at: startedAt,
  };
}

function finishResult(
  base: Omit<SupportRagSyncResult, 'finished_at' | 'duration_ms'>,
  startedAt: Date,
  patch: Partial<SupportRagSyncResult>
): SupportRagSyncResult {
  const finishedAt = new Date();
  return {
    ...base,
    ...patch,
    finished_at: finishedAt.toISOString(),
    duration_ms: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
  };
}

function runProcess(cwd: string): Promise<ProcessResult> {
  const timeoutMs = configuredTimeoutMs();
  const command = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['run', 'rag:sync-support'], {
      cwd,
      detached: process.platform !== 'win32',
      env: localTriageProcessEnv({
        SUPPORT_AGENT_RAG_SYNC_TRIGGER: 'admin_support_mutation',
      }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    const timeout = setTimeout(() => {
      terminateProcess(child.pid);
      if (!settled) {
        settled = true;
        resolve({ exitCode: null, stdout, stderr, timedOut: true });
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      reject(error);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      resolve({ exitCode: code, stdout, stderr, timedOut: false });
    });
  });
}

function terminateProcess(pid: number | undefined): void {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      process.kill(pid, 'SIGTERM');
      return;
    }
    process.kill(-pid, 'SIGTERM');
  } catch {
    // The process may already have exited.
  }
}

function configuredTimeoutMs(): number {
  const raw = process.env.SUPPORT_AGENT_RAG_SYNC_TIMEOUT_MS;
  if (!raw) return DEFAULT_TIMEOUT_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 10_000 ? parsed : DEFAULT_TIMEOUT_MS;
}

function timeoutMessage(): string {
  return `RAG sync timed out after ${configuredTimeoutMs()}ms`;
}

function tail(value: string): string | undefined {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > MAX_TAIL_LENGTH
    ? `[output truncated]\n${trimmed.slice(-MAX_TAIL_LENGTH)}`
    : trimmed;
}

async function appendSyncAudit(root: string, result: SupportRagSyncResult): Promise<void> {
  try {
    const auditPath = path.join(root, AUDIT_RELATIVE_PATH);
    await fs.mkdir(path.dirname(auditPath), { recursive: true });
    await fs.appendFile(auditPath, `${JSON.stringify(result)}\n`, 'utf-8');
  } catch {
    // Do not fail the ticket mutation because local sync audit writing failed.
  }
}
