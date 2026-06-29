import { spawn } from 'child_process';
import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type {
  TriageReplayComparisonField,
  TriageReplayResponse,
  TriageReport,
} from '@/lib/triage';
import { readAgentOps } from '@/lib/agent-ops-server';
import { activeProfilePath, artifactPath, localMutationGuard, localTriageProcessEnv, localSubprocessError, supportEngineDir } from '@/lib/local-triage-server';
import { runSupportRagSyncAfterMutation } from '@/lib/support-rag-sync';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface TriageReplayRequest {
  run_id?: string;
  trace_id?: string;
  profilePath?: string;
}

interface TriageJsonResult {
  report: TriageReport;
  saved_path: string;
  observability_path: string;
  latency_ms: number;
}

function asComparable(value: unknown): string | boolean | number {
  if (typeof value === 'boolean' || typeof value === 'number') return value;
  if (typeof value === 'string') return value;
  return JSON.stringify(value ?? '');
}

function evidenceRefs(report: TriageReport): string[] {
  return report.evidence_sources.map((source) => source.reference).filter(Boolean).sort();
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

async function findReportByRunId(
  dir: string,
  runId: string,
  traceId?: string,
  requestedProfilePath?: string
): Promise<TriageReport | null> {
  const reportDir = await artifactPath(dir, 'triage_reports', requestedProfilePath);
  const files = await readDirFiles(reportDir);

  for (const filePath of files.filter((candidate) => candidate.endsWith('.json'))) {
    const report = await readJsonFile<TriageReport>(filePath);
    if (report?.run_id === runId && (!traceId || report.trace_id === traceId)) return report;
  }

  return null;
}

function comparisonFields(oldReport: TriageReport, newReport: TriageReport): TriageReplayComparisonField[] {
  const fields: Array<keyof TriageReport> = [
    'issue_type',
    'affected_area',
    'severity',
    'status',
    'confidence',
    'escalation_required',
    'escalation_target',
    'suggested_internal_priority',
    'human_review_status',
  ];

  return fields.map((field) => {
    const before = asComparable(oldReport[field]);
    const after = asComparable(newReport[field]);
    return {
      field,
      before,
      after,
      changed: before !== after,
    };
  });
}

function buildComparison(oldReport: TriageReport, newReport: TriageReport): TriageReplayResponse['comparison'] {
  const beforeRefs = evidenceRefs(oldReport);
  const afterRefs = evidenceRefs(newReport);
  return {
    fields: comparisonFields(oldReport, newReport),
    evidence: {
      before_refs: beforeRefs,
      after_refs: afterRefs,
      added_refs: afterRefs.filter((ref) => !beforeRefs.includes(ref)),
      removed_refs: beforeRefs.filter((ref) => !afterRefs.includes(ref)),
    },
    customer_response_changed: oldReport.customer_response_draft !== newReport.customer_response_draft,
  };
}

function fallbackReplayComplaint(report: TriageReport): { complaint: string; warnings: string[] } {
  const warnings: string[] = [];
  const inputEvidence = report.evidence_sources.find((source) => source.reference === 'input.customer_message');

  if (inputEvidence?.summary?.trim()) {
    warnings.push('This older report does not include replay_input, so replay uses the saved customer-message evidence summary.');
    return { complaint: inputEvidence.summary.trim(), warnings };
  }

  warnings.push('This older report does not include replay_input, so replay uses the customer summary. Results are not exact.');
  return { complaint: report.customer_summary || report.title, warnings };
}

function replayInputFromReport(report: TriageReport): {
  complaint: string;
  diagnosticReport?: string;
  conversationHistory?: string;
  exact: boolean;
  warnings: string[];
} {
  const complaint = report.replay_input?.complaint?.trim();

  if (complaint) {
    return {
      complaint,
      diagnosticReport: report.replay_input?.diagnostic_report,
      conversationHistory: report.replay_input?.conversation_history,
      exact: true,
      warnings: [],
    };
  }

  const fallback = fallbackReplayComplaint(report);
  return {
    complaint: fallback.complaint,
    diagnosticReport: '',
    conversationHistory: '',
    exact: false,
    warnings: fallback.warnings,
  };
}

function runTriageJson(input: {
  complaint: string;
  diagnosticReport?: string;
  conversationHistory?: string;
  profilePath?: string;
}): Promise<TriageJsonResult> {
  const cwd = supportEngineDir();
  const profilePath = activeProfilePath(cwd, input.profilePath);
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
      reject(new Error('AI triage replay timed out after 120 seconds'));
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
        reject(new Error(localSubprocessError(stderr, `AI triage replay exited with code ${code}`)));
        return;
      }

      try {
        resolve(JSON.parse(stdout) as TriageJsonResult);
      } catch {
        reject(new Error('AI triage replay returned invalid JSON'));
      }
    });

    child.stdin.end(JSON.stringify({
      complaint: input.complaint,
      diagnosticReport: input.diagnosticReport,
      conversationHistory: input.conversationHistory,
      inputSource: 'admin_replay',
      profilePath,
    }));
  });
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  try {
    let body: TriageReplayRequest;
    try {
      body = await request.json() as TriageReplayRequest;
    } catch {
      return new NextResponse('Request body must be valid JSON', { status: 400 });
    }

    const runId = body.run_id?.trim();
    const traceId = body.trace_id?.trim();

    if (!runId) {
      return new NextResponse('run_id is required', { status: 400 });
    }
    const profilePath = body.profilePath?.trim();

    const dir = supportEngineDir();
    const ops = await readAgentOps(dir, profilePath);
    if (ops.state.kill_switch_enabled) {
      return new NextResponse('Replay is disabled by the agent kill switch', { status: 423 });
    }
    if (!ops.state.replay_enabled) {
      return new NextResponse('Replay is disabled in Agent Ops controls', { status: 423 });
    }

    const oldReport = await findReportByRunId(dir, runId, traceId, profilePath);

    if (!oldReport) {
      return new NextResponse('report not found', { status: 404 });
    }

    const replayInput = replayInputFromReport(oldReport);
    if (!replayInput.complaint.trim()) {
      return new NextResponse('report does not contain enough customer input to replay', { status: 400 });
    }

    const result = await runTriageJson({ ...replayInput, profilePath });

    const response: TriageReplayResponse = {
      source_run_id: oldReport.run_id,
      replay_run_id: result.report.run_id,
      replay_trace_id: result.report.trace_id,
      saved_path: result.saved_path,
      observability_path: result.observability_path,
      latency_ms: result.latency_ms,
      exact_replay: replayInput.exact,
      replay_warnings: replayInput.warnings,
      old_report: oldReport,
      new_report: result.report,
      comparison: buildComparison(oldReport, result.report),
    };

    const ragSync = await runSupportRagSyncAfterMutation({
      reason: 'triage_replay_report_saved',
      source: 'triage-replay',
      profilePath,
      runId: result.report.run_id,
      traceId: result.report.trace_id,
      artifactId: path.basename(result.saved_path),
    });

    return NextResponse.json({ ...response, rag_sync: ragSync });
  } catch (error) {
    console.error('Local AI triage replay failed:', error instanceof Error ? error.message : error);
    return new NextResponse('Local AI triage replay failed. Check the server logs for details.', { status: 500 });
  }
}
