import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { stdin as input } from 'process';

import {
  runEngineeringWorker,
  saveEngineeringWorkerReport,
} from './engineering-worker.js';
import type { EngineeringInvestigationQueueItem } from './engineering-investigation.js';

interface EngineeringWorkerCliInput {
  investigation?: EngineeringInvestigationQueueItem;
  engineering_investigation?: EngineeringInvestigationQueueItem;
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
  console.log(`Engineering worker runner

Consumes an engineering investigation queue artifact and prepares an isolated worktree only when --approve-branch is passed.
This runner never approves code edits, PR creation, merge, deploy, refunds, or production data changes.

Options:
  --file <path>          Engineering investigation queue JSON. Defaults to stdin.
  --profile <path>       Project profile path. Defaults to TRIAGE_PROFILE_PATH or profile default.
  --approve-branch       Create the isolated git worktree for eligible investigations.
  --actor <name>         Human/operator approving the run.
  --reason <text>        Approval or run reason.
  --worktree-root <path> Directory where engineering worktrees are created.
  --base-ref <ref>       Git base ref for the worktree. Defaults to HEAD.
  --help                 Show this message.
`);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of input) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

async function readInput(): Promise<EngineeringWorkerCliInput> {
  const filePath = optionValue('--file');
  const raw = filePath
    ? await fs.readFile(path.resolve(process.cwd(), filePath), 'utf-8')
    : await readStdin();
  return JSON.parse(raw || '{}') as EngineeringWorkerCliInput;
}

function extractInvestigation(payload: EngineeringWorkerCliInput): EngineeringInvestigationQueueItem {
  const direct = payload as EngineeringInvestigationQueueItem;
  const investigation = payload.investigation || payload.engineering_investigation || direct;
  if (!investigation?.investigation_id || !investigation?.engineering_report?.engineering_run_id) {
    throw new Error('An engineering investigation queue artifact with engineering_report is required');
  }
  return investigation;
}

async function main(): Promise<void> {
  if (hasFlag('--help')) {
    printHelp();
    return;
  }

  const payload = await readInput();
  const investigation = extractInvestigation(payload);
  const profilePath = optionValue('--profile') || payload.profilePath;
  const workerReport = await runEngineeringWorker(investigation, {
    approveBranch: hasFlag('--approve-branch'),
    actor: optionValue('--actor') || payload.actor,
    reason: optionValue('--reason') || payload.reason,
    worktreeRoot: optionValue('--worktree-root'),
    baseRef: optionValue('--base-ref'),
  });
  const savedPath = await saveEngineeringWorkerReport(workerReport, profilePath);

  process.stdout.write(JSON.stringify({
    worker_report: workerReport,
    saved_path: savedPath,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
