import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { stdin as input } from 'process';

import {
  runEngineeringFixRun,
  saveEngineeringFixRunReport,
} from './engineering-fix-run.js';
import type { EngineeringCodeRunReport } from './engineering-code-run.js';

interface EngineeringFixRunCliInput {
  code_run_report?: EngineeringCodeRunReport;
  report?: EngineeringCodeRunReport;
  profilePath?: string;
  actor?: string;
  reason?: string;
}

function optionValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function valuesAfter(name: string): string[] {
  const index = process.argv.indexOf(name);
  return index === -1 ? [] : process.argv.slice(index + 1).filter((item) => !item.startsWith('--'));
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

function printHelp(): void {
  console.log(`Engineering fix-run worker

Consumes a code_investigation_ready report and creates a replayable engineer-fix artifact.
By default it prepares a fix prompt only. Pass --execute-agent to run the configured code agent inside the prepared worktree.

Options:
  --file <path>                  Engineering code-run report JSON. Defaults to stdin.
  --profile <path>               Project profile path. Defaults to TRIAGE_PROFILE_PATH or profile default.
  --approve-fix-execution        Approve the engineer-fix execution gate.
  --execute-agent                Run the configured code agent after approval.
  --agent-command <cmd ...>      Override the code-agent command for testing or local providers.
  --timeout-ms <ms>              Agent command timeout. Defaults to 600000.
  --actor <name>                 Human/operator approving the run.
  --reason <text>                Approval or run reason.
  --help                         Show this message.

This runner does not create PRs, commit, push, merge, deploy, change production data, or message customers.
`);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of input) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

async function readInput(): Promise<EngineeringFixRunCliInput> {
  const filePath = optionValue('--file');
  const raw = filePath
    ? await fs.readFile(path.resolve(process.cwd(), filePath), 'utf-8')
    : await readStdin();
  return JSON.parse(raw || '{}') as EngineeringFixRunCliInput;
}

function extractCodeRunReport(payload: EngineeringFixRunCliInput): EngineeringCodeRunReport {
  const direct = payload as EngineeringCodeRunReport;
  const report = payload.code_run_report || payload.report || direct;
  if (!report?.code_run_id || !report?.worker_run_id || !report?.worktree) {
    throw new Error('An engineering code-run report is required');
  }
  return report;
}

function timeoutMs(): number | undefined {
  const raw = optionValue('--timeout-ms');
  if (!raw) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

async function main(): Promise<void> {
  if (hasFlag('--help')) {
    printHelp();
    return;
  }

  const payload = await readInput();
  const codeRunReport = extractCodeRunReport(payload);
  const profilePath = optionValue('--profile') || payload.profilePath;
  const agentCommand = valuesAfter('--agent-command');
  const fixRunReport = await runEngineeringFixRun(codeRunReport, {
    approveFixExecution: hasFlag('--approve-fix-execution'),
    executeAgent: hasFlag('--execute-agent'),
    agentCommand: agentCommand.length > 0 ? agentCommand : undefined,
    timeoutMs: timeoutMs(),
    actor: optionValue('--actor') || payload.actor,
    reason: optionValue('--reason') || payload.reason,
  });
  const savedPath = await saveEngineeringFixRunReport(fixRunReport, profilePath);

  process.stdout.write(JSON.stringify({
    fix_run_report: fixRunReport,
    saved_path: savedPath,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
