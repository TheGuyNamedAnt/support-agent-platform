import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

import { getArtifactPath } from './artifacts.js';
import { buildEngineeringExecutionManifest, type EngineeringExecutionManifest } from './engineering-execution.js';
import {
  assessEngineeringReadiness,
  type EngineeringInvestigationReport,
  type EngineeringStatus,
} from './engineering-readiness.js';
import { loadProjectProfile } from './profile.js';
import type { EscalationTarget, Severity, TriageReport } from './triage-types.js';

export type EngineeringQueueStatus =
  | 'queued_for_investigation'
  | EngineeringStatus;

export interface EngineeringCorrectedFields {
  issue_type?: string;
  severity?: Severity;
  affected_area?: string;
  escalation_required?: boolean;
  escalation_target?: EscalationTarget;
  response_quality_rating?: number;
  notes?: string;
}

export interface EngineeringSafetyBoundary {
  allowed_action_class: string;
  forbidden_without_human_approval: string[];
}

export interface EngineeringInvestigationQueueItem {
  investigation_id: string;
  created_at: string;
  run_id: string;
  trace_id: string;
  status: EngineeringQueueStatus;
  source_report_file?: string;
  report: TriageReport;
  human_review?: unknown;
  corrected_fields: EngineeringCorrectedFields;
  investigation_summary: {
    title: string;
    affected_area: string;
    severity: Severity;
    escalation_target: EscalationTarget;
    customer_summary: string;
    technical_summary: string;
    suggested_next_action: string;
  };
  safety_boundary: EngineeringSafetyBoundary;
  engineering_report: EngineeringInvestigationReport;
  execution_preview: EngineeringExecutionManifest;
}

export interface EngineeringInvestigationInput {
  report: TriageReport;
  sourceReportFile?: string;
  humanReview?: unknown;
  correctedFields?: EngineeringCorrectedFields;
  safetyBoundary?: Partial<EngineeringSafetyBoundary>;
  profilePath?: string;
  repoRoot?: string;
}

function queueStatusFor(report: EngineeringInvestigationReport): EngineeringQueueStatus {
  return report.engineering_status === 'ready_to_investigate'
    ? 'queued_for_investigation'
    : report.engineering_status;
}

function safetyBoundaryFor(
  report: TriageReport,
  forbiddenWithoutHumanApproval: string[],
  override?: Partial<EngineeringSafetyBoundary>
): EngineeringSafetyBoundary {
  return {
    allowed_action_class: override?.allowed_action_class || report.allowed_action_class || 'read_only',
    forbidden_without_human_approval: override?.forbidden_without_human_approval || forbiddenWithoutHumanApproval,
  };
}

export async function buildEngineeringInvestigationQueueItem(
  input: EngineeringInvestigationInput
): Promise<EngineeringInvestigationQueueItem> {
  const profile = await loadProjectProfile(input.profilePath);
  const engineeringReport = await assessEngineeringReadiness(input.report, { repoRoot: input.repoRoot });
  const executionPreview = buildEngineeringExecutionManifest(engineeringReport, {
    dryRun: true,
    repoRoot: input.repoRoot,
  });

  return {
    investigation_id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    run_id: input.report.run_id,
    trace_id: input.report.trace_id,
    status: queueStatusFor(engineeringReport),
    source_report_file: input.sourceReportFile,
    report: input.report,
    human_review: input.humanReview,
    corrected_fields: input.correctedFields || {},
    investigation_summary: {
      title: input.report.title,
      affected_area: input.correctedFields?.affected_area || input.report.affected_area,
      severity: input.correctedFields?.severity || input.report.severity,
      escalation_target: input.correctedFields?.escalation_target || input.report.escalation_target,
      customer_summary: input.report.customer_summary,
      technical_summary: input.report.technical_summary,
      suggested_next_action: input.report.suggested_next_action,
    },
    safety_boundary: safetyBoundaryFor(
      input.report,
      profile.safety_policy?.forbidden_without_human_approval || [],
      input.safetyBoundary
    ),
    engineering_report: engineeringReport,
    execution_preview: executionPreview,
  };
}

export async function saveEngineeringInvestigationQueueItem(
  item: EngineeringInvestigationQueueItem,
  profilePath?: string
): Promise<string> {
  const profile = await loadProjectProfile(profilePath);
  const outDir = getArtifactPath(profile, 'investigation_queue');
  await fs.mkdir(outDir, { recursive: true });
  const stamp = item.created_at.replace(/[:.]/g, '-');
  const filePath = path.join(outDir, `${stamp}-${item.run_id}.json`);
  await fs.writeFile(filePath, `${JSON.stringify(item, null, 2)}\n`, 'utf-8');
  return filePath;
}
