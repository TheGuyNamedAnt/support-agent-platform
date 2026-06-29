import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { stdin as input } from 'process';

import {
  executeEngineeringRun,
  saveEngineeringExecutionManifest,
  type EngineeringExecutionManifest,
} from './engineering-execution.js';
import type { EngineeringInvestigationReport } from './engineering-readiness.js';

interface EngineeringExecutionCliInput {
  engineering_report?: EngineeringInvestigationReport;
  report?: EngineeringInvestigationReport;
}

function optionValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

function printHelp(): void {
  console.log(`Engineering execution runner

Creates a guarded execution manifest for a repo-aware engineering agent. It creates an isolated git worktree only when --approve-branch is passed.

Options:
  --file <path>          Engineering readiness report JSON. Defaults to stdin.
  --dry-run              Build the execution manifest without creating a worktree.
  --approve-branch       Create the isolated git worktree for eligible reports.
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

async function readInput(): Promise<EngineeringExecutionCliInput> {
  const filePath = optionValue('--file');
  const raw = filePath
    ? await fs.readFile(path.resolve(process.cwd(), filePath), 'utf-8')
    : await readStdin();
  return JSON.parse(raw || '{}') as EngineeringExecutionCliInput;
}

function extractEngineeringReport(payload: EngineeringExecutionCliInput): EngineeringInvestigationReport {
  const direct = payload as EngineeringInvestigationReport;
  const report = payload.engineering_report || payload.report || direct;
  if (!report?.engineering_run_id || !report?.source_triage_run_id) {
    throw new Error('An engineering readiness report is required');
  }
  return report;
}

function printSummary(manifest: EngineeringExecutionManifest, manifestPath: string): void {
  process.stdout.write(JSON.stringify({
    manifest: {
      status: manifest.status,
      branch_name: manifest.branch_name,
      worktree_path: manifest.worktree_path,
      blocked_reason: manifest.blocked_reason,
      required_gates: manifest.required_gates,
      recommended_commands: manifest.recommended_commands,
      error: manifest.error,
    },
    manifest_path: manifestPath,
  }, null, 2));
}

async function main(): Promise<void> {
  if (hasFlag('--help')) {
    printHelp();
    return;
  }

  const payload = await readInput();
  const report = extractEngineeringReport(payload);
  const manifest = await executeEngineeringRun(report, {
    approveBranch: hasFlag('--approve-branch'),
    dryRun: hasFlag('--dry-run'),
    worktreeRoot: optionValue('--worktree-root'),
    baseRef: optionValue('--base-ref'),
  });
  const manifestPath = await saveEngineeringExecutionManifest(manifest);
  printSummary(manifest, manifestPath);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
