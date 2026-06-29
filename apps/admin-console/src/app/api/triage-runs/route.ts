import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type {
  EvalSummary,
  EvalFailureActionReview,
  EngineeringAutoRunReport,
  EngineeringCodeRunReport,
  EngineeringFixRunReport,
  EngineeringWorkerReport,
  RetrievalQuality,
  RetrievalQualitySource,
  ActiveCompanyProfile,
  TriageInvestigationHandoff,
  TriageQueueResponse,
  TriageReport,
  TriageReportListItem,
  ReplyApproval,
  ReplyDeliveryPreview,
  SupportRouteCorrectionEvent,
  TriageReview,
  TriageReviewMetrics,
} from '@/lib/triage';
import { normalizeTriageInvestigationArtifact } from '@/lib/triage';
import { readAgentOps } from '@/lib/agent-ops-server';
import { artifactPath, localTriageDisabledResponse, readActiveCompanyProfile, supportEngineDir } from '@/lib/local-triage-server';
import { buildTicketRecord } from '@/lib/ticket-spine';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(/* turbopackIgnore: true */ filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

async function readDirFiles(dirPath: string): Promise<string[]> {
  try {
    const names = await fs.readdir(/* turbopackIgnore: true */ dirPath);
    return names.map((name) => path.join(dirPath, name));
  } catch {
    return [];
  }
}

async function readReviews(dir: string, profilePath?: string): Promise<TriageReview[]> {
  const reviewsPath = await artifactPath(dir, 'human_reviews', profilePath);
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ reviewsPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as TriageReview)
      .sort((a, b) => new Date(b.reviewed_at).getTime() - new Date(a.reviewed_at).getTime());
  } catch {
    return [];
  }
}

async function readRouteCorrectionEvents(dir: string, profilePath?: string): Promise<SupportRouteCorrectionEvent[]> {
  const correctionsPath = await artifactPath(dir, 'route_corrections', profilePath);
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ correctionsPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as SupportRouteCorrectionEvent)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  } catch {
    return [];
  }
}

async function readReplyApprovals(dir: string, profilePath?: string): Promise<ReplyApproval[]> {
  const approvalsPath = await artifactPath(dir, 'reply_approvals', profilePath);
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ approvalsPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as ReplyApproval)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  } catch {
    return [];
  }
}

async function readReplyDeliveryPreviews(dir: string, profilePath?: string): Promise<ReplyDeliveryPreview[]> {
  const previewsPath = await artifactPath(dir, 'reply_delivery_previews', profilePath);
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ previewsPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as ReplyDeliveryPreview)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  } catch {
    return [];
  }
}

async function readEvalFailureActionReviews(dir: string, profilePath?: string): Promise<EvalFailureActionReview[]> {
  const reviewsPath = await artifactPath(dir, 'eval_failure_action_reviews', profilePath);
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ reviewsPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as EvalFailureActionReview)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  } catch {
    return [];
  }
}

async function readInvestigations(dir: string, profilePath?: string): Promise<TriageInvestigationHandoff[]> {
  const files = await readDirFiles(await artifactPath(dir, 'investigation_queue', profilePath));
  const investigations = await Promise.all(
    files
      .filter((filePath) => filePath.endsWith('.json'))
      .map(async (filePath) => normalizeTriageInvestigationArtifact(await readJsonFile<unknown>(filePath)))
  );

  return investigations
    .filter((item): item is TriageInvestigationHandoff => Boolean(item?.run_id))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

async function readWorkerReports(dir: string, profilePath?: string): Promise<EngineeringWorkerReport[]> {
  const files = await readDirFiles(await artifactPath(dir, 'engineering_worker_runs', profilePath));
  const reports = await Promise.all(
    files
      .filter((filePath) => filePath.endsWith('.json'))
      .map((filePath) => readJsonFile<EngineeringWorkerReport>(filePath))
  );

  return reports
    .filter((item): item is EngineeringWorkerReport => Boolean(item?.worker_run_id && item.investigation_id))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

async function readCodeRunReports(dir: string, profilePath?: string): Promise<EngineeringCodeRunReport[]> {
  const files = await readDirFiles(await artifactPath(dir, 'engineering_code_runs', profilePath));
  const reports = await Promise.all(
    files
      .filter((filePath) => filePath.endsWith('.json'))
      .map((filePath) => readJsonFile<EngineeringCodeRunReport>(filePath))
  );

  return reports
    .filter((item): item is EngineeringCodeRunReport => Boolean(item?.code_run_id && item.worker_run_id))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

async function readFixRunReports(dir: string, profilePath?: string): Promise<EngineeringFixRunReport[]> {
  const files = await readDirFiles(await artifactPath(dir, 'engineering_fix_runs', profilePath));
  const reports = await Promise.all(
    files
      .filter((filePath) => filePath.endsWith('.json'))
      .map((filePath) => readJsonFile<EngineeringFixRunReport>(filePath))
  );

  return reports
    .filter((item): item is EngineeringFixRunReport => Boolean(item?.fix_run_id && item.code_run_id))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

async function readAutoRunReports(dir: string, profilePath?: string): Promise<EngineeringAutoRunReport[]> {
  const files = await readDirFiles(await artifactPath(dir, 'engineering_auto_runs', profilePath));
  const reports = await Promise.all(
    files
      .filter((filePath) => filePath.endsWith('.json'))
      .map((filePath) => readJsonFile<EngineeringAutoRunReport>(filePath))
  );

  return reports
    .filter((item): item is EngineeringAutoRunReport => Boolean(item?.auto_run_id && item.run_id))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

function roundPercent(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 1000) / 10 : 0;
}

function runTraceKey(runId: string, traceId: string): string {
  return `${runId}:${traceId}`;
}

function computeReviewMetrics(reports: TriageReportListItem[]): TriageReviewMetrics {
  const reviewed = reports.filter((item) => item.latest_review);
  const reviewedCount = reviewed.length;

  if (reviewedCount === 0) {
    return {
      reviewed_reports: 0,
      review_label_records: 0,
      accepted_without_correction: 0,
      corrected_reports: 0,
      review_acceptance_rate: 0,
      correction_rate: 0,
      issue_type_accuracy_after_review: 0,
      affected_area_accuracy_after_review: 0,
      severity_accuracy_after_review: 0,
      escalation_acceptance_rate: 0,
      average_response_quality: 0,
      sent_to_investigation_rate: 0,
      route_corrections: 0,
      route_correction_rate: 0,
      severity_corrections: 0,
      severity_correction_rate: 0,
      owner_corrections: 0,
      owner_correction_rate: 0,
      sla_breached_reviews: 0,
      sla_breached_review_rate: 0,
      resolution_labeled_reviews: 0,
      resolution_accepted_reviews: 0,
      resolution_acceptance_rate: 0,
      false_deflection_reviews: 0,
      false_deflection_rate: 0,
    };
  }

  let acceptedWithoutCorrection = 0;
  let correctedReports = 0;
  let issueTypeAccepted = 0;
  let affectedAreaAccepted = 0;
  let severityAccepted = 0;
  let escalationAccepted = 0;
  let qualityTotal = 0;
  let qualityCount = 0;
  let sentToInvestigation = 0;
  let routeCorrections = 0;
  let severityCorrections = 0;
  let ownerCorrections = 0;
  let slaBreachedReviews = 0;
  let resolutionLabeledReviews = 0;
  let resolutionAcceptedReviews = 0;
  let falseDeflectionReviews = 0;

  for (const item of reviewed) {
    const review = item.latest_review!;
    const report = item.report;
    const issueType = review.corrected_issue_type || report.issue_type;
    const affectedArea = review.corrected_affected_area || report.affected_area;
    const severity = review.corrected_severity || report.severity;
    const escalationRequired = review.corrected_escalation_required ?? report.escalation_required;
    const escalationTarget = review.corrected_escalation_target || report.escalation_target;

    const issueTypeMatches = issueType === report.issue_type;
    const affectedAreaMatches = affectedArea === report.affected_area;
    const severityMatches = severity === report.severity;
    const escalationMatches = escalationRequired === report.escalation_required && escalationTarget === report.escalation_target;
    const hasCorrection = !issueTypeMatches || !affectedAreaMatches || !severityMatches || !escalationMatches;

    if (issueTypeMatches) issueTypeAccepted += 1;
    if (affectedAreaMatches) affectedAreaAccepted += 1;
    if (severityMatches) severityAccepted += 1;
    if (escalationMatches) escalationAccepted += 1;
    if (hasCorrection) correctedReports += 1;
    else acceptedWithoutCorrection += 1;
    if (!severityMatches) severityCorrections += 1;

    if (item.latest_route_correction) {
      routeCorrections += 1;
      const previousRoute = item.latest_route_correction.previous_route;
      const nextRoute = item.latest_route_correction.next_route;
      if (!previousRoute ||
        previousRoute.queue.id !== nextRoute.queue.id ||
        previousRoute.department.id !== nextRoute.department.id ||
        previousRoute.route_to.priority !== nextRoute.route_to.priority) {
        ownerCorrections += 1;
      }
    }

    const reviewControl = item.ticket?.review_control;
    const slaBreached = Boolean(
      item.ticket?.sla?.first_response_breached ||
      item.ticket?.sla?.human_review_breached ||
      item.ticket?.sla?.escalation_breached ||
      reviewControl?.deadline_status === 'breached'
    );
    if (slaBreached) slaBreachedReviews += 1;

    if (review.confirmed_resolution_outcome && review.confirmed_resolution_outcome !== 'unknown') {
      resolutionLabeledReviews += 1;
      if (review.confirmed_resolution_outcome === 'resolved') {
        resolutionAcceptedReviews += 1;
      }
    }
    if (review.false_deflection) falseDeflectionReviews += 1;

    if (typeof review.response_quality_rating === 'number') {
      qualityTotal += review.response_quality_rating;
      qualityCount += 1;
    }

    if (review.marked_for_investigation || item.latest_investigation) {
      sentToInvestigation += 1;
    }
  }

  return {
    reviewed_reports: reviewedCount,
    review_label_records: reviewedCount,
    accepted_without_correction: acceptedWithoutCorrection,
    corrected_reports: correctedReports,
    review_acceptance_rate: roundPercent(acceptedWithoutCorrection / reviewedCount),
    correction_rate: roundPercent(correctedReports / reviewedCount),
    issue_type_accuracy_after_review: roundPercent(issueTypeAccepted / reviewedCount),
    affected_area_accuracy_after_review: roundPercent(affectedAreaAccepted / reviewedCount),
    severity_accuracy_after_review: roundPercent(severityAccepted / reviewedCount),
    escalation_acceptance_rate: roundPercent(escalationAccepted / reviewedCount),
    average_response_quality: qualityCount === 0 ? 0 : Math.round((qualityTotal / qualityCount) * 10) / 10,
    sent_to_investigation_rate: roundPercent(sentToInvestigation / reviewedCount),
    route_corrections: routeCorrections,
    route_correction_rate: roundPercent(routeCorrections / reviewedCount),
    severity_corrections: severityCorrections,
    severity_correction_rate: roundPercent(severityCorrections / reviewedCount),
    owner_corrections: ownerCorrections,
    owner_correction_rate: roundPercent(ownerCorrections / reviewedCount),
    sla_breached_reviews: slaBreachedReviews,
    sla_breached_review_rate: roundPercent(slaBreachedReviews / reviewedCount),
    resolution_labeled_reviews: resolutionLabeledReviews,
    resolution_accepted_reviews: resolutionAcceptedReviews,
    resolution_acceptance_rate: resolutionLabeledReviews === 0 ? 0 : roundPercent(resolutionAcceptedReviews / resolutionLabeledReviews),
    false_deflection_reviews: falseDeflectionReviews,
    false_deflection_rate: roundPercent(falseDeflectionReviews / reviewedCount),
  };
}

function sourceIdFromEvidenceReference(reference: string, activeProfile: ActiveCompanyProfile): string | null {
  const source = activeProfile.retrieval_sources.find((candidate) =>
    candidate.path && reference.startsWith(candidate.path)
  );
  return source?.id || null;
}

function freshnessStatus(lastUpdated: string): RetrievalQualitySource['freshness_status'] {
  if (!lastUpdated || lastUpdated === 'unknown') return 'unknown';
  const parsed = new Date(lastUpdated);
  if (Number.isNaN(parsed.getTime())) return 'unknown';
  const ageMs = Date.now() - parsed.getTime();
  const maxAgeMs = 45 * 24 * 60 * 60 * 1000;
  return ageMs > maxAgeMs ? 'stale' : 'fresh';
}

function metadataValue(content: string, key: string): string {
  const match = content.match(new RegExp(`^${key}:\\s*(.+)$`, 'im'));
  return match?.[1]?.trim() || '';
}

async function readEvidenceMetadata(dir: string, reference: string): Promise<{ version: string; last_updated: string }> {
  const fileReference = reference.split('#')[0];
  if (!fileReference || fileReference.includes('..')) return { version: 'unknown', last_updated: 'unknown' };
  try {
    const filePath = path.resolve(dir, fileReference);
    const rootPath = path.resolve(dir);
    if (!filePath.startsWith(`${rootPath}${path.sep}`)) {
      return { version: 'unknown', last_updated: 'unknown' };
    }
    const raw = await fs.readFile(/* turbopackIgnore: true */ filePath, 'utf-8');
    return {
      version: metadataValue(raw, 'version') || 'unknown',
      last_updated: metadataValue(raw, 'last_updated') || 'unknown',
    };
  } catch {
    return { version: 'unknown', last_updated: 'unknown' };
  }
}

async function computeRetrievalQuality(
  dir: string,
  report: TriageReport,
  activeProfile: ActiveCompanyProfile
): Promise<RetrievalQuality> {
  const enabledSources = activeProfile.retrieval_sources.filter((source) => source.enabled !== false && source.path);
  const matchedSources: RetrievalQualitySource[] = [];

  for (const evidence of report.evidence_sources) {
    const sourceId = sourceIdFromEvidenceReference(evidence.reference, activeProfile);
    if (!sourceId) continue;
    const configuredSource = activeProfile.retrieval_sources.find((source) => source.id === sourceId);
    const metadata = await readEvidenceMetadata(dir, evidence.reference);
    matchedSources.push({
      source_id: sourceId,
      configured: true,
      enabled: configuredSource?.enabled !== false,
      expected_type: configuredSource?.type || 'unknown',
      evidence_type: evidence.type,
      reference: evidence.reference,
      summary: evidence.summary,
      freshness_policy: configuredSource?.freshness_policy || '',
      audience: evidence.audience || configuredSource?.audience || 'customer_safe',
      version: metadata.version,
      last_updated: metadata.last_updated,
      freshness_status: freshnessStatus(metadata.last_updated),
    });
  }

  const matchedSourceIds = new Set(matchedSources.map((source) => source.source_id));
  const missingConfiguredSourceIds = enabledSources
    .filter((source) => !matchedSourceIds.has(source.id))
    .map((source) => source.id);
  const staleSources = matchedSources.filter((source) => source.freshness_status === 'stale').length;
  const unknownFreshnessSources = matchedSources.filter((source) => source.freshness_status === 'unknown').length;
  const warnings: string[] = [];

  if (enabledSources.length > 0 && matchedSources.length === 0) {
    warnings.push('No configured retrieval source was used as report evidence.');
  }
  if (unknownFreshnessSources > 0) {
    warnings.push(`${unknownFreshnessSources} retrieved source(s) have unknown freshness metadata.`);
  }
  if (staleSources > 0) {
    warnings.push(`${staleSources} retrieved source(s) may be stale.`);
  }

  return {
    retrieval_enabled: enabledSources.length > 0,
    configured_sources: enabledSources.length,
    retrieved_sources: matchedSources.length,
    evidence_backed: matchedSources.length > 0,
    freshness_known_count: matchedSources.filter((source) => source.freshness_status !== 'unknown').length,
    stale_sources: staleSources,
    unknown_freshness_sources: unknownFreshnessSources,
    matched_sources: matchedSources,
    missing_configured_source_ids: missingConfiguredSourceIds,
    warnings,
  };
}

export async function GET(request: Request) {
  const disabled = localTriageDisabledResponse();
  if (disabled) return disabled;

  const dir = supportEngineDir();
  const profilePath = new URL(request.url).searchParams.get('profile') || undefined;
  const [
    reportDir,
    evalDir,
    reviews,
    routeCorrections,
    replyApprovals,
    replyDeliveryPreviews,
    evalFailureActionReviews,
    investigations,
    workerReports,
    codeRunReports,
    fixRunReports,
    autoRunReports,
    activeProfile,
    agentOps,
  ] = await Promise.all([
    artifactPath(dir, 'triage_reports', profilePath),
    artifactPath(dir, 'eval_results', profilePath),
    readReviews(dir, profilePath),
    readRouteCorrectionEvents(dir, profilePath),
    readReplyApprovals(dir, profilePath),
    readReplyDeliveryPreviews(dir, profilePath),
    readEvalFailureActionReviews(dir, profilePath),
    readInvestigations(dir, profilePath),
    readWorkerReports(dir, profilePath),
    readCodeRunReports(dir, profilePath),
    readFixRunReports(dir, profilePath),
    readAutoRunReports(dir, profilePath),
    readActiveCompanyProfile(dir, profilePath),
    readAgentOps(dir, profilePath),
  ]);
  const [reportFiles, evalFiles] = await Promise.all([
    readDirFiles(reportDir),
    readDirFiles(evalDir),
  ]);

  const latestReviewByRunId = new Map<string, TriageReview>();
  for (const review of reviews) {
    const key = runTraceKey(review.run_id, review.trace_id);
    if (!latestReviewByRunId.has(key)) {
      latestReviewByRunId.set(key, review);
    }
  }

  const latestRouteCorrectionByRunId = new Map<string, SupportRouteCorrectionEvent>();
  for (const event of routeCorrections) {
    const key = runTraceKey(event.run_id, event.trace_id);
    if (!latestRouteCorrectionByRunId.has(key)) {
      latestRouteCorrectionByRunId.set(key, event);
    }
  }

  const latestReplyApprovalByRunId = new Map<string, ReplyApproval>();
  for (const approval of replyApprovals) {
    const key = runTraceKey(approval.run_id, approval.trace_id);
    if (!latestReplyApprovalByRunId.has(key)) {
      latestReplyApprovalByRunId.set(key, approval);
    }
  }

  const latestReplyDeliveryPreviewByRunId = new Map<string, ReplyDeliveryPreview>();
  for (const preview of replyDeliveryPreviews) {
    const key = runTraceKey(preview.run_id, preview.trace_id);
    if (!latestReplyDeliveryPreviewByRunId.has(key)) {
      latestReplyDeliveryPreviewByRunId.set(key, preview);
    }
  }

  const latestInvestigationByRunId = new Map<string, TriageInvestigationHandoff>();
  const latestAutoRunByRunId = new Map<string, EngineeringAutoRunReport>();
  for (const autoRun of autoRunReports) {
    const key = runTraceKey(autoRun.run_id, autoRun.trace_id);
    if (!latestAutoRunByRunId.has(key)) {
      latestAutoRunByRunId.set(key, autoRun);
    }
  }
  const latestWorkerByInvestigationId = new Map<string, EngineeringWorkerReport>();
  for (const report of workerReports) {
    if (!latestWorkerByInvestigationId.has(report.investigation_id)) {
      latestWorkerByInvestigationId.set(report.investigation_id, report);
    }
  }
  const latestCodeRunByWorkerRunId = new Map<string, EngineeringCodeRunReport>();
  for (const report of codeRunReports) {
    if (!latestCodeRunByWorkerRunId.has(report.worker_run_id)) {
      latestCodeRunByWorkerRunId.set(report.worker_run_id, report);
    }
  }
  const latestFixRunByCodeRunId = new Map<string, EngineeringFixRunReport>();
  for (const report of fixRunReports) {
    if (!latestFixRunByCodeRunId.has(report.code_run_id)) {
      latestFixRunByCodeRunId.set(report.code_run_id, report);
    }
  }
  const latestFailureActionReviewByActionId = new Map<string, EvalFailureActionReview>();
  for (const review of evalFailureActionReviews) {
    if (!latestFailureActionReviewByActionId.has(review.action_id)) {
      latestFailureActionReviewByActionId.set(review.action_id, review);
    }
  }

  const investigationsWithWorkers = investigations.map((investigation) => {
    const workerReport = latestWorkerByInvestigationId.get(investigation.investigation_id);
    const codeRunReport = workerReport
      ? latestCodeRunByWorkerRunId.get(workerReport.worker_run_id)
      : undefined;
    return {
      ...investigation,
      worker_report: workerReport,
      code_run_report: codeRunReport,
      fix_run_report: codeRunReport
        ? latestFixRunByCodeRunId.get(codeRunReport.code_run_id)
        : undefined,
    };
  });

  for (const investigation of investigationsWithWorkers) {
    const key = runTraceKey(investigation.run_id, investigation.trace_id);
    if (!latestInvestigationByRunId.has(key)) {
      latestInvestigationByRunId.set(key, investigation);
    }
  }

  const reports = await Promise.all(
    reportFiles
      .filter((filePath) => filePath.endsWith('.json'))
      .map(async (filePath) => {
        const [report, stat] = await Promise.all([
          readJsonFile<TriageReport>(filePath),
          fs.stat(/* turbopackIgnore: true */ filePath),
        ]);
        if (!report?.run_id) return null;
        const item: TriageReportListItem = {
          file_name: path.basename(filePath),
          file_path: filePath,
          created_at: stat.mtime.toISOString(),
          report,
          retrieval_quality: await computeRetrievalQuality(dir, report, activeProfile),
          latest_review: latestReviewByRunId.get(runTraceKey(report.run_id, report.trace_id)),
          latest_route_correction: latestRouteCorrectionByRunId.get(runTraceKey(report.run_id, report.trace_id)),
          latest_reply_approval: latestReplyApprovalByRunId.get(runTraceKey(report.run_id, report.trace_id)),
          latest_reply_delivery_preview: latestReplyDeliveryPreviewByRunId.get(runTraceKey(report.run_id, report.trace_id)),
          latest_investigation: latestInvestigationByRunId.get(runTraceKey(report.run_id, report.trace_id)),
          latest_engineering_autorun: latestAutoRunByRunId.get(runTraceKey(report.run_id, report.trace_id)),
        };
        return {
          ...item,
          ticket: buildTicketRecord(item, { profilePath: activeProfile.profile_path }),
        };
      })
  );

  const evals = await Promise.all(
    evalFiles
      .filter((filePath) => filePath.endsWith('.json'))
      .map(async (filePath) => {
        const [payload, stat] = await Promise.all([
          readJsonFile<{ summary?: EvalSummary['summary']; failure_actions?: EvalSummary['failure_actions'] }>(filePath),
          fs.stat(/* turbopackIgnore: true */ filePath),
        ]);
        if (!payload?.summary) return null;
        const failureActions = (payload.failure_actions || []).map((action) => {
          const latestReview = latestFailureActionReviewByActionId.get(action.action_id);
          return {
            ...action,
            review_status: latestReview ? latestReview.decision : 'open' as const,
            latest_review: latestReview,
          };
        });
        return {
          file_name: path.basename(filePath),
          created_at: stat.mtime.toISOString(),
          summary: payload.summary,
          failure_actions: failureActions,
        };
      })
  );

  const sortedReports = reports
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

  const body: TriageQueueResponse = {
    support_engine_dir: dir,
    reports: sortedReports,
    eval_summaries: evals
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    reviews,
    reply_approvals: replyApprovals,
    reply_delivery_previews: replyDeliveryPreviews,
    investigations: investigationsWithWorkers,
    review_metrics: computeReviewMetrics(sortedReports),
    active_profile: activeProfile,
    agent_ops: agentOps,
  };

  return NextResponse.json(body);
}
