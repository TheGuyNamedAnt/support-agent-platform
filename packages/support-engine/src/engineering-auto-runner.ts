import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { stdin as input } from 'process';

import {
  runEngineeringAutoPipeline,
  saveEngineeringAutoRunReport,
} from './engineering-auto-run.js';
import type { TriageReport } from './triage-types.js';

interface EngineeringAutoRunCliInput {
  report?: TriageReport;
  profilePath?: string;
  sourceReportFile?: string;
  actor?: string;
  reason?: string;
}

function optionValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

function printHelp(): void {
  console.log(`Engineering auto-runner

Consumes a triage report and automatically creates the same-ticket engineering lane for eligible app bugs.
With --allow-tool-actions, it may prepare a worktree and code-investigation artifact.
With --execute-fix-agent, it may run the engineer-fix agent inside that prepared worktree.
It never creates PRs, merges, deploys, changes production data, or sends customer promises.

Options:
  --file <path>           JSON payload with report. Defaults to stdin.
  --profile <path>        Project profile path. Defaults to TRIAGE_PROFILE_PATH or profile default.
  --source-report <path>  Source triage report file path.
  --allow-tool-actions    Allow automatic worktree/code-investigation gates.
  --execute-fix-agent     Run the engineer-fix agent after code investigation is ready.
  --actor <name>          Actor recorded on generated artifacts.
  --reason <text>         Run reason.
  --help                  Show this message.
`);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of input) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

async function readInput(): Promise<EngineeringAutoRunCliInput> {
  const filePath = optionValue('--file');
  const raw = filePath
    ? await fs.readFile(path.resolve(process.cwd(), filePath), 'utf-8')
    : await readStdin();
  return JSON.parse(raw || '{}') as EngineeringAutoRunCliInput;
}

function extractReport(payload: EngineeringAutoRunCliInput): TriageReport {
  const direct = payload as unknown as TriageReport;
  const report = payload.report || direct;
  if (!report?.run_id || !report?.trace_id) {
    throw new Error('A triage report with run_id and trace_id is required');
  }
  return report;
}

async function main(): Promise<void> {
  if (hasFlag('--help')) {
    printHelp();
    return;
  }

  const payload = await readInput();
  const profilePath = optionValue('--profile') || payload.profilePath;
  const autoRun = await runEngineeringAutoPipeline(extractReport(payload), {
    profilePath,
    sourceReportFile: optionValue('--source-report') || payload.sourceReportFile,
    allowToolActions: hasFlag('--allow-tool-actions'),
    executeFixAgent: hasFlag('--execute-fix-agent'),
    actor: optionValue('--actor') || payload.actor,
    reason: optionValue('--reason') || payload.reason,
  });
  const savedPath = await saveEngineeringAutoRunReport(autoRun, profilePath);

  process.stdout.write(JSON.stringify({
    engineering_autorun: autoRun,
    saved_path: savedPath,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
