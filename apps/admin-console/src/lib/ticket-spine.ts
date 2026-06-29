import type {
  EngineeringAutoRunReport,
  TriageReportListItem,
  TriageSeverity,
} from '@/lib/triage';

export type TicketLifecycleState =
  | 'untriaged'
  | 'triaged'
  | 'ai_handling'
  | 'waiting_customer'
  | 'needs_review'
  | 'escalated'
  | 'engineering_investigation'
  | 'fix_ready_for_review'
  | 'resolved'
  | 'reopened'
  | 'blocked';

export type TicketStage =
  | 'intake'
  | 'triage'
  | 'ai_resolution'
  | 'human_review'
  | 'engineering'
  | 'resolution';

export type TicketOwner =
  | 'ai_agent'
  | 'operator'
  | 'customer'
  | 'engineering'
  | 'billing'
  | 'privacy_security'
  | 'app_store_support'
  | 'support'
  | 'unknown';

export type TicketTimelineStatus = 'complete' | 'active' | 'pending' | 'blocked';
export type TicketReviewDeadlineStatus = 'none' | 'on_track' | 'due_soon' | 'breached';
export type TicketReviewRouteStatus = 'routed' | 'fallback_route' | 'missing_route';
export type TicketReviewDeadlineKind = 'none' | 'first_response' | 'human_review' | 'escalation';

export interface TicketTimelineEvent {
  event_id: string;
  label: string;
  status: TicketTimelineStatus;
  occurred_at: string;
  actor: TicketOwner | 'system';
  detail: string;
}

export interface TicketSlaClock {
  policy_id: string;
  policy_name: string;
  first_response_due_at: string;
  human_review_due_at: string;
  escalation_due_at: string;
  first_response_breached: boolean;
  human_review_breached: boolean;
  escalation_breached: boolean;
}

export interface TicketRecord {
  schema_version: 'ticket-spine-v0.1.0';
  ticket_id: string;
  profile_path: string;
  created_at: string;
  updated_at: string;
  state: TicketLifecycleState;
  stage: TicketStage;
  state_reason: string;
  current_owner: TicketOwner;
  title: string;
  issue_type: string;
  affected_area: string;
  severity: TriageSeverity;
  priority: string;
  platform: string;
  customer_summary: string;
  external_ids: {
    run_id: string;
    trace_id: string;
  };
  queue: {
    id: string;
    name: string;
    department_id: string;
    department_name: string;
  } | null;
  flags: {
    ai_resolvable: boolean;
    waiting_on_customer: boolean;
    needs_human_review: boolean;
    escalation_required: boolean;
    engineering_candidate: boolean;
    fix_ready_for_review: boolean;
    final_review_required: boolean;
    privacy_or_data_risk: boolean;
    trust_or_safety_risk: boolean;
    known_issue_related: boolean;
    duplicate_possible: boolean;
    customer_reply_ready: boolean;
    customer_reply_blocked: boolean;
    draft_needs_review: boolean;
    customer_reply_approved: boolean;
    customer_reply_held: boolean;
    customer_delivery_preview_ready: boolean;
    customer_delivery_send_disabled: boolean;
  };
  latest_artifacts: {
    review_id: string;
    reply_approval_id: string;
    reply_delivery_preview_id: string;
    investigation_id: string;
    engineering_auto_run_id: string;
    worker_run_id: string;
    code_run_id: string;
    fix_run_id: string;
  };
  sla: TicketSlaClock | null;
  next_action: {
    label: string;
    owner: TicketOwner;
    due_at: string;
    reason: string;
  };
  review_control: {
    owner: TicketOwner;
    queue_id: string;
    queue_name: string;
    department_id: string;
    department_name: string;
    route_status: TicketReviewRouteStatus;
    sla_policy_id: string;
    sla_policy_name: string;
    deadline_kind: TicketReviewDeadlineKind;
    deadline_at: string;
    deadline_status: TicketReviewDeadlineStatus;
    minutes_until_deadline: number | null;
    human_review_required: boolean;
    route_correction_required: boolean;
    reason: string;
  };
  timeline: TicketTimelineEvent[];
}

interface BuildTicketRecordOptions {
  profilePath?: string;
  now?: Date;
}

export interface LiveSupportIntakeSource {
  conversation_id: string;
  feedback_id: string;
  user_hash: string;
  status: 'open' | 'waiting_user' | 'waiting_admin' | 'closed' | string;
  admin_priority: 'high' | 'normal' | 'low' | string;
  created_at: string;
  updated_at: string;
  last_message_at: string | null;
  unread_count: number;
  chat_enabled: boolean;
  feedback_title?: string;
  feedback_description?: string;
  app_version?: string;
  device_info?: string;
  diagnostic_report?: string;
  platform?: string;
  latest_customer_message?: string;
  latest_customer_message_at?: string;
  message_count?: number;
}

function addMinutes(isoDate: string, minutes: number | undefined): string {
  const createdAt = new Date(isoDate);
  if (Number.isNaN(createdAt.getTime()) || typeof minutes !== 'number') return '';
  return new Date(createdAt.getTime() + minutes * 60 * 1000).toISOString();
}

function isPast(isoDate: string, now: Date): boolean {
  if (!isoDate) return false;
  const dueAt = new Date(isoDate);
  return !Number.isNaN(dueAt.getTime()) && dueAt.getTime() < now.getTime();
}

function minutesUntil(isoDate: string, now: Date): number | null {
  if (!isoDate) return null;
  const dueAt = new Date(isoDate);
  if (Number.isNaN(dueAt.getTime())) return null;
  return Math.ceil((dueAt.getTime() - now.getTime()) / 60000);
}

function reportResolutionMode(item: TriageReportListItem): string {
  if (item.report.resolution_mode) return item.report.resolution_mode;
  if (item.report.escalation_required) {
    return item.report.status === 'ready_for_investigation' ? 'needs_investigation' : 'needs_human';
  }
  if (item.report.follow_up_questions.length > 0 || item.report.missing_information.length > 0) {
    return 'ask_follow_up';
  }
  return 'answer_now';
}

function isAiResolvable(item: TriageReportListItem): boolean {
  if (typeof item.report.deflection_eligible === 'boolean') return item.report.deflection_eligible;
  const mode = reportResolutionMode(item);
  return !item.report.escalation_required && (mode === 'answer_now' || mode === 'ask_follow_up');
}

function ownerFromEscalationTarget(target: string): TicketOwner {
  const normalized = target.toLowerCase();
  if (normalized.includes('engineering')) return 'engineering';
  if (normalized.includes('billing')) return 'billing';
  if (normalized.includes('privacy') || normalized.includes('security')) return 'privacy_security';
  if (normalized.includes('store') || normalized.includes('app_store')) return 'app_store_support';
  if (normalized.includes('operator') || normalized.includes('founder')) return 'operator';
  if (normalized.includes('support')) return 'support';
  return 'unknown';
}

function latestArtifactTime(item: TriageReportListItem): string {
  const candidates = [
    item.latest_review?.reviewed_at,
    item.latest_reply_approval?.created_at,
    item.latest_reply_delivery_preview?.created_at,
    item.latest_investigation?.fix_run_report?.created_at,
    item.latest_investigation?.code_run_report?.created_at,
    item.latest_investigation?.worker_report?.created_at,
    item.latest_engineering_autorun?.created_at,
    item.latest_investigation?.created_at,
    item.created_at,
  ].filter((value): value is string => Boolean(value));

  return candidates
    .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0] || item.created_at;
}

function isFixReady(autoRun: EngineeringAutoRunReport | undefined, item: TriageReportListItem): boolean {
  const fixStatus = item.latest_investigation?.fix_run_report?.status || autoRun?.fix_run?.status || autoRun?.status;
  return fixStatus === 'patch_ready_for_review' || fixStatus === 'no_code_changes';
}

function isEngineeringActive(autoRun: EngineeringAutoRunReport | undefined, item: TriageReportListItem): boolean {
  if (item.latest_investigation || autoRun) return true;
  return item.report.status === 'ready_for_investigation' || reportResolutionMode(item) === 'needs_investigation';
}

function evidenceReferencesKnownIssue(item: TriageReportListItem): boolean {
  return item.report.evidence_sources.some((source) => {
    const haystack = `${source.type} ${source.reference} ${source.summary}`.toLowerCase();
    return haystack.includes('known_bug') ||
      haystack.includes('known bug') ||
      haystack.includes('known-bugs') ||
      haystack.includes('known issue');
  });
}

function isKnownIssueRelated(item: TriageReportListItem): boolean {
  return evidenceReferencesKnownIssue(item) ||
    item.latest_investigation?.status === 'duplicate_known_issue';
}

function isDuplicatePossible(item: TriageReportListItem): boolean {
  return item.report.status === 'duplicate_possible' ||
    item.latest_investigation?.status === 'duplicate_known_issue';
}

function replyGateDecision(item: TriageReportListItem): string {
  return item.report.reply_gate?.decision || item.report.reply_delivery_mode || 'draft_for_human';
}

function deriveLifecycle(item: TriageReportListItem): Pick<TicketRecord, 'state' | 'stage' | 'state_reason' | 'current_owner'> {
  const report = item.report;
  const reviewOutcome = item.latest_review?.confirmed_resolution_outcome;
  const autoRun = item.latest_engineering_autorun;

  if (reviewOutcome === 'resolved') {
    return {
      state: 'resolved',
      stage: 'resolution',
      state_reason: 'Human review confirmed the ticket was resolved.',
      current_owner: 'support',
    };
  }

  if (reviewOutcome === 'reopened' || reviewOutcome === 'not_resolved') {
    return {
      state: 'reopened',
      stage: 'resolution',
      state_reason: 'Human review marked the prior resolution as not complete.',
      current_owner: 'operator',
    };
  }

  if (isFixReady(autoRun, item)) {
    return {
      state: 'fix_ready_for_review',
      stage: 'engineering',
      state_reason: 'The engineering lane has produced an output that needs Operator review.',
      current_owner: 'operator',
    };
  }

  if (isEngineeringActive(autoRun, item)) {
    return {
      state: 'engineering_investigation',
      stage: 'engineering',
      state_reason: 'The ticket is in the same-ticket engineering lane.',
      current_owner: 'engineering',
    };
  }

  if (report.resolution_status === 'waiting_customer' || reportResolutionMode(item) === 'ask_follow_up') {
    return {
      state: 'waiting_customer',
      stage: 'ai_resolution',
      state_reason: 'The next useful step is customer clarification or confirmation.',
      current_owner: 'customer',
    };
  }

  if (report.resolution_mode === 'blocked' || report.reply_gate?.decision === 'blocked') {
    return {
      state: 'blocked',
      stage: 'human_review',
      state_reason: report.unsafe_to_resolve_reason || report.reply_gate?.reason || 'Policy blocks an AI customer reply.',
      current_owner: 'operator',
    };
  }

  if (report.escalation_required) {
    return {
      state: 'escalated',
      stage: 'human_review',
      state_reason: report.escalation_reason || 'The triage report requires escalation.',
      current_owner: ownerFromEscalationTarget(report.escalation_target),
    };
  }

  if (report.human_review_status === 'pending' && !item.latest_review) {
    return {
      state: 'needs_review',
      stage: 'human_review',
      state_reason: 'The agent output is waiting for human review.',
      current_owner: 'operator',
    };
  }

  if (isAiResolvable(item)) {
    return {
      state: 'ai_handling',
      stage: 'ai_resolution',
      state_reason: 'The ticket is eligible for an AI draft or AI handling path.',
      current_owner: 'ai_agent',
    };
  }

  return {
    state: 'triaged',
    stage: 'triage',
    state_reason: 'The ticket has an AI triage report and is ready for the next decision.',
    current_owner: 'support',
  };
}

function buildSlaClock(item: TriageReportListItem, now: Date): TicketSlaClock | null {
  const slaPolicy = item.report.support_route?.sla_policy;
  if (!slaPolicy) return null;

  const firstResponseDueAt = addMinutes(item.created_at, slaPolicy.first_response_minutes);
  const humanReviewDueAt = addMinutes(item.created_at, slaPolicy.human_review_minutes);
  const escalationDueAt = addMinutes(item.created_at, slaPolicy.escalation_after_minutes);

  return {
    policy_id: slaPolicy.id,
    policy_name: slaPolicy.name,
    first_response_due_at: firstResponseDueAt,
    human_review_due_at: humanReviewDueAt,
    escalation_due_at: escalationDueAt,
    first_response_breached: isPast(firstResponseDueAt, now),
    human_review_breached: isPast(humanReviewDueAt, now),
    escalation_breached: isPast(escalationDueAt, now),
  };
}

function deadlineKindForState(state: TicketLifecycleState): TicketReviewDeadlineKind {
  if (state === 'escalated') return 'escalation';
  if (state === 'needs_review' || state === 'blocked' || state === 'fix_ready_for_review') return 'human_review';
  if (state === 'resolved') return 'none';
  return 'first_response';
}

function dueAtForKind(kind: TicketReviewDeadlineKind, sla: TicketSlaClock | null): string {
  if (!sla) return '';
  if (kind === 'escalation') return sla.escalation_due_at;
  if (kind === 'human_review') return sla.human_review_due_at;
  if (kind === 'none') return '';
  return sla.first_response_due_at;
}

function dueAtForState(state: TicketLifecycleState, sla: TicketSlaClock | null): string {
  return dueAtForKind(deadlineKindForState(state), sla);
}

function deadlineStatus(deadlineAt: string, now: Date): TicketReviewDeadlineStatus {
  const minutes = minutesUntil(deadlineAt, now);
  if (minutes === null) return 'none';
  if (minutes < 0) return 'breached';
  if (minutes <= 60) return 'due_soon';
  return 'on_track';
}

function nextActionForLifecycle(
  lifecycle: Pick<TicketRecord, 'state' | 'state_reason' | 'current_owner'>,
  sla: TicketSlaClock | null
): TicketRecord['next_action'] {
  const dueAt = dueAtForState(lifecycle.state, sla);
  const byState: Record<TicketLifecycleState, string> = {
    untriaged: 'Run AI triage',
    triaged: 'Choose the next support action',
    ai_handling: 'Review or send the AI response path',
    waiting_customer: 'Wait for the customer response',
    needs_review: 'Review the AI decision',
    escalated: 'Handle the escalation',
    engineering_investigation: 'Continue the engineering lane',
    fix_ready_for_review: 'Review the engineering output',
    resolved: 'No action required',
    reopened: 'Re-review reopened ticket',
    blocked: 'Resolve policy blocker',
  };

  return {
    label: byState[lifecycle.state],
    owner: lifecycle.current_owner,
    due_at: dueAt,
    reason: lifecycle.state_reason,
  };
}

function buildReviewControl(
  item: TriageReportListItem,
  lifecycle: Pick<TicketRecord, 'state' | 'stage' | 'state_reason' | 'current_owner'>,
  sla: TicketSlaClock | null,
  now: Date
): TicketRecord['review_control'] {
  const route = item.report.support_route;
  const deadlineKind = deadlineKindForState(lifecycle.state);
  const deadlineAt = dueAtForKind(deadlineKind, sla);
  const deadlineMinutes = minutesUntil(deadlineAt, now);
  const routeStatus: TicketReviewRouteStatus = !route
    ? 'missing_route'
    : route.fallback_used
      ? 'fallback_route'
      : 'routed';

  return {
    owner: lifecycle.current_owner,
    queue_id: route?.queue.id || '',
    queue_name: route?.queue.name || '',
    department_id: route?.department.id || '',
    department_name: route?.department.name || '',
    route_status: routeStatus,
    sla_policy_id: route?.sla_policy.id || '',
    sla_policy_name: route?.sla_policy.name || '',
    deadline_kind: deadlineKind,
    deadline_at: deadlineAt,
    deadline_status: deadlineStatus(deadlineAt, now),
    minutes_until_deadline: deadlineMinutes,
    human_review_required: lifecycle.stage === 'human_review' ||
      item.report.human_review_status === 'pending' ||
      Boolean(item.latest_engineering_autorun?.final_review_required),
    route_correction_required: routeStatus !== 'routed',
    reason: routeStatus === 'missing_route'
      ? 'No support route is attached to this report.'
      : routeStatus === 'fallback_route'
        ? 'Fallback route was used; verify the route during review.'
        : lifecycle.state_reason,
  };
}

function liveIntakeLifecycle(source: LiveSupportIntakeSource): Pick<TicketRecord, 'state' | 'stage' | 'state_reason' | 'current_owner'> {
  if (source.status === 'closed' || !source.chat_enabled) {
    return {
      state: 'resolved',
      stage: 'resolution',
      state_reason: 'The live support conversation is closed before AI triage.',
      current_owner: 'support',
    };
  }

  if (source.status === 'waiting_user') {
    return {
      state: 'waiting_customer',
      stage: 'intake',
      state_reason: 'Support is waiting for the customer before AI triage is useful.',
      current_owner: 'customer',
    };
  }

  return {
    state: 'untriaged',
    stage: 'intake',
    state_reason: source.status === 'waiting_admin'
      ? 'The customer is waiting and this conversation has not been attached to an AI triage report yet.'
      : 'This live support conversation has not been attached to an AI triage report yet.',
    current_owner: source.status === 'waiting_admin' ? 'operator' : 'support',
  };
}

function priorityFromConversationPriority(priority: string): string {
  if (priority === 'high') return 'p1';
  if (priority === 'low') return 'p3';
  return 'p2';
}

function liveIntakeTimeline(source: LiveSupportIntakeSource, lifecycle: Pick<TicketRecord, 'state'>): TicketTimelineEvent[] {
  return [
    event('intake', 'Live support conversation captured', 'complete', source.created_at, 'system', source.status),
    event(
      'customer_message',
      'Latest customer message',
      source.latest_customer_message ? 'complete' : 'pending',
      source.latest_customer_message_at || source.last_message_at || '',
      'customer',
      source.latest_customer_message || 'No customer message loaded'
    ),
    event(
      'diagnostics',
      'Diagnostics attached',
      source.diagnostic_report ? 'complete' : 'pending',
      source.created_at,
      'system',
      source.diagnostic_report ? 'Diagnostic report available for triage' : 'No diagnostic report attached'
    ),
    event(
      'triage',
      'AI triage report',
      lifecycle.state === 'untriaged' ? 'active' : 'pending',
      '',
      'ai_agent',
      lifecycle.state === 'untriaged' ? 'Ready to run AI triage' : 'No triage action needed'
    ),
  ];
}

export function buildLiveSupportIntakeTicket(source: LiveSupportIntakeSource, options: BuildTicketRecordOptions = {}): TicketRecord {
  const lifecycle = liveIntakeLifecycle(source);
  const updatedAt = source.last_message_at || source.updated_at || source.created_at;

  return {
    schema_version: 'ticket-spine-v0.1.0',
    ticket_id: `live_${source.conversation_id}`,
    profile_path: options.profilePath || '',
    created_at: source.created_at,
    updated_at: updatedAt,
    ...lifecycle,
    title: source.feedback_title || 'Untitled support conversation',
    issue_type: 'untriaged',
    affected_area: 'unknown',
    severity: source.admin_priority === 'high' ? 'high' : 'medium',
    priority: priorityFromConversationPriority(source.admin_priority),
    platform: source.platform || 'unknown',
    customer_summary: source.feedback_description || source.latest_customer_message || '',
    external_ids: {
      run_id: '',
      trace_id: source.conversation_id,
    },
    queue: null,
    flags: {
      ai_resolvable: false,
      waiting_on_customer: lifecycle.state === 'waiting_customer',
      needs_human_review: lifecycle.state === 'untriaged' || lifecycle.current_owner === 'operator',
      escalation_required: false,
      engineering_candidate: false,
      fix_ready_for_review: false,
      final_review_required: false,
      privacy_or_data_risk: false,
      trust_or_safety_risk: false,
      known_issue_related: false,
      duplicate_possible: false,
      customer_reply_ready: false,
      customer_reply_blocked: false,
      draft_needs_review: false,
      customer_reply_approved: false,
      customer_reply_held: false,
      customer_delivery_preview_ready: false,
      customer_delivery_send_disabled: false,
    },
    latest_artifacts: {
      review_id: '',
      reply_approval_id: '',
      reply_delivery_preview_id: '',
      investigation_id: '',
      engineering_auto_run_id: '',
      worker_run_id: '',
      code_run_id: '',
      fix_run_id: '',
    },
    sla: null,
    next_action: nextActionForLifecycle(lifecycle, null),
    review_control: {
      owner: lifecycle.current_owner,
      queue_id: '',
      queue_name: '',
      department_id: '',
      department_name: '',
      route_status: 'missing_route',
      sla_policy_id: '',
      sla_policy_name: '',
      deadline_kind: 'none',
      deadline_at: '',
      deadline_status: 'none',
      minutes_until_deadline: null,
      human_review_required: lifecycle.state === 'untriaged' || lifecycle.current_owner === 'operator',
      route_correction_required: false,
      reason: 'Live conversation is waiting for AI triage before route/SLA assignment.',
    },
    timeline: liveIntakeTimeline(source, lifecycle),
  };
}

function event(
  eventId: string,
  label: string,
  status: TicketTimelineStatus,
  occurredAt: string,
  actor: TicketTimelineEvent['actor'],
  detail: string
): TicketTimelineEvent {
  return { event_id: eventId, label, status, occurred_at: occurredAt, actor, detail };
}

function buildTimeline(item: TriageReportListItem, lifecycle: Pick<TicketRecord, 'state'>): TicketTimelineEvent[] {
  const report = item.report;
  const investigation = item.latest_investigation;
  const autoRun = item.latest_engineering_autorun;
  const worker = investigation?.worker_report;
  const codeRun = investigation?.code_run_report;
  const fixRun = investigation?.fix_run_report;
  const timeline: TicketTimelineEvent[] = [
    event('intake', 'Customer input captured', 'complete', item.created_at, 'system', report.input_source),
    event('triage', 'AI triage report created', 'complete', item.created_at, 'ai_agent', `${report.issue_type} / ${report.affected_area} / ${report.severity}`),
    event(
      'route',
      'Route assigned',
      report.support_route ? 'complete' : 'blocked',
      item.created_at,
      'system',
      report.support_route ? `${report.support_route.queue.name} / ${report.support_route.sla_policy.name}` : 'No support route stored'
    ),
    event(
      'reply_gate',
      'Reply gate evaluated',
      report.reply_gate?.decision === 'blocked' ? 'blocked' : 'complete',
      item.created_at,
      'system',
      report.reply_gate?.reason || report.deflection_reason || report.unsafe_to_resolve_reason || 'Derived from report fields'
    ),
  ];

  timeline.push(event(
    'reply_approval',
    'Reply approval',
    item.latest_reply_approval ? 'complete' : report.reply_gate?.requires_human_approval ? 'active' : 'pending',
    item.latest_reply_approval?.created_at || '',
    'operator',
    item.latest_reply_approval
      ? `${item.latest_reply_approval.decision} / ${item.latest_reply_approval.allowed_delivery_mode}`
      : 'No reply approval artifact saved'
  ));

  timeline.push(event(
    'reply_delivery_preview',
    'Delivery preview',
    item.latest_reply_delivery_preview ? 'complete' : item.latest_reply_approval?.final_send_allowed ? 'active' : 'pending',
    item.latest_reply_delivery_preview?.created_at || '',
    'system',
    item.latest_reply_delivery_preview
      ? `${item.latest_reply_delivery_preview.status} / send ${item.latest_reply_delivery_preview.send_enabled ? 'enabled' : 'disabled'}`
      : 'No delivery preview artifact saved'
  ));

  timeline.push(event(
    'human_review',
    'Human review',
    item.latest_review ? 'complete' : lifecycle.state === 'needs_review' || lifecycle.state === 'escalated' || lifecycle.state === 'blocked' ? 'active' : 'pending',
    item.latest_review?.reviewed_at || '',
    'operator',
    item.latest_review ? item.latest_review.human_review_status : 'Waiting for review'
  ));

  timeline.push(event(
    'engineering_auto_run',
    'Engineering automation',
    autoRun ? autoRun.status === 'blocked' || autoRun.status === 'failed' ? 'blocked' : 'complete' : lifecycle.state === 'engineering_investigation' ? 'active' : 'pending',
    autoRun?.created_at || '',
    'engineering',
    autoRun ? autoRun.status : 'Not run'
  ));

  if (investigation) {
    timeline.push(event('investigation', 'Investigation handoff', 'complete', investigation.created_at, 'engineering', investigation.status));
  }
  if (worker) {
    timeline.push(event('worktree', 'Worktree prepared', worker.status === 'worker_ready' ? 'complete' : 'blocked', worker.created_at, 'engineering', worker.status));
  }
  if (codeRun) {
    timeline.push(event('code_investigation', 'Code investigation', codeRun.status === 'code_investigation_ready' ? 'complete' : 'active', codeRun.created_at, 'engineering', codeRun.status));
  }
  if (fixRun) {
    timeline.push(event('engineer_agent', 'Engineer agent output', fixRun.status === 'patch_ready_for_review' || fixRun.status === 'no_code_changes' ? 'complete' : 'active', fixRun.created_at, 'engineering', fixRun.status));
  }

  timeline.push(event(
    'resolution',
    'Resolution outcome',
    lifecycle.state === 'resolved' ? 'complete' : lifecycle.state === 'reopened' ? 'blocked' : 'pending',
    item.latest_review?.reviewed_at || '',
    'support',
    item.latest_review?.confirmed_resolution_outcome || 'No confirmed outcome'
  ));

  return timeline;
}

export function buildTicketRecord(item: TriageReportListItem, options: BuildTicketRecordOptions = {}): TicketRecord {
  const now = options.now || new Date();
  const lifecycle = deriveLifecycle(item);
  const sla = buildSlaClock(item, now);
  const autoRun = item.latest_engineering_autorun;
  const investigation = item.latest_investigation;
  const worker = investigation?.worker_report;
  const codeRun = investigation?.code_run_report;
  const fixRun = investigation?.fix_run_report;

  return {
    schema_version: 'ticket-spine-v0.1.0',
    ticket_id: `ticket_${item.report.trace_id || item.report.run_id}`,
    profile_path: options.profilePath || '',
    created_at: item.created_at,
    updated_at: latestArtifactTime(item),
    ...lifecycle,
    title: item.report.title,
    issue_type: item.report.issue_type,
    affected_area: item.report.affected_area,
    severity: item.report.severity,
    priority: item.report.suggested_internal_priority || item.report.support_route?.route_to.priority || 'p3',
    platform: item.report.user_environment.platform,
    customer_summary: item.report.customer_summary,
    external_ids: {
      run_id: item.report.run_id,
      trace_id: item.report.trace_id,
    },
    queue: item.report.support_route
      ? {
          id: item.report.support_route.queue.id,
          name: item.report.support_route.queue.name,
          department_id: item.report.support_route.department.id,
          department_name: item.report.support_route.department.name,
        }
      : null,
    flags: {
      ai_resolvable: isAiResolvable(item),
      waiting_on_customer: lifecycle.state === 'waiting_customer',
      needs_human_review: lifecycle.stage === 'human_review' || item.report.human_review_status === 'pending',
      escalation_required: item.report.escalation_required,
      engineering_candidate: isEngineeringActive(autoRun, item),
      fix_ready_for_review: lifecycle.state === 'fix_ready_for_review',
      final_review_required: Boolean(autoRun?.final_review_required || lifecycle.state === 'fix_ready_for_review'),
      privacy_or_data_risk: item.report.privacy_or_data_risk,
      trust_or_safety_risk: item.report.trust_or_safety_risk,
      known_issue_related: isKnownIssueRelated(item),
      duplicate_possible: isDuplicatePossible(item),
      customer_reply_ready: replyGateDecision(item) === 'auto_send_eligible',
      customer_reply_blocked: replyGateDecision(item) === 'blocked',
      draft_needs_review: replyGateDecision(item) === 'draft_for_human',
      customer_reply_approved: item.latest_reply_approval?.decision === 'approved_to_send' && item.latest_reply_approval.final_send_allowed,
      customer_reply_held: item.latest_reply_approval?.decision === 'held' || item.latest_reply_approval?.decision === 'needs_revision',
      customer_delivery_preview_ready: Boolean(item.latest_reply_delivery_preview),
      customer_delivery_send_disabled: Boolean(item.latest_reply_delivery_preview && !item.latest_reply_delivery_preview.send_enabled),
    },
    latest_artifacts: {
      review_id: item.latest_review?.review_id || '',
      reply_approval_id: item.latest_reply_approval?.approval_id || '',
      reply_delivery_preview_id: item.latest_reply_delivery_preview?.delivery_preview_id || '',
      investigation_id: investigation?.investigation_id || autoRun?.investigation?.investigation_id || '',
      engineering_auto_run_id: autoRun?.auto_run_id || '',
      worker_run_id: worker?.worker_run_id || autoRun?.worker?.worker_run_id || '',
      code_run_id: codeRun?.code_run_id || autoRun?.code_run?.code_run_id || '',
      fix_run_id: fixRun?.fix_run_id || autoRun?.fix_run?.fix_run_id || '',
    },
    sla,
    next_action: nextActionForLifecycle(lifecycle, sla),
    review_control: buildReviewControl(item, lifecycle, sla, now),
    timeline: buildTimeline(item, lifecycle),
  };
}
