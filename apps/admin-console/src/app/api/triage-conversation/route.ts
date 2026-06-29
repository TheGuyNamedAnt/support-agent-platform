import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type { EngineeringAutoRunReport, TriageReport } from '@/lib/triage';
import { readAgentOps } from '@/lib/agent-ops-server';
import {
  activeProfilePath,
  artifactPath,
  localMutationGuard,
  localTriageDisabledResponse,
  localTriageProcessEnv,
  localSubprocessError,
  supportEngineDir,
} from '@/lib/local-triage-server';
import { runSupportRagSyncAfterMutation } from '@/lib/support-rag-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface TriageConversationInput {
  complaint?: string;
  diagnosticReport?: string;
  conversationHistory?: string;
  conversationId?: string;
  feedbackId?: string;
  userHash?: string;
  profilePath?: string;
}

interface TriageConversationResult {
  report: TriageReport;
  saved_path: string;
  observability_path: string;
  latency_ms: number;
  idempotent?: boolean;
  engineering_autorun?: EngineeringAutoRunReport;
  engineering_autorun_path?: string;
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(/* turbopackIgnore: true */ filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

async function findExistingTriageForConversation(
  conversationId: string | undefined,
  profilePath?: string
): Promise<TriageConversationResult | null> {
  if (!conversationId?.trim()) return null;

  const dir = supportEngineDir();
  const reportDir = await artifactPath(dir, 'triage_reports', profilePath);
  let names: string[];
  try {
    names = await fs.readdir(/* turbopackIgnore: true */ reportDir);
  } catch {
    return null;
  }

  const marker = `Conversation id: ${conversationId.trim()}`;
  const reports = await Promise.all(names
    .filter((name) => name.endsWith('.json'))
    .map(async (name) => {
      const filePath = path.join(reportDir, name);
      const report = await readJsonFile<TriageReport>(filePath);
      if (!report?.run_id || !report.replay_input?.conversation_history?.includes(marker)) return null;
      const stat = await fs.stat(/* turbopackIgnore: true */ filePath);
      return { report, filePath, createdAt: stat.mtime.getTime() };
    }));

  const existing = reports
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => b.createdAt - a.createdAt)[0];

  if (!existing) return null;
  return {
    report: existing.report,
    saved_path: existing.filePath,
    observability_path: '',
    latency_ms: 0,
    idempotent: true,
  };
}

function runTriageJson(payload: TriageConversationInput): Promise<TriageConversationResult> {
  const cwd = supportEngineDir();
  const profilePath = activeProfilePath(cwd, payload.profilePath);
  const tsxPath = path.join(cwd, 'node_modules', '.bin', 'tsx');

  return new Promise((resolve, reject) => {
    const child = spawn(tsxPath, ['src/triage-from-json.ts'], {
      cwd,
      env: localTriageProcessEnv({
        TRIAGE_PROFILE_PATH: profilePath,
      }),
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('AI triage timed out after 120 seconds'));
    }, 120_000);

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
        reject(new Error(localSubprocessError(stderr, `AI triage exited with code ${code}`)));
        return;
      }

      try {
        resolve(JSON.parse(stdout) as TriageConversationResult);
      } catch {
        reject(new Error('AI triage returned invalid JSON'));
      }
    });

    child.stdin.end(JSON.stringify({
      complaint: payload.complaint,
      diagnosticReport: payload.diagnosticReport,
      conversationHistory: payload.conversationHistory,
      inputSource: 'support_chat',
      profilePath,
    }));
  });
}

function failedEngineeringAutorun(report: TriageReport, error: unknown): EngineeringAutoRunReport {
  return {
    auto_run_id: `failed-${report.run_id}-${report.trace_id}`,
    created_at: new Date().toISOString(),
    actor: 'support-agent-auto',
    reason: 'Automatic engineering lane for eligible support ticket',
    run_id: report.run_id,
    trace_id: report.trace_id,
    status: 'failed',
    outcome_summary: 'Automatic engineering pipeline failed after triage; review the error before retrying.',
    tool_actions_requested: false,
    tool_actions_performed: false,
    final_review_required: true,
    next_actions: ['Open the AI Review ticket and retry engineering from the Engineering tab if it is still eligible.'],
    errors: [error instanceof Error ? error.message : String(error)],
  };
}

async function saveFailedEngineeringAutorun(
  report: EngineeringAutoRunReport,
  profilePath?: string
): Promise<string> {
  const dir = supportEngineDir();
  const autoRunDir = await artifactPath(dir, 'engineering_auto_runs', profilePath);
  await fs.mkdir(autoRunDir, { recursive: true });
  const filePath = path.join(autoRunDir, `${report.auto_run_id}.json`);
  await fs.writeFile(filePath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
  return filePath;
}

function runEngineeringAutoRun(input: {
  report: TriageReport;
  profilePath: string;
  sourceReportFile: string;
  allowToolActions: boolean;
}): Promise<{ engineering_autorun: EngineeringAutoRunReport; saved_path: string }> {
  const cwd = supportEngineDir();
  const tsxPath = path.join(cwd, 'node_modules', '.bin', 'tsx');
  const args = [
    'src/engineering-auto-runner.ts',
    '--profile',
    input.profilePath,
    '--source-report',
    input.sourceReportFile,
    '--actor',
    'support-agent-auto',
    '--reason',
    input.allowToolActions
      ? 'Automatic engineering run with tool actions enabled'
      : 'Automatic engineering run without tool actions',
  ];
  if (input.allowToolActions) args.push('--allow-tool-actions');

  return new Promise((resolve, reject) => {
    const child = spawn(tsxPath, args, {
      cwd,
      env: localTriageProcessEnv(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    const timeout = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Automatic engineering run timed out after 120 seconds'));
    }, 120_000);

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
        const parsed = JSON.parse(stdout) as { engineering_autorun?: EngineeringAutoRunReport; saved_path?: string };
        if (!parsed.engineering_autorun || !parsed.saved_path) {
          reject(new Error('Automatic engineering run returned an incomplete artifact'));
          return;
        }
        resolve({ engineering_autorun: parsed.engineering_autorun, saved_path: parsed.saved_path });
      } catch {
        reject(new Error('Automatic engineering run returned invalid JSON'));
      }
    });

    child.stdin.end(JSON.stringify({
      report: input.report,
      profilePath: input.profilePath,
      sourceReportFile: input.sourceReportFile,
    }));
  });
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    const input = await request.json() as TriageConversationInput;

    if (!input.complaint?.trim()) {
      return new NextResponse('complaint is required', { status: 400 });
    }

    const ops = await readAgentOps(supportEngineDir(), input.profilePath);
    if (ops.state.kill_switch_enabled) {
      return new NextResponse('AI triage is disabled by the agent kill switch', { status: 423 });
    }
    if (ops.state.blocked_prompt_versions.includes(ops.state.prompt_version)) {
      return new NextResponse('AI triage is disabled for the active prompt version', { status: 423 });
    }

    const existing = await findExistingTriageForConversation(input.conversationId, input.profilePath);
    if (existing) {
      return NextResponse.json({
        ...existing,
        source: {
          conversation_id: input.conversationId,
          feedback_id: input.feedbackId,
          user_hash: input.userHash,
        },
      });
    }

    const result = await runTriageJson(input);
    let engineeringAutorun: EngineeringAutoRunReport | undefined;
    let engineeringAutorunPath: string | undefined;

    if (ops.state.engineering_autorun_enabled) {
      try {
        const autorun = await runEngineeringAutoRun({
          report: result.report,
          profilePath: activeProfilePath(supportEngineDir(), input.profilePath),
          sourceReportFile: result.saved_path,
          allowToolActions: ops.state.tool_actions_enabled,
        });
        engineeringAutorun = autorun.engineering_autorun;
        engineeringAutorunPath = autorun.saved_path;
      } catch (engineeringError) {
        engineeringAutorun = failedEngineeringAutorun(result.report, engineeringError);
        engineeringAutorunPath = await saveFailedEngineeringAutorun(engineeringAutorun, input.profilePath);
      }
    }

    const ragSync = await runSupportRagSyncAfterMutation({
      reason: 'triage_conversation_report_saved',
      source: 'triage-conversation',
      profilePath: input.profilePath,
      runId: result.report.run_id,
      traceId: result.report.trace_id,
      artifactId: path.basename(result.saved_path),
    });

    return NextResponse.json({
      ...result,
      engineering_autorun: engineeringAutorun,
      engineering_autorun_path: engineeringAutorunPath,
      rag_sync: ragSync,
      source: {
        conversation_id: input.conversationId,
        feedback_id: input.feedbackId,
        user_hash: input.userHash,
      },
    });
  } catch (error) {
    console.error('Local AI triage failed:', error instanceof Error ? error.message : error);
    return new NextResponse('Local AI triage failed. Check the server logs for details.', { status: 500 });
  }
}
