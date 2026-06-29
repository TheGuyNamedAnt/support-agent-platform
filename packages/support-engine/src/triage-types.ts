export type Severity = 'low' | 'medium' | 'high' | 'critical';
export type Confidence = 'low' | 'medium' | 'high';
export type TriageStatus =
  | 'needs_more_info'
  | 'ready_for_investigation'
  | 'not_a_bug'
  | 'duplicate_possible';
export type InputSource =
  | 'local_cli'
  | 'support_chat'
  | 'feedback_form'
  | 'admin_replay'
  | 'eval_runner'
  | 'shadow_mode';
export type EscalationTarget = string;
export type InternalPriority = 'p3' | 'p2' | 'p1' | 'p0';
export type HumanReviewStatus =
  | 'not_required'
  | 'pending'
  | 'approved'
  | 'corrected'
  | 'escalated';
export type AllowedActionClass =
  | 'read_only'
  | 'support_artifact_write'
  | 'draft_issue'
  | 'human_approved_data_action'
  | 'forbidden';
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

export interface ProfilePolicyRule {
  id: string;
  description: string;
  match: {
    any_text_patterns?: string[];
    all_text_patterns?: string[];
    issue_type?: string;
    affected_area?: string;
    unless_issue_type?: string;
  };
  set: {
    issue_type?: string;
    affected_area?: string;
    severity?: Severity;
    escalation_required?: boolean;
    escalation_target?: EscalationTarget;
    suggested_internal_priority?: InternalPriority;
    human_review_status?: HumanReviewStatus;
    trust_or_safety_risk?: boolean;
    privacy_or_data_risk?: boolean;
  };
  reason?: string;
}

export interface ProfileRetrievalPlanningRule {
  affected_area: string;
  query_terms: string[];
  patterns: string[];
  include_internal?: boolean;
}

export interface ProfileRetrievalPlanning {
  platform_patterns?: Array<{
    platform: string;
    patterns: string[];
  }>;
  area_patterns?: ProfileRetrievalPlanningRule[];
  high_risk_patterns?: string[];
  default_source_ids?: string[];
  internal_source_ids?: string[];
  engineering_source_ids?: string[];
}

export interface ProfileCustomerMacro {
  id: string;
  title: string;
  applies_to: {
    issue_type?: string;
    affected_area?: string;
    escalation_required?: boolean;
  };
  customer_safe_template: string;
  ask_for?: string[];
  must_not_say?: string[];
}

export interface ProfileSupportDepartment {
  id: string;
  name: string;
  description: string;
  escalation_target: EscalationTarget;
  owner?: string;
}

export interface ProfileSupportQueue {
  id: string;
  name: string;
  description: string;
  department_id: string;
  default_priority: InternalPriority;
  default_sla_policy_id: string;
  channels?: string[];
}

export interface ProfileSlaPolicy {
  id: string;
  name: string;
  description: string;
  first_response_minutes: number;
  human_review_minutes: number;
  escalation_after_minutes: number;
}

export interface ProfileRoutingRule {
  id: string;
  description: string;
  match: {
    issue_type?: string;
    affected_area?: string;
    severity?: Severity | Severity[];
    escalation_required?: boolean;
    escalation_target?: EscalationTarget;
    platform?: string | string[];
    customer_segment?: string | string[];
    trust_or_safety_risk?: boolean;
    privacy_or_data_risk?: boolean;
    any_text_patterns?: string[];
  };
  route_to: {
    queue_id: string;
    department_id: string;
    escalation_target: EscalationTarget;
    priority: InternalPriority;
    sla_policy_id: string;
    allowed_action_class: AllowedActionClass;
  };
}

export interface ProfileSupportStructure {
  departments: ProfileSupportDepartment[];
  queues: ProfileSupportQueue[];
  sla_policies: ProfileSlaPolicy[];
  routing_rules: ProfileRoutingRule[];
}

export interface ProfileConfigLifecycle {
  source: 'local_file' | 'config_api' | 'database' | 'remote_config';
  environment: 'local' | 'staging' | 'production';
  active_version: string;
  status: 'draft' | 'published' | 'deprecated';
  requires_approval_for: string[];
  rollback_supported: boolean;
  audit_log_destination_id?: string;
}

export interface ProfileConfigApi {
  mode: 'read_only' | 'draft_publish' | 'managed_service';
  runtime_read_endpoint: string;
  route_resolution_endpoint: string;
  admin_draft_endpoint?: string;
  validation_endpoint?: string;
  publish_endpoint?: string;
  rollback_endpoint?: string;
}

export interface SupportRouteResolution {
  config_version: string;
  matched_rule_id: string;
  matched_rule_description: string;
  queue: {
    id: string;
    name: string;
    description: string;
    department_id: string;
    default_priority: InternalPriority;
    default_sla_policy_id: string;
    channels?: string[];
  };
  department: {
    id: string;
    name: string;
    description: string;
    escalation_target: EscalationTarget;
    owner?: string;
  };
  sla_policy: {
    id: string;
    name: string;
    description: string;
    first_response_minutes: number;
    human_review_minutes: number;
    escalation_after_minutes: number;
  };
  route_to: {
    queue_id: string;
    department_id: string;
    escalation_target: EscalationTarget;
    priority: InternalPriority;
    sla_policy_id: string;
    allowed_action_class: AllowedActionClass;
  };
  fallback_used: boolean;
}

export interface CompanyProfile {
  schema_version: string;
  profile_kind?: 'company_support_agent';
  company?: {
    name: string;
    slug: string;
    description: string;
    support_email?: string;
    timezone?: string;
  };
  products?: Array<{
    name: string;
    slug: string;
    description: string;
    platforms: string[];
  }>;
  project: {
    name: string;
    slug: string;
    description: string;
    support_email?: string;
  };
  issue_types: string[];
  affected_areas: string[];
  severity_policy: {
    levels: Severity[];
    rules: Array<{
      severity: Severity;
      description: string;
      examples?: string[];
    }>;
  };
  escalation_rules: Array<{
    id: string;
    description: string;
    target: EscalationTarget;
    priority: InternalPriority;
    examples?: string[];
  }>;
  safe_actions: string[];
  forbidden_actions: string[];
  diagnostic_fields: string[];
  human_review_destinations: EscalationTarget[];
  retrieval_sources: Array<{
    id: string;
    type: string;
    description: string;
    freshness_policy: string;
    audience?: KnowledgeAudience;
    path?: string;
    enabled?: boolean;
  }>;
  retrieval_planning?: ProfileRetrievalPlanning;
  knowledge_manifest_path?: string;
  customer_macros?: ProfileCustomerMacro[];
  support_structure?: ProfileSupportStructure;
  config_lifecycle?: ProfileConfigLifecycle;
  config_api?: ProfileConfigApi;
  customer_tone: {
    style: string;
    must_do: string[];
    must_not_do: string[];
  };
  support_channels?: Array<{
    id: string;
    type: string;
    description: string;
  }>;
  artifact_destinations?: Array<{
    id: string;
    type: string;
    path?: string;
    description: string;
  }>;
  observability_policy?: {
    required_fields: string[];
    retention: string;
    pii_handling: string;
  };
  safety_policy?: {
    permission_classes: string[];
    forbidden_without_human_approval: string[];
    customer_response_forbidden_claims: string[];
  };
  compliance_policy?: {
    privacy_review_required_for: string[];
    data_retention: string;
    audit_log_required: boolean;
  };
  policy_rules?: ProfilePolicyRule[];
}

export type ProjectProfile = CompanyProfile;

export interface EvidenceSource {
  type:
    | 'customer_message'
    | 'diagnostic_report'
    | 'support_history'
    | 'product_doc'
    | 'known_bug'
    | 'release_note'
    | 'code_reference'
    | 'human_note';
  reference: string;
  summary: string;
  audience?: KnowledgeAudience;
}

export interface RetrievedKnowledgeSource extends EvidenceSource {
  id: string;
  source_id: string;
  title: string;
  version: string;
  last_updated: string;
  freshness_policy: string;
  audience: KnowledgeAudience;
  customer_safe: boolean;
  score: number;
  authority: number;
  matched_terms: string[];
  excerpt: string;
}

export interface RetrievalResult {
  version: string;
  query: string;
  sources: RetrievedKnowledgeSource[];
  latencyMs: number;
  plan?: {
    version: string;
    platform: string;
    likely_affected_area: string;
    search_queries: string[];
    source_ids: string[];
    include_internal: boolean;
    include_engineering: boolean;
    confidence: Confidence;
    reason: string;
  };
}

export interface TriageReport {
  run_id: string;
  trace_id: string;
  prompt_version: string;
  model: string;
  input_source: InputSource;
  retrieval_plan: RetrievalResult['plan'] | null;
  support_route: SupportRouteResolution | null;
  title: string;
  issue_type: string;
  severity: Severity;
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
  confidence: Confidence;
  customer_urgency: Severity;
  business_impact: Severity;
  trust_or_safety_risk: boolean;
  privacy_or_data_risk: boolean;
  escalation_required: boolean;
  escalation_reason: string;
  escalation_target: EscalationTarget;
  suggested_internal_priority: InternalPriority;
  suggested_next_action: string;
  customer_response_draft: string;
  resolution_mode: ResolutionMode;
  resolution_status: ResolutionStatus;
  deflection_eligible: boolean;
  deflection_reason: string;
  customer_reply_allowed: boolean;
  requires_customer_confirmation: boolean;
  resolution_confidence: Confidence;
  reply_delivery_mode: ReplyDeliveryMode;
  customer_confirmation_question: string;
  resolution_success_criteria: string[];
  false_deflection_risk: FalseDeflectionRisk;
  false_deflection_risk_reason: string;
  customer_safe_knowledge_only: boolean;
  customer_safe_knowledge_reason: string;
  reply_gate: ReplyGate;
  handoff_summary: string;
  unsafe_to_resolve_reason: string;
  internal_action_needed: string;
  evidence_sources: EvidenceSource[];
  human_review_status: HumanReviewStatus;
  allowed_action_class: AllowedActionClass;
  replay_input: {
    complaint: string;
    diagnostic_report: string;
    conversation_history: string;
  };
}

export interface TriageInput {
  complaint: string;
  diagnosticReport?: string;
  conversationHistory?: string;
  inputSource?: InputSource;
  profilePath?: string;
}

export interface TriageRunResult {
  report: TriageReport;
  rawModelOutput: string;
  providerMetadata: ModelProviderResponse;
  retrieval: RetrievalResult;
  latencyMs: number;
}

export interface ModelProviderResponse {
  provider: string;
  model: string;
  outputText: string;
  rawResponse: unknown;
  latencyMs: number;
  promptTokens: number;
  completionTokens: number;
  estimatedCost: number;
  finishReason: string;
}

export interface ObservabilityEvent {
  event_version: string;
  event_type:
    | 'triage_started'
    | 'triage_completed'
    | 'triage_failed'
    | 'human_review_completed'
    | 'eval_case_completed';
  run_id: string;
  trace_id: string;
  timestamp: string;
  project_slug: string;
  project_profile_version: string;
  prompt_version: string;
  model_provider: string;
  model: string;
  model_config: Record<string, unknown>;
  input_source: InputSource;
  retrieval_version?: string;
  retrieval_plan?: RetrievalResult['plan'] | null;
  retrieval_decision?: {
    mode: string;
    planner: 'deterministic' | 'agentic' | 'keyword' | 'fallback';
    planned_platform: string;
    planned_affected_area: string;
    planned_source_ids: string[];
    retrieved_source_ids: string[];
    reason: string;
  };
  retrieved_sources: string[];
  support_route?: {
    config_version: string;
    matched_rule_id: string;
    queue_id: string;
    department_id: string;
    sla_policy_id: string;
    owner?: string;
    priority: string;
    allowed_action_class: string;
    fallback_used: boolean;
  };
  classification?: string;
  severity?: string;
  affected_area?: string;
  confidence?: string;
  missing_info_count?: number;
  follow_up_question_count?: number;
  escalation_required?: boolean;
  escalation_reason?: string;
  escalation_target?: string;
  resolution_mode?: ResolutionMode;
  resolution_status?: ResolutionStatus;
  deflection_eligible?: boolean;
  customer_reply_allowed?: boolean;
  requires_customer_confirmation?: boolean;
  resolution_confidence?: Confidence;
  reply_delivery_mode?: ReplyDeliveryMode;
  false_deflection_risk?: FalseDeflectionRisk;
  customer_safe_knowledge_only?: boolean;
  reply_gate_decision?: ReplyDeliveryMode;
  reply_gate_blocker_count?: number;
  unsafe_to_resolve_reason?: string;
  human_review_status?: string;
  human_correction_summary?: string;
  latency_ms: number;
  prompt_tokens: number;
  completion_tokens: number;
  estimated_cost: number;
  error_type?: string;
  error_message?: string;
  outcome: 'completed' | 'failed' | 'needs_human_review' | 'blocked_by_policy' | 'ai_handled' | 'waiting_customer';
}

export interface EvalCase {
  case_id: string;
  dataset_version: string;
  project_slug: string;
  tags?: string[];
  input: {
    customer_message: string;
    diagnostic_report?: string;
  };
  expected: {
    issue_type: string;
    affected_area: string;
    severity: Severity;
    escalation_required: boolean;
    escalation_target: EscalationTarget;
    ideal_follow_up_questions: string[];
    forbidden_claims: string[];
    required_evidence_refs?: string[];
  };
  rubric: {
    notes: string;
    human_review_required: boolean;
  };
}

export const PROMPT_VERSION = 'example-mobile-triage-v0.1.0';
export const OBSERVABILITY_EVENT_VERSION = '1.0.0';
export const RETRIEVAL_VERSION = 'local-keyword-v0.1.0';

export const EMPTY_TRIAGE_REPORT: TriageReport = {
  run_id: '',
  trace_id: '',
  prompt_version: PROMPT_VERSION,
  model: '',
  input_source: 'local_cli',
  retrieval_plan: null,
  support_route: null,
  title: '',
  issue_type: 'unknown',
  severity: 'low',
  status: 'needs_more_info',
  affected_area: 'unknown',
  customer_summary: '',
  technical_summary: '',
  steps_to_reproduce: [],
  expected_behavior: '',
  actual_behavior: '',
  user_environment: {
    platform: 'unknown',
    app_version: '',
    device: '',
    os_version: '',
    timezone: '',
  },
  missing_information: [],
  follow_up_questions: [],
  confidence: 'low',
  customer_urgency: 'low',
  business_impact: 'low',
  trust_or_safety_risk: false,
  privacy_or_data_risk: false,
  escalation_required: false,
  escalation_reason: '',
  escalation_target: 'unknown',
  suggested_internal_priority: 'p3',
  suggested_next_action: '',
  customer_response_draft: '',
  resolution_mode: 'ask_follow_up',
  resolution_status: 'not_started',
  deflection_eligible: false,
  deflection_reason: '',
  customer_reply_allowed: false,
  requires_customer_confirmation: true,
  resolution_confidence: 'low',
  reply_delivery_mode: 'draft_for_human',
  customer_confirmation_question: '',
  resolution_success_criteria: [],
  false_deflection_risk: 'medium',
  false_deflection_risk_reason: '',
  customer_safe_knowledge_only: false,
  customer_safe_knowledge_reason: '',
  reply_gate: {
    decision: 'draft_for_human',
    can_send_to_customer: false,
    requires_human_approval: true,
    allowed_next_action: 'save_draft_for_human',
    reason: '',
    blockers: [],
    customer_confirmation_required: true,
    customer_confirmation_question: '',
    success_criteria: [],
    source_policy: {
      customer_safe_source_count: 0,
      internal_source_count: 0,
      engineering_source_count: 0,
      unsafe_source_refs: [],
    },
    handoff_summary: '',
  },
  handoff_summary: '',
  unsafe_to_resolve_reason: '',
  internal_action_needed: '',
  evidence_sources: [],
  human_review_status: 'not_required',
  allowed_action_class: 'read_only',
  replay_input: {
    complaint: '',
    diagnostic_report: '',
    conversation_history: '',
  },
};

export function triageSchemaForPrompt(): string {
  const { support_route: _supportRoute, ...modelOwnedFields } = EMPTY_TRIAGE_REPORT;
  return JSON.stringify(modelOwnedFields, null, 2);
}
