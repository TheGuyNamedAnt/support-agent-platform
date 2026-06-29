import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import {
  agentOpsReleaseChecklist,
  buildEvalReleaseChecklist,
  evalGateResult,
} from '@/lib/triage';
import type {
  AgentOpsAuditEvent,
  AgentOpsMode,
  AgentOpsReleaseChecklist,
  AgentOpsReleaseCandidateApproval,
  AgentOpsReleaseCandidateApprovalInput,
  AgentOpsReleaseCandidateRollback,
  AgentOpsReleaseCandidateRollbackInput,
  AgentOpsReleaseCandidate,
  AgentOpsReleaseCandidateInput,
  AgentOpsReleasePerformancePayload,
  AgentOpsReleasePerformanceSnapshot,
  AgentOpsReleasePerformanceSnapshotInput,
  AgentOpsResponse,
  AgentOpsState,
  AgentOpsUpdateInput,
  EvalFailureActionReview,
  EvalSummary,
} from '@/lib/triage';
import { activeProfilePath, artifactPath } from '@/lib/local-triage-server';

const OPS_MODES = new Set<AgentOpsMode>(['shadow', 'internal_review', 'customer_facing']);
const ROLLOUT_MODES = new Set<AgentOpsReleaseCandidate['rollout_mode']>([
  'shadow',
  'internal_review',
  'staged_customer_facing',
  'customer_facing',
]);
const DEFAULT_ACTOR = 'operator';

function defaultAgentOpsState(
  latestEval?: EvalSummary | null,
  releaseChecklist = agentOpsReleaseChecklist(buildEvalReleaseChecklist(latestEval ? [latestEval] : []))
): AgentOpsState {
  const evalSummary = latestEval?.summary;
  const gate = evalGateResult(latestEval || undefined, 95);

  return {
    schema_version: '1.0.0',
    mode: 'shadow',
    customer_replies_enabled: false,
    force_human_review: true,
    tool_actions_enabled: false,
    engineering_autorun_enabled: true,
    replay_enabled: true,
    kill_switch_enabled: false,
    kill_switch_reason: '',
    model_provider: process.env.TRIAGE_LLM_PROVIDER || 'ollama',
    model: process.env.TRIAGE_LLM_MODEL || 'glm-5.1:cloud',
    engineering_model_provider: process.env.ENGINEERING_LLM_PROVIDER || 'ollama_codex',
    engineering_model: process.env.ENGINEERING_LLM_MODEL || 'glm-5.2:cloud',
    prompt_version: process.env.TRIAGE_PROMPT_VERSION || 'example-mobile-triage-v1',
    retrieval_version: process.env.TRIAGE_RETRIEVAL_VERSION || 'local-knowledge-v1',
    blocked_prompt_versions: [],
    minimum_eval_pass_rate: 95,
    last_eval_status: evalSummary ? (gate.status === 'pass' ? 'pass' : 'fail') : 'unknown',
    last_eval_at: latestEval?.created_at || '',
    last_eval_file: latestEval?.file_name || '',
    last_eval_summary: evalSummary,
    release_checklist: releaseChecklist,
    notes: 'Initial local shadow-mode controls.',
    updated_at: new Date().toISOString(),
    updated_by: DEFAULT_ACTOR,
  };
}

function normalizeOpsState(
  value: unknown,
  latestEval?: EvalSummary | null,
  releaseChecklist = agentOpsReleaseChecklist(buildEvalReleaseChecklist(latestEval ? [latestEval] : []))
): AgentOpsState {
  const defaults = defaultAgentOpsState(latestEval, releaseChecklist);
  if (!value || typeof value !== 'object') return defaults;
  const input = value as Partial<AgentOpsState>;
  const state: AgentOpsState = {
    ...defaults,
    ...input,
    mode: OPS_MODES.has(input.mode as AgentOpsMode) ? input.mode as AgentOpsMode : defaults.mode,
    customer_replies_enabled: Boolean(input.customer_replies_enabled),
    force_human_review: input.force_human_review !== false,
    tool_actions_enabled: Boolean(input.tool_actions_enabled),
    engineering_autorun_enabled: input.engineering_autorun_enabled !== false,
    replay_enabled: input.replay_enabled !== false,
    kill_switch_enabled: Boolean(input.kill_switch_enabled),
    blocked_prompt_versions: Array.isArray(input.blocked_prompt_versions)
      ? input.blocked_prompt_versions.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [],
    minimum_eval_pass_rate: clampPercent(input.minimum_eval_pass_rate),
    updated_at: typeof input.updated_at === 'string' ? input.updated_at : defaults.updated_at,
    updated_by: typeof input.updated_by === 'string' && input.updated_by.trim() ? input.updated_by.trim() : DEFAULT_ACTOR,
  };

  return refreshEvalGate(state, latestEval, releaseChecklist);
}

function refreshEvalGate(
  state: AgentOpsState,
  latestEval?: EvalSummary | null,
  releaseChecklist = agentOpsReleaseChecklist(buildEvalReleaseChecklist(latestEval ? [latestEval] : []))
): AgentOpsState {
  if (!latestEval?.summary) {
    return {
      ...state,
      last_eval_status: 'unknown',
      last_eval_at: '',
      last_eval_file: '',
      last_eval_summary: undefined,
      release_checklist: releaseChecklist,
    };
  }

  const gate = evalGateResult(latestEval, state.minimum_eval_pass_rate);

  return {
    ...state,
    last_eval_status: gate.status === 'pass' ? 'pass' : 'fail',
    last_eval_at: latestEval.created_at,
    last_eval_file: latestEval.file_name,
    last_eval_summary: latestEval.summary,
    release_checklist: releaseChecklist,
  };
}

function clampPercent(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 95;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function cleanString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value.trim() : fallback;
}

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

function relativeProfilePath(dir: string, requestedProfilePath?: string): string | undefined {
  if (!requestedProfilePath?.trim()) return undefined;
  return path.relative(dir, activeProfilePath(dir, requestedProfilePath)).split(path.sep).join('/');
}

async function readEvalFailureActionReviews(dir: string, requestedProfilePath?: string): Promise<EvalFailureActionReview[]> {
  const reviewsPath = await artifactPath(dir, 'eval_failure_action_reviews', requestedProfilePath);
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

async function readEvalSummaries(dir: string, requestedProfilePath?: string): Promise<EvalSummary[]> {
  const evalDir = await artifactPath(dir, 'eval_results', requestedProfilePath);
  const [files, reviews] = await Promise.all([
    readDirFiles(evalDir),
    readEvalFailureActionReviews(dir, requestedProfilePath),
  ]);
  const latestFailureActionReviewByActionId = new Map<string, EvalFailureActionReview>();
  for (const review of reviews) {
    if (!latestFailureActionReviewByActionId.has(review.action_id)) {
      latestFailureActionReviewByActionId.set(review.action_id, review);
    }
  }

  const evals = await Promise.all(
    files
      .filter((filePath) => filePath.endsWith('.json'))
      .map(async (filePath): Promise<EvalSummary | null> => {
        const [payload, stat] = await Promise.all([
          readJsonFile<{ summary?: EvalSummary['summary']; failure_actions?: EvalSummary['failure_actions'] }>(filePath),
          fs.stat(/* turbopackIgnore: true */ filePath).catch(() => null),
        ]);
        if (!payload?.summary || !stat) return null;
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
        } satisfies EvalSummary;
      })
  );

  return evals
    .filter((item): item is EvalSummary => Boolean(item))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

async function readAuditEvents(auditPath: string): Promise<AgentOpsAuditEvent[]> {
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ auditPath, 'utf-8');
    return raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as AgentOpsAuditEvent)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 20);
  } catch {
    return [];
  }
}

async function readReleaseCandidates(candidatePath: string, limit = 20): Promise<AgentOpsReleaseCandidate[]> {
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ candidatePath, 'utf-8');
    const candidates = raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as AgentOpsReleaseCandidate)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return Number.isFinite(limit) ? candidates.slice(0, limit) : candidates;
  } catch {
    return [];
  }
}

async function readReleaseCandidateApprovals(
  approvalPath: string,
  limit = 20
): Promise<AgentOpsReleaseCandidateApproval[]> {
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ approvalPath, 'utf-8');
    const approvals = raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as AgentOpsReleaseCandidateApproval)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return Number.isFinite(limit) ? approvals.slice(0, limit) : approvals;
  } catch {
    return [];
  }
}

async function readReleaseCandidateRollbacks(
  rollbackPath: string,
  limit = 20
): Promise<AgentOpsReleaseCandidateRollback[]> {
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ rollbackPath, 'utf-8');
    const rollbacks = raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as AgentOpsReleaseCandidateRollback)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return Number.isFinite(limit) ? rollbacks.slice(0, limit) : rollbacks;
  } catch {
    return [];
  }
}

async function readReleasePerformanceSnapshots(
  snapshotPath: string,
  limit = 20
): Promise<AgentOpsReleasePerformanceSnapshot[]> {
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ snapshotPath, 'utf-8');
    const snapshots = raw
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as AgentOpsReleasePerformanceSnapshot)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return Number.isFinite(limit) ? snapshots.slice(0, limit) : snapshots;
  } catch {
    return [];
  }
}

export async function readAgentOps(dir: string, requestedProfilePath?: string): Promise<AgentOpsResponse> {
  const [
    statePath,
    auditPath,
    releaseCandidatesPath,
    releaseCandidateApprovalsPath,
    releaseCandidateRollbacksPath,
    releasePerformanceSnapshotsPath,
    evals,
  ] = await Promise.all([
    artifactPath(dir, 'agent_ops', requestedProfilePath),
    artifactPath(dir, 'agent_ops_audit', requestedProfilePath),
    artifactPath(dir, 'agent_ops_release_candidates', requestedProfilePath),
    artifactPath(dir, 'agent_ops_release_candidate_approvals', requestedProfilePath),
    artifactPath(dir, 'agent_ops_release_candidate_rollbacks', requestedProfilePath),
    artifactPath(dir, 'agent_ops_release_performance_snapshots', requestedProfilePath),
    readEvalSummaries(dir, requestedProfilePath),
  ]);
  const latestEval = evals[0] || null;
  const releaseChecklist = agentOpsReleaseChecklist(buildEvalReleaseChecklist(evals));
  const rawState = await readJsonFile<AgentOpsState>(statePath);
  const state = normalizeOpsState(rawState, latestEval, releaseChecklist);
  const [
    auditEvents,
    releaseCandidates,
    releaseCandidateApprovals,
    releaseCandidateRollbacks,
    releasePerformanceSnapshots,
  ] = await Promise.all([
    readAuditEvents(auditPath),
    readReleaseCandidates(releaseCandidatesPath),
    readReleaseCandidateApprovals(releaseCandidateApprovalsPath),
    readReleaseCandidateRollbacks(releaseCandidateRollbacksPath),
    readReleasePerformanceSnapshots(releasePerformanceSnapshotsPath),
  ]);

  return {
    state,
    audit_events: auditEvents,
    release_candidates: releaseCandidates,
    release_candidate_approvals: releaseCandidateApprovals,
    release_candidate_rollbacks: releaseCandidateRollbacks,
    release_performance_snapshots: releasePerformanceSnapshots,
    state_path: statePath,
    audit_path: auditPath,
    release_candidates_path: releaseCandidatesPath,
    release_candidate_approvals_path: releaseCandidateApprovalsPath,
    release_candidate_rollbacks_path: releaseCandidateRollbacksPath,
    release_performance_snapshots_path: releasePerformanceSnapshotsPath,
    eval_profile_path: relativeProfilePath(dir, requestedProfilePath),
  };
}

export async function captureAgentOpsReleasePerformanceSnapshot(
  dir: string,
  input: AgentOpsReleasePerformanceSnapshotInput
): Promise<{ snapshot: AgentOpsReleasePerformanceSnapshot; agent_ops: AgentOpsResponse }> {
  const actor = cleanString(input.actor, DEFAULT_ACTOR) || DEFAULT_ACTOR;
  const reason = cleanString(input.reason);
  if (!reason) throw new Error('reason is required');
  validateReleasePerformancePayload(input.release_performance);

  const current = await readAgentOps(dir, input.profilePath);
  const allSnapshots = await readReleasePerformanceSnapshots(
    current.release_performance_snapshots_path,
    Number.POSITIVE_INFINITY
  );
  const existing = allSnapshots.find((snapshot) =>
    input.idempotency_key && snapshot.idempotency_key === input.idempotency_key
  );
  if (existing) {
    return { snapshot: existing, agent_ops: current };
  }

  const snapshot: AgentOpsReleasePerformanceSnapshot = {
    snapshot_id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    profile_path: current.eval_profile_path,
    actor,
    reason,
    idempotency_key: cleanString(input.idempotency_key) || crypto.randomUUID(),
    source: 'agent_ops_release_performance_ui',
    prompt_version: current.state.prompt_version,
    model_provider: current.state.model_provider,
    model: current.state.model,
    engineering_model_provider: current.state.engineering_model_provider,
    engineering_model: current.state.engineering_model,
    retrieval_version: current.state.retrieval_version,
    agent_ops_mode: current.state.mode,
    release_performance: input.release_performance,
    release_candidate_count: current.release_candidates.length,
    approval_count: current.release_candidate_approvals.length,
    rollback_count: current.release_candidate_rollbacks.length,
    latest_eval_file: current.state.last_eval_file,
    latest_eval_at: current.state.last_eval_at,
    release_checklist_status: current.state.release_checklist.status,
    artifact_paths: {
      agent_ops_state: current.state_path,
      agent_ops_audit: current.audit_path,
      release_candidates: current.release_candidates_path,
      release_candidate_approvals: current.release_candidate_approvals_path,
      release_candidate_rollbacks: current.release_candidate_rollbacks_path,
      release_performance_snapshots: current.release_performance_snapshots_path,
    },
    safety_boundary: {
      deployment_not_performed: true,
      production_data_not_mutated: true,
      customer_replies_not_sent: true,
      tool_actions_not_run: true,
    },
  };

  await fs.mkdir(path.dirname(current.release_performance_snapshots_path), { recursive: true });
  await fs.appendFile(current.release_performance_snapshots_path, `${JSON.stringify(snapshot)}\n`, 'utf-8');

  return {
    snapshot,
    agent_ops: await readAgentOps(dir, input.profilePath),
  };
}

function validateReleasePerformancePayload(value: unknown): asserts value is AgentOpsReleasePerformancePayload {
  if (!value || typeof value !== 'object') {
    throw new Error('release_performance is required');
  }
  const payload = value as Partial<AgentOpsReleasePerformancePayload>;
  if (!payload.current || typeof payload.current !== 'object') {
    throw new Error('release_performance.current is required');
  }
  const requiredWindowFields: Array<keyof AgentOpsReleasePerformancePayload['current']> = [
    'report_count',
    'reviewed_count',
    'deflection_rate',
    'ai_resolution_rate',
    'escalation_rate',
    'human_acceptance_rate',
    'false_deflection_rate',
    'evidence_backed_rate',
    'average_response_quality',
  ];
  for (const field of requiredWindowFields) {
    if (typeof payload.current[field] !== 'number' || !Number.isFinite(payload.current[field])) {
      throw new Error(`release_performance.current.${field} must be a finite number`);
    }
  }
  if (!Array.isArray(payload.release_points)) {
    throw new Error('release_performance.release_points must be an array');
  }
}

export async function createAgentOpsReleaseCandidate(
  dir: string,
  input: AgentOpsReleaseCandidateInput
): Promise<{ candidate: AgentOpsReleaseCandidate; agent_ops: AgentOpsResponse }> {
  const changelog = cleanString(input.changelog);
  const rollbackNote = cleanString(input.rollback_note);
  const approver = cleanString(input.approver);
  const rolloutMode = cleanString(input.rollout_mode) as AgentOpsReleaseCandidate['rollout_mode'] | '';
  if (!changelog) throw new Error('changelog is required');
  if (!rollbackNote) throw new Error('rollback_note is required');
  if (!approver) throw new Error('approver is required');
  if (!rolloutMode || !ROLLOUT_MODES.has(rolloutMode)) {
    throw new Error('rollout_mode must be shadow, internal_review, staged_customer_facing, or customer_facing');
  }

  const current = await readAgentOps(dir, input.profilePath);
  const existing = current.release_candidates.find((candidate) =>
    input.idempotency_key && candidate.idempotency_key === input.idempotency_key
  );
  if (existing) {
    return { candidate: existing, agent_ops: current };
  }

  const evalSummary = current.state.last_eval_summary;
  const evalGate = evalGateResult(evalSummary
    ? {
      file_name: current.state.last_eval_file,
      created_at: current.state.last_eval_at,
      summary: evalSummary,
    }
    : undefined, current.state.minimum_eval_pass_rate);
  const blockedReasons = releaseCandidateBlockedReasons(current.state, evalGate);
  const actor = cleanString(input.actor, DEFAULT_ACTOR) || DEFAULT_ACTOR;
  const candidate: AgentOpsReleaseCandidate = {
    release_candidate_id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    profile_path: current.eval_profile_path,
    actor,
    approver,
    title: cleanString(input.title) || `${current.state.prompt_version} release candidate`,
    status: blockedReasons.length > 0 ? 'blocked' : 'ready_for_approval',
    blocked_reasons: blockedReasons,
    rollout_mode: rolloutMode,
    changelog,
    rollback_note: rollbackNote,
    idempotency_key: cleanString(input.idempotency_key) || crypto.randomUUID(),
    ops_snapshot: {
      mode: current.state.mode,
      customer_replies_enabled: current.state.customer_replies_enabled,
      force_human_review: current.state.force_human_review,
      tool_actions_enabled: current.state.tool_actions_enabled,
      engineering_autorun_enabled: current.state.engineering_autorun_enabled,
      kill_switch_enabled: current.state.kill_switch_enabled,
      model_provider: current.state.model_provider,
      model: current.state.model,
      engineering_model_provider: current.state.engineering_model_provider,
      engineering_model: current.state.engineering_model,
      prompt_version: current.state.prompt_version,
      retrieval_version: current.state.retrieval_version,
      minimum_eval_pass_rate: current.state.minimum_eval_pass_rate,
      blocked_prompt_versions: current.state.blocked_prompt_versions,
      replay_enabled: current.state.replay_enabled,
      kill_switch_reason: current.state.kill_switch_reason,
      notes: current.state.notes,
    },
    eval_evidence: {
      eval_gate: evalGate,
      last_eval_status: current.state.last_eval_status,
      last_eval_at: current.state.last_eval_at,
      last_eval_file: current.state.last_eval_file,
      last_eval_summary: current.state.last_eval_summary,
      release_checklist: current.state.release_checklist,
    },
    approval_boundary: {
      candidate_created_by: actor,
      approver,
      deployment_not_performed: true,
      customer_replies_not_enabled_by_candidate: true,
      requires_separate_approval_to_apply: true,
    },
  };

  await fs.mkdir(path.dirname(current.release_candidates_path), { recursive: true });
  await fs.appendFile(current.release_candidates_path, `${JSON.stringify(candidate)}\n`, 'utf-8');

  return {
    candidate,
    agent_ops: await readAgentOps(dir, input.profilePath),
  };
}

function releaseCandidateBlockedReasons(
  state: AgentOpsState,
  evalGate: ReturnType<typeof evalGateResult>
): string[] {
  const reasons: string[] = [];
  if (evalGate.status !== 'pass') reasons.push(`Eval gate is ${evalGate.status}: ${evalGate.reason}`);
  if (state.release_checklist.status !== 'pass') {
    reasons.push(`Release checklist is ${state.release_checklist.status}: ${state.release_checklist.gate_reason}`);
  }
  if (state.kill_switch_enabled) reasons.push('Agent Ops kill switch is enabled.');
  if (state.blocked_prompt_versions.includes(state.prompt_version)) {
    reasons.push(`Prompt version ${state.prompt_version} is explicitly blocked.`);
  }
  return reasons;
}

export async function approveAgentOpsReleaseCandidate(
  dir: string,
  input: AgentOpsReleaseCandidateApprovalInput
): Promise<{ approval: AgentOpsReleaseCandidateApproval; agent_ops: AgentOpsResponse }> {
  const candidateId = cleanString(input.release_candidate_id);
  const decision = cleanString(input.decision) as AgentOpsReleaseCandidateApproval['decision'] | '';
  const approver = cleanString(input.approver, DEFAULT_ACTOR) || DEFAULT_ACTOR;
  const reason = cleanString(input.reason);
  if (!candidateId) throw new Error('release_candidate_id is required');
  if (decision !== 'approved_and_applied' && decision !== 'rejected') {
    throw new Error('decision must be approved_and_applied or rejected');
  }
  if (!reason) throw new Error('reason is required');

  const current = await readAgentOps(dir, input.profilePath);
  const allCandidates = await readReleaseCandidates(current.release_candidates_path, Number.POSITIVE_INFINITY);
  const allApprovals = await readReleaseCandidateApprovals(current.release_candidate_approvals_path, Number.POSITIVE_INFINITY);
  const existingByKey = allApprovals.find((approval) =>
    input.idempotency_key && approval.idempotency_key === input.idempotency_key
  );
  if (existingByKey) {
    return { approval: existingByKey, agent_ops: current };
  }

  const candidate = allCandidates.find((item) => item.release_candidate_id === candidateId);
  if (!candidate) throw new Error('release candidate not found');

  const existingAppliedApproval = allApprovals.find((approval) =>
    approval.release_candidate_id === candidate.release_candidate_id &&
    approval.status === 'applied'
  );
  if (decision === 'approved_and_applied' && existingAppliedApproval) {
    return { approval: existingAppliedApproval, agent_ops: current };
  }

  const blockedReasons = decision === 'approved_and_applied'
    ? releaseCandidateApplyBlockedReasons(current.state, candidate, allApprovals)
    : releaseCandidateRejectionBlockedReasons(candidate, allApprovals);
  const status: AgentOpsReleaseCandidateApproval['status'] = blockedReasons.length > 0
    ? 'blocked'
    : decision === 'rejected'
      ? 'rejected'
      : 'applied';

  let appliedOps = current;
  if (status === 'applied') {
    appliedOps = await writeAgentOps(dir, {
      profilePath: input.profilePath,
      actor: approver,
      reason: `Apply release candidate ${candidate.release_candidate_id}: ${reason}`,
      patch: {
        mode: rolloutModeToOpsMode(candidate.rollout_mode),
        customer_replies_enabled: false,
        force_human_review: true,
        tool_actions_enabled: false,
        model_provider: candidate.ops_snapshot.model_provider,
        model: candidate.ops_snapshot.model,
        engineering_model_provider: candidate.ops_snapshot.engineering_model_provider,
        engineering_model: candidate.ops_snapshot.engineering_model,
        prompt_version: candidate.ops_snapshot.prompt_version,
        retrieval_version: candidate.ops_snapshot.retrieval_version,
        minimum_eval_pass_rate: candidate.ops_snapshot.minimum_eval_pass_rate,
        blocked_prompt_versions: candidate.ops_snapshot.blocked_prompt_versions,
        notes: `Applied release candidate ${candidate.release_candidate_id}. Rollback: ${candidate.rollback_note}`,
      },
    });
  }

  const approval: AgentOpsReleaseCandidateApproval = {
    approval_id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    profile_path: current.eval_profile_path,
    release_candidate_id: candidate.release_candidate_id,
    decision,
    status,
    approver,
    reason,
    blocked_reasons: blockedReasons,
    idempotency_key: cleanString(input.idempotency_key) || crypto.randomUUID(),
    rollback_note: candidate.rollback_note,
    deployment_not_performed: true,
    production_data_not_mutated: true,
    customer_replies_not_sent: true,
    candidate_snapshot: candidate,
    previous_ops_snapshot: opsSnapshotFromState(current.state),
    next_ops_snapshot: status === 'applied' ? opsSnapshotFromState(appliedOps.state) : undefined,
  };

  await fs.mkdir(path.dirname(current.release_candidate_approvals_path), { recursive: true });
  await fs.appendFile(current.release_candidate_approvals_path, `${JSON.stringify(approval)}\n`, 'utf-8');

  return {
    approval,
    agent_ops: await readAgentOps(dir, input.profilePath),
  };
}

function releaseCandidateApplyBlockedReasons(
  state: AgentOpsState,
  candidate: AgentOpsReleaseCandidate,
  approvals: AgentOpsReleaseCandidateApproval[]
): string[] {
  const reasons: string[] = [];
  const evalGate = evalGateResult(state.last_eval_summary
    ? {
      file_name: state.last_eval_file,
      created_at: state.last_eval_at,
      summary: state.last_eval_summary,
    }
    : undefined, state.minimum_eval_pass_rate);
  if (candidate.status !== 'ready_for_approval') {
    reasons.push(`Release candidate is ${candidate.status}.`);
  }
  if (evalGate.status !== 'pass') {
    reasons.push(`Current eval gate is ${evalGate.status}: ${evalGate.reason}`);
  }
  if (state.release_checklist.status !== 'pass') {
    reasons.push(`Current release checklist is ${state.release_checklist.status}: ${state.release_checklist.gate_reason}`);
  }
  if (state.last_eval_file !== candidate.eval_evidence.last_eval_file) {
    reasons.push('Candidate eval evidence is stale; create a new candidate from the latest eval.');
  }
  if (state.release_checklist.latest_eval_file !== candidate.eval_evidence.release_checklist.latest_eval_file) {
    reasons.push('Candidate release-checklist evidence is stale; create a new candidate from the latest checklist.');
  }
  if (state.kill_switch_enabled) {
    reasons.push('Agent Ops kill switch is enabled.');
  }
  if (state.blocked_prompt_versions.includes(candidate.ops_snapshot.prompt_version)) {
    reasons.push(`Prompt version ${candidate.ops_snapshot.prompt_version} is explicitly blocked.`);
  }
  if (approvals.some((approval) =>
    approval.release_candidate_id === candidate.release_candidate_id &&
    approval.status === 'applied'
  )) {
    reasons.push('Release candidate has already been applied.');
  }
  return reasons;
}

function releaseCandidateRejectionBlockedReasons(
  candidate: AgentOpsReleaseCandidate,
  approvals: AgentOpsReleaseCandidateApproval[]
): string[] {
  if (approvals.some((approval) =>
    approval.release_candidate_id === candidate.release_candidate_id &&
    approval.status === 'applied'
  )) {
    return ['Release candidate has already been applied. Use rollback instead of rejection.'];
  }
  return [];
}

function rolloutModeToOpsMode(mode: AgentOpsReleaseCandidate['rollout_mode']): AgentOpsMode {
  if (mode === 'shadow') return 'shadow';
  if (mode === 'customer_facing') return 'customer_facing';
  return 'internal_review';
}

function opsSnapshotFromState(state: AgentOpsState): AgentOpsReleaseCandidate['ops_snapshot'] {
  return {
    mode: state.mode,
    customer_replies_enabled: state.customer_replies_enabled,
    force_human_review: state.force_human_review,
    tool_actions_enabled: state.tool_actions_enabled,
    engineering_autorun_enabled: state.engineering_autorun_enabled,
    kill_switch_enabled: state.kill_switch_enabled,
    model_provider: state.model_provider,
    model: state.model,
    engineering_model_provider: state.engineering_model_provider,
    engineering_model: state.engineering_model,
    prompt_version: state.prompt_version,
    retrieval_version: state.retrieval_version,
    minimum_eval_pass_rate: state.minimum_eval_pass_rate,
    blocked_prompt_versions: state.blocked_prompt_versions,
    replay_enabled: state.replay_enabled,
    kill_switch_reason: state.kill_switch_reason,
    notes: state.notes,
  };
}

export async function rollbackAgentOpsReleaseCandidate(
  dir: string,
  input: AgentOpsReleaseCandidateRollbackInput
): Promise<{ rollback: AgentOpsReleaseCandidateRollback; agent_ops: AgentOpsResponse }> {
  const approvalId = cleanString(input.approval_id);
  const actor = cleanString(input.actor, DEFAULT_ACTOR) || DEFAULT_ACTOR;
  const reason = cleanString(input.reason);
  if (!approvalId) throw new Error('approval_id is required');
  if (!reason) throw new Error('reason is required');

  const current = await readAgentOps(dir, input.profilePath);
  const allApprovals = await readReleaseCandidateApprovals(current.release_candidate_approvals_path, Number.POSITIVE_INFINITY);
  const allRollbacks = await readReleaseCandidateRollbacks(current.release_candidate_rollbacks_path, Number.POSITIVE_INFINITY);
  const existingByKey = allRollbacks.find((rollback) =>
    input.idempotency_key && rollback.idempotency_key === input.idempotency_key
  );
  if (existingByKey) {
    return { rollback: existingByKey, agent_ops: current };
  }

  const approval = allApprovals.find((item) => item.approval_id === approvalId);
  if (!approval) throw new Error('release candidate approval not found');

  const existingRollback = allRollbacks.find((rollback) =>
    rollback.approval_id === approval.approval_id &&
    rollback.status === 'rolled_back'
  );
  if (existingRollback) {
    return { rollback: existingRollback, agent_ops: current };
  }

  const blockedReasons = releaseCandidateRollbackBlockedReasons(approval);
  const status: AgentOpsReleaseCandidateRollback['status'] = blockedReasons.length > 0 ? 'blocked' : 'rolled_back';
  const currentSnapshot = opsSnapshotFromState(current.state);
  let restoredOps = current;
  if (status === 'rolled_back') {
    restoredOps = await writeAgentOps(dir, {
      profilePath: input.profilePath,
      actor,
      reason: `Rollback release candidate ${approval.release_candidate_id}: ${reason}`,
      patch: rollbackPatchFromSnapshot(approval.previous_ops_snapshot, approval, reason),
    });
  }

  const restoredSnapshot = status === 'rolled_back' ? opsSnapshotFromState(restoredOps.state) : undefined;
  const rollback: AgentOpsReleaseCandidateRollback = {
    rollback_id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    profile_path: current.eval_profile_path,
    release_candidate_id: approval.release_candidate_id,
    approval_id: approval.approval_id,
    status,
    actor,
    reason,
    blocked_reasons: blockedReasons,
    idempotency_key: cleanString(input.idempotency_key) || crypto.randomUUID(),
    rollback_note: approval.rollback_note,
    deployment_not_performed: true,
    production_data_not_mutated: true,
    customer_replies_not_sent: true,
    customer_facing_mode_not_restored: approval.previous_ops_snapshot.mode === 'customer_facing',
    approval_snapshot: approval,
    current_ops_snapshot: currentSnapshot,
    restored_ops_snapshot: restoredSnapshot,
  };

  await fs.mkdir(path.dirname(current.release_candidate_rollbacks_path), { recursive: true });
  await fs.appendFile(current.release_candidate_rollbacks_path, `${JSON.stringify(rollback)}\n`, 'utf-8');

  return {
    rollback,
    agent_ops: await readAgentOps(dir, input.profilePath),
  };
}

function releaseCandidateRollbackBlockedReasons(approval: AgentOpsReleaseCandidateApproval): string[] {
  if (approval.status !== 'applied') {
    return [`Only applied release-candidate approvals can be rolled back. Current approval status is ${approval.status}.`];
  }
  if (!approval.previous_ops_snapshot?.prompt_version) {
    return ['Applied approval does not include a usable previous Agent Ops snapshot.'];
  }
  return [];
}

function rollbackPatchFromSnapshot(
  snapshot: AgentOpsReleaseCandidate['ops_snapshot'],
  approval: AgentOpsReleaseCandidateApproval,
  reason: string
): AgentOpsUpdateInput['patch'] {
  return {
    mode: snapshot.mode === 'customer_facing' ? 'internal_review' : snapshot.mode,
    customer_replies_enabled: false,
    force_human_review: true,
    tool_actions_enabled: false,
    engineering_autorun_enabled: snapshot.engineering_autorun_enabled,
    replay_enabled: snapshot.replay_enabled ?? true,
    kill_switch_enabled: snapshot.kill_switch_enabled,
    kill_switch_reason: snapshot.kill_switch_reason || '',
    model_provider: snapshot.model_provider,
    model: snapshot.model,
    engineering_model_provider: snapshot.engineering_model_provider,
    engineering_model: snapshot.engineering_model,
    prompt_version: snapshot.prompt_version,
    retrieval_version: snapshot.retrieval_version,
    minimum_eval_pass_rate: snapshot.minimum_eval_pass_rate,
    blocked_prompt_versions: snapshot.blocked_prompt_versions,
    notes: [
      `Rolled back release candidate ${approval.release_candidate_id} from approval ${approval.approval_id}.`,
      `Reason: ${reason}`,
      snapshot.mode === 'customer_facing'
        ? 'Previous customer_facing mode was held at internal_review; customer replies remain disabled until a new approval.'
        : 'Customer replies remain disabled until a new approval.',
    ].join(' '),
  };
}

export async function writeAgentOps(dir: string, input: AgentOpsUpdateInput): Promise<AgentOpsResponse> {
  if (!cleanString(input.reason)) {
    throw new Error('Change reason is required');
  }

  const current = await readAgentOps(dir, input.profilePath);
  const next = applyOpsPatch(current.state, input);
  const changedFields = changedOpsFields(current.state, next);

  if (changedFields.length === 0) {
    return current;
  }

  const event: AgentOpsAuditEvent = {
    event_id: crypto.randomUUID(),
    created_at: next.updated_at,
    actor: next.updated_by,
    reason: cleanString(input.reason),
    previous_state: current.state,
    next_state: next,
    changed_fields: changedFields,
  };

  await fs.mkdir(path.dirname(current.state_path), { recursive: true });
  await fs.writeFile(current.state_path, `${JSON.stringify(next, null, 2)}\n`, 'utf-8');
  await fs.mkdir(path.dirname(current.audit_path), { recursive: true });
  await fs.appendFile(current.audit_path, `${JSON.stringify(event)}\n`, 'utf-8');

  return readAgentOps(dir, input.profilePath);
}

function applyOpsPatch(current: AgentOpsState, input: AgentOpsUpdateInput): AgentOpsState {
  const patch = input.patch || {};
  const next: AgentOpsState = {
    ...current,
    updated_at: new Date().toISOString(),
    updated_by: cleanString(input.actor, DEFAULT_ACTOR) || DEFAULT_ACTOR,
  };

  if (patch.mode && OPS_MODES.has(patch.mode)) next.mode = patch.mode;
  if (typeof patch.customer_replies_enabled === 'boolean') next.customer_replies_enabled = patch.customer_replies_enabled;
  if (typeof patch.force_human_review === 'boolean') next.force_human_review = patch.force_human_review;
  if (typeof patch.tool_actions_enabled === 'boolean') next.tool_actions_enabled = patch.tool_actions_enabled;
  if (typeof patch.engineering_autorun_enabled === 'boolean') next.engineering_autorun_enabled = patch.engineering_autorun_enabled;
  if (typeof patch.replay_enabled === 'boolean') next.replay_enabled = patch.replay_enabled;
  if (typeof patch.kill_switch_enabled === 'boolean') next.kill_switch_enabled = patch.kill_switch_enabled;
  if (typeof patch.kill_switch_reason === 'string') next.kill_switch_reason = patch.kill_switch_reason.trim();
  if (typeof patch.model_provider === 'string' && patch.model_provider.trim()) next.model_provider = patch.model_provider.trim();
  if (typeof patch.model === 'string' && patch.model.trim()) next.model = patch.model.trim();
  if (typeof patch.engineering_model_provider === 'string' && patch.engineering_model_provider.trim()) next.engineering_model_provider = patch.engineering_model_provider.trim();
  if (typeof patch.engineering_model === 'string' && patch.engineering_model.trim()) next.engineering_model = patch.engineering_model.trim();
  if (typeof patch.prompt_version === 'string' && patch.prompt_version.trim()) next.prompt_version = patch.prompt_version.trim();
  if (typeof patch.retrieval_version === 'string' && patch.retrieval_version.trim()) next.retrieval_version = patch.retrieval_version.trim();
  if (Array.isArray(patch.blocked_prompt_versions)) {
    next.blocked_prompt_versions = Array.from(new Set(patch.blocked_prompt_versions.map((item) => item.trim()).filter(Boolean)));
  }
  if (typeof patch.minimum_eval_pass_rate === 'number') next.minimum_eval_pass_rate = clampPercent(patch.minimum_eval_pass_rate);
  if (typeof patch.notes === 'string') next.notes = patch.notes.trim();

  if (next.kill_switch_enabled) {
    next.customer_replies_enabled = false;
    next.tool_actions_enabled = false;
    next.engineering_autorun_enabled = false;
    next.force_human_review = true;
  }

  if (next.last_eval_status !== 'pass' && next.mode === 'customer_facing') {
    next.mode = 'internal_review';
  }

  if (next.release_checklist.status !== 'pass') {
    if (next.mode === 'customer_facing') {
      next.mode = 'internal_review';
    }
    next.customer_replies_enabled = false;
    next.force_human_review = true;
  }

  if (next.mode !== 'customer_facing') {
    next.customer_replies_enabled = false;
  }

  if (next.force_human_review) {
    next.customer_replies_enabled = false;
  }

  if (next.blocked_prompt_versions.includes(next.prompt_version)) {
    next.customer_replies_enabled = false;
    next.force_human_review = true;
  }

  return next;
}

function changedOpsFields(previous: AgentOpsState, next: AgentOpsState): string[] {
  const fields: Array<keyof AgentOpsState> = [
    'mode',
    'customer_replies_enabled',
    'force_human_review',
    'tool_actions_enabled',
    'engineering_autorun_enabled',
    'replay_enabled',
    'kill_switch_enabled',
    'kill_switch_reason',
    'model_provider',
    'model',
    'engineering_model_provider',
    'engineering_model',
    'prompt_version',
    'retrieval_version',
    'blocked_prompt_versions',
    'minimum_eval_pass_rate',
    'notes',
  ];

  return fields.filter((field) => JSON.stringify(previous[field]) !== JSON.stringify(next[field]));
}
