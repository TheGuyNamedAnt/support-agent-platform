import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { stdin as input } from 'process';

import {
  runEngineeringCodeRun,
  saveEngineeringCodeRunReport,
} from './engineering-code-run.js';
import type { EngineeringWorkerReport } from './engineering-worker.js';

interface EngineeringCodeRunCliInput {
  worker_report?: EngineeringWorkerReport;
  report?: EngineeringWorkerReport;
  profilePath?: string;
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
  console.log(`Engineering code-run approval runner

Consumes an engineering worker report and creates a replayable code-investigation approval artifact.
This runner does not create PRs, merge, deploy, change production data, or bypass GitNexus impact requirements.

Options:
  --file <path>              Engineering worker report JSON. Defaults to stdin.
  --profile <path>           Project profile path. Defaults to TRIAGE_PROFILE_PATH or profile default.
  --approve-code-edits       Approve code investigation inside the prepared worktree only.
  --actor <name>             Human/operator approving the run.
  --reason <text>            Approval or run reason.
  --help                     Show this message.
`);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of input) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

async function readInput(): Promise<EngineeringCodeRunCliInput> {
  const filePath = optionValue('--file');
  const raw = filePath
    ? await fs.readFile(path.resolve(process.cwd(), filePath), 'utf-8')
    : await readStdin();
  return JSON.parse(raw || '{}') as EngineeringCodeRunCliInput;
}

function extractWorkerReport(payload: EngineeringCodeRunCliInput): EngineeringWorkerReport {
  const direct = payload as EngineeringWorkerReport;
  const report = payload.worker_report || payload.report || direct;
  if (!report?.worker_run_id || !report?.investigation_id || !report?.worktree) {
    throw new Error('An engineering worker report is required');
  }
  return report;
}

async function main(): Promise<void> {
  if (hasFlag('--help')) {
    printHelp();
    return;
  }

  const payload = await readInput();
  const workerReport = extractWorkerReport(payload);
  const profilePath = optionValue('--profile') || payload.profilePath;
  const codeRunReport = await runEngineeringCodeRun(workerReport, {
    approveCodeEdits: hasFlag('--approve-code-edits'),
    actor: optionValue('--actor') || payload.actor,
    reason: optionValue('--reason') || payload.reason,
  });
  const savedPath = await saveEngineeringCodeRunReport(codeRunReport, profilePath);

  process.stdout.write(JSON.stringify({
    code_run_report: codeRunReport,
    saved_path: savedPath,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
