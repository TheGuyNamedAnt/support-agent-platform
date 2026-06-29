import fs from 'fs/promises';
import path from 'path';
import { NextResponse } from 'next/server';
import type {
  EscalationTarget,
  SupportRouteCorrectionEvent,
  SupportRouteResolution,
  TriageInvestigationHandoff,
  TriageReport,
  TriageReportListItem,
  TriageReview,
  TriageSeverity,
} from '@/lib/triage';
import { normalizeTriageInvestigationArtifact } from '@/lib/triage';
import { artifactPath, localMutationGuard, supportEngineDir } from '@/lib/local-triage-server';
import { buildTicketRecord, type TicketRecord } from '@/lib/ticket-spine';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

interface GroundTruthRecord {
  exported_at: string;
  dataset_source: 'human_review';
  run_id: string;
  trace_id: string;
  prompt_version: string;
  model: string;
  input_source: string;
  report_file: string;
  human_review: {
    review_id: string;
    reviewed_at: string;
    human_review_status: string;
    response_quality_rating?: number;
    marked_for_investigation?: boolean;
    notes?: string;
  };
  original_labels: {
    issue_type: string;
    affected_area: string;
    severity: TriageSeverity;
    escalation_required: boolean;
    escalation_target: EscalationTarget;
  };
  human_labels: {
    issue_type: string;
    affected_area: string;
    severity: TriageSeverity;
    escalation_required: boolean;
    escalation_target: EscalationTarget;
  };
  route_label: {
    route_was_corrected: boolean;
    correction_event_id?: string;
    correction_reason?: string;
    corrected_by?: string;
    previous_queue_id?: string;
    corrected_queue_id: string;
    previous_department_id?: string;
    corrected_department_id: string;
    previous_sla_policy_id?: string;
    corrected_sla_policy_id: string;
    previous_priority?: string;
    corrected_priority: string;
    previous_allowed_action_class?: string;
    corrected_allowed_action_class: string;
    owner_after_review: string;
  };
  sla_label: {
    deadline_kind: string;
    deadline_status: string;
    deadline_at: string;
    minutes_until_deadline: number | null;
    breached: boolean;
    first_response_breached: boolean;
    human_review_breached: boolean;
    escalation_breached: boolean;
  };
  resolution_label: {
    corrected_resolution_status?: string;
    confirmed_resolution_outcome: string;
    accepted_as_resolved: boolean;
    false_deflection: boolean;
    customer_confirmation_needed: boolean;
    response_quality_rating?: number;
    marked_for_investigation: boolean;
  };
  eval_targets: {
    expected_issue_type: string;
    expected_affected_area: string;
    expected_severity: TriageSeverity;
    expected_escalation_required: boolean;
    expected_escalation_target: EscalationTarget;
    expected_route_queue_id: string;
    expected_route_department_id: string;
    expected_owner: string;
    expected_priority: string;
    expected_allowed_action_class: string;
    expected_resolution_outcome: string;
  };
  changed_fields: string[];
  text: {
    title: string;
    customer_summary: string;
    technical_summary: string;
    follow_up_questions: string[];
    customer_response_draft: string;
  };
  investigation_id?: string;
}

interface GroundTruthExportRequest {
  profilePath?: string;
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

async function readDirFiles(dirPath: string): Promise<string[]> {
  try {
    const names = await fs.readdir(dirPath);
    return names.map((name) => path.join(dirPath, name));
  } catch {
    return [];
  }
}

async function readReviews(dir: string, requestedProfilePath?: string): Promise<TriageReview[]> {
  const reviewsPath = await artifactPath(dir, 'human_reviews', requestedProfilePath);
  try {
    const raw = await fs.readFile(reviewsPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as TriageReview)
      .sort((a, b) => new Date(b.reviewed_at).getTime() - new Date(a.reviewed_at).getTime());
  } catch {
    return [];
  }
}

async function readReports(dir: string, requestedProfilePath?: string): Promise<Array<{ filePath: string; createdAt: string; report: TriageReport }>> {
  const files = await readDirFiles(await artifactPath(dir, 'triage_reports', requestedProfilePath));
  const reports = await Promise.all(
    files
      .filter((filePath) => filePath.endsWith('.json'))
      .map(async (filePath) => {
        const [report, stat] = await Promise.all([
          readJsonFile<TriageReport>(filePath),
          fs.stat(filePath).catch(() => null),
        ]);
        return report?.run_id ? { filePath, createdAt: stat?.mtime.toISOString() || new Date().toISOString(), report } : null;
      })
  );
  return reports.filter((item): item is { filePath: string; createdAt: string; report: TriageReport } => Boolean(item));
}

async function readInvestigations(dir: string, requestedProfilePath?: string): Promise<TriageInvestigationHandoff[]> {
  const files = await readDirFiles(await artifactPath(dir, 'investigation_queue', requestedProfilePath));
  const investigations = await Promise.all(
    files
      .filter((filePath) => filePath.endsWith('.json'))
      .map(async (filePath) => normalizeTriageInvestigationArtifact(await readJsonFile<unknown>(filePath)))
  );
  return investigations
    .filter((item): item is TriageInvestigationHandoff => Boolean(item?.run_id))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

async function readRouteCorrections(dir: string, requestedProfilePath?: string): Promise<SupportRouteCorrectionEvent[]> {
  const correctionsPath = await artifactPath(dir, 'route_corrections', requestedProfilePath);
  try {
    const raw = await fs.readFile(correctionsPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as SupportRouteCorrectionEvent)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  } catch {
    return [];
  }
}

function changedFields(report: TriageReport, review: TriageReview, routeCorrection?: SupportRouteCorrectionEvent): string[] {
  const changes: string[] = [];
  if ((review.corrected_issue_type || report.issue_type) !== report.issue_type) changes.push('issue_type');
  if ((review.corrected_affected_area || report.affected_area) !== report.affected_area) changes.push('affected_area');
  if ((review.corrected_severity || report.severity) !== report.severity) changes.push('severity');
  if ((review.corrected_escalation_required ?? report.escalation_required) !== report.escalation_required) changes.push('escalation_required');
  if ((review.corrected_escalation_target || report.escalation_target) !== report.escalation_target) changes.push('escalation_target');
  if ((review.corrected_resolution_status || report.resolution_status) !== report.resolution_status) changes.push('resolution_status');
  if (review.confirmed_resolution_outcome && review.confirmed_resolution_outcome !== 'unknown') changes.push('resolution_outcome');
  if (routeCorrection) {
    changes.push('support_route');
    const previousRoute = routeCorrection.previous_route;
    const nextRoute = routeCorrection.next_route;
    if (!previousRoute || previousRoute.queue.id !== nextRoute.queue.id) changes.push('route_queue');
    if (!previousRoute || previousRoute.department.id !== nextRoute.department.id) changes.push('route_department');
    if (!previousRoute || previousRoute.sla_policy.id !== nextRoute.sla_policy.id) changes.push('route_sla_policy');
    if (!previousRoute || previousRoute.route_to.priority !== nextRoute.route_to.priority) changes.push('route_priority');
    if (routeCorrection.previous_allowed_action_class !== routeCorrection.next_allowed_action_class) changes.push('allowed_action_class');
  }
  return changes;
}

function runTraceKey(runId: string, traceId: string): string {
  return `${runId}:${traceId}`;
}

function currentRoute(report: TriageReport, routeCorrection?: SupportRouteCorrectionEvent): SupportRouteResolution | null {
  return routeCorrection?.next_route || report.support_route || null;
}

function ownerFromRoute(route: SupportRouteResolution | null, fallbackTarget: string): string {
  const routeText = route
    ? `${route.department.id} ${route.department.name} ${route.queue.id} ${route.queue.name}`.toLowerCase()
    : fallbackTarget.toLowerCase();
  if (routeText.includes('engineering') || routeText.includes('product_engineering')) return 'engineering';
  if (routeText.includes('billing')) return 'billing';
  if (routeText.includes('privacy') || routeText.includes('security')) return 'privacy_security';
  if (routeText.includes('app_store') || routeText.includes('store')) return 'app_store_support';
  if (routeText.includes('founder') || routeText.includes('operator')) return 'operator';
  if (routeText.includes('support')) return 'support';
  return 'unknown';
}

function routeLabel(
  report: TriageReport,
  routeCorrection?: SupportRouteCorrectionEvent
): GroundTruthRecord['route_label'] {
  const route = currentRoute(report, routeCorrection);
  const ownerAfterReview = ownerFromRoute(route, report.escalation_target);
  return {
    route_was_corrected: Boolean(routeCorrection),
    correction_event_id: routeCorrection?.event_id,
    correction_reason: routeCorrection?.reason,
    corrected_by: routeCorrection?.actor,
    previous_queue_id: routeCorrection?.previous_route?.queue.id,
    corrected_queue_id: route?.queue.id || '',
    previous_department_id: routeCorrection?.previous_route?.department.id,
    corrected_department_id: route?.department.id || '',
    previous_sla_policy_id: routeCorrection?.previous_route?.sla_policy.id,
    corrected_sla_policy_id: route?.sla_policy.id || '',
    previous_priority: routeCorrection?.previous_suggested_internal_priority || routeCorrection?.previous_route?.route_to.priority,
    corrected_priority: routeCorrection?.next_suggested_internal_priority || route?.route_to.priority || report.suggested_internal_priority,
    previous_allowed_action_class: routeCorrection?.previous_allowed_action_class,
    corrected_allowed_action_class: routeCorrection?.next_allowed_action_class || route?.route_to.allowed_action_class || report.allowed_action_class,
    owner_after_review: ownerAfterReview,
  };
}

function slaLabel(ticket: TicketRecord): GroundTruthRecord['sla_label'] {
  const reviewControl = ticket.review_control;
  const sla = ticket.sla;
  return {
    deadline_kind: reviewControl.deadline_kind,
    deadline_status: reviewControl.deadline_status,
    deadline_at: reviewControl.deadline_at,
    minutes_until_deadline: reviewControl.minutes_until_deadline,
    breached: reviewControl.deadline_status === 'breached' ||
      Boolean(sla?.first_response_breached || sla?.human_review_breached || sla?.escalation_breached),
    first_response_breached: Boolean(sla?.first_response_breached),
    human_review_breached: Boolean(sla?.human_review_breached),
    escalation_breached: Boolean(sla?.escalation_breached),
  };
}

function resolutionLabel(review: TriageReview): GroundTruthRecord['resolution_label'] {
  const outcome = review.confirmed_resolution_outcome || 'unknown';
  return {
    corrected_resolution_status: review.corrected_resolution_status,
    confirmed_resolution_outcome: outcome,
    accepted_as_resolved: outcome === 'resolved',
    false_deflection: Boolean(review.false_deflection),
    customer_confirmation_needed: Boolean(review.customer_confirmation_needed),
    response_quality_rating: review.response_quality_rating,
    marked_for_investigation: Boolean(review.marked_for_investigation),
  };
}

export async function POST(request: Request) {
  const blocked = localMutationGuard(request);
  if (blocked) return blocked;

  const input = await request.json().catch(() => ({})) as GroundTruthExportRequest;
  const profilePath = input.profilePath?.trim();
  const dir = supportEngineDir();
  const exportedAt = new Date().toISOString();
  const [reports, reviews, investigations, routeCorrections] = await Promise.all([
    readReports(dir, profilePath),
    readReviews(dir, profilePath),
    readInvestigations(dir, profilePath),
    readRouteCorrections(dir, profilePath),
  ]);

  const latestReviewByRunId = new Map<string, TriageReview>();
  for (const review of reviews) {
    const key = runTraceKey(review.run_id, review.trace_id);
    if (!latestReviewByRunId.has(key)) latestReviewByRunId.set(key, review);
  }

  const latestInvestigationByRunId = new Map<string, TriageInvestigationHandoff>();
  for (const investigation of investigations) {
    const key = runTraceKey(investigation.run_id, investigation.trace_id);
    if (!latestInvestigationByRunId.has(key)) {
      latestInvestigationByRunId.set(key, investigation);
    }
  }

  const latestRouteCorrectionByRunId = new Map<string, SupportRouteCorrectionEvent>();
  for (const event of routeCorrections) {
    const key = runTraceKey(event.run_id, event.trace_id);
    if (!latestRouteCorrectionByRunId.has(key)) {
      latestRouteCorrectionByRunId.set(key, event);
    }
  }

  const records: GroundTruthRecord[] = reports
    .flatMap(({ filePath, createdAt, report }) => {
      const key = runTraceKey(report.run_id, report.trace_id);
      const review = latestReviewByRunId.get(key);
      if (!review) return [];
      const latestInvestigation = latestInvestigationByRunId.get(key);
      const latestRouteCorrection = latestRouteCorrectionByRunId.get(key);
      const listItem: TriageReportListItem = {
        file_name: path.basename(filePath),
        file_path: filePath,
        created_at: createdAt,
        report,
        latest_review: review,
        latest_route_correction: latestRouteCorrection,
        latest_investigation: latestInvestigation,
      };
      const ticket = buildTicketRecord(listItem, { profilePath: review.profile_path || profilePath || '' });
      const route = currentRoute(report, latestRouteCorrection);
      const routeLabels = routeLabel(report, latestRouteCorrection);
      const resolutionLabels = resolutionLabel(review);

      const record: GroundTruthRecord = {
        exported_at: exportedAt,
        dataset_source: 'human_review',
        run_id: report.run_id,
        trace_id: report.trace_id,
        prompt_version: report.prompt_version,
        model: report.model,
        input_source: report.input_source,
        report_file: filePath,
        human_review: {
          review_id: review.review_id,
          reviewed_at: review.reviewed_at,
          human_review_status: review.human_review_status,
          response_quality_rating: review.response_quality_rating,
          marked_for_investigation: review.marked_for_investigation,
          notes: review.notes,
        },
        original_labels: {
          issue_type: report.issue_type,
          affected_area: report.affected_area,
          severity: report.severity,
          escalation_required: report.escalation_required,
          escalation_target: report.escalation_target,
        },
        human_labels: {
          issue_type: review.corrected_issue_type || report.issue_type,
          affected_area: review.corrected_affected_area || report.affected_area,
          severity: review.corrected_severity || report.severity,
          escalation_required: review.corrected_escalation_required ?? report.escalation_required,
          escalation_target: review.corrected_escalation_target || report.escalation_target,
        },
        route_label: routeLabels,
        sla_label: slaLabel(ticket),
        resolution_label: resolutionLabels,
        eval_targets: {
          expected_issue_type: review.corrected_issue_type || report.issue_type,
          expected_affected_area: review.corrected_affected_area || report.affected_area,
          expected_severity: review.corrected_severity || report.severity,
          expected_escalation_required: review.corrected_escalation_required ?? report.escalation_required,
          expected_escalation_target: review.corrected_escalation_target || report.escalation_target,
          expected_route_queue_id: route?.queue.id || '',
          expected_route_department_id: route?.department.id || '',
          expected_owner: routeLabels.owner_after_review,
          expected_priority: route?.route_to.priority || report.suggested_internal_priority,
          expected_allowed_action_class: route?.route_to.allowed_action_class || report.allowed_action_class,
          expected_resolution_outcome: resolutionLabels.confirmed_resolution_outcome,
        },
        changed_fields: changedFields(report, review, latestRouteCorrection),
        text: {
          title: report.title,
          customer_summary: report.customer_summary,
          technical_summary: report.technical_summary,
          follow_up_questions: report.follow_up_questions,
          customer_response_draft: report.customer_response_draft,
        },
        investigation_id: latestInvestigation?.investigation_id,
      };
      return [record];
    });

  const outputPath = await artifactPath(dir, 'ground_truth_labels', profilePath);
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, records.map((record) => JSON.stringify(record)).join('\n') + (records.length ? '\n' : ''), 'utf-8');

  return NextResponse.json({
    exported_at: exportedAt,
    file_path: outputPath,
    records: records.length,
    route_correction_records: records.filter((record) => record.route_label.route_was_corrected).length,
    resolution_label_records: records.filter((record) => record.resolution_label.confirmed_resolution_outcome !== 'unknown').length,
    sla_breached_records: records.filter((record) => record.sla_label.breached).length,
  });
}
