import fs from 'fs/promises';
import path from 'path';
import { pathToFileURL } from 'url';

import { defaultProfilePath, loadProjectProfile } from './profile.js';
import type { CompanyProfile, SupportRouteResolution, TriageReport } from './triage-types.js';

type JsonRecord = Record<string, unknown>;

export interface SupportRagExportOptions {
  supportRoot?: string;
  profilePath?: string;
  profileId?: string;
  ragDistIndexPath?: string;
  eventsPath?: string;
  decisionsPath?: string;
  reportDir?: string;
  generatedAt?: string;
  limitReports?: number;
  ragCore?: RagCoreModule;
}

export interface SupportRagExportResult {
  eventsPath: string;
  decisionsPath: string;
  reportDir: string;
  exportResult: RagAdminSupportExportResult;
  loaded: SupportRagLoadedArtifactCounts;
}

export interface SupportRagLoadedArtifactCounts {
  triageReports: number;
  ticketRecords: number;
  humanReviews: number;
  routeCorrections: number;
  replyApprovals: number;
  replyDeliveryPreviews: number;
  investigations: number;
  engineeringAutoRuns: number;
}

export interface RagCoreModule {
  exportAdminSupportTicketEvents(input: RagAdminSupportExportInput): RagAdminSupportExportResult;
}

interface RagAdminSupportExportInput {
  exportId?: string;
  generatedAt?: string;
  defaultProfileId?: string;
  defaultNamespaceId?: string;
  triageReports?: readonly RagAdminTriageReportArtifact[];
  ticketRecords?: readonly RagAdminTicketRecordArtifact[];
  humanReviews?: readonly RagAdminHumanReviewArtifact[];
  routeCorrections?: readonly RagAdminRouteCorrectionArtifact[];
  replyApprovals?: readonly RagAdminReplyApprovalArtifact[];
  replyDeliveryPreviews?: readonly RagAdminReplyDeliveryPreviewArtifact[];
  investigations?: readonly RagAdminInvestigationArtifact[];
  engineeringAutoRuns?: readonly RagAdminEngineeringAutoRunArtifact[];
}

interface RagAdminSupportExportResult {
  schemaVersion: number;
  exportId: string;
  generatedAt: string;
  events: readonly JsonRecord[];
  ledger: JsonRecord;
  metrics: {
    eventCount: number;
    processableEventCount: number;
    duplicateEventCount: number;
    conflictEventCount: number;
    proposedKnowledgeActionCount: number;
  };
  evidenceBoundary: readonly string[];
}

interface RagRunTraceRef {
  runId: string;
  traceId: string;
  profileId?: string;
  namespaceId?: string;
  profilePath?: string;
  sourceTicketId?: string;
}

interface RagAdminRouteSnapshot {
  matchedRuleId?: string;
  queueId?: string;
  queueName?: string;
  departmentId?: string;
  departmentName?: string;
  priority?: string;
  allowedActionClass?: string;
  slaPolicyId?: string;
  escalationTarget?: string;
}

interface RagAdminTriageReportArtifact extends RagRunTraceRef {
  createdAt?: string;
  artifactPath?: string;
  inputSource?: string;
  title?: string;
  issueType?: string;
  affectedArea?: string;
  severity?: string;
  status?: string;
  escalationRequired?: boolean;
  escalationTarget?: string;
  humanReviewStatus?: string;
  allowedActionClass?: string;
  supportRoute?: RagAdminRouteSnapshot | null;
}

interface RagAdminTicketRecordArtifact extends RagRunTraceRef {
  ticketId: string;
  updatedAt: string;
  artifactPath?: string;
  state?: string;
  stage?: string;
  currentOwner?: string;
  flags?: {
    knownIssueRelated?: boolean;
    duplicatePossible?: boolean;
    fixReadyForReview?: boolean;
    finalReviewRequired?: boolean;
  };
}

interface RagAdminHumanReviewArtifact extends RagRunTraceRef {
  reviewId: string;
  reviewedAt: string;
  artifactPath?: string;
  reviewer?: string;
  humanReviewStatus: string;
  correctedIssueType?: string;
  correctedSeverity?: string;
  correctedAffectedArea?: string;
  correctedEscalationRequired?: boolean;
  correctedEscalationTarget?: string;
  correctedResolutionStatus?: string;
  confirmedResolutionOutcome?: string;
  falseDeflection?: boolean;
  markedForInvestigation?: boolean;
  notes?: string;
}

interface RagAdminRouteCorrectionArtifact extends RagRunTraceRef {
  eventId: string;
  createdAt: string;
  artifactPath?: string;
  actor?: string;
  reason?: string;
  idempotencyKey?: string;
  sourceReportFile?: string;
  previousRoute?: RagAdminRouteSnapshot | null;
  nextRoute?: RagAdminRouteSnapshot | null;
  previousAllowedActionClass?: string;
  nextAllowedActionClass?: string;
  previousPriority?: string;
  nextPriority?: string;
}

interface RagAdminReplyApprovalArtifact extends RagRunTraceRef {
  approvalId: string;
  createdAt: string;
  artifactPath?: string;
  approver?: string;
  decision: string;
  allowedDeliveryMode?: string;
  finalSendAllowed?: boolean;
  gateDecision?: string;
  blockerCount?: number;
  notes?: string;
}

interface RagAdminReplyDeliveryPreviewArtifact extends RagRunTraceRef {
  deliveryPreviewId: string;
  approvalId?: string;
  createdAt: string;
  artifactPath?: string;
  actor?: string;
  reason?: string;
  status: string;
  sendEnabled?: boolean;
  sendDisabledReason?: string;
}

interface RagAdminInvestigationArtifact extends RagRunTraceRef {
  investigationId: string;
  createdAt: string;
  artifactPath?: string;
  status: string;
  sourceReportFile?: string;
  suggestedNextAction?: string;
  engineeringReady?: boolean;
  prCandidate?: boolean;
  recommendedAction?: string;
}

interface RagAdminEngineeringAutoRunArtifact extends RagRunTraceRef {
  autoRunId: string;
  createdAt: string;
  artifactPath?: string;
  actor?: string;
  reason?: string;
  status: string;
  outcomeSummary?: string;
  toolActionsRequested?: boolean;
  toolActionsPerformed?: boolean;
  finalReviewRequired?: boolean;
}

interface TriageReportFile {
  report: TriageReport;
  artifactPath: string;
  createdAt: string;
}

interface SupportArtifacts {
  triageReports: readonly TriageReportFile[];
  humanReviews: readonly JsonRecord[];
  routeCorrections: readonly JsonRecord[];
  replyApprovals: readonly JsonRecord[];
  replyDeliveryPreviews: readonly JsonRecord[];
  investigations: readonly JsonRecord[];
  engineeringAutoRuns: readonly JsonRecord[];
}

interface ArtifactPaths {
  triageReportsDir: string;
  humanReviewsPath: string;
  routeCorrectionsPath: string;
  replyApprovalsPath: string;
  replyDeliveryPreviewsPath: string;
  investigationsDir: string;
  engineeringAutoRunsDir: string;
}

const ARTIFACT_FALLBACKS: Record<string, string> = {
  triage_reports: 'local-triage-reports',
  human_reviews: 'local-review-overrides/triage-reviews.jsonl',
  route_corrections: 'local-route-corrections/triage-route-corrections.jsonl',
  reply_approvals: 'local-reply-approvals/reply-approvals.jsonl',
  reply_delivery_previews: 'local-reply-delivery-previews/reply-delivery-previews.jsonl',
  investigation_queue: 'local-investigation-queue',
  engineering_auto_runs: 'local-engineering-auto-runs',
};

const DEFAULT_PROFILE_ID = 'example-mobile-support';
const EMPTY_DECISIONS: readonly JsonRecord[] = [];

export async function runSupportRagExport(
  options: SupportRagExportOptions = {}
): Promise<SupportRagExportResult> {
  const supportRoot = path.resolve(options.supportRoot ?? process.cwd());
  const profilePath = path.resolve(supportRoot, options.profilePath ?? defaultProfilePath());
  const profile = await loadProjectProfile(profilePath);
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const profileId = options.profileId ?? DEFAULT_PROFILE_ID;
  const ragCore = options.ragCore ?? (await loadRagCore(options.ragDistIndexPath, supportRoot));

  const artifacts = await loadSupportArtifacts({
    supportRoot,
    profile,
    profilePath,
    limitReports: options.limitReports,
  });
  const exportInput = buildRagAdminExportInput({
    supportRoot,
    profilePath,
    profileId,
    generatedAt,
    artifacts,
  });
  const exportResult = ragCore.exportAdminSupportTicketEvents(exportInput);

  const eventsPath = path.resolve(supportRoot, options.eventsPath ?? defaultEventsPath(supportRoot));
  const decisionsPath = path.resolve(
    supportRoot,
    options.decisionsPath ?? path.join(path.dirname(eventsPath), 'decisions.jsonl')
  );
  const reportDir = path.resolve(
    supportRoot,
    options.reportDir ?? path.join('local-rag-support-export', 'latest')
  );

  await writeJsonl(eventsPath, exportResult.events);
  await writeJsonl(decisionsPath, EMPTY_DECISIONS);
  await writeReportArtifacts(reportDir, exportResult, eventsPath, decisionsPath, loadedCounts(artifacts));

  return {
    eventsPath,
    decisionsPath,
    reportDir,
    exportResult,
    loaded: loadedCounts(artifacts),
  };
}

export async function loadSupportArtifacts(input: {
  supportRoot: string;
  profile: CompanyProfile;
  profilePath: string;
  limitReports?: number;
}): Promise<SupportArtifacts> {
  const paths = artifactPaths(input.supportRoot, input.profile);
  const [
    triageReports,
    humanReviews,
    routeCorrections,
    replyApprovals,
    replyDeliveryPreviews,
    investigations,
    engineeringAutoRuns,
  ] = await Promise.all([
    readTriageReports(input.supportRoot, paths.triageReportsDir, input.limitReports),
    readJsonlRecords(paths.humanReviewsPath),
    readJsonlRecords(paths.routeCorrectionsPath),
    readJsonlRecords(paths.replyApprovalsPath),
    readJsonlRecords(paths.replyDeliveryPreviewsPath),
    readJsonDirectoryRecords(paths.investigationsDir),
    readJsonDirectoryRecords(paths.engineeringAutoRunsDir),
  ]);

  return {
    triageReports,
    humanReviews,
    routeCorrections,
    replyApprovals,
    replyDeliveryPreviews,
    investigations,
    engineeringAutoRuns,
  };
}

export function buildRagAdminExportInput(input: {
  supportRoot: string;
  profilePath: string;
  profileId: string;
  generatedAt: string;
  artifacts: SupportArtifacts;
}): RagAdminSupportExportInput {
  const reviewsByRun = latestByRunTrace(input.artifacts.humanReviews, 'reviewed_at');
  const routeCorrectionsByRun = latestByRunTrace(input.artifacts.routeCorrections, 'created_at');
  const replyApprovalsByRun = latestByRunTrace(input.artifacts.replyApprovals, 'created_at');
  const replyPreviewsByRun = latestByRunTrace(input.artifacts.replyDeliveryPreviews, 'created_at');
  const investigationsByRun = latestByRunTrace(input.artifacts.investigations, 'created_at');
  const autoRunsByRun = latestByRunTrace(input.artifacts.engineeringAutoRuns, 'created_at');
  const profileArtifactPath = relativeArtifactPath(input.supportRoot, input.profilePath) ?? 'profiles/example-mobile.profile.json';

  return {
    generatedAt: input.generatedAt,
    defaultProfileId: input.profileId,
    defaultNamespaceId: input.profileId,
    triageReports: input.artifacts.triageReports.map((file) =>
      mapTriageReport(file, input.profileId, profileArtifactPath)
    ),
    ticketRecords: input.artifacts.triageReports.map((file) => {
      const key = runTraceKey(file.report.run_id, file.report.trace_id);
      return mapTicketRecord({
        file,
        profileId: input.profileId,
        profilePath: profileArtifactPath,
        latestReview: reviewsByRun.get(key),
        latestRouteCorrection: routeCorrectionsByRun.get(key),
        latestReplyApproval: replyApprovalsByRun.get(key),
        latestReplyDeliveryPreview: replyPreviewsByRun.get(key),
        latestInvestigation: investigationsByRun.get(key),
        latestAutoRun: autoRunsByRun.get(key),
      });
    }),
    humanReviews: input.artifacts.humanReviews.flatMap((item) =>
      mapHumanReview(item, input.supportRoot, input.profileId, profileArtifactPath)
    ),
    routeCorrections: input.artifacts.routeCorrections.flatMap((item) =>
      mapRouteCorrection(item, input.supportRoot, input.profileId, profileArtifactPath)
    ),
    replyApprovals: input.artifacts.replyApprovals.flatMap((item) =>
      mapReplyApproval(item, input.supportRoot, input.profileId, profileArtifactPath)
    ),
    replyDeliveryPreviews: input.artifacts.replyDeliveryPreviews.flatMap((item) =>
      mapReplyDeliveryPreview(item, input.supportRoot, input.profileId, profileArtifactPath)
    ),
    investigations: input.artifacts.investigations.flatMap((item) =>
      mapInvestigation(item, input.supportRoot, input.profileId, profileArtifactPath)
    ),
    engineeringAutoRuns: input.artifacts.engineeringAutoRuns.flatMap((item) =>
      mapEngineeringAutoRun(item, input.supportRoot, input.profileId, profileArtifactPath)
    ),
  };
}

async function loadRagCore(ragDistIndexPath: string | undefined, supportRoot: string): Promise<RagCoreModule> {
  const modulePath = path.resolve(supportRoot, ragDistIndexPath ?? defaultRagDistIndexPath(supportRoot));
  const imported = await import(pathToFileURL(modulePath).href) as Partial<RagCoreModule>;
  if (typeof imported.exportAdminSupportTicketEvents !== 'function') {
    throw new Error(`RAG core at ${modulePath} does not export exportAdminSupportTicketEvents`);
  }
  return imported as RagCoreModule;
}

function artifactPaths(supportRoot: string, profile: CompanyProfile): ArtifactPaths {
  return {
    triageReportsDir: artifactPath(supportRoot, profile, 'triage_reports'),
    humanReviewsPath: artifactPath(supportRoot, profile, 'human_reviews'),
    routeCorrectionsPath: artifactPath(supportRoot, profile, 'route_corrections'),
    replyApprovalsPath: artifactPath(supportRoot, profile, 'reply_approvals'),
    replyDeliveryPreviewsPath: artifactPath(supportRoot, profile, 'reply_delivery_previews'),
    investigationsDir: artifactPath(supportRoot, profile, 'investigation_queue'),
    engineeringAutoRunsDir: artifactPath(supportRoot, profile, 'engineering_auto_runs'),
  };
}

function artifactPath(supportRoot: string, profile: CompanyProfile, artifactId: string): string {
  const configured = profile.artifact_destinations?.find((item) => item.id === artifactId)?.path;
  const relativePath = configured ?? ARTIFACT_FALLBACKS[artifactId];
  if (!relativePath) {
    throw new Error(`No artifact path configured for ${artifactId}`);
  }
  if (path.isAbsolute(relativePath) || /^[a-zA-Z]:[\\/]/u.test(relativePath) || relativePath.startsWith('\\\\')) {
    throw new Error(`Artifact path for ${artifactId} must be relative`);
  }
  const root = path.resolve(supportRoot);
  const candidate = path.resolve(root, relativePath);
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    throw new Error(`Artifact path for ${artifactId} must stay inside support-engine`);
  }
  return candidate;
}

async function readTriageReports(
  supportRoot: string,
  reportsDir: string,
  limitReports: number | undefined
): Promise<TriageReportFile[]> {
  const names = await readDirectoryFileNames(reportsDir);
  const selectedNames = names.filter((name) => name.endsWith('.json')).sort();
  const limitedNames =
    typeof limitReports === 'number' && limitReports >= 0
      ? selectedNames.slice(Math.max(0, selectedNames.length - limitReports))
      : selectedNames;
  const files: TriageReportFile[] = [];

  for (const name of limitedNames) {
    const filePath = path.join(reportsDir, name);
    const parsed = await readJsonFile(filePath);
    if (!isRecord(parsed) || typeof parsed.run_id !== 'string' || typeof parsed.trace_id !== 'string') {
      continue;
    }
    const stat = await fs.stat(filePath);
    files.push({
      report: parsed as unknown as TriageReport,
      artifactPath: relativeArtifactPath(supportRoot, filePath) ?? path.basename(filePath),
      createdAt: stat.mtime.toISOString(),
    });
  }

  return files;
}

async function readJsonDirectoryRecords(dirPath: string): Promise<JsonRecord[]> {
  const names = await readDirectoryFileNames(dirPath);
  const records: JsonRecord[] = [];
  for (const name of names.filter((fileName) => fileName.endsWith('.json')).sort()) {
    const parsed = await readJsonFile(path.join(dirPath, name));
    if (isRecord(parsed)) records.push(parsed);
  }
  return records;
}

async function readJsonlRecords(filePath: string): Promise<JsonRecord[]> {
  let body: string;
  try {
    body = await fs.readFile(filePath, 'utf-8');
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }

  return body
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => {
      const parsed = JSON.parse(line) as unknown;
      return isRecord(parsed) ? [parsed] : [];
    });
}

async function readJsonFile(filePath: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(filePath, 'utf-8')) as unknown;
}

async function readDirectoryFileNames(dirPath: string): Promise<string[]> {
  try {
    return await fs.readdir(dirPath);
  } catch (error) {
    if (isNotFound(error)) return [];
    throw error;
  }
}

function mapTriageReport(
  file: TriageReportFile,
  profileId: string,
  profilePath: string
): RagAdminTriageReportArtifact {
  return {
    ...traceRef(file.report.run_id, file.report.trace_id, profileId, profilePath),
    createdAt: file.createdAt,
    artifactPath: file.artifactPath,
    inputSource: file.report.input_source,
    issueType: file.report.issue_type,
    affectedArea: file.report.affected_area,
    severity: file.report.severity,
    status: file.report.status,
    escalationRequired: file.report.escalation_required,
    escalationTarget: file.report.escalation_target,
    humanReviewStatus: file.report.human_review_status,
    allowedActionClass: file.report.allowed_action_class,
    supportRoute: routeSnapshotFromSupportRoute(file.report.support_route),
  };
}

function mapTicketRecord(input: {
  file: TriageReportFile;
  profileId: string;
  profilePath: string;
  latestReview?: JsonRecord;
  latestRouteCorrection?: JsonRecord;
  latestReplyApproval?: JsonRecord;
  latestReplyDeliveryPreview?: JsonRecord;
  latestInvestigation?: JsonRecord;
  latestAutoRun?: JsonRecord;
}): RagAdminTicketRecordArtifact {
  const state = ticketState(input);
  const report = input.file.report;
  return {
    ...traceRef(report.run_id, report.trace_id, input.profileId, input.profilePath),
    ticketId: ticketId(report.run_id, report.trace_id),
    updatedAt: latestTime([
      input.file.createdAt,
      optionalString(input.latestReview?.reviewed_at),
      optionalString(input.latestRouteCorrection?.created_at),
      optionalString(input.latestReplyApproval?.created_at),
      optionalString(input.latestReplyDeliveryPreview?.created_at),
      optionalString(input.latestInvestigation?.created_at),
      optionalString(input.latestAutoRun?.created_at),
    ], input.file.createdAt),
    artifactPath: input.file.artifactPath,
    state,
    stage: ticketStage(state),
    currentOwner: ticketOwner(report, state),
    flags: {
      knownIssueRelated: evidenceReferencesKnownIssue(report) ||
        optionalString(input.latestInvestigation?.status) === 'duplicate_known_issue',
      duplicatePossible: report.status === 'duplicate_possible' ||
        optionalString(input.latestInvestigation?.status) === 'duplicate_known_issue',
      fixReadyForReview: state === 'fix_ready_for_review',
      finalReviewRequired: booleanValue(input.latestAutoRun?.final_review_required) ||
        state === 'fix_ready_for_review',
    },
  };
}

function mapHumanReview(
  item: JsonRecord,
  supportRoot: string,
  profileId: string,
  profilePath: string
): RagAdminHumanReviewArtifact[] {
  const reviewId = optionalString(item.review_id);
  const reviewedAt = optionalString(item.reviewed_at);
  const runId = optionalString(item.run_id);
  const traceId = optionalString(item.trace_id);
  const humanReviewStatus = optionalString(item.human_review_status);
  if (!reviewId || !reviewedAt || !runId || !traceId || !humanReviewStatus) return [];

  return [{
    ...traceRef(runId, traceId, profileId, profilePath),
    reviewId,
    reviewedAt,
    artifactPath: 'local-review-overrides/triage-reviews.jsonl',
    reviewer: optionalString(item.reviewer),
    humanReviewStatus,
    correctedIssueType: optionalString(item.corrected_issue_type),
    correctedSeverity: optionalString(item.corrected_severity),
    correctedAffectedArea: optionalString(item.corrected_affected_area),
    correctedEscalationRequired: optionalBoolean(item.corrected_escalation_required),
    correctedEscalationTarget: optionalString(item.corrected_escalation_target),
    correctedResolutionStatus: optionalString(item.corrected_resolution_status),
    confirmedResolutionOutcome: optionalString(item.confirmed_resolution_outcome),
    falseDeflection: optionalBoolean(item.false_deflection),
    markedForInvestigation: optionalBoolean(item.marked_for_investigation),
  }].map((artifact) => normalizeArtifactPath(artifact, supportRoot));
}

function mapRouteCorrection(
  item: JsonRecord,
  supportRoot: string,
  profileId: string,
  profilePath: string
): RagAdminRouteCorrectionArtifact[] {
  const eventId = optionalString(item.event_id);
  const createdAt = optionalString(item.created_at);
  const runId = optionalString(item.run_id);
  const traceId = optionalString(item.trace_id);
  if (!eventId || !createdAt || !runId || !traceId) return [];

  return [{
    ...traceRef(runId, traceId, profileId, profilePath),
    eventId,
    createdAt,
    artifactPath: 'local-route-corrections/triage-route-corrections.jsonl',
    actor: optionalString(item.actor),
    idempotencyKey: optionalString(item.idempotency_key),
    sourceReportFile: relativeArtifactPath(supportRoot, optionalString(item.source_report_file)),
    previousRoute: routeSnapshotFromRecord(recordValue(item.previous_route)),
    nextRoute: routeSnapshotFromRecord(recordValue(item.next_route)),
    previousAllowedActionClass: optionalString(item.previous_allowed_action_class),
    nextAllowedActionClass: optionalString(item.next_allowed_action_class),
    previousPriority: optionalString(item.previous_suggested_internal_priority),
    nextPriority: optionalString(item.next_suggested_internal_priority),
  }];
}

function mapReplyApproval(
  item: JsonRecord,
  supportRoot: string,
  profileId: string,
  profilePath: string
): RagAdminReplyApprovalArtifact[] {
  const approvalId = optionalString(item.approval_id);
  const createdAt = optionalString(item.created_at);
  const runId = optionalString(item.run_id);
  const traceId = optionalString(item.trace_id);
  const decision = optionalString(item.decision);
  if (!approvalId || !createdAt || !runId || !traceId || !decision) return [];

  return [{
    ...traceRef(runId, traceId, profileId, profilePath),
    approvalId,
    createdAt,
    artifactPath: 'local-reply-approvals/reply-approvals.jsonl',
    approver: optionalString(item.approver),
    decision,
    allowedDeliveryMode: optionalString(item.allowed_delivery_mode),
    finalSendAllowed: optionalBoolean(item.final_send_allowed),
    gateDecision: optionalString(item.gate_decision),
    blockerCount: Array.isArray(item.blockers) ? item.blockers.length : undefined,
  }].map((artifact) => normalizeArtifactPath(artifact, supportRoot));
}

function mapReplyDeliveryPreview(
  item: JsonRecord,
  supportRoot: string,
  profileId: string,
  profilePath: string
): RagAdminReplyDeliveryPreviewArtifact[] {
  const deliveryPreviewId = optionalString(item.delivery_preview_id);
  const createdAt = optionalString(item.created_at);
  const runId = optionalString(item.run_id);
  const traceId = optionalString(item.trace_id);
  const status = optionalString(item.status);
  if (!deliveryPreviewId || !createdAt || !runId || !traceId || !status) return [];

  return [{
    ...traceRef(runId, traceId, profileId, profilePath),
    deliveryPreviewId,
    approvalId: optionalString(item.approval_id),
    createdAt,
    artifactPath: 'local-reply-delivery-previews/reply-delivery-previews.jsonl',
    actor: optionalString(item.actor),
    status,
    sendEnabled: optionalBoolean(item.send_enabled),
    sendDisabledReason: safeShortText(optionalString(item.send_disabled_reason)),
  }].map((artifact) => normalizeArtifactPath(artifact, supportRoot));
}

function mapInvestigation(
  item: JsonRecord,
  supportRoot: string,
  profileId: string,
  profilePath: string
): RagAdminInvestigationArtifact[] {
  const investigationId = optionalString(item.investigation_id);
  const createdAt = optionalString(item.created_at);
  const runId = optionalString(item.run_id);
  const traceId = optionalString(item.trace_id);
  const status = optionalString(item.status);
  if (!investigationId || !createdAt || !runId || !traceId || !status) return [];

  return [{
    ...traceRef(runId, traceId, profileId, profilePath),
    investigationId,
    createdAt,
    artifactPath: artifactPathFromSourceFile(supportRoot, item),
    status,
    sourceReportFile: relativeArtifactPath(supportRoot, optionalString(item.source_report_file)),
    engineeringReady: status === 'queued_for_investigation' || status === 'ready_to_investigate',
    prCandidate: status === 'patch_ready_for_review',
  }];
}

function mapEngineeringAutoRun(
  item: JsonRecord,
  supportRoot: string,
  profileId: string,
  profilePath: string
): RagAdminEngineeringAutoRunArtifact[] {
  const autoRunId = optionalString(item.auto_run_id);
  const createdAt = optionalString(item.created_at);
  const runId = optionalString(item.run_id);
  const traceId = optionalString(item.trace_id);
  const status = optionalString(item.status);
  if (!autoRunId || !createdAt || !runId || !traceId || !status) return [];

  return [{
    ...traceRef(runId, traceId, profileId, profilePath),
    autoRunId,
    createdAt,
    artifactPath: artifactPathFromSourceFile(supportRoot, item),
    actor: optionalString(item.actor),
    reason: safeShortText(optionalString(item.reason)),
    status,
    outcomeSummary: safeShortText(optionalString(item.outcome_summary)),
    toolActionsRequested: optionalBoolean(item.tool_actions_requested),
    toolActionsPerformed: optionalBoolean(item.tool_actions_performed),
    finalReviewRequired: optionalBoolean(item.final_review_required),
  }];
}

function ticketState(input: {
  file: TriageReportFile;
  latestReview?: JsonRecord;
  latestInvestigation?: JsonRecord;
  latestAutoRun?: JsonRecord;
}): string {
  const reviewOutcome = optionalString(input.latestReview?.confirmed_resolution_outcome);
  const report = input.file.report;
  const autoRunStatus = optionalString(input.latestAutoRun?.status);
  const investigationStatus = optionalString(input.latestInvestigation?.status);

  if (reviewOutcome === 'resolved') return 'resolved';
  if (reviewOutcome === 'reopened' || reviewOutcome === 'not_resolved') return 'reopened';
  if (autoRunStatus === 'patch_ready_for_review' || autoRunStatus === 'no_code_changes') {
    return 'fix_ready_for_review';
  }
  if (autoRunStatus || investigationStatus || report.status === 'ready_for_investigation') {
    return 'engineering_investigation';
  }
  if (report.resolution_status === 'waiting_customer' || report.resolution_mode === 'ask_follow_up') {
    return 'waiting_customer';
  }
  if (report.resolution_mode === 'blocked' || report.reply_gate?.decision === 'blocked') {
    return 'blocked';
  }
  if (report.escalation_required) return 'escalated';
  if (report.human_review_status === 'pending') return 'needs_review';
  return 'triaged';
}

function ticketStage(state: string): string {
  if (state === 'resolved' || state === 'reopened') return 'resolution';
  if (state === 'fix_ready_for_review' || state === 'engineering_investigation') return 'engineering';
  if (state === 'waiting_customer') return 'ai_resolution';
  if (state === 'blocked' || state === 'escalated' || state === 'needs_review') return 'human_review';
  return 'triage';
}

function ticketOwner(report: TriageReport, state: string): string {
  if (state === 'waiting_customer') return 'customer';
  if (state === 'engineering_investigation') return 'engineering';
  if (state === 'fix_ready_for_review' || state === 'needs_review' || state === 'blocked') return 'operator';
  if (state === 'escalated') return ownerFromEscalationTarget(report.escalation_target);
  return 'support';
}

function ownerFromEscalationTarget(target: string): string {
  const normalized = target.toLowerCase();
  if (normalized.includes('engineering')) return 'engineering';
  if (normalized.includes('billing')) return 'billing';
  if (normalized.includes('privacy') || normalized.includes('security')) return 'privacy_security';
  if (normalized.includes('store') || normalized.includes('app_store')) return 'app_store_support';
  if (normalized.includes('operator') || normalized.includes('founder')) return 'operator';
  return 'support';
}

function evidenceReferencesKnownIssue(report: TriageReport): boolean {
  return report.evidence_sources.some((source) => {
    const haystack = `${source.type} ${source.reference} ${source.summary}`.toLowerCase();
    return haystack.includes('known_bug') ||
      haystack.includes('known bug') ||
      haystack.includes('known-bugs') ||
      haystack.includes('known issue');
  });
}

function routeSnapshotFromSupportRoute(route: SupportRouteResolution | null): RagAdminRouteSnapshot | null {
  if (!route) return null;
  return {
    matchedRuleId: route.matched_rule_id,
    queueId: route.queue.id,
    queueName: route.queue.name,
    departmentId: route.department.id,
    departmentName: route.department.name,
    priority: route.route_to.priority,
    allowedActionClass: route.route_to.allowed_action_class,
    slaPolicyId: route.sla_policy.id,
    escalationTarget: route.route_to.escalation_target,
  };
}

function routeSnapshotFromRecord(route: JsonRecord | undefined): RagAdminRouteSnapshot | null {
  if (!route) return null;
  const queue = recordValue(route.queue);
  const department = recordValue(route.department);
  const routeTo = recordValue(route.route_to);
  const slaPolicy = recordValue(route.sla_policy);
  return {
    matchedRuleId: optionalString(route.matched_rule_id),
    queueId: optionalString(routeTo?.queue_id) ?? optionalString(queue?.id),
    queueName: optionalString(queue?.name),
    departmentId: optionalString(routeTo?.department_id) ?? optionalString(department?.id),
    departmentName: optionalString(department?.name),
    priority: optionalString(routeTo?.priority),
    allowedActionClass: optionalString(routeTo?.allowed_action_class),
    slaPolicyId: optionalString(routeTo?.sla_policy_id) ?? optionalString(slaPolicy?.id),
    escalationTarget: optionalString(routeTo?.escalation_target) ?? optionalString(department?.escalation_target),
  };
}

function traceRef(runId: string, traceId: string, profileId: string, profilePath: string): RagRunTraceRef {
  return {
    runId,
    traceId,
    profileId,
    namespaceId: profileId,
    profilePath,
    sourceTicketId: ticketId(runId, traceId),
  };
}

function ticketId(runId: string, traceId: string): string {
  return `ticket_${traceId || runId}`;
}

function latestByRunTrace(records: readonly JsonRecord[], timestampKey: string): Map<string, JsonRecord> {
  const byKey = new Map<string, JsonRecord>();
  for (const record of records) {
    const runId = optionalString(record.run_id);
    const traceId = optionalString(record.trace_id);
    if (!runId || !traceId) continue;
    const key = runTraceKey(runId, traceId);
    const previous = byKey.get(key);
    if (!previous || timestampValue(record[timestampKey]) >= timestampValue(previous[timestampKey])) {
      byKey.set(key, record);
    }
  }
  return byKey;
}

function runTraceKey(runId: string, traceId: string): string {
  return `${runId}:${traceId}`;
}

function latestTime(values: readonly (string | undefined)[], fallback: string): string {
  return values
    .filter((value): value is string => Boolean(value))
    .sort((a, b) => timestampValue(b) - timestampValue(a))[0] ?? fallback;
}

function timestampValue(value: unknown): number {
  if (typeof value !== 'string') return 0;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? 0 : time;
}

function artifactPathFromSourceFile(supportRoot: string, item: JsonRecord): string | undefined {
  return relativeArtifactPath(supportRoot, optionalString(item.source_file) ?? optionalString(item.source_report_file));
}

function relativeArtifactPath(supportRoot: string, filePath: string | undefined): string | undefined {
  if (!filePath) return undefined;
  const resolvedRoot = path.resolve(supportRoot);
  const resolvedPath = path.resolve(resolvedRoot, filePath);
  const relative = path.relative(resolvedRoot, resolvedPath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    return filePath.startsWith(resolvedRoot) ? path.relative(resolvedRoot, filePath) : filePath;
  }
  return relative.split(path.sep).join('/');
}

function normalizeArtifactPath<T extends { artifactPath?: string }>(artifact: T, supportRoot: string): T {
  return {
    ...artifact,
    artifactPath: relativeArtifactPath(supportRoot, artifact.artifactPath),
  };
}

function safeShortText(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return value
    .replace(/(api[_-]?key|token|password|secret)\s*[:=]\s*[^\s,;]+/giu, '$1=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gu, 'Bearer [REDACTED]')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 300);
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function optionalBoolean(value: unknown): boolean | undefined {
  return typeof value === 'boolean' ? value : undefined;
}

function booleanValue(value: unknown): boolean {
  return value === true;
}

function recordValue(value: unknown): JsonRecord | undefined {
  return isRecord(value) ? value : undefined;
}

function isRecord(value: unknown): value is JsonRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isNotFound(error: unknown): boolean {
  return isRecord(error) && error.code === 'ENOENT';
}

function loadedCounts(artifacts: SupportArtifacts): SupportRagLoadedArtifactCounts {
  return {
    triageReports: artifacts.triageReports.length,
    ticketRecords: artifacts.triageReports.length,
    humanReviews: artifacts.humanReviews.length,
    routeCorrections: artifacts.routeCorrections.length,
    replyApprovals: artifacts.replyApprovals.length,
    replyDeliveryPreviews: artifacts.replyDeliveryPreviews.length,
    investigations: artifacts.investigations.length,
    engineeringAutoRuns: artifacts.engineeringAutoRuns.length,
  };
}

async function writeReportArtifacts(
  reportDir: string,
  exportResult: RagAdminSupportExportResult,
  eventsPath: string,
  decisionsPath: string,
  loaded: SupportRagLoadedArtifactCounts
): Promise<void> {
  await fs.mkdir(reportDir, { recursive: true });
  await writeJson(path.join(reportDir, 'export.json'), exportResult);
  await writeJson(path.join(reportDir, 'summary.json'), {
    ok: true,
    generated_at: exportResult.generatedAt,
    export_id: exportResult.exportId,
    events_path: eventsPath,
    decisions_path: decisionsPath,
    metrics: exportResult.metrics,
    loaded,
    evidence_boundary: exportResult.evidenceBoundary,
  });
  await writeJson(path.join(reportDir, 'event-ledger.json'), exportResult.ledger);
  await fs.writeFile(
    path.join(reportDir, 'safe-boundary.md'),
    `${exportResult.evidenceBoundary.map((line) => `- ${line}`).join('\n')}\n`,
    'utf-8'
  );
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(`${filePath}.tmp`, `${JSON.stringify(value, null, 2)}\n`, 'utf-8');
  await fs.rename(`${filePath}.tmp`, filePath);
}

async function writeJsonl(filePath: string, records: readonly unknown[]): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const body = records.map((record) => JSON.stringify(record)).join('\n');
  await fs.writeFile(`${filePath}.tmp`, body.length === 0 ? '' : `${body}\n`, 'utf-8');
  await fs.rename(`${filePath}.tmp`, filePath);
}

function defaultRagDistIndexPath(supportRoot: string): string {
  return path.resolve(supportRoot, '..', '..', 'adaptable-rag', 'dist', 'index.js');
}

function defaultEventsPath(supportRoot: string): string {
  return path.resolve(supportRoot, '..', '..', 'adaptable-rag', '.rag', 'support-knowledge', 'events.jsonl');
}

function parseArgs(args: readonly string[]): SupportRagExportOptions {
  const options: SupportRagExportOptions = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    switch (arg) {
      case '--support-root':
        options.supportRoot = requiredArg(args, ++index, arg);
        break;
      case '--profile':
        options.profilePath = requiredArg(args, ++index, arg);
        break;
      case '--profile-id':
        options.profileId = requiredArg(args, ++index, arg);
        break;
      case '--rag-dist-index':
        options.ragDistIndexPath = requiredArg(args, ++index, arg);
        break;
      case '--events':
        options.eventsPath = requiredArg(args, ++index, arg);
        break;
      case '--decisions':
        options.decisionsPath = requiredArg(args, ++index, arg);
        break;
      case '--report-dir':
        options.reportDir = requiredArg(args, ++index, arg);
        break;
      case '--generated-at':
        options.generatedAt = requiredArg(args, ++index, arg);
        break;
      case '--limit-reports':
        options.limitReports = nonNegativeInteger(requiredArg(args, ++index, arg), arg);
        break;
      default:
        throw new Error(`Unknown RAG support export argument "${arg}"`);
    }
  }
  return options;
}

function requiredArg(args: readonly string[], index: number, arg: string): string {
  const value = args[index];
  if (!value) throw new Error(`${arg} requires a value`);
  return value;
}

function nonNegativeInteger(value: string, arg: string): number {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < 0 || String(parsed) !== value) {
    throw new Error(`${arg} must be a non-negative integer`);
  }
  return parsed;
}

async function main(): Promise<void> {
  const result = await runSupportRagExport(parseArgs(process.argv.slice(2)));
  process.stdout.write(`${JSON.stringify({
    ok: true,
    export_id: result.exportResult.exportId,
    events: result.exportResult.metrics.eventCount,
    processable_events: result.exportResult.metrics.processableEventCount,
    proposed_knowledge_actions: result.exportResult.metrics.proposedKnowledgeActionCount,
    events_path: result.eventsPath,
    decisions_path: result.decisionsPath,
    report_dir: result.reportDir,
    loaded: result.loaded,
  }, null, 2)}\n`);
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
