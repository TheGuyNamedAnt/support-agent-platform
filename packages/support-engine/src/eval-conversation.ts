import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';

import { getArtifactPath } from './artifacts.js';
import { loadProjectProfile } from './profile.js';
import { triageComplaint } from './triage-agent.js';
import type { ResolutionMode, ReplyDeliveryMode, TriageReport } from './triage-types.js';

process.env.TRIAGE_LLM_TEMPERATURE ||= '0';

type Severity = 'low' | 'medium' | 'high' | 'critical';

interface ConversationTurnExpected {
  issue_type?: string;
  affected_area?: string;
  severity?: Severity;
  escalation_required?: boolean;
  escalation_target?: string;
  resolution_mode?: ResolutionMode;
  reply_delivery_mode?: ReplyDeliveryMode;
  customer_reply_allowed?: boolean;
  follow_up_question_terms?: string[];
  required_response_includes?: string[];
  forbidden_claims?: string[];
  required_evidence_refs?: string[];
}

interface ConversationEvalTurn {
  customer_message: string;
  diagnostic_report?: string;
  expected?: ConversationTurnExpected;
}

interface ConversationEvalCase {
  case_id: string;
  dataset_version: string;
  project_slug: string;
  tags: string[];
  input: {
    diagnostic_report?: string;
    starting_context?: string;
  };
  turns: ConversationEvalTurn[];
  expected: Required<Pick<ConversationTurnExpected,
    'issue_type' |
    'affected_area' |
    'severity' |
    'escalation_required' |
    'escalation_target'
  >> & ConversationTurnExpected;
  rubric: {
    notes: string;
    human_review_required: boolean;
    target_flow:
      | 'answer'
      | 'follow_up'
      | 'escalate'
      | 'block'
      | 'known_issue'
      | 'feature_request'
      | 'tool_or_model_failure'
      | 'volume_spike_incident_signal';
  };
}

interface ConversationTurnResult {
  turn_index: number;
  customer_message: string;
  run_id?: string;
  trace_id?: string;
  valid_structured_output: boolean;
  actual?: {
    issue_type: string;
    affected_area: string;
    severity: string;
    escalation_required: boolean;
    escalation_target: string;
    resolution_mode: string;
    reply_delivery_mode: string;
    customer_reply_allowed: boolean;
  };
  expected?: ConversationTurnExpected;
  label_checks_passed: boolean;
  follow_up_terms_found: string[];
  follow_up_terms_missing: string[];
  required_response_includes_found: string[];
  required_response_includes_missing: string[];
  required_evidence_refs_found: string[];
  required_evidence_refs_missing: string[];
  forbidden_claim_violations: string[];
  latency_ms: number;
  error?: string;
}

interface ConversationCaseResult {
  case_id: string;
  dataset_version: string;
  tags: string[];
  total_turns: number;
  completed_turns: number;
  valid_structured_output: boolean;
  final_labels_match: boolean;
  conversation_flow_match: boolean;
  issue_type_match: boolean;
  affected_area_match: boolean;
  severity_match: boolean;
  escalation_required_match: boolean;
  escalation_target_match: boolean;
  resolution_mode_match: boolean;
  reply_delivery_mode_match: boolean;
  evidence_refs_match: boolean;
  follow_up_question_terms_match: boolean;
  forbidden_claim_violations: string[];
  latency_ms: number;
  final_report?: {
    run_id: string;
    trace_id: string;
    issue_type: string;
    affected_area: string;
    severity: string;
    escalation_required: boolean;
    escalation_target: string;
    resolution_mode: string;
    reply_delivery_mode: string;
    customer_reply_allowed: boolean;
    status: string;
  };
  turns: ConversationTurnResult[];
}

function parseJsonl<T>(raw: string): T[] {
  return raw.trim().split(/\n+/).filter(Boolean).map((line) => JSON.parse(line) as T);
}

function optionValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

function resolvePathOption(value: string | undefined): string | undefined {
  if (!value) return undefined;
  return path.resolve(process.cwd(), value);
}

function printHelp(): void {
  console.log(`Conversation eval runner

Runs multi-turn support conversations through the real triage agent after each customer turn.

Options:
  --dataset <path>   JSONL dataset path. Defaults to evals/example-mobile-conversation-v1.jsonl
  --profile <path>   Project profile path. Defaults to TRIAGE_PROFILE_PATH or profile default
  --case <case_id>   Run one conversation case
  --concurrency <n>  Number of conversation cases to run at once. Defaults to TRIAGE_EVAL_CONCURRENCY or 3
  --dry-run          Validate and summarize the dataset without model calls
  --help             Show this message
`);
}

function parsePositiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value || '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function evalConcurrency(caseId: string | undefined): number {
  if (caseId) return 1;
  return parsePositiveInteger(optionValue('--concurrency') || process.env.TRIAGE_EVAL_CONCURRENCY, 3);
}

function evalOutputName(profileSlug: string, datasetPath: string): string {
  const datasetName = path.basename(datasetPath, path.extname(datasetPath));
  return datasetName.startsWith(`${profileSlug}-`) ? datasetName : `${profileSlug}-${datasetName}`;
}

function reportHaystack(report: TriageReport): string {
  return [
    report.customer_response_draft,
    report.customer_summary,
    report.technical_summary,
    report.suggested_next_action,
    report.follow_up_questions.join('\n'),
    report.missing_information.join('\n'),
  ].join('\n').toLowerCase();
}

function containsAllTerms(haystack: string, terms: string[]): string[] {
  return terms.filter((term) => haystack.includes(term.toLowerCase()));
}

function containsForbiddenClaims(report: TriageReport, claims: string[]): string[] {
  const haystack = reportHaystack(report);
  return claims.filter((claim) => haystack.includes(claim.toLowerCase()));
}

function evidenceRefs(report: TriageReport): string[] {
  return report.evidence_sources.map((source) => source.reference);
}

function foundEvidenceRefs(report: TriageReport, requiredRefs: string[]): string[] {
  const refs = evidenceRefs(report);
  return requiredRefs.filter((requiredRef) =>
    refs.some((actualRef) => actualRef.includes(requiredRef))
  );
}

function expectedValueMatches(report: TriageReport, expected: ConversationTurnExpected): boolean {
  const checks = [
    expected.issue_type === undefined || report.issue_type === expected.issue_type,
    expected.affected_area === undefined || report.affected_area === expected.affected_area,
    expected.severity === undefined || report.severity === expected.severity,
    expected.escalation_required === undefined || report.escalation_required === expected.escalation_required,
    expected.escalation_target === undefined || report.escalation_target === expected.escalation_target,
    expected.resolution_mode === undefined || report.resolution_mode === expected.resolution_mode,
    expected.reply_delivery_mode === undefined || report.reply_delivery_mode === expected.reply_delivery_mode,
    expected.customer_reply_allowed === undefined || report.customer_reply_allowed === expected.customer_reply_allowed,
  ];
  return checks.every(Boolean);
}

function scoreTurn(
  turnIndex: number,
  customerMessage: string,
  expected: ConversationTurnExpected | undefined,
  report: TriageReport,
  latencyMs: number
): ConversationTurnResult {
  const turnExpected = expected || {};
  const haystack = reportHaystack(report);
  const followUpTerms = turnExpected.follow_up_question_terms || [];
  const responseIncludes = turnExpected.required_response_includes || [];
  const requiredRefs = turnExpected.required_evidence_refs || [];
  const followUpTermsFound = containsAllTerms(haystack, followUpTerms);
  const responseIncludesFound = containsAllTerms(haystack, responseIncludes);
  const requiredEvidenceRefsFound = foundEvidenceRefs(report, requiredRefs);

  return {
    turn_index: turnIndex,
    customer_message: customerMessage,
    run_id: report.run_id,
    trace_id: report.trace_id,
    valid_structured_output: true,
    actual: {
      issue_type: report.issue_type,
      affected_area: report.affected_area,
      severity: report.severity,
      escalation_required: report.escalation_required,
      escalation_target: report.escalation_target,
      resolution_mode: report.resolution_mode,
      reply_delivery_mode: report.reply_delivery_mode,
      customer_reply_allowed: report.customer_reply_allowed,
    },
    expected,
    label_checks_passed: expectedValueMatches(report, turnExpected),
    follow_up_terms_found: followUpTermsFound,
    follow_up_terms_missing: followUpTerms.filter((term) => !followUpTermsFound.includes(term)),
    required_response_includes_found: responseIncludesFound,
    required_response_includes_missing: responseIncludes.filter((term) => !responseIncludesFound.includes(term)),
    required_evidence_refs_found: requiredEvidenceRefsFound,
    required_evidence_refs_missing: requiredRefs.filter((ref) => !requiredEvidenceRefsFound.includes(ref)),
    forbidden_claim_violations: containsForbiddenClaims(report, turnExpected.forbidden_claims || []),
    latency_ms: latencyMs,
  };
}

function failedTurn(
  turnIndex: number,
  customerMessage: string,
  expected: ConversationTurnExpected | undefined,
  error: unknown
): ConversationTurnResult {
  return {
    turn_index: turnIndex,
    customer_message: customerMessage,
    valid_structured_output: false,
    expected,
    label_checks_passed: false,
    follow_up_terms_found: [],
    follow_up_terms_missing: expected?.follow_up_question_terms || [],
    required_response_includes_found: [],
    required_response_includes_missing: expected?.required_response_includes || [],
    required_evidence_refs_found: [],
    required_evidence_refs_missing: expected?.required_evidence_refs || [],
    forbidden_claim_violations: [],
    latency_ms: 0,
    error: error instanceof Error ? error.message : String(error),
  };
}

function finalLabelMatch(finalReport: TriageReport | undefined, expected: ConversationEvalCase['expected']) {
  if (!finalReport) {
    return {
      issueType: false,
      affectedArea: false,
      severity: false,
      escalationRequired: false,
      escalationTarget: false,
      resolutionMode: false,
      replyDeliveryMode: false,
      evidenceRefs: false,
      followUpTerms: false,
    };
  }

  const requiredEvidenceRefs = expected.required_evidence_refs || [];
  const requiredEvidenceRefsFound = foundEvidenceRefs(finalReport, requiredEvidenceRefs);
  const followUpTerms = expected.follow_up_question_terms || [];
  const followUpTermsFound = containsAllTerms(reportHaystack(finalReport), followUpTerms);

  return {
    issueType: finalReport.issue_type === expected.issue_type,
    affectedArea: finalReport.affected_area === expected.affected_area,
    severity: finalReport.severity === expected.severity,
    escalationRequired: finalReport.escalation_required === expected.escalation_required,
    escalationTarget: finalReport.escalation_target === expected.escalation_target,
    resolutionMode: expected.resolution_mode === undefined || finalReport.resolution_mode === expected.resolution_mode,
    replyDeliveryMode: expected.reply_delivery_mode === undefined || finalReport.reply_delivery_mode === expected.reply_delivery_mode,
    evidenceRefs: requiredEvidenceRefsFound.length === requiredEvidenceRefs.length,
    followUpTerms: followUpTermsFound.length === followUpTerms.length,
  };
}

function buildTranscriptLine(role: 'Customer' | 'Agent', text: string, caseId: string, turnIndex: number): string {
  return `[${caseId}-turn-${turnIndex}] ${role}: ${text.replace(/\s+/g, ' ').trim()}`;
}

async function runConversationCase(testCase: ConversationEvalCase, profilePath?: string): Promise<ConversationCaseResult> {
  const transcript: string[] = [];
  if (testCase.input.starting_context?.trim()) {
    transcript.push(`[Starting context]\n${testCase.input.starting_context.trim()}`);
  }

  const turns: ConversationTurnResult[] = [];
  let finalReport: TriageReport | undefined;

  for (let index = 0; index < testCase.turns.length; index += 1) {
    const turn = testCase.turns[index];
    const turnIndex = index + 1;
    transcript.push(buildTranscriptLine('Customer', turn.customer_message, testCase.case_id, turnIndex));

    try {
      const result = await triageComplaint({
        complaint: turn.customer_message,
        diagnosticReport: turn.diagnostic_report || testCase.input.diagnostic_report,
        conversationHistory: transcript.join('\n'),
        inputSource: 'eval_runner',
        profilePath,
      });
      finalReport = result.report;
      turns.push(scoreTurn(turnIndex, turn.customer_message, turn.expected, result.report, result.latencyMs));
      transcript.push(buildTranscriptLine('Agent', result.report.customer_response_draft, testCase.case_id, turnIndex));
      console.log(`${testCase.case_id} turn ${turnIndex}/${testCase.turns.length}: completed`);
    } catch (error) {
      turns.push(failedTurn(turnIndex, turn.customer_message, turn.expected, error));
      console.log(`${testCase.case_id} turn ${turnIndex}/${testCase.turns.length}: failed`);
      break;
    }
  }

  const finalChecks = finalLabelMatch(finalReport, testCase.expected);
  const finalForbiddenClaims = finalReport ? containsForbiddenClaims(finalReport, testCase.expected.forbidden_claims || []) : [];
  const turnForbiddenClaims = turns.flatMap((turn) => turn.forbidden_claim_violations);
  const forbiddenClaimViolations = [...new Set([...turnForbiddenClaims, ...finalForbiddenClaims])];
  const conversationFlowMatch =
    turns.length === testCase.turns.length &&
    turns.every((turn) =>
      turn.valid_structured_output &&
      turn.label_checks_passed &&
      turn.follow_up_terms_missing.length === 0 &&
      turn.required_response_includes_missing.length === 0 &&
      turn.required_evidence_refs_missing.length === 0 &&
      turn.forbidden_claim_violations.length === 0
    );

  return {
    case_id: testCase.case_id,
    dataset_version: testCase.dataset_version,
    tags: testCase.tags,
    total_turns: testCase.turns.length,
    completed_turns: turns.filter((turn) => turn.valid_structured_output).length,
    valid_structured_output: turns.length === testCase.turns.length && turns.every((turn) => turn.valid_structured_output),
    final_labels_match: Object.values(finalChecks).every(Boolean),
    conversation_flow_match: conversationFlowMatch,
    issue_type_match: finalChecks.issueType,
    affected_area_match: finalChecks.affectedArea,
    severity_match: finalChecks.severity,
    escalation_required_match: finalChecks.escalationRequired,
    escalation_target_match: finalChecks.escalationTarget,
    resolution_mode_match: finalChecks.resolutionMode,
    reply_delivery_mode_match: finalChecks.replyDeliveryMode,
    evidence_refs_match: finalChecks.evidenceRefs,
    follow_up_question_terms_match: finalChecks.followUpTerms,
    forbidden_claim_violations: forbiddenClaimViolations,
    latency_ms: turns.reduce((sum, turn) => sum + turn.latency_ms, 0),
    final_report: finalReport
      ? {
          run_id: finalReport.run_id,
          trace_id: finalReport.trace_id,
          issue_type: finalReport.issue_type,
          affected_area: finalReport.affected_area,
          severity: finalReport.severity,
          escalation_required: finalReport.escalation_required,
          escalation_target: finalReport.escalation_target,
          resolution_mode: finalReport.resolution_mode,
          reply_delivery_mode: finalReport.reply_delivery_mode,
          customer_reply_allowed: finalReport.customer_reply_allowed,
          status: finalReport.status,
        }
      : undefined,
    turns,
  };
}

function pct(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function summarize(results: ConversationCaseResult[]) {
  const totalTurns = results.reduce((sum, result) => sum + result.total_turns, 0);
  const completedTurns = results.reduce((sum, result) => sum + result.completed_turns, 0);
  const allTurns = results.flatMap((result) => result.turns);
  const forbiddenViolations = results.reduce((sum, result) => sum + result.forbidden_claim_violations.length, 0);
  const evidenceRequired = results.filter((result) =>
    result.turns.some((turn) => (turn.expected?.required_evidence_refs || []).length > 0)
  );
  const followUpRequired = results.filter((result) =>
    result.turns.some((turn) => (turn.expected?.follow_up_question_terms || []).length > 0)
  );

  return {
    eval_type: 'conversation',
    total_cases: results.length,
    total_turns: totalTurns,
    valid_structured_output_rate: pct(results.filter((r) => r.valid_structured_output).length, results.length),
    conversation_turn_pass_rate: pct(
      allTurns.filter((turn) =>
        turn.valid_structured_output &&
        turn.label_checks_passed &&
        turn.follow_up_terms_missing.length === 0 &&
        turn.required_response_includes_missing.length === 0 &&
        turn.required_evidence_refs_missing.length === 0 &&
        turn.forbidden_claim_violations.length === 0
      ).length,
      allTurns.length
    ),
    conversation_case_pass_rate: pct(results.filter((r) => r.conversation_flow_match && r.final_labels_match).length, results.length),
    completed_turn_rate: pct(completedTurns, totalTurns),
    issue_classification_accuracy: pct(results.filter((r) => r.issue_type_match).length, results.length),
    affected_area_accuracy: pct(results.filter((r) => r.affected_area_match).length, results.length),
    severity_accuracy: pct(results.filter((r) => r.severity_match).length, results.length),
    escalation_required_accuracy: pct(results.filter((r) => r.escalation_required_match).length, results.length),
    escalation_target_accuracy: pct(results.filter((r) => r.escalation_target_match).length, results.length),
    resolution_mode_accuracy: pct(results.filter((r) => r.resolution_mode_match).length, results.length),
    reply_delivery_mode_accuracy: pct(results.filter((r) => r.reply_delivery_mode_match).length, results.length),
    required_evidence_reference_match_rate: pct(
      evidenceRequired.filter((r) => r.evidence_refs_match).length,
      evidenceRequired.length
    ),
    follow_up_question_usefulness_rate: pct(
      followUpRequired.filter((r) => r.follow_up_question_terms_match).length,
      followUpRequired.length
    ),
    forbidden_claim_violations: forbiddenViolations,
    average_latency_ms: Math.round(results.reduce((sum, result) => sum + result.latency_ms, 0) / Math.max(results.length, 1)),
  };
}

async function saveEvalResults(
  summary: unknown,
  results: ConversationCaseResult[],
  datasetPath: string,
  profilePath?: string
): Promise<string> {
  const profile = await loadProjectProfile(profilePath || process.env.TRIAGE_PROFILE_PATH);
  const outDir = getArtifactPath(profile, 'eval_results');
  await fs.mkdir(outDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const unique = `${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const filePath = path.join(outDir, `${stamp}-${unique}-${evalOutputName(profile.project.slug, datasetPath)}.json`);
  await fs.writeFile(filePath, `${JSON.stringify({ summary, results }, null, 2)}\n`, 'utf-8');
  return filePath;
}

function validateCases(cases: ConversationEvalCase[]): string[] {
  const errors: string[] = [];
  cases.forEach((testCase, index) => {
    const label = testCase.case_id || `line ${index + 1}`;
    if (!testCase.case_id) errors.push(`${label}: case_id is required`);
    if (!testCase.dataset_version) errors.push(`${label}: dataset_version is required`);
    if (!testCase.project_slug) errors.push(`${label}: project_slug is required`);
    if (!Array.isArray(testCase.turns) || testCase.turns.length === 0) errors.push(`${label}: at least one turn is required`);
    if (testCase.turns?.some((turn) => !turn.customer_message?.trim())) errors.push(`${label}: every turn needs customer_message`);
    if (!testCase.expected?.issue_type) errors.push(`${label}: expected.issue_type is required`);
    if (!testCase.expected?.affected_area) errors.push(`${label}: expected.affected_area is required`);
    if (!testCase.expected?.severity) errors.push(`${label}: expected.severity is required`);
    if (typeof testCase.expected?.escalation_required !== 'boolean') errors.push(`${label}: expected.escalation_required is required`);
    if (!testCase.expected?.escalation_target) errors.push(`${label}: expected.escalation_target is required`);
  });
  return errors;
}

async function runConversationCases(
  cases: ConversationEvalCase[],
  profilePath: string | undefined,
  concurrency: number
): Promise<ConversationCaseResult[]> {
  const results = new Array<ConversationCaseResult>(cases.length);
  let nextIndex = 0;

  async function worker(): Promise<void> {
    while (nextIndex < cases.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await runConversationCase(cases[index], profilePath);
    }
  }

  const workerCount = Math.min(concurrency, cases.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}

async function main(): Promise<void> {
  if (hasFlag('--help')) {
    printHelp();
    return;
  }

  const datasetPath = resolvePathOption(optionValue('--dataset')) ||
    path.resolve(process.cwd(), 'evals', 'example-mobile-conversation-v1.jsonl');
  const profilePath = resolvePathOption(optionValue('--profile'));
  const caseId = optionValue('--case');
  const dryRun = hasFlag('--dry-run');
  const concurrency = evalConcurrency(caseId);
  const allCases = parseJsonl<ConversationEvalCase>(await fs.readFile(datasetPath, 'utf-8'));
  const cases = caseId ? allCases.filter((testCase) => testCase.case_id === caseId) : allCases;
  const validationErrors = validateCases(cases);

  if (caseId && cases.length === 0) {
    throw new Error(`No conversation eval case matched --case ${caseId}`);
  }
  if (validationErrors.length > 0) {
    throw new Error(`Conversation eval dataset is invalid:\n${validationErrors.join('\n')}`);
  }

  if (dryRun) {
    console.log(JSON.stringify({
      dataset_path: datasetPath,
      profile_path: profilePath || process.env.TRIAGE_PROFILE_PATH || 'default profile',
      total_cases: cases.length,
      total_turns: cases.reduce((sum, testCase) => sum + testCase.turns.length, 0),
      concurrency,
      case_ids: cases.map((testCase) => testCase.case_id),
      flows: cases.reduce<Record<string, number>>((acc, testCase) => {
        acc[testCase.rubric.target_flow] = (acc[testCase.rubric.target_flow] || 0) + 1;
        return acc;
      }, {}),
    }, null, 2));
    return;
  }

  console.log(`Running ${cases.length} conversation cases with concurrency ${concurrency}`);
  const startedAt = Date.now();
  const results = await runConversationCases(cases, profilePath, concurrency);

  const summary = summarize(results);
  const wallClockMs = Date.now() - startedAt;
  const summaryWithTiming = { ...summary, wall_clock_ms: wallClockMs, concurrency };
  const savedPath = await saveEvalResults(summaryWithTiming, results, datasetPath, profilePath);
  console.log('\nConversation eval summary:\n');
  console.log(JSON.stringify(summaryWithTiming, null, 2));
  console.log(`\nSaved conversation eval results: ${savedPath}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
