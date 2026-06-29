import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { stdin as input } from 'process';

import {
  buildEngineeringInvestigationQueueItem,
  saveEngineeringInvestigationQueueItem,
  type EngineeringCorrectedFields,
  type EngineeringSafetyBoundary,
} from './engineering-investigation.js';
import type { TriageReport } from './triage-types.js';

interface EngineeringCliInput {
  report?: TriageReport;
  triage_report?: TriageReport;
  profilePath?: string;
  source_report_file?: string;
  sourceReportFile?: string;
  human_review?: unknown;
  humanReview?: unknown;
  corrected_fields?: EngineeringCorrectedFields;
  correctedFields?: EngineeringCorrectedFields;
  safety_boundary?: Partial<EngineeringSafetyBoundary>;
  safetyBoundary?: Partial<EngineeringSafetyBoundary>;
}

function optionValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

function printHelp(): void {
  console.log(`Engineering readiness runner

Reads a triage report and produces a repo-aware engineering investigation gate.

Options:
  --file <path>      Triage report JSON file. Defaults to stdin.
  --profile <path>   Project profile path. Defaults to TRIAGE_PROFILE_PATH or profile default.
  --repo-root <path> Target application repository root. Defaults to SUPPORT_AGENT_TARGET_REPO_ROOT.
  --help             Show this message.
`);
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of input) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

async function readInput(): Promise<EngineeringCliInput> {
  const filePath = optionValue('--file');
  const raw = filePath
    ? await fs.readFile(path.resolve(process.cwd(), filePath), 'utf-8')
    : await readStdin();
  return JSON.parse(raw || '{}') as EngineeringCliInput;
}

function extractReport(inputPayload: EngineeringCliInput): TriageReport {
  const directReport = inputPayload as TriageReport;
  const report = inputPayload.report || inputPayload.triage_report || directReport;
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
  const repoRoot = optionValue('--repo-root');
  const report = extractReport(payload);
  const investigation = await buildEngineeringInvestigationQueueItem({
    report,
    sourceReportFile: payload.source_report_file || payload.sourceReportFile,
    humanReview: payload.human_review || payload.humanReview,
    correctedFields: payload.corrected_fields || payload.correctedFields,
    safetyBoundary: payload.safety_boundary || payload.safetyBoundary,
    profilePath,
    repoRoot,
  });
  const savedPath = await saveEngineeringInvestigationQueueItem(investigation, profilePath);

  process.stdout.write(JSON.stringify({
    investigation,
    engineering_report: investigation.engineering_report,
    saved_path: savedPath,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
