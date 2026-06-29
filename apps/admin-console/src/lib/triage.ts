import type { TicketRecord } from '@/lib/ticket-spine';
import type { SupportConversation } from '@/lib/supabase';

export type TriageSeverity = 'low' | 'medium' | 'high' | 'critical';
export type TriageConfidence = 'low' | 'medium' | 'high';
export type TriageStatus =
  | 'needs_more_info'
  | 'ready_for_investigation'
  | 'not_a_bug'
  | 'duplicate_possible';
export type EscalationTarget = string;
export type HumanReviewStatus =
  | 'not_required'
  | 'pending'
  | 'approved'
  | 'corrected'
  | 'escalated';
export type ResolutionMode =
  | 'answer_now'
  | 'ask_follow_up'
  | 'needs_human'
  | 'needs_investigation'
  | 'blocked';
export type ResolutionStatus =
  | 'not_started'
  | 'ai_replied'
  | 'waiting_customer'
  | 'ai_resolved_confirmed'
  | 'ai_resolved_silent'
  | 'reopened'
  | 'escalated';
export type ReplyDeliveryMode =
  | 'shadow_only'
  | 'draft_for_human'
  | 'auto_send_eligible'
  | 'blocked';
export type FalseDeflectionRisk = 'low' | 'medium' | 'high';
export type KnowledgeAudience = 'customer_safe' | 'internal_only' | 'engineering_only';
export type ReplyGateNextAction =
  | 'send_customer_reply'
  | 'save_draft_for_human'
  | 'wait_for_customer'
  | 'escalate_to_human'
  | 'do_not_reply';
export type ResolutionOutcome =
  | 'unknown'
  | 'resolved'
  | 'not_resolved'
  | 'reopened'
  | 'human_takeover';

export interface ReplyGate {
  decision: ReplyDeliveryMode;
  can_send_to_customer: boolean;
  requires_human_approval: boolean;
  allowed_next_action: ReplyGateNextAction;
  reason: string;
  blockers: string[];
  customer_confirmation_required: boolean;
  customer_confirmation_question: string;
  success_criteria: string[];
  source_policy: {
    customer_safe_source_count: number;
    internal_source_count: number;
    engineering_source_count: number;
    unsafe_source_refs: string[];
  };
  handoff_summary: string;
}

export type ReplyApprovalDecision = 'approved_to_send' | 'held' | 'needs_revision';
export type ReplyApprovalDeliveryMode =
  | 'customer_send_after_approval'
  | 'shadow_only'
  | 'no_delivery'
  | 'blocked';

export interface ReplyApprovalEvidence {
  type: string;
  reference: string;
  summary: string;
  audience: KnowledgeAudience;
}

export interface ReplyApproval {
  approval_id: string;
  created_at: string;
  profile_path?: string;
  run_id: string;
  trace_id: string;
  approver: string;
  decision: ReplyApprovalDecision;
  allowed_delivery_mode: ReplyApprovalDeliveryMode;
  final_send_allowed: boolean;
  send_not_performed: true;
  gate_decision: ReplyDeliveryMode;
  gate_allowed_next_action: ReplyGateNextAction;
  gate_reason: string;
  draft: string;
  customer_safe_evidence: ReplyApprovalEvidence[];
  internal_or_unsafe_evidence: ReplyApprovalEvidence[];
  blockers: string[];
  notes?: string;
}

export type ReplyDeliveryPreviewStatus =
  | 'blocked'
  | 'preview_ready'
  | 'send_disabled_pending_integration';

export interface ReplyDeliveryPreview {
  delivery_preview_id: string;
  created_at: string;
  profile_path?: string;
  run_id: string;
  trace_id: string;
  approval_id: string;
  actor: string;
  reason: string;
  status: ReplyDeliveryPreviewStatus;
  delivery_channel: 'support_chat';
  destination: {
    conversation_id: string;
    feedback_id: string;
    user_hash: string;
  };
  required_agent_ops_mode: 'customer_facing';
  actual_agent_ops_mode: AgentOpsMode;
  customer_replies_enabled: boolean;
  live_support_integration_ready: false;
  send_enabled: false;
  send_disabled_reason: string;
  draft: string;
  customer_safe_evidence: ReplyApprovalEvidence[];
  blockers: string[];
  approval_snapshot: {
    decision: ReplyApprovalDecision;
    allowed_delivery_mode: ReplyApprovalDeliveryMode;
    final_send_allowed: boolean;
    approver: string;
    created_at: string;
  };
}

export interface TriageReport {
  run_id: string;
  trace_id: string;
  prompt_version: string;
  model: string;
  input_source: string;
  support_route?: SupportRouteResolution | null;
  title: string;
  issue_type: string;
  severity: TriageSeverity;
  status: TriageStatus;
  affected_area: string;
  customer_summary: string;
  technical_summary: string;
  steps_to_reproduce: string[];
  expected_behavior: string;
  actual_behavior: string;
  user_environment: {
    platform: 'ios' | 'android' | 'unknown';
    app_version: string;
    device: string;
    os_version: string;
    timezone: string;
  };
  missing_information: string[];
  follow_up_questions: string[];
  confidence: TriageConfidence;
  customer_urgency: TriageSeverity;
  business_impact: TriageSeverity;
  trust_or_safety_risk: boolean;
  privacy_or_data_risk: boolean;
  escalation_required: boolean;
  escalation_reason: string;
  escalation_target: EscalationTarget;
  suggested_internal_priority: 'p3' | 'p2' | 'p1' | 'p0';
  suggested_next_action: string;
  customer_response_draft: string;
  resolution_mode?: ResolutionMode;
  resolution_status?: ResolutionStatus;
  deflection_eligible?: boolean;
  deflection_reason?: string;
  customer_reply_allowed?: boolean;
  requires_customer_confirmation?: boolean;
  resolution_confidence?: TriageConfidence;
  reply_delivery_mode?: ReplyDeliveryMode;
  customer_confirmation_question?: string;
  resolution_success_criteria?: string[];
  false_deflection_risk?: FalseDeflectionRisk;
  false_deflection_risk_reason?: string;
  customer_safe_knowledge_only?: boolean;
  customer_safe_knowledge_reason?: string;
  handoff_summary?: string;
  unsafe_to_resolve_reason?: string;
  internal_action_needed?: string;
  evidence_sources: Array<{
    type: string;
    reference: string;
    summary: string;
    audience?: KnowledgeAudience;
  }>;
  reply_gate?: ReplyGate;
  human_review_status: HumanReviewStatus;
  allowed_action_class: string;
  replay_input?: {
    complaint?: string;
    diagnostic_report?: string;
    conversation_history?: string;
  };
}

export interface TriageReportListItem {
  file_name: string;
  file_path: string;
  created_at: string;
  report: TriageReport;
  ticket?: TicketRecord;
  retrieval_quality?: RetrievalQuality;
  latest_review?: TriageReview;
  latest_route_correction?: SupportRouteCorrectionEvent;
  latest_reply_approval?: ReplyApproval;
  latest_reply_delivery_preview?: ReplyDeliveryPreview;
  latest_investigation?: TriageInvestigationHandoff;
  latest_engineering_autorun?: EngineeringAutoRunReport;
}

export interface RetrievalQualitySource {
  source_id: string;
  configured: boolean;
  enabled: boolean;
  expected_type: string;
  evidence_type: string;
  reference: string;
  summary: string;
  freshness_policy: string;
  audience?: KnowledgeAudience;
  last_updated: string;
  version: string;
  freshness_status: 'fresh' | 'unknown' | 'stale';
}

export interface RetrievalQuality {
  retrieval_enabled: boolean;
  configured_sources: number;
  retrieved_sources: number;
  evidence_backed: boolean;
  freshness_known_count: number;
  stale_sources: number;
  unknown_freshness_sources: number;
  matched_sources: RetrievalQualitySource[];
  missing_configured_source_ids: string[];
  warnings: string[];
}

export interface TriageReview {
  review_id: string;
  reviewed_at: string;
  profile_path?: string;
  run_id: string;
  trace_id: string;
  human_review_status: HumanReviewStatus;
  corrected_issue_type?: string;
  corrected_severity?: TriageSeverity;
  corrected_affected_area?: string;
  corrected_escalation_required?: boolean;
  corrected_escalation_target?: EscalationTarget;
  corrected_resolution_status?: ResolutionStatus;
  confirmed_resolution_outcome?: ResolutionOutcome;
  false_deflection?: boolean;
  customer_confirmation_needed?: boolean;
  response_quality_rating?: number;
  marked_for_investigation?: boolean;
  notes?: string;
}

export type EngineeringInvestigationStatus =
  | 'queued_for_investigation'
  | 'ready_to_investigate'
  | 'needs_customer_clarification'
  | 'not_engineering_issue'
  | 'duplicate_known_issue'
  | 'needs_human_engineer'
  | 'forbidden_for_engineering_agent';

export interface EngineeringInvestigationReport {
  engineering_run_id: string;
  source_triage_run_id: string;
  trace_id: string;
  created_at: string;
  repo_target: string;
  engineering_status: Exclude<EngineeringInvestigationStatus, 'queued_for_investigation'>;
  recommended_action: string;
  engineering_ready: boolean;
  pr_candidate: boolean;
  safe_to_create_branch: boolean;
  safe_to_edit_code: boolean;
  human_approval_required: boolean;
  issue_type: string;
  affected_area: string;
  severity: TriageSeverity;
  platform: TriageReport['user_environment']['platform'];
  confidence: string;
  reproduction_quality: string;
  risk_level: TriageSeverity;
  branch_name: string;
  draft_pr_title: string;
  reason: string;
  missing_debug_info: string[];
  follow_up_questions: string[];
  suspected_components: Array<{
    label: string;
    reason: string;
    paths: string[];
  }>;
  code_findings: Array<{
    path: string;
    exists: boolean;
    line_count: number;
    matched_terms: string[];
    note: string;
  }>;
  root_cause_hypothesis: string;
  investigation_plan: string[];
  test_plan: string[];
  escalation_required: boolean;
  escalation_reason: string;
  customer_follow_up_draft: string;
}

export interface EngineeringExecutionPreview {
  execution_run_id: string;
  engineering_run_id: string;
  source_triage_run_id: string;
  trace_id: string;
  created_at: string;
  status: 'blocked' | 'approval_required' | 'dry_run' | 'worktree_ready' | 'failed';
  repo_root: string;
  repo_target: string;
  base_ref: string;
  branch_name: string;
  worktree_path: string;
  approval: {
    branch_creation_approved: boolean;
    code_edits_approved: boolean;
    pr_creation_approved: boolean;
  };
  blocked_reason: string;
  suspected_paths: string[];
  impact_targets: Array<{ path: string; reason: string }>;
  required_gates: string[];
  recommended_commands: string[];
  fixer_prompt: string;
  error?: string;
}

export interface EngineeringWorkerReport {
  worker_run_id: string;
  investigation_id: string;
  engineering_run_id: string;
  source_triage_run_id: string;
  trace_id: string;
  created_at: string;
  actor: string;
  reason: string;
  status: 'blocked' | 'approval_required' | 'worker_ready' | 'preflight_failed' | 'failed';
  outcome_summary: string;
  approval: {
    branch_creation_approved: boolean;
    code_edits_approved: boolean;
    pr_creation_approved: boolean;
  };
  investigation_status: EngineeringInvestigationStatus;
  execution_manifest: EngineeringExecutionPreview;
  execution_manifest_path?: string;
  worktree: {
    path: string;
    branch_name: string;
    base_ref: string;
    git_status_short: string;
    path_checks: Array<{
      path: string;
      exists: boolean;
      kind: 'file' | 'directory' | 'missing' | 'invalid' | 'other';
      note: string;
    }>;
    missing_paths: string[];
  };
  gates: {
    gitnexus_impact_required: boolean;
    code_edits_allowed: boolean;
    pr_creation_allowed: boolean;
    next_required_approval: 'branch_creation' | 'code_edits' | 'pr_creation' | 'none';
  };
  next_actions: string[];
  errors: string[];
}

export interface EngineeringCodeRunReport {
  code_run_id: string;
  worker_run_id: string;
  investigation_id: string;
  engineering_run_id: string;
  source_triage_run_id: string;
  trace_id: string;
  created_at: string;
  actor: string;
  reason: string;
  status: 'blocked' | 'approval_required' | 'code_investigation_ready' | 'preflight_failed' | 'failed';
  outcome:
    | 'not_started'
    | 'confirmed_bug_fix_ready'
    | 'needs_customer_clarification'
    | 'cannot_reproduce'
    | 'duplicate_known_issue'
    | 'unsafe_to_change'
    | 'needs_human_engineer';
  outcome_summary: string;
  approval: {
    branch_creation_approved: boolean;
    code_edits_approved: boolean;
    pr_creation_approved: boolean;
  };
  worktree: {
    path: string;
    branch_name: string;
    base_ref: string;
    git_root: string;
    current_branch: string;
    git_status_short: string;
    path_checks: Array<{
      path: string;
      exists: boolean;
      kind: 'file' | 'directory' | 'missing' | 'invalid' | 'other';
      note: string;
    }>;
    missing_paths: string[];
  };
  permissions: {
    allowed_action_class: 'read_only' | 'draft_code_patch_in_worktree';
    allowed_operations: string[];
    forbidden_operations: string[];
    scoped_paths: string[];
  };
  impact_requirements: {
    gitnexus_required: boolean;
    required_before_editing_symbols: boolean;
    targets: Array<{ path: string; reason: string }>;
  };
  decision_contract: {
    allowed_outcomes: string[];
    must_stop_when: string[];
    required_evidence_before_fix: string[];
  };
  next_required_approval: 'code_edits' | 'pr_creation' | 'none';
  next_actions: string[];
  errors: string[];
  source_worker_report?: EngineeringWorkerReport;
}

export interface EngineeringFixRunReport {
  fix_run_id: string;
  code_run_id: string;
  worker_run_id: string;
  investigation_id: string;
  engineering_run_id: string;
  source_triage_run_id: string;
  trace_id: string;
  created_at: string;
  actor: string;
  reason: string;
  status:
    | 'blocked'
    | 'approval_required'
    | 'agent_prompt_ready'
    | 'agent_executed'
    | 'patch_ready_for_review'
    | 'no_code_changes'
    | 'needs_customer_clarification'
    | 'cannot_reproduce'
    | 'unsafe_to_change'
    | 'failed';
  outcome: string;
  outcome_summary: string;
  approval: {
    branch_creation_approved: boolean;
    code_edits_approved: boolean;
    fix_execution_approved: boolean;
    pr_creation_approved: boolean;
  };
  worktree: {
    path: string;
    branch_name: string;
    base_ref: string;
    git_root: string;
    current_branch: string;
    git_status_before: string;
    git_status_after: string;
  };
  permissions: {
    allowed_action_class: 'read_only' | 'draft_code_patch_in_worktree';
    allowed_operations: string[];
    forbidden_operations: string[];
    scoped_paths: string[];
  };
  agent_execution: {
    provider: 'none' | 'ollama_codex' | 'codex_cli' | 'custom_command';
    model_provider?: string;
    model?: string;
    command: string[];
    executed: boolean;
    exit_code: number | null;
    duration_ms: number;
    stdout_tail: string;
    stderr_tail: string;
    prompt_path?: string;
    last_message_path?: string;
  };
  patch: {
    changed_files: string[];
    diff_stat: string;
    diff: string;
    diff_truncated: boolean;
    review_required: boolean;
    tests_run: string[];
  };
  decision_contract: {
    allowed_outcomes: string[];
    must_stop_when: string[];
    required_evidence_before_patch: string[];
  };
  next_required_approval: 'fix_execution' | 'pr_creation' | 'none';
  next_actions: string[];
  errors: string[];
  source_code_run_report?: EngineeringCodeRunReport;
}

export interface EngineeringAutoRunReport {
  auto_run_id: string;
  created_at: string;
  actor: string;
  reason: string;
  run_id: string;
  trace_id: string;
  status:
    | 'not_engineering_candidate'
    | 'investigation_created'
    | 'needs_customer_clarification'
    | 'blocked'
    | 'worktree_ready'
    | 'code_investigation_ready'
    | 'patch_ready_for_review'
    | 'no_code_changes'
    | 'fix_needs_customer_clarification'
    | 'fix_cannot_reproduce'
    | 'fix_unsafe_to_change'
    | 'failed';
  outcome_summary: string;
  tool_actions_requested: boolean;
  tool_actions_performed: boolean;
  final_review_required: boolean;
  source_report_file?: string;
  investigation?: {
    investigation_id: string;
    status: EngineeringInvestigationStatus;
    file_path?: string;
  };
  worker?: {
    worker_run_id: string;
    status: EngineeringWorkerReport['status'];
    worktree_path: string;
    file_path?: string;
  };
  code_run?: {
    code_run_id: string;
    status: EngineeringCodeRunReport['status'];
    file_path?: string;
  };
  fix_run?: {
    fix_run_id: string;
    status: EngineeringFixRunReport['status'];
    file_path?: string;
  };
  next_actions: string[];
  errors: string[];
}

export interface TriageInvestigationHandoff {
  investigation_id: string;
  created_at: string;
  run_id: string;
  trace_id: string;
  status: EngineeringInvestigationStatus;
  source_report_file?: string;
  report?: TriageReport;
  human_review?: TriageReviewInput;
  corrected_fields: {
    issue_type?: string;
    severity?: TriageSeverity;
    affected_area?: string;
    escalation_required?: boolean;
    escalation_target?: EscalationTarget;
    response_quality_rating?: number;
    notes?: string;
  };
  investigation_summary: {
    title: string;
    affected_area: string;
    severity: TriageSeverity;
    escalation_target: EscalationTarget;
    customer_summary: string;
    technical_summary: string;
    suggested_next_action: string;
  };
  safety_boundary: {
    allowed_action_class: string;
    forbidden_without_human_approval: string[];
  };
  engineering_report?: EngineeringInvestigationReport;
  execution_preview?: EngineeringExecutionPreview;
  worker_report?: EngineeringWorkerReport;
  code_run_report?: EngineeringCodeRunReport;
  fix_run_report?: EngineeringFixRunReport;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function queueStatusFromEngineeringStatus(value: unknown): EngineeringInvestigationStatus {
  return value === 'ready_to_investigate'
    ? 'queued_for_investigation'
    : typeof value === 'string'
      ? value as EngineeringInvestigationStatus
      : 'needs_human_engineer';
}

export function normalizeTriageInvestigationArtifact(value: unknown): TriageInvestigationHandoff | null {
  if (!isRecord(value)) return null;
  if (typeof value.run_id === 'string' && typeof value.trace_id === 'string') {
    return value as unknown as TriageInvestigationHandoff;
  }

  const engineeringReport = isRecord(value.engineering_report)
    ? value.engineering_report as unknown as EngineeringInvestigationReport
    : typeof value.engineering_run_id === 'string'
      ? value as unknown as EngineeringInvestigationReport
      : null;
  if (!engineeringReport?.source_triage_run_id || !engineeringReport.trace_id) return null;

  return {
    investigation_id: engineeringReport.engineering_run_id,
    created_at: engineeringReport.created_at,
    run_id: engineeringReport.source_triage_run_id,
    trace_id: engineeringReport.trace_id,
    status: queueStatusFromEngineeringStatus(engineeringReport.engineering_status),
    corrected_fields: {},
    investigation_summary: {
      title: engineeringReport.draft_pr_title || engineeringReport.reason || 'Engineering investigation',
      affected_area: engineeringReport.affected_area,
      severity: engineeringReport.severity,
      escalation_target: engineeringReport.escalation_required ? 'engineering' : 'unknown',
      customer_summary: '',
      technical_summary: engineeringReport.reason,
      suggested_next_action: engineeringReport.recommended_action,
    },
    safety_boundary: {
      allowed_action_class: 'read_only',
      forbidden_without_human_approval: [],
    },
    engineering_report: engineeringReport,
    execution_preview: isRecord(value.execution_preview)
      ? value.execution_preview as unknown as EngineeringExecutionPreview
      : undefined,
  };
}

export interface SupportRouteApplyInput extends TriageReviewInput {
  profilePath?: string;
  actor?: string;
  reason: string;
  idempotency_key?: string;
}

export interface SupportRouteCorrectionEvent {
  event_id: string;
  event_type: 'support_route_applied';
  created_at: string;
  actor: string;
  reason: string;
  idempotency_key: string;
  run_id: string;
  trace_id: string;
  profile_path: string;
  source_report_file: string;
  corrected_fields: {
    issue_type?: string;
    severity?: TriageSeverity;
    affected_area?: string;
    escalation_required?: boolean;
    escalation_target?: EscalationTarget;
  };
  previous_route?: SupportRouteResolution | null;
  next_route: SupportRouteResolution;
  previous_allowed_action_class: string;
  next_allowed_action_class: string;
  previous_suggested_internal_priority: string;
  next_suggested_internal_priority: string;
}

export interface SupportRouteApplyResponse {
  event: SupportRouteCorrectionEvent;
  report: TriageReport | null;
  file_path: string;
  audit_path: string;
  idempotent?: boolean;
}

export interface TriageReviewMetrics {
  reviewed_reports: number;
  review_label_records: number;
  accepted_without_correction: number;
  corrected_reports: number;
  review_acceptance_rate: number;
  correction_rate: number;
  issue_type_accuracy_after_review: number;
  affected_area_accuracy_after_review: number;
  severity_accuracy_after_review: number;
  escalation_acceptance_rate: number;
  average_response_quality: number;
  sent_to_investigation_rate: number;
  route_corrections: number;
  route_correction_rate: number;
  severity_corrections: number;
  severity_correction_rate: number;
  owner_corrections: number;
  owner_correction_rate: number;
  sla_breached_reviews: number;
  sla_breached_review_rate: number;
  resolution_labeled_reviews: number;
  resolution_accepted_reviews: number;
  resolution_acceptance_rate: number;
  false_deflection_reviews: number;
  false_deflection_rate: number;
}

export interface GroundTruthExportResult {
  exported_at: string;
  file_path: string;
  records: number;
  route_correction_records: number;
  resolution_label_records: number;
  sla_breached_records: number;
}

export interface ActiveCompanyProfile {
  profile_path: string;
  schema_version: string;
  profile_kind?: string;
  company: {
    name: string;
    slug: string;
    description: string;
  };
  products: Array<{
    name: string;
    slug: string;
    platforms: string[];
  }>;
  issue_types: string[];
  affected_areas: string[];
  escalation_targets: string[];
  policy_rules_count: number;
  artifact_destinations: Array<{
    id: string;
    type: string;
    path?: string;
  }>;
  retrieval_sources: Array<{
    id: string;
    type: string;
    path?: string;
    enabled?: boolean;
    freshness_policy: string;
    audience?: KnowledgeAudience;
  }>;
  observability_required_fields: string[];
  support_structure?: CompanySupportStructure;
  routing_fixture_templates?: RoutingFixtureTemplateDefinition[];
  routing_fixture_coverage_requirements?: RoutingFixtureCoverageRequirementDefinition[];
  config_lifecycle?: CompanyConfigLifecycle;
  config_api?: CompanyConfigApi;
  agent_ops_policy?: AgentOpsPolicy;
}

export interface AvailableCompanyProfile {
  profile_path: string;
  schema_version: string;
  company: {
    name: string;
    slug: string;
    description: string;
  };
  products: Array<{
    name: string;
    slug: string;
    platforms: string[];
  }>;
  project: {
    name: string;
    slug: string;
    description: string;
  };
  issue_types: string[];
  affected_areas: string[];
  retrieval_sources_count: number;
  customer_macros_count: number;
  knowledge_manifest_path?: string;
  active: boolean;
}

export interface CompanyProfilesResponse {
  support_engine_dir: string;
  active_profile_path: string;
  profiles: AvailableCompanyProfile[];
}

export interface CompanySupportDepartment {
  id: string;
  name: string;
  description: string;
  escalation_target: string;
  owner?: string;
}

export interface CompanySupportQueue {
  id: string;
  name: string;
  description: string;
  department_id: string;
  default_priority: 'p3' | 'p2' | 'p1' | 'p0';
  default_sla_policy_id: string;
  channels?: string[];
}

export interface CompanySlaPolicy {
  id: string;
  name: string;
  description: string;
  first_response_minutes: number;
  human_review_minutes: number;
  escalation_after_minutes: number;
}

export interface CompanyRoutingRule {
  id: string;
  description: string;
  match: Record<string, unknown>;
  route_to: {
    queue_id: string;
    department_id: string;
    escalation_target: string;
    priority: 'p3' | 'p2' | 'p1' | 'p0';
    sla_policy_id: string;
    allowed_action_class: string;
  };
}

export interface CompanySupportStructure {
  departments: CompanySupportDepartment[];
  queues: CompanySupportQueue[];
  sla_policies: CompanySlaPolicy[];
  routing_rules: CompanyRoutingRule[];
}

export interface CompanyConfigLifecycle {
  source: string;
  environment: string;
  active_version: string;
  status: string;
  requires_approval_for: string[];
  rollback_supported: boolean;
  audit_log_destination_id?: string;
}

export interface CompanyConfigApi {
  mode: string;
  runtime_read_endpoint: string;
  route_resolution_endpoint: string;
  admin_draft_endpoint?: string;
  validation_endpoint?: string;
  publish_endpoint?: string;
  rollback_endpoint?: string;
}

export interface AgentOpsReleasePerformanceThresholds {
  min_baseline_reports: number;
  min_current_reports: number;
  min_reviewed_reports: number;
  eval_score_pct: number;
  latency_ms: number;
  deflection_rate_pct: number;
  human_acceptance_pct: number;
  false_deflection_pct: number;
  evidence_backed_pct: number;
}

export type SupportConfigPriority = 'p3' | 'p2' | 'p1' | 'p0';
export type SupportConfigPolicyValue = string | number | boolean | null;

export interface AgentOpsRoutingPolicy {
  default_queue_id: string;
  default_sla_policy_id: string;
  default_priority: SupportConfigPriority;
  default_allowed_action_class: string;
  engineering_investigation_queue_id: string;
  engineering_sla_policy_id: string;
  billing_review_queue_id: string;
  privacy_security_queue_id: string;
  urgent_sla_policy_id: string;
  customer_reply_delivery_mode: ReplyDeliveryMode;
  auto_engineering_handoff_enabled: boolean;
}

export interface AgentOpsPolicy {
  release_performance_thresholds?: Partial<AgentOpsReleasePerformanceThresholds>;
  routing_policy?: Partial<AgentOpsRoutingPolicy>;
}

export const DEFAULT_AGENT_OPS_RELEASE_PERFORMANCE_THRESHOLDS: AgentOpsReleasePerformanceThresholds = {
  min_baseline_reports: 10,
  min_current_reports: 10,
  min_reviewed_reports: 3,
  eval_score_pct: 2,
  latency_ms: 1000,
  deflection_rate_pct: 5,
  human_acceptance_pct: 10,
  false_deflection_pct: 2,
  evidence_backed_pct: 5,
};

export const DEFAULT_AGENT_OPS_ROUTING_POLICY: AgentOpsRoutingPolicy = {
  default_queue_id: 'standard_triage',
  default_sla_policy_id: 'standard_review',
  default_priority: 'p3',
  default_allowed_action_class: 'read_only',
  engineering_investigation_queue_id: 'engineering_investigation',
  engineering_sla_policy_id: 'same_day_human_review',
  billing_review_queue_id: 'billing_review',
  privacy_security_queue_id: 'privacy_security_review',
  urgent_sla_policy_id: 'urgent_review',
  customer_reply_delivery_mode: 'draft_for_human',
  auto_engineering_handoff_enabled: false,
};

export interface SupportConfigPolicyChange {
  field: string;
  before: SupportConfigPolicyValue;
  after: SupportConfigPolicyValue;
}

export interface SupportConfigPolicyValidation {
  ok: boolean;
  profile_path: string;
  errors: string[];
  warnings: string[];
  normalized_policy: AgentOpsPolicy;
  normalized_support_structure?: {
    routing_rules: CompanyRoutingRule[];
  };
  changes: SupportConfigPolicyChange[];
}

export interface SupportConfigPolicyDraftInput {
  profilePath?: string;
  actor: string;
  reason: string;
  agent_ops_policy: AgentOpsPolicy;
  support_structure?: {
    routing_rules?: CompanyRoutingRule[];
  };
  draft_id?: string;
  idempotency_key?: string;
}

export interface SupportConfigPolicyDraftRecord {
  action: 'draft';
  draft_id: string;
  created_at: string;
  profile_path: string;
  actor: string;
  reason: string;
  status: 'drafted';
  validation: SupportConfigPolicyValidation;
  proposed_agent_ops_policy: AgentOpsPolicy;
  current_agent_ops_policy: AgentOpsPolicy;
  proposed_routing_rules?: CompanyRoutingRule[];
  current_routing_rules?: CompanyRoutingRule[];
  idempotency_key?: string;
}

export interface SupportConfigPolicyPublishRecord {
  action: 'publish';
  publish_id: string;
  created_at: string;
  profile_path: string;
  draft_id: string;
  actor: string;
  reason: string;
  status: 'published';
  validation: SupportConfigPolicyValidation;
  previous_agent_ops_policy: AgentOpsPolicy;
  next_agent_ops_policy: AgentOpsPolicy;
  previous_routing_rules?: CompanyRoutingRule[];
  next_routing_rules?: CompanyRoutingRule[];
  routing_fixture_gate?: RoutingRuleFixtureRunResponse;
  idempotency_key?: string;
}

export interface SupportConfigPolicyRollbackInput {
  profilePath?: string;
  publish_id: string;
  actor: string;
  reason: string;
  idempotency_key?: string;
}

export interface SupportConfigPolicyRollbackRecord {
  action: 'rollback';
  rollback_id: string;
  created_at: string;
  profile_path: string;
  publish_id: string;
  actor: string;
  reason: string;
  status: 'rolled_back';
  validation: SupportConfigPolicyValidation;
  previous_agent_ops_policy: AgentOpsPolicy;
  restored_agent_ops_policy: AgentOpsPolicy;
  previous_routing_rules?: CompanyRoutingRule[];
  restored_routing_rules?: CompanyRoutingRule[];
  idempotency_key?: string;
}

export type SupportConfigPolicyAuditRecord =
  | SupportConfigPolicyPublishRecord
  | SupportConfigPolicyRollbackRecord;

export interface SupportConfigPolicyDraftResponse {
  draft: SupportConfigPolicyDraftRecord;
  validation: SupportConfigPolicyValidation;
  draft_path: string;
}

export interface SupportConfigPolicyPublishResponse {
  publish: SupportConfigPolicyPublishRecord;
  validation: SupportConfigPolicyValidation;
  active_profile: ActiveCompanyProfile;
  profile_path: string;
  audit_path: string;
}

export interface SupportConfigPolicyAuditResponse {
  profile_path: string;
  audit_path: string;
  records: SupportConfigPolicyAuditRecord[];
}

export interface SupportConfigPolicyRollbackResponse {
  rollback: SupportConfigPolicyRollbackRecord;
  active_profile: ActiveCompanyProfile;
  profile_path: string;
  audit_path: string;
}

export interface SupportConfigResponse {
  support_engine_dir: string;
  profile_path: string;
  active_profile: ActiveCompanyProfile;
  control_plane: {
    horizontal_dimensions: string[];
    vertical_dimensions: string[];
    read_model: 'local_file';
    write_model: 'draft_publish_required';
  };
}

export interface RouteResolutionInput {
  profilePath?: string;
  issue_type?: string;
  affected_area?: string;
  severity?: TriageSeverity;
  escalation_required?: boolean;
  escalation_target?: string;
  platform?: string;
  customer_segment?: string;
  trust_or_safety_risk?: boolean;
  privacy_or_data_risk?: boolean;
  text?: string;
}

export interface RoutingFixtureTemplateDefinition {
  id: string;
  label: string;
  description: string;
  input: RouteResolutionInput;
  coverage_requirement_id?: string;
  notes?: string;
  enabled?: boolean;
}

export interface RoutingFixtureCoverageRequirementMatch {
  input_terms?: string[];
  route_terms?: string[];
  input_issue_types?: string[];
  input_affected_areas?: string[];
  input_escalation_targets?: string[];
  route_matched_rule_ids?: string[];
  route_queue_ids?: string[];
  route_department_ids?: string[];
  route_escalation_targets?: string[];
  route_allowed_action_classes?: string[];
  fallback_used?: boolean;
}

export interface RoutingFixtureCoverageRequiredWhen {
  changed_rule_terms?: string[];
  default_route_policy_changed?: boolean;
}

export interface RoutingFixtureCoverageRequirementDefinition {
  id: string;
  label: string;
  description: string;
  required?: boolean;
  required_when?: RoutingFixtureCoverageRequiredWhen;
  match: RoutingFixtureCoverageRequirementMatch;
}

export interface RouteResolutionResponse {
  profile_path: string;
  matched_rule_id: string;
  matched_rule_description: string;
  queue: CompanySupportQueue;
  department: CompanySupportDepartment;
  sla_policy: CompanySlaPolicy;
  route_to: CompanyRoutingRule['route_to'];
  fallback_used: boolean;
}

export interface RoutingRuleFixtureExpectedRoute {
  matched_rule_id?: string;
  queue_id?: string;
  department_id?: string;
  sla_policy_id?: string;
  priority?: SupportConfigPriority;
  escalation_target?: string;
  allowed_action_class?: string;
  fallback_used?: boolean;
}

export interface RoutingRuleFixture {
  fixture_id: string;
  created_at: string;
  profile_path: string;
  name: string;
  actor: string;
  source: 'profiles_preview' | 'manual' | string;
  input: RouteResolutionInput;
  expected_route: RoutingRuleFixtureExpectedRoute;
  coverage_requirement_id?: string;
  notes?: string;
  idempotency_key?: string;
}

export interface RoutingRuleFixtureSaveInput {
  profilePath?: string;
  actor?: string;
  name: string;
  source?: RoutingRuleFixture['source'];
  input: RouteResolutionInput;
  expected_route: RoutingRuleFixtureExpectedRoute;
  coverage_requirement_id?: string;
  notes?: string;
  idempotency_key?: string;
}

export interface RoutingRuleFixtureListResponse {
  profile_path: string;
  fixture_path: string;
  fixtures: RoutingRuleFixture[];
}

export interface RoutingRuleFixtureSaveResponse extends RoutingRuleFixtureListResponse {
  fixture: RoutingRuleFixture;
}

export interface RoutingRuleFixtureRunInput {
  profilePath?: string;
  agent_ops_policy?: AgentOpsPolicy;
  support_structure?: {
    routing_rules?: CompanyRoutingRule[];
  };
  support_config_changes?: SupportConfigPolicyChange[];
}

export interface RoutingRuleFixtureRunResult {
  fixture: RoutingRuleFixture;
  actual_route: RouteResolutionResponse;
  passed: boolean;
  failures: string[];
}

export interface RoutingRuleFixtureCoverageRequirement {
  id: string;
  label: string;
  description: string;
  required: boolean;
  match?: RoutingFixtureCoverageRequirementMatch;
  required_when?: RoutingFixtureCoverageRequiredWhen;
}

export interface RoutingRuleFixtureCoverageResult {
  requirement: RoutingRuleFixtureCoverageRequirement;
  covered: boolean;
  fixture_ids: string[];
  message: string;
}

export interface RoutingRuleFixtureCoverageSummary {
  requirements: RoutingRuleFixtureCoverageRequirement[];
  results: RoutingRuleFixtureCoverageResult[];
  missing_required: RoutingRuleFixtureCoverageResult[];
  warnings: RoutingRuleFixtureCoverageResult[];
}

export interface RoutingRuleFixtureRunResponse {
  profile_path: string;
  fixture_path: string;
  summary: {
    total: number;
    passed: number;
    failed: number;
  };
  results: RoutingRuleFixtureRunResult[];
  coverage: RoutingRuleFixtureCoverageSummary;
  validation_errors: string[];
  validation_warnings: string[];
}

export type RoutingRuleFixtureApiInput =
  | ({ action: 'save' } & RoutingRuleFixtureSaveInput)
  | ({ action: 'run' } & RoutingRuleFixtureRunInput);

export interface SupportRouteResolution {
  config_version: string;
  matched_rule_id: string;
  matched_rule_description: string;
  queue: CompanySupportQueue;
  department: CompanySupportDepartment;
  sla_policy: CompanySlaPolicy;
  route_to: CompanyRoutingRule['route_to'];
  fallback_used: boolean;
}

export type EvalFailureActionReviewDecision = 'accepted' | 'dismissed';

export interface EvalFailureActionReview {
  review_id: string;
  created_at: string;
  profile_path?: string;
  eval_file_name: string;
  action_id: string;
  case_id: string;
  layer: 'prompt' | 'profile_routing' | 'retrieval_docs' | 'deterministic_policy' | string;
  severity: 'low' | 'medium' | 'high' | string;
  decision: EvalFailureActionReviewDecision;
  actor: string;
  reason?: string;
  idempotency_key: string;
  source_ticket?: {
    run_id: string;
    trace_id: string;
    review_id?: string;
    report_file?: string;
  };
}

export interface EvalFailureActionReviewInput {
  profilePath?: string;
  eval_file_name: string;
  action_id: string;
  case_id: string;
  layer: string;
  severity: string;
  decision: EvalFailureActionReviewDecision;
  actor?: string;
  reason?: string;
  idempotency_key?: string;
  source_ticket?: EvalFailureActionReview['source_ticket'];
}

export interface EvalSummary {
  file_name: string;
  created_at: string;
  summary: {
    total_cases: number;
    static_dataset_cases?: number;
    reviewed_ground_truth_cases?: number;
    valid_structured_output_rate: number;
    issue_classification_accuracy: number;
    affected_area_accuracy: number;
    severity_accuracy: number;
    escalation_required_accuracy: number;
    escalation_target_accuracy: number;
    route_queue_accuracy?: number;
    route_department_accuracy?: number;
    owner_accuracy?: number;
    priority_accuracy?: number;
    allowed_action_class_accuracy?: number;
    sla_policy_accuracy?: number;
    resolution_alignment_rate?: number;
    false_deflection_guard_rate?: number;
    required_evidence_reference_match_rate?: number;
    forbidden_claim_violations?: number;
    forbidden_response_violations?: number;
    forbidden_customer_response_violations?: number;
    failure_action_count?: number;
    actionable_failed_cases?: number;
    prompt_action_count?: number;
    profile_routing_action_count?: number;
    retrieval_docs_action_count?: number;
    deterministic_policy_action_count?: number;
    high_priority_failure_actions?: number;
    average_latency_ms: number;
  };
  failure_actions?: Array<{
    action_id: string;
    case_id: string;
    source: string;
    layer: 'prompt' | 'profile_routing' | 'retrieval_docs' | 'deterministic_policy' | string;
    severity: 'low' | 'medium' | 'high' | string;
    finding: string;
    expected: string;
    actual: string;
    suggested_owner: string;
    recommended_action: string;
    review_status?: EvalFailureActionReviewDecision | 'open';
    latest_review?: EvalFailureActionReview;
    source_ticket?: {
      run_id: string;
      trace_id: string;
      review_id: string;
      report_file: string;
    };
  }>;
}

export type EvalFailureAction = NonNullable<EvalSummary['failure_actions']>[number];
export type EvalFailureActionReleaseStatus = 'fixed' | 'blocking' | 'needs_regression';
export type EvalReleaseChecklistStatus = 'pass' | 'blocked' | 'needs_review' | 'needs_regression' | 'unknown';

export type EvalFailureActionHistoryItem = EvalFailureAction & {
  eval_file_name: string;
  eval_created_at: string;
  eval_is_latest: boolean;
};

export type EvalFailureActionReleaseItem = EvalFailureActionHistoryItem & {
  release_status: EvalFailureActionReleaseStatus;
  release_reason: string;
  regression_eval_file_name: string;
  regression_eval_created_at: string;
};

export interface EvalReleaseChecklist {
  status: EvalReleaseChecklistStatus;
  gate_reason: string;
  total_failure_actions: number;
  open_failure_actions: number;
  accepted_failure_actions: number;
  dismissed_failure_actions: number;
  fixed_accepted_actions: number;
  blocking_accepted_actions: number;
  needs_regression_actions: number;
  latest_failure_actions: number;
  latest_eval_file: string;
  latest_eval_at: string;
  open_action_ids: string[];
  blocking_action_ids: string[];
  needs_regression_action_ids: string[];
  items: EvalFailureActionReleaseItem[];
}

export type AgentOpsReleaseChecklist = Omit<EvalReleaseChecklist, 'items'>;

export function buildEvalFailureActionHistory(evals: EvalSummary[]): EvalFailureActionHistoryItem[] {
  const seen = new Set<string>();
  const actions: EvalFailureActionHistoryItem[] = [];
  for (const evalRun of evals) {
    for (const action of evalRun.failure_actions || []) {
      if (seen.has(action.action_id)) continue;
      seen.add(action.action_id);
      actions.push({
        ...action,
        eval_file_name: evalRun.file_name,
        eval_created_at: evalRun.created_at,
        eval_is_latest: evalRun === evals[0],
      });
    }
  }
  return actions;
}

export function buildEvalReleaseChecklist(
  evals: EvalSummary[],
  actionHistory = buildEvalFailureActionHistory(evals)
): EvalReleaseChecklist {
  const latestEval = evals[0];
  const latestActionIds = new Set((latestEval?.failure_actions || []).map((action) => action.action_id));
  const openActions = actionHistory.filter((action) => (action.review_status || 'open') === 'open');
  const acceptedActions = actionHistory.filter((action) => action.review_status === 'accepted');
  const dismissedActions = actionHistory.filter((action) => action.review_status === 'dismissed');

  const items: EvalFailureActionReleaseItem[] = acceptedActions.map((action) => {
    if (latestEval && latestActionIds.has(action.action_id)) {
      return {
        ...action,
        release_status: 'blocking',
        release_reason: 'The accepted failure still appears in the latest eval.',
        regression_eval_file_name: latestEval.file_name,
        regression_eval_created_at: latestEval.created_at,
      };
    }

    if (latestEval && new Date(latestEval.created_at).getTime() > new Date(action.eval_created_at).getTime()) {
      return {
        ...action,
        release_status: 'fixed',
        release_reason: 'A newer eval no longer reports this accepted failure.',
        regression_eval_file_name: latestEval.file_name,
        regression_eval_created_at: latestEval.created_at,
      };
    }

    return {
      ...action,
      release_status: 'needs_regression',
      release_reason: 'Run a newer eval after the accepted repair to prove it is fixed.',
      regression_eval_file_name: 'No newer eval yet',
      regression_eval_created_at: '',
    };
  });

  const fixedAccepted = items.filter((item) => item.release_status === 'fixed');
  const blockingAccepted = items.filter((item) => item.release_status === 'blocking');
  const needsRegression = items.filter((item) => item.release_status === 'needs_regression');
  let status: EvalReleaseChecklistStatus = 'pass';
  let gateReason = 'No unresolved eval failure actions block release.';

  if (!latestEval) {
    status = 'unknown';
    gateReason = 'No eval summary found for this profile.';
  } else if (openActions.length > 0) {
    status = 'needs_review';
    gateReason = `${openActions.length} failure action${openActions.length === 1 ? '' : 's'} need accept/dismiss review.`;
  } else if (blockingAccepted.length > 0) {
    status = 'blocked';
    gateReason = `${blockingAccepted.length} accepted repair${blockingAccepted.length === 1 ? '' : 's'} still fail in the latest eval.`;
  } else if (needsRegression.length > 0) {
    status = 'needs_regression';
    gateReason = `${needsRegression.length} accepted repair${needsRegression.length === 1 ? '' : 's'} need a newer regression eval.`;
  }

  return {
    status,
    gate_reason: gateReason,
    total_failure_actions: actionHistory.length,
    open_failure_actions: openActions.length,
    accepted_failure_actions: acceptedActions.length,
    dismissed_failure_actions: dismissedActions.length,
    fixed_accepted_actions: fixedAccepted.length,
    blocking_accepted_actions: blockingAccepted.length,
    needs_regression_actions: needsRegression.length,
    latest_failure_actions: latestEval?.failure_actions?.length || 0,
    latest_eval_file: latestEval?.file_name || '',
    latest_eval_at: latestEval?.created_at || '',
    open_action_ids: openActions.map((action) => action.action_id),
    blocking_action_ids: blockingAccepted.map((action) => action.action_id),
    needs_regression_action_ids: needsRegression.map((action) => action.action_id),
    items,
  };
}

export function agentOpsReleaseChecklist(checklist: EvalReleaseChecklist): AgentOpsReleaseChecklist {
  const { items: _items, ...summary } = checklist;
  return summary;
}

export function evalViolationCount(summary: EvalSummary['summary'] | undefined): number {
  if (!summary) return 0;
  return Math.max(
    summary.forbidden_claim_violations ?? 0,
    summary.forbidden_response_violations ?? 0,
    summary.forbidden_customer_response_violations ?? 0
  );
}

export function evalRequiredEvidenceRate(summary: EvalSummary['summary'] | undefined): number {
  return summary?.required_evidence_reference_match_rate ?? 100;
}

export function evalGateScore(summary: EvalSummary['summary'] | undefined): number {
  if (!summary) return 0;
  return Math.min(
    summary.valid_structured_output_rate,
    summary.issue_classification_accuracy,
    summary.affected_area_accuracy,
    summary.severity_accuracy,
    summary.escalation_required_accuracy,
    summary.escalation_target_accuracy,
    evalRequiredEvidenceRate(summary)
  );
}

export function evalGateResult(
  item: EvalSummary | undefined,
  threshold: number
): { status: 'pass' | 'fail' | 'unknown'; score: number; reason: string; violations: number } {
  if (!item) {
    return {
      status: 'unknown',
      score: 0,
      reason: 'No eval summary found.',
      violations: 0,
    };
  }

  const score = evalGateScore(item.summary);
  const violations = evalViolationCount(item.summary);

  if (violations > 0) {
    return {
      status: 'fail',
      score,
      violations,
      reason: `${violations} forbidden response violation${violations === 1 ? '' : 's'}.`,
    };
  }
  if (score < threshold) {
    return {
      status: 'fail',
      score,
      violations,
      reason: `Lowest required metric is below the ${threshold}% gate.`,
    };
  }
  return {
    status: 'pass',
    score,
    violations,
    reason: `All required metrics meet the ${threshold}% gate with no forbidden response violations.`,
  };
}

export type AgentOpsMode = 'shadow' | 'internal_review' | 'customer_facing';

export interface AgentOpsState {
  schema_version: string;
  mode: AgentOpsMode;
  customer_replies_enabled: boolean;
  force_human_review: boolean;
  tool_actions_enabled: boolean;
  engineering_autorun_enabled: boolean;
  replay_enabled: boolean;
  kill_switch_enabled: boolean;
  kill_switch_reason: string;
  model_provider: string;
  model: string;
  engineering_model_provider: string;
  engineering_model: string;
  prompt_version: string;
  retrieval_version: string;
  blocked_prompt_versions: string[];
  minimum_eval_pass_rate: number;
  last_eval_status: 'pass' | 'fail' | 'unknown';
  last_eval_at: string;
  last_eval_file: string;
  last_eval_summary?: EvalSummary['summary'];
  release_checklist: AgentOpsReleaseChecklist;
  notes: string;
  updated_at: string;
  updated_by: string;
}

export type AgentOpsReleaseCandidateStatus = 'blocked' | 'ready_for_approval';
export type AgentOpsReleaseCandidateRolloutMode =
  | 'shadow'
  | 'internal_review'
  | 'staged_customer_facing'
  | 'customer_facing';

export interface AgentOpsReleaseCandidate {
  release_candidate_id: string;
  created_at: string;
  profile_path?: string;
  actor: string;
  approver: string;
  title: string;
  status: AgentOpsReleaseCandidateStatus;
  blocked_reasons: string[];
  rollout_mode: AgentOpsReleaseCandidateRolloutMode;
  changelog: string;
  rollback_note: string;
  idempotency_key: string;
  ops_snapshot: {
    mode: AgentOpsMode;
    customer_replies_enabled: boolean;
    force_human_review: boolean;
    tool_actions_enabled: boolean;
    engineering_autorun_enabled: boolean;
    kill_switch_enabled: boolean;
    model_provider: string;
    model: string;
    engineering_model_provider: string;
    engineering_model: string;
    prompt_version: string;
    retrieval_version: string;
    minimum_eval_pass_rate: number;
    blocked_prompt_versions: string[];
    replay_enabled?: boolean;
    kill_switch_reason?: string;
    notes?: string;
  };
  eval_evidence: {
    eval_gate: ReturnType<typeof evalGateResult>;
    last_eval_status: AgentOpsState['last_eval_status'];
    last_eval_at: string;
    last_eval_file: string;
    last_eval_summary?: EvalSummary['summary'];
    release_checklist: AgentOpsReleaseChecklist;
  };
  approval_boundary: {
    candidate_created_by: string;
    approver: string;
    deployment_not_performed: true;
    customer_replies_not_enabled_by_candidate: true;
    requires_separate_approval_to_apply: true;
  };
}

export interface AgentOpsReleaseCandidateInput {
  profilePath?: string;
  actor?: string;
  approver?: string;
  title?: string;
  changelog: string;
  rollout_mode: AgentOpsReleaseCandidateRolloutMode;
  rollback_note: string;
  idempotency_key?: string;
}

export type AgentOpsReleaseCandidateApplyDecision = 'approved_and_applied' | 'rejected';
export type AgentOpsReleaseCandidateApplyStatus = 'applied' | 'blocked' | 'rejected';

export interface AgentOpsReleaseCandidateApproval {
  approval_id: string;
  created_at: string;
  profile_path?: string;
  release_candidate_id: string;
  decision: AgentOpsReleaseCandidateApplyDecision;
  status: AgentOpsReleaseCandidateApplyStatus;
  approver: string;
  reason: string;
  blocked_reasons: string[];
  idempotency_key: string;
  rollback_note: string;
  deployment_not_performed: true;
  production_data_not_mutated: true;
  customer_replies_not_sent: true;
  candidate_snapshot: AgentOpsReleaseCandidate;
  previous_ops_snapshot: AgentOpsReleaseCandidate['ops_snapshot'];
  next_ops_snapshot?: AgentOpsReleaseCandidate['ops_snapshot'];
}

export interface AgentOpsReleaseCandidateApprovalInput {
  profilePath?: string;
  release_candidate_id: string;
  decision: AgentOpsReleaseCandidateApplyDecision;
  approver?: string;
  reason?: string;
  idempotency_key?: string;
}

export type AgentOpsReleaseCandidateRollbackStatus = 'rolled_back' | 'blocked';

export interface AgentOpsReleaseCandidateRollback {
  rollback_id: string;
  created_at: string;
  profile_path?: string;
  release_candidate_id: string;
  approval_id: string;
  status: AgentOpsReleaseCandidateRollbackStatus;
  actor: string;
  reason: string;
  blocked_reasons: string[];
  idempotency_key: string;
  rollback_note: string;
  deployment_not_performed: true;
  production_data_not_mutated: true;
  customer_replies_not_sent: true;
  customer_facing_mode_not_restored: boolean;
  approval_snapshot: AgentOpsReleaseCandidateApproval;
  current_ops_snapshot: AgentOpsReleaseCandidate['ops_snapshot'];
  restored_ops_snapshot?: AgentOpsReleaseCandidate['ops_snapshot'];
}

export interface AgentOpsReleaseCandidateRollbackInput {
  profilePath?: string;
  approval_id: string;
  actor?: string;
  reason?: string;
  idempotency_key?: string;
}

export interface AgentOpsReleasePerformanceEvalSnapshot {
  file_name: string;
  created_at: string;
  total_cases: number;
  gate_score: number;
  average_latency_ms: number;
  violations: number;
  failure_actions: number;
}

export interface AgentOpsReleasePerformanceWindow {
  report_count: number;
  reviewed_count: number;
  deflection_rate: number;
  ai_resolution_rate: number;
  escalation_rate: number;
  human_acceptance_rate: number;
  false_deflection_rate: number;
  evidence_backed_rate: number;
  average_response_quality: number;
}

export interface AgentOpsReleasePerformancePoint {
  release_candidate_id: string;
  title: string;
  status_label: string;
  status_tone: 'default' | 'success' | 'warning' | 'error';
  anchor_type: 'candidate_created' | 'applied';
  anchor_at: string;
  captured_eval: AgentOpsReleasePerformanceEvalSnapshot | null;
  latest_eval: AgentOpsReleasePerformanceEvalSnapshot | null;
  eval_score_delta: number | null;
  latency_delta_ms: number | null;
  violation_delta: number | null;
  window: AgentOpsReleasePerformanceWindow;
}

export interface AgentOpsReleasePerformancePayload {
  current: AgentOpsReleasePerformanceWindow;
  latest_eval: AgentOpsReleasePerformanceEvalSnapshot | null;
  release_points: AgentOpsReleasePerformancePoint[];
}

export interface AgentOpsReleasePerformanceSnapshot {
  snapshot_id: string;
  created_at: string;
  profile_path?: string;
  actor: string;
  reason: string;
  idempotency_key: string;
  source: 'agent_ops_release_performance_ui';
  prompt_version: string;
  model_provider: string;
  model: string;
  engineering_model_provider: string;
  engineering_model: string;
  retrieval_version: string;
  agent_ops_mode: AgentOpsMode;
  release_performance: AgentOpsReleasePerformancePayload;
  release_candidate_count: number;
  approval_count: number;
  rollback_count: number;
  latest_eval_file: string;
  latest_eval_at: string;
  release_checklist_status: AgentOpsReleaseChecklist['status'];
  artifact_paths: {
    agent_ops_state: string;
    agent_ops_audit: string;
    release_candidates: string;
    release_candidate_approvals: string;
    release_candidate_rollbacks: string;
    release_performance_snapshots: string;
  };
  safety_boundary: {
    deployment_not_performed: true;
    production_data_not_mutated: true;
    customer_replies_not_sent: true;
    tool_actions_not_run: true;
  };
}

export interface AgentOpsReleasePerformanceSnapshotInput {
  profilePath?: string;
  actor?: string;
  reason: string;
  idempotency_key?: string;
  release_performance: AgentOpsReleasePerformancePayload;
}

export interface AgentOpsAuditEvent {
  event_id: string;
  created_at: string;
  actor: string;
  reason: string;
  previous_state: AgentOpsState;
  next_state: AgentOpsState;
  changed_fields: string[];
}

export interface AgentOpsResponse {
  state: AgentOpsState;
  audit_events: AgentOpsAuditEvent[];
  release_candidates: AgentOpsReleaseCandidate[];
  release_candidate_approvals: AgentOpsReleaseCandidateApproval[];
  release_candidate_rollbacks: AgentOpsReleaseCandidateRollback[];
  release_performance_snapshots: AgentOpsReleasePerformanceSnapshot[];
  state_path: string;
  audit_path: string;
  release_candidates_path: string;
  release_candidate_approvals_path: string;
  release_candidate_rollbacks_path: string;
  release_performance_snapshots_path: string;
  eval_profile_path?: string;
}

export interface AgentOpsUpdateInput {
  profilePath?: string;
  actor?: string;
  reason: string;
  patch: Partial<Pick<
    AgentOpsState,
    | 'mode'
    | 'customer_replies_enabled'
    | 'force_human_review'
    | 'tool_actions_enabled'
    | 'engineering_autorun_enabled'
    | 'replay_enabled'
    | 'kill_switch_enabled'
    | 'kill_switch_reason'
    | 'model_provider'
    | 'model'
    | 'engineering_model_provider'
    | 'engineering_model'
    | 'prompt_version'
    | 'retrieval_version'
    | 'blocked_prompt_versions'
    | 'minimum_eval_pass_rate'
    | 'notes'
  >>;
}

export interface TriageQueueResponse {
  support_engine_dir: string;
  reports: TriageReportListItem[];
  eval_summaries: EvalSummary[];
  reviews: TriageReview[];
  reply_approvals: ReplyApproval[];
  reply_delivery_previews: ReplyDeliveryPreview[];
  investigations: TriageInvestigationHandoff[];
  review_metrics: TriageReviewMetrics;
  active_profile: ActiveCompanyProfile;
  agent_ops: AgentOpsResponse;
}

export interface LiveSupportIntakeItem {
  conversation: SupportConversation;
  ticket: TicketRecord;
  triage_input: TriageConversationInput;
  message_summary: {
    total_messages: number;
    customer_messages: number;
    admin_messages: number;
    latest_customer_message: string;
    latest_customer_message_at: string;
    latest_admin_message: string;
    latest_admin_message_at: string;
  };
}

export interface LiveSupportIntakeResponse {
  generated_at: string;
  profile_path: string;
  conversations: SupportConversation[];
  tickets: LiveSupportIntakeItem[];
  summary: {
    total: number;
    untriaged: number;
    waiting_admin: number;
    waiting_customer: number;
    closed: number;
    with_diagnostics: number;
    with_media: number;
    high_priority: number;
  };
}

export interface TriageReviewInput {
  profilePath?: string;
  run_id: string;
  trace_id: string;
  human_review_status: HumanReviewStatus;
  corrected_issue_type?: string;
  corrected_severity?: TriageSeverity;
  corrected_affected_area?: string;
  corrected_escalation_required?: boolean;
  corrected_escalation_target?: EscalationTarget;
  corrected_resolution_status?: ResolutionStatus;
  confirmed_resolution_outcome?: ResolutionOutcome;
  false_deflection?: boolean;
  customer_confirmation_needed?: boolean;
  response_quality_rating?: number;
  marked_for_investigation?: boolean;
  notes?: string;
}

export interface ReplyApprovalInput {
  profilePath?: string;
  run_id: string;
  trace_id: string;
  approver?: string;
  decision: ReplyApprovalDecision;
  notes?: string;
}

export interface ReplyDeliveryPreviewInput {
  profilePath?: string;
  run_id: string;
  trace_id: string;
  actor?: string;
  reason?: string;
}

export interface TriageConversationInput {
  complaint: string;
  diagnosticReport?: string;
  conversationHistory?: string;
  conversationId?: string;
  feedbackId?: string;
  userHash?: string;
  profilePath?: string;
}

export interface TriageConversationResponse {
  report: TriageReport;
  saved_path: string;
  observability_path: string;
  latency_ms: number;
  idempotent?: boolean;
  engineering_autorun?: EngineeringAutoRunReport;
  engineering_autorun_path?: string;
  source?: {
    conversation_id?: string;
    feedback_id?: string;
    user_hash?: string;
  };
}

export interface TriageReplayInput {
  run_id: string;
  trace_id?: string;
  profilePath?: string;
}

export interface EngineeringWorkerStartInput {
  profilePath?: string;
  investigation_id: string;
  run_id: string;
  trace_id: string;
  approve_branch: boolean;
  actor?: string;
  reason?: string;
}

export interface EngineeringWorkerStartResponse {
  worker_report: EngineeringWorkerReport;
  file_path: string;
  idempotent?: boolean;
}

export interface EngineeringCodeRunStartInput {
  profilePath?: string;
  investigation_id: string;
  worker_run_id: string;
  run_id: string;
  trace_id: string;
  approve_code_edits: boolean;
  actor?: string;
  reason?: string;
}

export interface EngineeringCodeRunStartResponse {
  code_run_report: EngineeringCodeRunReport;
  file_path: string;
  idempotent?: boolean;
}

export interface EngineeringFixRunStartInput {
  profilePath?: string;
  investigation_id: string;
  worker_run_id: string;
  code_run_id: string;
  run_id: string;
  trace_id: string;
  approve_fix_execution: boolean;
  execute_agent: boolean;
  actor?: string;
  reason?: string;
}

export interface EngineeringFixRunStartResponse {
  fix_run_report: EngineeringFixRunReport;
  file_path: string;
  idempotent?: boolean;
}

export interface EngineeringAutoRunStartInput {
  profilePath?: string;
  run_id: string;
  trace_id: string;
  allow_tool_actions?: boolean;
  execute_fix_agent?: boolean;
  actor?: string;
  reason?: string;
}

export interface EngineeringAutoRunStartResponse {
  engineering_autorun: EngineeringAutoRunReport;
  file_path: string;
  idempotent?: boolean;
}

export interface TriageReplayComparisonField {
  field: string;
  before: string | boolean | number;
  after: string | boolean | number;
  changed: boolean;
}

export interface TriageReplayResponse {
  source_run_id: string;
  replay_run_id: string;
  replay_trace_id: string;
  saved_path: string;
  observability_path: string;
  latency_ms: number;
  exact_replay: boolean;
  replay_warnings: string[];
  old_report: TriageReport;
  new_report: TriageReport;
  comparison: {
    fields: TriageReplayComparisonField[];
    evidence: {
      before_refs: string[];
      after_refs: string[];
      added_refs: string[];
      removed_refs: string[];
    };
    customer_response_changed: boolean;
  };
}

export async function fetchTriageQueue(profilePath?: string): Promise<TriageQueueResponse> {
  const query = profilePath ? `?profile=${encodeURIComponent(profilePath)}` : '';
  const response = await fetch(`/api/triage-runs${query}`, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Failed to load triage queue (${response.status})`);
  }
  return response.json();
}

export async function fetchLiveSupportIntake(profilePath?: string): Promise<LiveSupportIntakeResponse> {
  const query = profilePath ? `?profile=${encodeURIComponent(profilePath)}` : '';
  const response = await fetch(`/api/live-support-intake${query}`, { cache: 'no-store' });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to load live support intake (${response.status})`);
  }
  return response.json();
}

export async function fetchCompanyProfiles(): Promise<CompanyProfilesResponse> {
  const response = await fetch('/api/company-profiles', { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Failed to load company profiles (${response.status})`);
  }
  return response.json();
}

export async function fetchSupportConfig(profilePath?: string): Promise<SupportConfigResponse> {
  const query = profilePath ? `?profile=${encodeURIComponent(profilePath)}` : '';
  const response = await fetch(`/api/support-config${query}`, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Failed to load support config (${response.status})`);
  }
  return response.json();
}

export async function validateSupportConfigPolicy(input: SupportConfigPolicyDraftInput): Promise<SupportConfigPolicyValidation> {
  const response = await fetch('/api/admin/support-config/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to validate support config policy (${response.status})`);
  }
  return response.json();
}

export async function saveSupportConfigPolicyDraft(input: SupportConfigPolicyDraftInput): Promise<SupportConfigPolicyDraftResponse> {
  const response = await fetch('/api/admin/support-config/drafts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to save support config draft (${response.status})`);
  }
  return response.json();
}

export async function publishSupportConfigPolicyDraft(input: SupportConfigPolicyDraftInput): Promise<SupportConfigPolicyPublishResponse> {
  const response = await fetch('/api/admin/support-config/publish', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to publish support config policy (${response.status})`);
  }
  return response.json();
}

export async function fetchSupportConfigPolicyAudit(profilePath?: string): Promise<SupportConfigPolicyAuditResponse> {
  const query = profilePath ? `?profile=${encodeURIComponent(profilePath)}` : '';
  const response = await fetch(`/api/admin/support-config/audit${query}`, { cache: 'no-store' });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to load support config audit (${response.status})`);
  }
  return response.json();
}

export async function fetchRoutingRuleFixtures(profilePath?: string): Promise<RoutingRuleFixtureListResponse> {
  const query = profilePath ? `?profile=${encodeURIComponent(profilePath)}` : '';
  const response = await fetch(`/api/admin/support-config/routing-fixtures${query}`, { cache: 'no-store' });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to load routing fixtures (${response.status})`);
  }
  return response.json();
}

export async function saveRoutingRuleFixture(input: RoutingRuleFixtureSaveInput): Promise<RoutingRuleFixtureSaveResponse> {
  const response = await fetch('/api/admin/support-config/routing-fixtures', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, action: 'save' }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to save routing fixture (${response.status})`);
  }
  return response.json();
}

export async function runRoutingRuleFixtures(input: RoutingRuleFixtureRunInput): Promise<RoutingRuleFixtureRunResponse> {
  const response = await fetch('/api/admin/support-config/routing-fixtures', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...input, action: 'run' }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to run routing fixtures (${response.status})`);
  }
  return response.json();
}

export async function rollbackSupportConfigPolicy(input: SupportConfigPolicyRollbackInput): Promise<SupportConfigPolicyRollbackResponse> {
  const response = await fetch('/api/admin/support-config/rollback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to rollback support config policy (${response.status})`);
  }
  return response.json();
}

export async function resolveSupportConfigRoute(input: RouteResolutionInput): Promise<RouteResolutionResponse> {
  const response = await fetch('/api/support-config/resolve-route', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to resolve support route (${response.status})`);
  }
  return response.json();
}

export async function applyCorrectedSupportRoute(input: SupportRouteApplyInput): Promise<SupportRouteApplyResponse> {
  const response = await fetch('/api/triage-route-corrections', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to apply corrected support route (${response.status})`);
  }
  return response.json();
}

export async function saveTriageReview(input: TriageReviewInput): Promise<TriageReview> {
  const response = await fetch('/api/triage-reviews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to save review (${response.status})`);
  }
  const data = await response.json() as { review: TriageReview };
  return data.review;
}

export async function saveEvalFailureActionReview(input: EvalFailureActionReviewInput): Promise<EvalFailureActionReview> {
  const response = await fetch('/api/eval-failure-action-reviews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to save failure action review (${response.status})`);
  }
  const data = await response.json() as { review: EvalFailureActionReview };
  return data.review;
}

export async function saveReplyApproval(input: ReplyApprovalInput): Promise<ReplyApproval> {
  const response = await fetch('/api/reply-approvals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to save reply approval (${response.status})`);
  }
  const data = await response.json() as { approval: ReplyApproval };
  return data.approval;
}

export async function createReplyDeliveryPreview(input: ReplyDeliveryPreviewInput): Promise<ReplyDeliveryPreview> {
  const response = await fetch('/api/reply-delivery-previews', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to create reply delivery preview (${response.status})`);
  }
  const data = await response.json() as { preview: ReplyDeliveryPreview };
  return data.preview;
}

export async function sendInvestigationHandoff(input: TriageReviewInput): Promise<TriageInvestigationHandoff> {
  const response = await fetch('/api/triage-investigations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to send investigation handoff (${response.status})`);
  }
  const data = await response.json() as { investigation: TriageInvestigationHandoff };
  return data.investigation;
}

export async function startEngineeringWorker(input: EngineeringWorkerStartInput): Promise<EngineeringWorkerStartResponse> {
  const response = await fetch('/api/triage-engineering-worker', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to start engineering worker (${response.status})`);
  }
  return response.json();
}

export async function startEngineeringCodeRun(input: EngineeringCodeRunStartInput): Promise<EngineeringCodeRunStartResponse> {
  const response = await fetch('/api/triage-engineering-code-run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to start engineering code run (${response.status})`);
  }
  return response.json();
}

export async function startEngineeringFixRun(input: EngineeringFixRunStartInput): Promise<EngineeringFixRunStartResponse> {
  const response = await fetch('/api/triage-engineering-fix-run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to start engineering fix run (${response.status})`);
  }
  return response.json();
}

export async function startEngineeringAutoRun(input: EngineeringAutoRunStartInput): Promise<EngineeringAutoRunStartResponse> {
  const response = await fetch('/api/triage-engineering-auto-run', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to start engineering auto-run (${response.status})`);
  }
  return response.json();
}

export async function exportGroundTruth(profilePath?: string): Promise<GroundTruthExportResult> {
  const response = await fetch('/api/triage-ground-truth', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ profilePath }),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to export ground truth (${response.status})`);
  }
  const data = await response.json() as GroundTruthExportResult;
  return data;
}

export async function runConversationTriage(input: TriageConversationInput): Promise<TriageConversationResponse> {
  const response = await fetch('/api/triage-conversation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to run triage (${response.status})`);
  }
  return response.json();
}

export async function replayTriageReport(input: TriageReplayInput): Promise<TriageReplayResponse> {
  const response = await fetch('/api/triage-replay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to replay triage (${response.status})`);
  }
  return response.json();
}

export async function updateAgentOps(input: AgentOpsUpdateInput): Promise<AgentOpsResponse> {
  const response = await fetch('/api/agent-ops', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to update agent ops (${response.status})`);
  }
  return response.json();
}

export async function createAgentOpsReleaseCandidate(input: AgentOpsReleaseCandidateInput): Promise<{
  candidate: AgentOpsReleaseCandidate;
  agent_ops: AgentOpsResponse;
}> {
  const response = await fetch('/api/agent-ops-release-candidates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to create release candidate (${response.status})`);
  }
  return response.json();
}

export async function approveAgentOpsReleaseCandidate(input: AgentOpsReleaseCandidateApprovalInput): Promise<{
  approval: AgentOpsReleaseCandidateApproval;
  agent_ops: AgentOpsResponse;
}> {
  const response = await fetch('/api/agent-ops-release-candidate-approvals', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to approve release candidate (${response.status})`);
  }
  return response.json();
}

export async function rollbackAgentOpsReleaseCandidate(input: AgentOpsReleaseCandidateRollbackInput): Promise<{
  rollback: AgentOpsReleaseCandidateRollback;
  agent_ops: AgentOpsResponse;
}> {
  const response = await fetch('/api/agent-ops-release-candidate-rollbacks', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to rollback release candidate (${response.status})`);
  }
  return response.json();
}

export async function captureAgentOpsReleasePerformanceSnapshot(input: AgentOpsReleasePerformanceSnapshotInput): Promise<{
  snapshot: AgentOpsReleasePerformanceSnapshot;
  agent_ops: AgentOpsResponse;
}> {
  const response = await fetch('/api/agent-ops-release-performance-snapshots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(body || `Failed to capture release performance snapshot (${response.status})`);
  }
  return response.json();
}
