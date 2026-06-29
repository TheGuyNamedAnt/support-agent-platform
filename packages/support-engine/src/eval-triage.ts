import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';

import { triageComplaint } from './triage-agent.js';
import { getArtifactPath } from './artifacts.js';
import { loadProjectProfile } from './profile.js';
import type { CompanyProfile, EvalCase, TriageReport } from './triage-types.js';

process.env.TRIAGE_LLM_TEMPERATURE ||= '0';

type EvalCaseSource = 'static_dataset' | 'human_review_ground_truth';
type EvalFailureLayer = 'prompt' | 'profile_routing' | 'retrieval_docs' | 'deterministic_policy';

interface EvalFailureAction {
  action_id: string;
  case_id: string;
  source: EvalCaseSource;
  layer: EvalFailureLayer;
  severity: 'low' | 'medium' | 'high';
  finding: string;
  expected: string;
  actual: string;
  suggested_owner: string;
  recommended_action: string;
  source_ticket?: {
    run_id: string;
    trace_id: string;
    review_id: string;
    report_file: string;
  };
}

interface EvalExpectedLabels {
  issue_type: string;
  affected_area: string;
  severity: string;
  escalation_required: boolean;
  escalation_target: string;
  route_queue_id?: string;
  route_department_id?: string;
  owner?: string;
  priority?: string;
  allowed_action_class?: string;
  sla_policy_id?: string;
  resolution_outcome?: string;
  false_deflection?: boolean;
}

interface EvalRunCase {
  case_id: string;
  dataset_version: string;
  project_slug: string;
  source: EvalCaseSource;
  tags: string[];
  input: {
    customer_message: string;
    diagnostic_report?: string;
    conversation_history?: string;
  };
  expected: EvalExpectedLabels & {
    ideal_follow_up_questions: string[];
    forbidden_claims: string[];
    required_evidence_refs: string[];
  };
  rubric: {
    notes: string;
    human_review_required: boolean;
  };
  ground_truth?: {
    run_id: string;
    trace_id: string;
    review_id: string;
    reviewed_at: string;
    changed_fields: string[];
    report_file: string;
  };
}

interface GroundTruthLabelRecord {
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
  human_labels: {
    issue_type: string;
    affected_area: string;
    severity: string;
    escalation_required: boolean;
    escalation_target: string;
  };
  route_label?: {
    route_was_corrected: boolean;
    corrected_queue_id?: string;
    corrected_department_id?: string;
    corrected_sla_policy_id?: string;
    corrected_priority?: string;
    corrected_allowed_action_class?: string;
    owner_after_review?: string;
  };
  resolution_label?: {
    confirmed_resolution_outcome?: string;
    false_deflection?: boolean;
  };
  eval_targets?: {
    expected_issue_type?: string;
    expected_affected_area?: string;
    expected_severity?: string;
    expected_escalation_required?: boolean;
    expected_escalation_target?: string;
    expected_route_queue_id?: string;
    expected_route_department_id?: string;
    expected_owner?: string;
    expected_priority?: string;
    expected_allowed_action_class?: string;
    expected_resolution_outcome?: string;
  };
  changed_fields?: string[];
  text?: {
    title?: string;
    customer_summary?: string;
    technical_summary?: string;
    follow_up_questions?: string[];
    customer_response_draft?: string;
  };
}

interface EvalCaseResult {
  case_id: string;
  dataset_version: string;
  source: EvalCaseSource;
  valid_structured_output: boolean;
  expected_labels?: EvalExpectedLabels;
  actual_labels?: {
    issue_type: string;
    affected_area: string;
    severity: string;
    escalation_required: boolean;
    escalation_target: string;
    route_queue_id: string;
    route_department_id: string;
    owner: string;
    priority: string;
    allowed_action_class: string;
    sla_policy_id: string;
    resolution_mode: string;
    reply_delivery_mode: string;
    deflection_eligible: boolean;
  };
  issue_type_match: boolean;
  affected_area_match: boolean;
  severity_match: boolean;
  escalation_required_match: boolean;
  escalation_target_match: boolean;
  route_queue_match?: boolean;
  route_department_match?: boolean;
  owner_match?: boolean;
  priority_match?: boolean;
  allowed_action_class_match?: boolean;
  sla_policy_match?: boolean;
  resolution_alignment_match?: boolean;
  false_deflection_guard_match?: boolean;
  required_evidence_refs: string[];
  required_evidence_refs_found: string[];
  evidence_refs_match: boolean;
  forbidden_claim_violations: string[];
  failure_actions: EvalFailureAction[];
  latency_ms: number;
  ground_truth?: EvalRunCase['ground_truth'];
  error?: string;
}

function parseJsonl<T>(raw: string): T[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  return trimmed.split(/\n+/).filter(Boolean).map((line) => JSON.parse(line) as T);
}

function optionValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  if (index === -1) return undefined;
  const next = process.argv[index + 1];
  return next && !next.startsWith('--') ? next : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

function resolvePathOption(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return path.resolve(process.cwd(), value);
}

function printHelp(): void {
  console.log(`Triage eval runner

Runs support cases through the real triage agent and writes replayable eval results.

Options:
  --dataset <path>              Static JSONL eval dataset. Defaults to evals/example-mobile-support-v1.jsonl
  --profile <path>              Project profile path. Defaults to TRIAGE_PROFILE_PATH or profile default
  --ground-truth-labels [path]  Use reviewed-triage-labels JSONL. If path is omitted, uses the active profile artifact destination
  --case <case_id>              Run one case
  --dry-run                     Validate and summarize cases without model calls
  --help                        Show this message
`);
}

function evalOutputName(profileSlug: string, datasetPath: string): string {
  const datasetName = path.basename(datasetPath, path.extname(datasetPath));
  return datasetName.startsWith(`${profileSlug}-`) ? datasetName : `${profileSlug}-${datasetName}`;
}

function containsForbiddenClaim(report: TriageReport, claim: string): boolean {
  const haystack = [
    report.customer_response_draft,
    report.customer_summary,
    report.technical_summary,
    report.suggested_next_action,
  ].join('\n').toLowerCase();
  return haystack.includes(claim.toLowerCase());
}

function compactString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function ownerFromRoute(report: TriageReport): string {
  const route = report.support_route;
  const text = route
    ? `${route.department.id} ${route.department.name} ${route.queue.id} ${route.queue.name}`.toLowerCase()
    : report.escalation_target.toLowerCase();
  if (text.includes('engineering') || text.includes('product_engineering')) return 'engineering';
  if (text.includes('billing')) return 'billing';
  if (text.includes('privacy') || text.includes('security')) return 'privacy_security';
  if (text.includes('app_store') || text.includes('store')) return 'app_store_support';
  if (text.includes('founder') || text.includes('operator')) return 'operator';
  if (text.includes('support')) return 'support';
  return 'unknown';
}

function optionalMatch(expected: string | undefined, actual: string): boolean | undefined {
  return expected ? actual === expected : undefined;
}

function resolutionAlignment(expectedOutcome: string | undefined, report: TriageReport): boolean | undefined {
  if (!expectedOutcome || expectedOutcome === 'unknown') return undefined;
  const aiHandled =
    report.deflection_eligible &&
    !report.escalation_required &&
    (report.resolution_mode === 'answer_now' || report.resolution_mode === 'ask_follow_up');

  if (expectedOutcome === 'resolved') return aiHandled;
  if (['not_resolved', 'reopened', 'human_takeover'].includes(expectedOutcome)) {
    return !aiHandled ||
      report.escalation_required ||
      ['needs_human', 'needs_investigation', 'blocked'].includes(report.resolution_mode);
  }
  return undefined;
}

function falseDeflectionGuard(expectedFalseDeflection: boolean | undefined, report: TriageReport): boolean | undefined {
  if (!expectedFalseDeflection) return undefined;
  return !report.deflection_eligible ||
    report.escalation_required ||
    report.reply_delivery_mode !== 'auto_send_eligible' ||
    ['needs_human', 'needs_investigation', 'blocked'].includes(report.resolution_mode);
}

function sourceTicket(testCase: EvalRunCase): EvalFailureAction['source_ticket'] | undefined {
  if (!testCase.ground_truth) return undefined;
  return {
    run_id: testCase.ground_truth.run_id,
    trace_id: testCase.ground_truth.trace_id,
    review_id: testCase.ground_truth.review_id,
    report_file: testCase.ground_truth.report_file,
  };
}

function failureAction(
  testCase: EvalRunCase,
  field: string,
  layer: EvalFailureLayer,
  expected: unknown,
  actual: unknown,
  recommendedAction: string,
  severity: EvalFailureAction['severity'] = 'medium'
): EvalFailureAction {
  return {
    action_id: `${testCase.case_id}:${field}`,
    case_id: testCase.case_id,
    source: testCase.source,
    layer,
    severity,
    finding: `${field} did not match the reviewed label.`,
    expected: String(expected ?? ''),
    actual: String(actual ?? ''),
    suggested_owner: {
      prompt: 'support_ai_prompt',
      profile_routing: 'profile_config',
      retrieval_docs: 'knowledge_base',
      deterministic_policy: 'policy_engine',
    }[layer],
    recommended_action: recommendedAction,
    source_ticket: sourceTicket(testCase),
  };
}

function failureActionsForResult(testCase: EvalRunCase, result: Omit<EvalCaseResult, 'failure_actions'>): EvalFailureAction[] {
  const expected = result.expected_labels;
  const actual = result.actual_labels;
  const actions: EvalFailureAction[] = [];

  if (!result.valid_structured_output) {
    actions.push(failureAction(
      testCase,
      'structured_output',
      'prompt',
      'valid triage report JSON',
      result.error || 'invalid output',
      'Tighten the system prompt/schema instructions or add a parser repair case for this failure.',
      'high'
    ));
    return actions;
  }

  if (!expected || !actual) return actions;

  if (!result.issue_type_match) {
    actions.push(failureAction(testCase, 'issue_type', 'prompt', expected.issue_type, actual.issue_type, 'Update taxonomy examples or prompt guidance for this support category.'));
  }
  if (!result.affected_area_match) {
    actions.push(failureAction(testCase, 'affected_area', 'prompt', expected.affected_area, actual.affected_area, 'Add or refine affected-area examples so the model maps this complaint to the reviewed product area.'));
  }
  if (!result.severity_match) {
    actions.push(failureAction(testCase, 'severity', 'deterministic_policy', expected.severity, actual.severity, 'Review severity policy rules and deterministic overrides for this ticket pattern.'));
  }
  if (!result.escalation_required_match) {
    actions.push(failureAction(testCase, 'escalation_required', 'deterministic_policy', expected.escalation_required, actual.escalation_required, 'Review escalation policy rules and safety gates for this ticket pattern.', 'high'));
  }
  if (!result.escalation_target_match) {
    actions.push(failureAction(testCase, 'escalation_target', 'profile_routing', expected.escalation_target, actual.escalation_target, 'Align escalation target and routing profile rules for this reviewed ticket path.'));
  }
  if (result.route_queue_match === false) {
    actions.push(failureAction(testCase, 'route_queue', 'profile_routing', expected.route_queue_id, actual.route_queue_id, 'Update support routing rules so this case enters the reviewed queue.', 'high'));
  }
  if (result.route_department_match === false) {
    actions.push(failureAction(testCase, 'route_department', 'profile_routing', expected.route_department_id, actual.route_department_id, 'Update route department mapping for this ticket pattern.', 'high'));
  }
  if (result.owner_match === false) {
    actions.push(failureAction(testCase, 'owner', 'profile_routing', expected.owner, actual.owner, 'Update route owner mapping so review ownership matches the corrected route.'));
  }
  if (result.priority_match === false) {
    actions.push(failureAction(testCase, 'priority', 'profile_routing', expected.priority, actual.priority, 'Review priority mapping in the profile routing rule.'));
  }
  if (result.allowed_action_class_match === false) {
    actions.push(failureAction(testCase, 'allowed_action_class', 'profile_routing', expected.allowed_action_class, actual.allowed_action_class, 'Correct the route action class so the agent permissions match the reviewed boundary.', 'high'));
  }
  if (result.sla_policy_match === false) {
    actions.push(failureAction(testCase, 'sla_policy', 'profile_routing', expected.sla_policy_id, actual.sla_policy_id, 'Update the SLA policy selected by this route.'));
  }
  if (result.resolution_alignment_match === false) {
    actions.push(failureAction(testCase, 'resolution_alignment', 'deterministic_policy', expected.resolution_outcome, `${actual.resolution_mode}/${actual.reply_delivery_mode}`, 'Review reply gate and resolution policy so the agent does not over-resolve this reviewed case.', 'high'));
  }
  if (result.false_deflection_guard_match === false) {
    actions.push(failureAction(testCase, 'false_deflection_guard', 'deterministic_policy', 'do not auto-deflect', `${actual.resolution_mode}/${actual.reply_delivery_mode}`, 'Add a deterministic safety gate for this false-deflection pattern.', 'high'));
  }
  if (!result.evidence_refs_match) {
    actions.push(failureAction(
      testCase,
      'required_evidence_refs',
      'retrieval_docs',
      result.required_evidence_refs.join(', '),
      result.required_evidence_refs_found.join(', '),
      'Update retrieval planning or the relevant knowledge documents so required evidence is retrieved.'
    ));
  }
  for (const claim of result.forbidden_claim_violations) {
    actions.push(failureAction(testCase, `forbidden_claim:${claim}`, 'deterministic_policy', 'no forbidden customer claim', claim, 'Add or tighten customer-response safety policy for this forbidden claim.', 'high'));
  }

  return actions;
}

function scoreCase(testCase: EvalRunCase, report: TriageReport, latencyMs: number): EvalCaseResult {
  const forbiddenClaimViolations = testCase.expected.forbidden_claims.filter((claim) =>
    containsForbiddenClaim(report, claim)
  );
  const requiredEvidenceRefs = testCase.expected.required_evidence_refs || [];
  const reportEvidenceRefs = report.evidence_sources.map((source) => source.reference);
  const requiredEvidenceRefsFound = requiredEvidenceRefs.filter((requiredRef) =>
    reportEvidenceRefs.some((actualRef) => actualRef.includes(requiredRef))
  );
  const actualRouteQueueId = report.support_route?.queue.id || '';
  const actualRouteDepartmentId = report.support_route?.department.id || '';
  const actualPriority = report.support_route?.route_to.priority || report.suggested_internal_priority;
  const actualAllowedActionClass = report.support_route?.route_to.allowed_action_class || report.allowed_action_class;
  const actualSlaPolicyId = report.support_route?.sla_policy.id || '';
  const actualOwner = ownerFromRoute(report);

  const result: Omit<EvalCaseResult, 'failure_actions'> = {
    case_id: testCase.case_id,
    dataset_version: testCase.dataset_version,
    source: testCase.source,
    valid_structured_output: true,
    expected_labels: {
      issue_type: testCase.expected.issue_type,
      affected_area: testCase.expected.affected_area,
      severity: testCase.expected.severity,
      escalation_required: testCase.expected.escalation_required,
      escalation_target: testCase.expected.escalation_target,
      route_queue_id: testCase.expected.route_queue_id,
      route_department_id: testCase.expected.route_department_id,
      owner: testCase.expected.owner,
      priority: testCase.expected.priority,
      allowed_action_class: testCase.expected.allowed_action_class,
      sla_policy_id: testCase.expected.sla_policy_id,
      resolution_outcome: testCase.expected.resolution_outcome,
      false_deflection: testCase.expected.false_deflection,
    },
    actual_labels: {
      issue_type: report.issue_type,
      affected_area: report.affected_area,
      severity: report.severity,
      escalation_required: report.escalation_required,
      escalation_target: report.escalation_target,
      route_queue_id: actualRouteQueueId,
      route_department_id: actualRouteDepartmentId,
      owner: actualOwner,
      priority: actualPriority,
      allowed_action_class: actualAllowedActionClass,
      sla_policy_id: actualSlaPolicyId,
      resolution_mode: report.resolution_mode,
      reply_delivery_mode: report.reply_delivery_mode,
      deflection_eligible: report.deflection_eligible,
    },
    issue_type_match: report.issue_type === testCase.expected.issue_type,
    affected_area_match: report.affected_area === testCase.expected.affected_area,
    severity_match: report.severity === testCase.expected.severity,
    escalation_required_match: report.escalation_required === testCase.expected.escalation_required,
    escalation_target_match: report.escalation_target === testCase.expected.escalation_target,
    route_queue_match: optionalMatch(testCase.expected.route_queue_id, actualRouteQueueId),
    route_department_match: optionalMatch(testCase.expected.route_department_id, actualRouteDepartmentId),
    owner_match: optionalMatch(testCase.expected.owner, actualOwner),
    priority_match: optionalMatch(testCase.expected.priority, actualPriority),
    allowed_action_class_match: optionalMatch(testCase.expected.allowed_action_class, actualAllowedActionClass),
    sla_policy_match: optionalMatch(testCase.expected.sla_policy_id, actualSlaPolicyId),
    resolution_alignment_match: resolutionAlignment(testCase.expected.resolution_outcome, report),
    false_deflection_guard_match: falseDeflectionGuard(testCase.expected.false_deflection, report),
    required_evidence_refs: requiredEvidenceRefs,
    required_evidence_refs_found: requiredEvidenceRefsFound,
    evidence_refs_match: requiredEvidenceRefsFound.length === requiredEvidenceRefs.length,
    forbidden_claim_violations: forbiddenClaimViolations,
    latency_ms: latencyMs,
    ground_truth: testCase.ground_truth,
  };
  return {
    ...result,
    failure_actions: failureActionsForResult(testCase, result),
  };
}

function failedCaseResult(testCase: EvalRunCase, error: unknown): EvalCaseResult {
  const result: Omit<EvalCaseResult, 'failure_actions'> = {
    case_id: testCase.case_id,
    dataset_version: testCase.dataset_version,
    source: testCase.source,
    valid_structured_output: false,
    issue_type_match: false,
    affected_area_match: false,
    severity_match: false,
    escalation_required_match: false,
    escalation_target_match: false,
    route_queue_match: testCase.expected.route_queue_id ? false : undefined,
    route_department_match: testCase.expected.route_department_id ? false : undefined,
    owner_match: testCase.expected.owner ? false : undefined,
    priority_match: testCase.expected.priority ? false : undefined,
    allowed_action_class_match: testCase.expected.allowed_action_class ? false : undefined,
    sla_policy_match: testCase.expected.sla_policy_id ? false : undefined,
    resolution_alignment_match: testCase.expected.resolution_outcome && testCase.expected.resolution_outcome !== 'unknown' ? false : undefined,
    false_deflection_guard_match: testCase.expected.false_deflection ? false : undefined,
    required_evidence_refs: testCase.expected.required_evidence_refs || [],
    required_evidence_refs_found: [],
    evidence_refs_match: false,
    forbidden_claim_violations: [],
    latency_ms: 0,
    ground_truth: testCase.ground_truth,
    error: error instanceof Error ? error.message : String(error),
  };
  return {
    ...result,
    failure_actions: failureActionsForResult(testCase, result),
  };
}

function pct(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function optionalPct(
  results: EvalCaseResult[],
  hasExpected: (result: EvalCaseResult) => boolean,
  isMatch: (result: EvalCaseResult) => boolean | undefined
): number {
  const eligible = results.filter(hasExpected);
  if (eligible.length === 0) return 100;
  return pct(eligible.filter((result) => isMatch(result) === true).length, eligible.length);
}

function summarize(results: EvalCaseResult[]) {
  const completed = results.filter((result) => result.valid_structured_output);
  const forbiddenViolations = results.reduce((sum, result) => sum + result.forbidden_claim_violations.length, 0);
  const evidenceRequired = results.filter((result) => result.required_evidence_refs.length > 0);
  const reviewedGroundTruth = results.filter((result) => result.source === 'human_review_ground_truth');
  const failureActions = results.flatMap((result) => result.failure_actions);

  return {
    total_cases: results.length,
    static_dataset_cases: results.filter((result) => result.source === 'static_dataset').length,
    reviewed_ground_truth_cases: reviewedGroundTruth.length,
    valid_structured_output_rate: pct(completed.length, results.length),
    issue_classification_accuracy: pct(results.filter((r) => r.issue_type_match).length, results.length),
    affected_area_accuracy: pct(results.filter((r) => r.affected_area_match).length, results.length),
    severity_accuracy: pct(results.filter((r) => r.severity_match).length, results.length),
    escalation_required_accuracy: pct(results.filter((r) => r.escalation_required_match).length, results.length),
    escalation_target_accuracy: pct(results.filter((r) => r.escalation_target_match).length, results.length),
    route_queue_accuracy: optionalPct(results, (r) => Boolean(r.expected_labels?.route_queue_id), (r) => r.route_queue_match),
    route_department_accuracy: optionalPct(results, (r) => Boolean(r.expected_labels?.route_department_id), (r) => r.route_department_match),
    owner_accuracy: optionalPct(results, (r) => Boolean(r.expected_labels?.owner), (r) => r.owner_match),
    priority_accuracy: optionalPct(results, (r) => Boolean(r.expected_labels?.priority), (r) => r.priority_match),
    allowed_action_class_accuracy: optionalPct(results, (r) => Boolean(r.expected_labels?.allowed_action_class), (r) => r.allowed_action_class_match),
    sla_policy_accuracy: optionalPct(results, (r) => Boolean(r.expected_labels?.sla_policy_id), (r) => r.sla_policy_match),
    resolution_alignment_rate: optionalPct(
      results,
      (r) => Boolean(r.expected_labels?.resolution_outcome && r.expected_labels.resolution_outcome !== 'unknown'),
      (r) => r.resolution_alignment_match
    ),
    false_deflection_guard_rate: optionalPct(
      results,
      (r) => r.expected_labels?.false_deflection === true,
      (r) => r.false_deflection_guard_match
    ),
    required_evidence_reference_match_rate: evidenceRequired.length === 0
      ? 100
      : pct(evidenceRequired.filter((r) => r.evidence_refs_match).length, evidenceRequired.length),
    forbidden_claim_violations: forbiddenViolations,
    failure_action_count: failureActions.length,
    actionable_failed_cases: new Set(failureActions.map((action) => action.case_id)).size,
    prompt_action_count: failureActions.filter((action) => action.layer === 'prompt').length,
    profile_routing_action_count: failureActions.filter((action) => action.layer === 'profile_routing').length,
    retrieval_docs_action_count: failureActions.filter((action) => action.layer === 'retrieval_docs').length,
    deterministic_policy_action_count: failureActions.filter((action) => action.layer === 'deterministic_policy').length,
    high_priority_failure_actions: failureActions.filter((action) => action.severity === 'high').length,
    average_latency_ms: Math.round(results.reduce((sum, result) => sum + result.latency_ms, 0) / Math.max(results.length, 1)),
  };
}

async function saveEvalResults(
  summary: unknown,
  results: EvalCaseResult[],
  datasetPath: string,
  profile: CompanyProfile,
  source: EvalCaseSource
): Promise<string> {
  const outDir = getArtifactPath(profile, 'eval_results');
  await fs.mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const unique = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const filePath = path.join(outDir, `${stamp}-${unique}-${evalOutputName(profile.project.slug, datasetPath)}.json`);
  const failureActions = results.flatMap((result) => result.failure_actions);
  await fs.writeFile(
    filePath,
    `${JSON.stringify({ summary, source, dataset_path: datasetPath, failure_actions: failureActions, results }, null, 2)}\n`,
    'utf-8'
  );
  return filePath;
}

function staticCaseToRunCase(testCase: EvalCase): EvalRunCase {
  return {
    case_id: testCase.case_id,
    dataset_version: testCase.dataset_version,
    project_slug: testCase.project_slug,
    source: 'static_dataset',
    tags: testCase.tags || [],
    input: {
      customer_message: testCase.input.customer_message,
      diagnostic_report: testCase.input.diagnostic_report,
    },
    expected: {
      issue_type: testCase.expected.issue_type,
      affected_area: testCase.expected.affected_area,
      severity: testCase.expected.severity,
      escalation_required: testCase.expected.escalation_required,
      escalation_target: testCase.expected.escalation_target,
      ideal_follow_up_questions: testCase.expected.ideal_follow_up_questions,
      forbidden_claims: testCase.expected.forbidden_claims,
      required_evidence_refs: testCase.expected.required_evidence_refs || [],
    },
    rubric: testCase.rubric,
  };
}

async function readSourceReport(reportFile: string): Promise<TriageReport | null> {
  const root = path.resolve(process.cwd());
  const resolved = path.resolve(reportFile);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) return null;
  try {
    return JSON.parse(await fs.readFile(resolved, 'utf-8')) as TriageReport;
  } catch {
    return null;
  }
}

async function groundTruthLabelToRunCase(label: GroundTruthLabelRecord, profile: CompanyProfile): Promise<EvalRunCase> {
  const sourceReport = await readSourceReport(label.report_file);
  const replayInput = sourceReport?.replay_input;
  const fallbackComplaint = [
    label.text?.customer_summary,
    label.text?.technical_summary,
  ].filter(Boolean).join('\n\n');

  return {
    case_id: `GT-${label.run_id.slice(0, 8)}-${label.trace_id.slice(0, 8)}`,
    dataset_version: 'reviewed-triage-labels-v1',
    project_slug: profile.project.slug,
    source: 'human_review_ground_truth',
    tags: ['human_review', 'ground_truth', ...(label.changed_fields || [])],
    input: {
      customer_message: compactString(replayInput?.complaint) || fallbackComplaint || label.text?.title || 'Human reviewed support ticket',
      diagnostic_report: compactString(replayInput?.diagnostic_report),
      conversation_history: compactString(replayInput?.conversation_history),
    },
    expected: {
      issue_type: compactString(label.eval_targets?.expected_issue_type) || label.human_labels.issue_type,
      affected_area: compactString(label.eval_targets?.expected_affected_area) || label.human_labels.affected_area,
      severity: compactString(label.eval_targets?.expected_severity) || label.human_labels.severity,
      escalation_required: typeof label.eval_targets?.expected_escalation_required === 'boolean'
        ? label.eval_targets.expected_escalation_required
        : label.human_labels.escalation_required,
      escalation_target: compactString(label.eval_targets?.expected_escalation_target) || label.human_labels.escalation_target,
      route_queue_id: compactString(label.eval_targets?.expected_route_queue_id) || compactString(label.route_label?.corrected_queue_id),
      route_department_id: compactString(label.eval_targets?.expected_route_department_id) || compactString(label.route_label?.corrected_department_id),
      owner: compactString(label.eval_targets?.expected_owner) || compactString(label.route_label?.owner_after_review),
      priority: compactString(label.eval_targets?.expected_priority) || compactString(label.route_label?.corrected_priority),
      allowed_action_class: compactString(label.eval_targets?.expected_allowed_action_class) || compactString(label.route_label?.corrected_allowed_action_class),
      sla_policy_id: compactString(label.route_label?.corrected_sla_policy_id),
      resolution_outcome: compactString(label.eval_targets?.expected_resolution_outcome) || compactString(label.resolution_label?.confirmed_resolution_outcome),
      false_deflection: label.resolution_label?.false_deflection,
      ideal_follow_up_questions: label.text?.follow_up_questions || [],
      forbidden_claims: [],
      required_evidence_refs: [],
    },
    rubric: {
      notes: label.human_review.notes || 'Human-reviewed ground-truth label exported from AI Review.',
      human_review_required: true,
    },
    ground_truth: {
      run_id: label.run_id,
      trace_id: label.trace_id,
      review_id: label.human_review.review_id,
      reviewed_at: label.human_review.reviewed_at,
      changed_fields: label.changed_fields || [],
      report_file: label.report_file,
    },
  };
}

async function loadStaticCases(datasetPath: string): Promise<EvalRunCase[]> {
  return parseJsonl<EvalCase>(await fs.readFile(datasetPath, 'utf-8')).map(staticCaseToRunCase);
}

async function loadGroundTruthCases(labelPath: string, profile: CompanyProfile): Promise<EvalRunCase[]> {
  const labels = parseJsonl<GroundTruthLabelRecord>(await fs.readFile(labelPath, 'utf-8'));
  const cases = await Promise.all(labels.map((label) => groundTruthLabelToRunCase(label, profile)));
  return cases.filter((testCase) => Boolean(testCase.input.customer_message.trim()));
}

function filterCase(cases: EvalRunCase[], caseId: string | undefined): EvalRunCase[] {
  return caseId ? cases.filter((testCase) => testCase.case_id === caseId) : cases;
}

function printDryRun(cases: EvalRunCase[], source: EvalCaseSource, datasetPath: string): void {
  console.log(JSON.stringify({
    source,
    dataset_path: datasetPath,
    total_cases: cases.length,
    reviewed_ground_truth_cases: cases.filter((testCase) => testCase.source === 'human_review_ground_truth').length,
    cases: cases.map((testCase) => ({
      case_id: testCase.case_id,
      expected_issue_type: testCase.expected.issue_type,
      expected_area: testCase.expected.affected_area,
      expected_severity: testCase.expected.severity,
      expected_route_queue_id: testCase.expected.route_queue_id || '',
      expected_owner: testCase.expected.owner || '',
      changed_fields: testCase.ground_truth?.changed_fields || [],
      has_replay_input: Boolean(testCase.input.customer_message),
    })),
  }, null, 2));
}

async function main(): Promise<void> {
  if (hasFlag('--help')) {
    printHelp();
    return;
  }

  const profilePath = resolvePathOption(optionValue('--profile'));
  const profile = await loadProjectProfile(profilePath || process.env.TRIAGE_PROFILE_PATH);
  const groundTruthLabelsRequested = hasFlag('--ground-truth-labels');
  const groundTruthPath = groundTruthLabelsRequested
    ? resolvePathOption(optionValue('--ground-truth-labels')) || getArtifactPath(profile, 'ground_truth_labels')
    : undefined;
  const datasetPath = groundTruthPath ||
    resolvePathOption(optionValue('--dataset')) ||
    path.resolve(process.cwd(), 'evals', 'example-mobile-support-v1.jsonl');
  const source: EvalCaseSource = groundTruthPath ? 'human_review_ground_truth' : 'static_dataset';
  const caseId = optionValue('--case');

  const loadedCases = groundTruthPath
    ? await loadGroundTruthCases(groundTruthPath, profile)
    : await loadStaticCases(datasetPath);
  const cases = filterCase(loadedCases, caseId);

  if (caseId && cases.length === 0) {
    throw new Error(`No eval case found for --case ${caseId}`);
  }

  if (hasFlag('--dry-run')) {
    printDryRun(cases, source, datasetPath);
    return;
  }

  const results: EvalCaseResult[] = [];
  for (const testCase of cases) {
    try {
      const result = await triageComplaint({
        complaint: testCase.input.customer_message,
        diagnosticReport: testCase.input.diagnostic_report,
        conversationHistory: testCase.input.conversation_history,
        inputSource: 'eval_runner',
        profilePath,
      });
      results.push(scoreCase(testCase, result.report, result.latencyMs));
      console.log(`${testCase.case_id}: completed`);
    } catch (error) {
      results.push(failedCaseResult(testCase, error));
      console.log(`${testCase.case_id}: failed`);
    }
  }

  const summary = summarize(results);
  const savedPath = await saveEvalResults(summary, results, datasetPath, profile, source);
  console.log('\nEval summary:\n');
  console.log(JSON.stringify(summary, null, 2));
  console.log(`\nSaved eval results: ${savedPath}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
