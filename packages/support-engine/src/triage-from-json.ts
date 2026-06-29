import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { stdin as input } from 'process';

import { triageComplaint } from './triage-agent.js';
import { getObservabilityFilePath } from './observability.js';
import { getArtifactPath } from './artifacts.js';
import { loadProjectProfile } from './profile.js';
import type { InputSource } from './triage-types.js';

interface JsonTriageInput {
  complaint?: string;
  diagnosticReport?: string;
  conversationHistory?: string;
  inputSource?: InputSource;
  profilePath?: string;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of input) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf-8');
}

async function saveReport(report: unknown, profilePath?: string): Promise<string> {
  const profile = await loadProjectProfile(profilePath || process.env.TRIAGE_PROFILE_PATH);
  const reportsDir = getArtifactPath(profile, 'triage_reports');
  await fs.mkdir(reportsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = path.join(reportsDir, `${stamp}.json`);
  await fs.writeFile(filePath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
  return filePath;
}

async function main(): Promise<void> {
  const raw = await readStdin();
  const payload = JSON.parse(raw || '{}') as JsonTriageInput;
  const complaint = payload.complaint?.trim();

  if (!complaint) {
    throw new Error('complaint is required');
  }

  const result = await triageComplaint({
    complaint,
    diagnosticReport: payload.diagnosticReport,
    conversationHistory: payload.conversationHistory,
    inputSource: payload.inputSource || 'support_chat',
    profilePath: payload.profilePath,
  });
  const savedPath = await saveReport(result.report, payload.profilePath);

  process.stdout.write(JSON.stringify({
    report: result.report,
    saved_path: savedPath,
    observability_path: await getObservabilityFilePath(payload.profilePath),
    latency_ms: result.latencyMs,
  }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
