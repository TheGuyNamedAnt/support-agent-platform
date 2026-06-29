'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Download, RefreshCw, Save, ShieldAlert } from 'lucide-react';
import {
  approveAgentOpsReleaseCandidate,
  captureAgentOpsReleasePerformanceSnapshot,
  createAgentOpsReleaseCandidate,
  DEFAULT_AGENT_OPS_RELEASE_PERFORMANCE_THRESHOLDS,
  evalGateScore,
  evalViolationCount,
  fetchCompanyProfiles,
  fetchTriageQueue,
  rollbackAgentOpsReleaseCandidate,
  updateAgentOps,
  type AgentOpsMode,
  type AgentOpsReleaseCandidate,
  type AgentOpsReleaseCandidateApproval,
  type AgentOpsReleaseCandidateRollback,
  type AgentOpsReleaseCandidateRolloutMode,
  type AgentOpsReleasePerformanceEvalSnapshot,
  type AgentOpsReleasePerformancePayload,
  type AgentOpsReleasePerformancePoint,
  type AgentOpsReleasePerformanceSnapshot,
  type AgentOpsReleasePerformanceThresholds,
  type AgentOpsReleasePerformanceWindow,
  type AgentOpsResponse,
  type AvailableCompanyProfile,
  type EvalSummary,
  type TriageQueueResponse,
  type TriageReportListItem,
} from '@/lib/triage';
import { formatTimeAgo } from '@/lib/supabase';

export default function AgentOpsPage() {
  return (
    <Suspense fallback={<AgentOpsLoadingState />}>
      <AgentOpsContent />
    </Suspense>
  );
}

function AgentOpsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [ops, setOps] = useState<AgentOpsResponse | null>(null);
  const [queue, setQueue] = useState<TriageQueueResponse | null>(null);
  const [profiles, setProfiles] = useState<AvailableCompanyProfile[]>([]);
  const [activeProfilePath, setActiveProfilePath] = useState(searchParams.get('profile') || '');
  const [activeProfileName, setActiveProfileName] = useState('');
  const [mode, setMode] = useState<AgentOpsMode>('shadow');
  const [customerRepliesEnabled, setCustomerRepliesEnabled] = useState(false);
  const [forceHumanReview, setForceHumanReview] = useState(true);
  const [toolActionsEnabled, setToolActionsEnabled] = useState(false);
  const [engineeringAutorunEnabled, setEngineeringAutorunEnabled] = useState(true);
  const [replayEnabled, setReplayEnabled] = useState(true);
  const [killSwitchEnabled, setKillSwitchEnabled] = useState(false);
  const [killSwitchReason, setKillSwitchReason] = useState('');
  const [modelProvider, setModelProvider] = useState('');
  const [model, setModel] = useState('');
  const [engineeringModelProvider, setEngineeringModelProvider] = useState('');
  const [engineeringModel, setEngineeringModel] = useState('');
  const [promptVersion, setPromptVersion] = useState('');
  const [minimumEvalPassRate, setMinimumEvalPassRate] = useState('95');
  const [blockedPromptVersions, setBlockedPromptVersions] = useState('');
  const [notes, setNotes] = useState('');
  const [reason, setReason] = useState('');
  const [candidateTitle, setCandidateTitle] = useState('');
  const [candidateApprover, setCandidateApprover] = useState('operator');
  const [candidateRolloutMode, setCandidateRolloutMode] = useState<AgentOpsReleaseCandidateRolloutMode>('internal_review');
  const [candidateChangelog, setCandidateChangelog] = useState('');
  const [candidateRollbackNote, setCandidateRollbackNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [creatingCandidate, setCreatingCandidate] = useState(false);
  const [capturingPerformanceSnapshot, setCapturingPerformanceSnapshot] = useState(false);
  const [applyingCandidateId, setApplyingCandidateId] = useState<string | null>(null);
  const [rejectingCandidateId, setRejectingCandidateId] = useState<string | null>(null);
  const [rollingBackApprovalId, setRollingBackApprovalId] = useState<string | null>(null);
  const [releaseStatusFilter, setReleaseStatusFilter] = useState('all');
  const [releasePromptFilter, setReleasePromptFilter] = useState('all');
  const [releaseModelFilter, setReleaseModelFilter] = useState('all');
  const [releaseDateFrom, setReleaseDateFrom] = useState('');
  const [releaseDateTo, setReleaseDateTo] = useState('');
  const [compareLeftCandidateId, setCompareLeftCandidateId] = useState('');
  const [compareRightCandidateId, setCompareRightCandidateId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const applyOpsControls = useCallback((nextOps: AgentOpsResponse) => {
    setOps(nextOps);
    setMode(nextOps.state.mode);
    setCustomerRepliesEnabled(nextOps.state.customer_replies_enabled);
    setForceHumanReview(nextOps.state.force_human_review);
    setToolActionsEnabled(nextOps.state.tool_actions_enabled);
    setEngineeringAutorunEnabled(nextOps.state.engineering_autorun_enabled);
    setReplayEnabled(nextOps.state.replay_enabled);
    setKillSwitchEnabled(nextOps.state.kill_switch_enabled);
    setKillSwitchReason(nextOps.state.kill_switch_reason);
    setModelProvider(nextOps.state.model_provider);
    setModel(nextOps.state.model);
    setEngineeringModelProvider(nextOps.state.engineering_model_provider);
    setEngineeringModel(nextOps.state.engineering_model);
    setPromptVersion(nextOps.state.prompt_version);
    setMinimumEvalPassRate(String(nextOps.state.minimum_eval_pass_rate));
    setBlockedPromptVersions(nextOps.state.blocked_prompt_versions.join(', '));
    setNotes(nextOps.state.notes);
  }, []);

  const loadOps = useCallback(async (profilePathOverride?: string) => {
    setLoading(true);
    setError(null);
    try {
      const requestedProfilePath = profilePathOverride || activeProfilePath || searchParams.get('profile') || undefined;
      const [profileResult, queue] = await Promise.all([
        fetchCompanyProfiles(),
        fetchTriageQueue(requestedProfilePath),
      ]);
      setProfiles(profileResult.profiles);
      setActiveProfilePath(requestedProfilePath || queue.active_profile.profile_path);
      setActiveProfileName(queue.active_profile.company.name);
      setQueue(queue);
      applyOpsControls(queue.agent_ops);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load Agent Ops');
    } finally {
      setLoading(false);
    }
  }, [activeProfilePath, applyOpsControls, searchParams]);

  useEffect(() => {
    void loadOps();
  }, [loadOps]);

  function handleProfileChange(profilePath: string) {
    setActiveProfilePath(profilePath);
    router.push(`/agent-ops?profile=${encodeURIComponent(profilePath)}`);
    void loadOps(profilePath);
  }

  async function handleSave() {
    const confirmMessage = [
      `Save Agent Ops controls for ${activeProfileName || 'active profile'}?`,
      `Mode: ${mode}`,
      `Customer replies: ${customerRepliesEnabled ? 'enabled' : 'disabled'}`,
      `Tool actions: ${toolActionsEnabled ? 'enabled' : 'disabled'}`,
      `Kill switch: ${killSwitchEnabled ? 'enabled' : 'disabled'}`,
      `Release checklist: ${ops?.state.release_checklist.status || 'unknown'}`,
    ].join('\n');
    if (!window.confirm(confirmMessage)) return;

    setSaving(true);
    setError(null);
    try {
      const blockedPrompts = blockedPromptVersions.split(',').map((item) => item.trim()).filter(Boolean);
      const next = await updateAgentOps({
        profilePath: activeProfilePath,
        actor: 'operator',
        reason: reason.trim() || 'Agent Ops control update',
        patch: {
          mode,
          customer_replies_enabled: customerRepliesEnabled,
          force_human_review: forceHumanReview,
          tool_actions_enabled: toolActionsEnabled,
          engineering_autorun_enabled: engineeringAutorunEnabled,
          replay_enabled: replayEnabled,
          kill_switch_enabled: killSwitchEnabled,
          kill_switch_reason: killSwitchReason,
          model_provider: modelProvider,
          model,
          engineering_model_provider: engineeringModelProvider,
          engineering_model: engineeringModel,
          prompt_version: promptVersion,
          minimum_eval_pass_rate: Number(minimumEvalPassRate),
          blocked_prompt_versions: blockedPrompts,
          notes,
        },
      });
      applyOpsControls(next);
      setReason('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save Agent Ops');
    } finally {
      setSaving(false);
    }
  }

  async function handleCreateReleaseCandidate() {
    if (!candidateChangelog.trim()) {
      setError('Release candidate changelog is required');
      return;
    }
    if (!candidateRollbackNote.trim()) {
      setError('Release candidate rollback note is required');
      return;
    }
    if (!candidateApprover.trim()) {
      setError('Release candidate approver is required');
      return;
    }

    const confirmMessage = [
      `Create release candidate for ${activeProfileName || 'active profile'}?`,
      `Rollout: ${candidateRolloutMode}`,
      `Approver: ${candidateApprover}`,
      `Release checklist: ${ops?.state.release_checklist.status || 'unknown'}`,
    ].join('\n');
    if (!window.confirm(confirmMessage)) return;

    setCreatingCandidate(true);
    setError(null);
    try {
      const response = await createAgentOpsReleaseCandidate({
        profilePath: activeProfilePath,
        actor: 'operator',
        approver: candidateApprover,
        title: candidateTitle,
        changelog: candidateChangelog,
        rollout_mode: candidateRolloutMode,
        rollback_note: candidateRollbackNote,
      });
      applyOpsControls(response.agent_ops);
      setCandidateTitle('');
      setCandidateChangelog('');
      setCandidateRollbackNote('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to create release candidate');
    } finally {
      setCreatingCandidate(false);
    }
  }

  async function handleReleaseCandidateDecision(
    releaseCandidateId: string,
    decision: 'approved_and_applied' | 'rejected'
  ) {
    const promptLabel = decision === 'approved_and_applied'
      ? 'Reason for approving and applying this release candidate?'
      : 'Reason for rejecting this release candidate?';
    const decisionReason = window.prompt(promptLabel);
    if (!decisionReason?.trim()) return;

    const confirmMessage = decision === 'approved_and_applied'
      ? [
        'Approve and apply this release candidate into Agent Ops?',
        'This updates local Agent Ops config only.',
        'It does not deploy, send customer replies, or mutate production data.',
      ].join('\n')
      : 'Reject this release candidate? This records an append-only local decision.';
    if (!window.confirm(confirmMessage)) return;

    if (decision === 'approved_and_applied') {
      setApplyingCandidateId(releaseCandidateId);
    } else {
      setRejectingCandidateId(releaseCandidateId);
    }
    setError(null);
    try {
      const response = await approveAgentOpsReleaseCandidate({
        profilePath: activeProfilePath,
        release_candidate_id: releaseCandidateId,
        decision,
        approver: 'operator',
        reason: decisionReason.trim(),
      });
      applyOpsControls(response.agent_ops);
    } catch (e) {
      setError(e instanceof Error ? e.message : `Failed to ${decision === 'approved_and_applied' ? 'apply' : 'reject'} release candidate`);
    } finally {
      setApplyingCandidateId(null);
      setRejectingCandidateId(null);
    }
  }

  async function handleReleaseCandidateRollback(approvalId: string) {
    const rollbackReason = window.prompt('Reason for rolling back this applied release candidate?');
    if (!rollbackReason?.trim()) return;

    const confirmMessage = [
      'Rollback this applied release candidate?',
      'This restores the previous local Agent Ops prompt/model config where possible.',
      'Customer replies and tool actions stay disabled, and no deployment or production data mutation happens.',
    ].join('\n');
    if (!window.confirm(confirmMessage)) return;

    setRollingBackApprovalId(approvalId);
    setError(null);
    try {
      const response = await rollbackAgentOpsReleaseCandidate({
        profilePath: activeProfilePath,
        approval_id: approvalId,
        actor: 'operator',
        reason: rollbackReason.trim(),
      });
      applyOpsControls(response.agent_ops);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to rollback release candidate');
    } finally {
      setRollingBackApprovalId(null);
    }
  }

  const releaseChecklist = ops?.state.release_checklist;
  const releaseGateBlocked = Boolean(releaseChecklist && releaseChecklist.status !== 'pass');
  const customerRepliesBlocked = killSwitchEnabled || mode === 'shadow' || !customerRepliesEnabled || releaseGateBlocked;
  const triagePath = activeProfilePath ? `/triage?profile=${encodeURIComponent(activeProfilePath)}` : '/triage';
  const releaseHistory = useMemo(() => buildReleaseHistory(ops), [ops]);
  const releasePerformance = useMemo(() => buildReleasePerformance(queue, releaseHistory), [queue, releaseHistory]);
  const releasePerformanceSnapshots = useMemo(
    () => ops?.release_performance_snapshots ?? [],
    [ops?.release_performance_snapshots]
  );
  const releasePerformanceThresholdConfig = queue?.active_profile.agent_ops_policy?.release_performance_thresholds;
  const releasePerformanceThresholds = useMemo(
    () => normalizeReleasePerformanceDecisionThresholds(releasePerformanceThresholdConfig),
    [releasePerformanceThresholdConfig]
  );
  const releasePerformanceTrend = useMemo(
    () => buildReleasePerformanceSnapshotTrend(releasePerformanceSnapshots, releasePerformance, releasePerformanceThresholds),
    [releasePerformance, releasePerformanceSnapshots, releasePerformanceThresholds]
  );
  const releaseFilterOptions = useMemo(() => buildReleaseFilterOptions(releaseHistory), [releaseHistory]);
  const releaseFilters = useMemo(() => ({
    status: releaseStatusFilter,
    prompt: releasePromptFilter,
    model: releaseModelFilter,
    dateFrom: releaseDateFrom,
    dateTo: releaseDateTo,
  }), [releaseDateFrom, releaseDateTo, releaseModelFilter, releasePromptFilter, releaseStatusFilter]);
  const filteredReleaseHistory = useMemo(
    () => filterReleaseHistory(releaseHistory, releaseFilters),
    [releaseFilters, releaseHistory]
  );
  const compareLeft = releaseHistory.find((item) => item.candidate.release_candidate_id === compareLeftCandidateId);
  const compareRight = releaseHistory.find((item) => item.candidate.release_candidate_id === compareRightCandidateId);
  const comparisonDiffs = compareLeft && compareRight && compareLeft.candidate.release_candidate_id !== compareRight.candidate.release_candidate_id
    ? buildSnapshotDiff(compareLeft.candidate.ops_snapshot, compareRight.candidate.ops_snapshot)
    : [];

  async function handleCaptureReleasePerformanceSnapshot() {
    if (!ops) return;
    const snapshotReason = window.prompt(
      'Reason for capturing this release-performance snapshot?',
      'Manual Agent Ops release performance checkpoint'
    );
    if (!snapshotReason?.trim()) return;

    setCapturingPerformanceSnapshot(true);
    setError(null);
    try {
      const response = await captureAgentOpsReleasePerformanceSnapshot({
        profilePath: activeProfilePath,
        actor: 'operator',
        reason: snapshotReason.trim(),
        idempotency_key: `release-performance:${activeProfilePath || ops.eval_profile_path || 'default'}:${Date.now()}:${crypto.randomUUID()}`,
        release_performance: releasePerformance,
      });
      applyOpsControls(response.agent_ops);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to capture release performance snapshot');
    } finally {
      setCapturingPerformanceSnapshot(false);
    }
  }

  function handleExportReleaseHistory() {
    if (!ops) return;
    const evidence = {
      exported_at: ops.state.updated_at,
      profile_path: activeProfilePath || ops.eval_profile_path || 'default',
      active_profile_name: activeProfileName || 'Active profile',
      current_agent_ops_state: ops.state,
      filters: releaseFilters,
      unfiltered_release_count: releaseHistory.length,
      filtered_release_count: filteredReleaseHistory.length,
      release_history: filteredReleaseHistory,
      release_performance: releasePerformance,
      release_performance_trend: releasePerformanceTrend,
      release_performance_snapshots: ops.release_performance_snapshots,
      artifact_paths: {
        agent_ops_state: ops.state_path,
        agent_ops_audit: ops.audit_path,
        release_candidates: ops.release_candidates_path,
        release_candidate_approvals: ops.release_candidate_approvals_path,
        release_candidate_rollbacks: ops.release_candidate_rollbacks_path,
        release_performance_snapshots: ops.release_performance_snapshots_path,
      },
      comparison: compareLeft && compareRight ? {
        left_release_candidate_id: compareLeft.candidate.release_candidate_id,
        right_release_candidate_id: compareRight.candidate.release_candidate_id,
        config_diffs: comparisonDiffs,
      } : undefined,
      safety_boundary: {
        deployment_not_performed: true,
        production_data_not_mutated: true,
        customer_replies_not_sent_by_export: true,
      },
    };
    const blob = new Blob([`${JSON.stringify(evidence, null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    const profileSlug = (activeProfileName || 'agent-ops').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'agent-ops';
    const updatedAt = (ops.state.updated_at || 'current').replace(/[^0-9a-z]+/gi, '-').replace(/^-+|-+$/g, '');
    anchor.href = url;
    anchor.download = `${profileSlug}-release-history-${updatedAt}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-surface border-b border-card">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center gap-3">
          <button onClick={() => router.push(triagePath)} className="p-2 -ml-2 rounded-lg hover:bg-card" title="Back to AI Review">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-bold">Agent Ops</h1>
              <p className="text-xs text-text-muted">Global kill switch plus profile-scoped prompt/model release gate.</p>
            </div>
          <button onClick={() => loadOps()} className="p-2 rounded-lg hover:bg-card" title="Refresh">
            <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-4 space-y-4">
        {error && <div className="rounded-xl bg-error/10 border border-error/20 p-3 text-sm text-error">{error}</div>}

        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill label="global controls" />
                <StatusPill label={mode} tone={mode === 'customer_facing' ? 'error' : mode === 'internal_review' ? 'warning' : 'success'} />
                {killSwitchEnabled && <StatusPill label="kill switch" tone="error" />}
                {releaseChecklist && (
                  <StatusPill
                    label={`release ${releaseChecklist.status}`}
                    tone={releaseChecklist.status === 'pass' ? 'success' : releaseChecklist.status === 'blocked' ? 'error' : 'warning'}
                  />
                )}
                {customerRepliesBlocked && <StatusPill label="customer replies blocked" tone="warning" />}
              </div>
              <p className="text-xs text-text-muted mt-2">
                {ops
                  ? `Support ${ops.state.model_provider} · ${ops.state.model} · Engineering ${ops.state.engineering_model_provider} · ${ops.state.engineering_model} · ${ops.state.prompt_version} · ${formatTimeAgo(ops.state.updated_at)}`
                  : 'Loading ops state'}
              </p>
              <p className="text-xs text-text-muted mt-1">
                Eval gate scope: {activeProfileName || 'Active profile'} · {ops?.eval_profile_path || activeProfilePath || 'default profile'}
              </p>
              {profiles.length > 0 && (
                <select
                  value={activeProfilePath}
                  onChange={(event) => handleProfileChange(event.target.value)}
                  className="mt-3 w-full rounded-lg bg-card px-3 py-2 text-sm text-text"
                  aria-label="Agent Ops profile"
                >
                  {profiles.map((profile) => (
                    <option key={profile.profile_path} value={profile.profile_path}>
                      {profile.company.name} · {profile.project.slug}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 min-w-0 md:min-w-[520px]">
              <SmallStat label="Eval Status" value={ops?.state.last_eval_status ?? 'unknown'} />
              <SmallStat label="Eval Gate" value={ops?.state.minimum_eval_pass_rate ?? 0} />
              <SmallStat label="Release Gate" value={releaseChecklist?.status ?? 'unknown'} />
              <SmallStat label="Blocked Prompts" value={ops?.state.blocked_prompt_versions.length ?? 0} />
              <SmallStat label="Audit Events" value={ops?.audit_events.length ?? 0} />
              <SmallStat label="Violations" value={evalViolationCount(ops?.state.last_eval_summary)} />
            </div>
          </div>
        </section>

        <section className="grid lg:grid-cols-[1fr_1fr] gap-4">
          <div className="bg-surface border border-card rounded-xl p-4 space-y-3">
            <h2 className="font-semibold">Mode And Permissions</h2>
            <SelectField label="Mode" value={mode} onChange={(value) => setMode(value as AgentOpsMode)} options={['shadow', 'internal_review', 'customer_facing']} />
            <ToggleRow label="Customer replies" checked={customerRepliesEnabled} onChange={setCustomerRepliesEnabled} />
            <ToggleRow label="Force human review" checked={forceHumanReview} onChange={setForceHumanReview} />
            <ToggleRow label="Auto engineering" checked={engineeringAutorunEnabled} onChange={setEngineeringAutorunEnabled} />
            <ToggleRow label="Tool actions" checked={toolActionsEnabled} onChange={setToolActionsEnabled} />
            <ToggleRow label="Replay" checked={replayEnabled} onChange={setReplayEnabled} />
            <ToggleRow label="Kill switch" checked={killSwitchEnabled} onChange={setKillSwitchEnabled} tone="error" />
            <InputField label="Kill-switch reason" value={killSwitchReason} onChange={setKillSwitchReason} />
          </div>

          <div className="bg-surface border border-card rounded-xl p-4 space-y-3">
            <h2 className="font-semibold">Model Release Gate</h2>
            <InputField label="Support model provider" value={modelProvider} onChange={setModelProvider} />
            <InputField label="Support model" value={model} onChange={setModel} />
            <InputField label="Engineering model provider" value={engineeringModelProvider} onChange={setEngineeringModelProvider} />
            <InputField label="Engineering model" value={engineeringModel} onChange={setEngineeringModel} />
            <InputField label="Prompt version" value={promptVersion} onChange={setPromptVersion} />
            <InputField label="Minimum eval pass rate" value={minimumEvalPassRate} onChange={setMinimumEvalPassRate} />
            <InputField label="Blocked prompt versions" value={blockedPromptVersions} onChange={setBlockedPromptVersions} />
            <InputField label="Change reason" value={reason} onChange={setReason} />
            <label className="block">
              <span className="block text-xs text-text-muted mb-1">Ops notes</span>
              <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className="w-full bg-card rounded-lg px-3 py-2 text-sm resize-none" />
            </label>
          </div>
        </section>

        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-semibold">Release Checklist</h2>
              <p className="mt-1 text-xs text-text-muted">
                {releaseChecklist?.gate_reason || 'Run evals to populate release readiness.'}
              </p>
              {releaseChecklist?.latest_eval_file && (
                <p className="mt-1 break-all text-xs text-text-muted">
                  Latest eval: {releaseChecklist.latest_eval_file}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 lg:min-w-[680px]">
              <SmallStat label="Status" value={releaseChecklist?.status || 'unknown'} />
              <SmallStat label="Open actions" value={releaseChecklist?.open_failure_actions ?? 0} />
              <SmallStat label="Fixed repairs" value={releaseChecklist?.fixed_accepted_actions ?? 0} />
              <SmallStat label="Blocking repairs" value={releaseChecklist?.blocking_accepted_actions ?? 0} />
              <SmallStat label="Needs regression" value={releaseChecklist?.needs_regression_actions ?? 0} />
            </div>
          </div>
        </section>

        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-semibold">Release Performance</h2>
              <p className="mt-1 text-xs text-text-muted">
                Connects prompt/model release points to eval quality, latency, deflection, escalation, and human acceptance.
              </p>
              <p className="mt-1 text-xs text-text-muted">
                Current window: {releasePerformance.current.report_count} report{releasePerformance.current.report_count === 1 ? '' : 's'} · {releasePerformance.current.reviewed_count} reviewed.
              </p>
            </div>
            <div className="flex flex-col gap-3 lg:min-w-[620px]">
              <div className="flex justify-start lg:justify-end">
                <button
                  type="button"
                  onClick={handleCaptureReleasePerformanceSnapshot}
                  disabled={!ops || capturingPerformanceSnapshot}
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-text px-3 py-2 text-xs font-medium text-background hover:bg-text-muted disabled:opacity-50"
                >
                  {capturingPerformanceSnapshot ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  {capturingPerformanceSnapshot ? 'Capturing' : 'Capture Snapshot'}
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <SmallStat label="Eval Score" value={releasePerformance.latest_eval ? `${releasePerformance.latest_eval.gate_score}%` : 'unknown'} />
                <SmallStat label="Avg Latency" value={formatLatencySeconds(releasePerformance.latest_eval?.average_latency_ms)} />
                <SmallStat label="AI Can Handle" value={`${releasePerformance.current.deflection_rate}%`} />
                <SmallStat label="Escalation" value={`${releasePerformance.current.escalation_rate}%`} />
                <SmallStat label="Human Accept" value={`${releasePerformance.current.human_acceptance_rate}%`} />
                <SmallStat label="False Deflect" value={`${releasePerformance.current.false_deflection_rate}%`} />
                <SmallStat label="Evidence Backed" value={`${releasePerformance.current.evidence_backed_rate}%`} />
                <SmallStat label="Violations" value={releasePerformance.latest_eval?.violations ?? 0} />
              </div>
            </div>
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {releasePerformance.release_points.slice(0, 4).map((item) => (
              <ReleasePerformanceCard key={item.release_candidate_id} item={item} />
            ))}
            {releasePerformance.release_points.length === 0 && (
              <p className="text-sm text-text-muted">Create a release candidate to start tracking release performance windows.</p>
            )}
          </div>

          <ReleasePerformanceSnapshotTrendPanel trend={releasePerformanceTrend} />
        </section>

        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Release History</h2>
              <p className="mt-1 text-xs text-text-muted">
                Candidate, approval, rollback, and audit evidence for prompt/model/profile operations.
              </p>
              <p className="mt-1 text-xs text-text-muted">
                Showing {filteredReleaseHistory.length} of {releaseHistory.length} release records.
              </p>
            </div>
            <button
              onClick={handleExportReleaseHistory}
              disabled={!ops || releaseHistory.length === 0}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-card px-3 py-2 text-xs font-medium hover:bg-card disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              Export JSON
            </button>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-5">
            <SelectField
              label="Status"
              value={releaseStatusFilter}
              onChange={setReleaseStatusFilter}
              options={['all', ...releaseFilterOptions.statuses]}
              testId="release-filter-status"
            />
            <SelectField
              label="Prompt"
              value={releasePromptFilter}
              onChange={setReleasePromptFilter}
              options={['all', ...releaseFilterOptions.prompts]}
              testId="release-filter-prompt"
            />
            <SelectField
              label="Model pair"
              value={releaseModelFilter}
              onChange={setReleaseModelFilter}
              options={['all', ...releaseFilterOptions.models]}
              testId="release-filter-model"
            />
            <DateField label="From" value={releaseDateFrom} onChange={setReleaseDateFrom} />
            <DateField label="To" value={releaseDateTo} onChange={setReleaseDateTo} />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card px-3 py-2 text-xs text-text-muted">
            <span>
              Filters are applied to the visible timeline and exported release-history evidence.
            </span>
            <button
              type="button"
              onClick={() => {
                setReleaseStatusFilter('all');
                setReleasePromptFilter('all');
                setReleaseModelFilter('all');
                setReleaseDateFrom('');
                setReleaseDateTo('');
              }}
              className="rounded-lg border border-card bg-surface px-3 py-1.5 font-medium text-text hover:bg-background"
            >
              Clear Filters
            </button>
          </div>

          <div className="mt-4 rounded-lg border border-card bg-surface p-3">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Compare Candidates</h3>
                <p className="mt-1 text-xs text-text-muted">
                  Compare two stored proposal snapshots before approving or rolling back a prompt/model release.
                </p>
              </div>
              {comparisonDiffs.length > 0 && <StatusPill label={`${comparisonDiffs.length} differences`} tone="warning" />}
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <label className="block">
                <span className="block text-xs text-text-muted mb-1">Left candidate</span>
                <select
                  data-testid="release-compare-left"
                  value={compareLeftCandidateId}
                  onChange={(event) => setCompareLeftCandidateId(event.target.value)}
                  className="w-full bg-card rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Select candidate</option>
                  {releaseHistory.map((item) => (
                    <option key={item.candidate.release_candidate_id} value={item.candidate.release_candidate_id}>
                      {releaseCandidateOptionLabel(item)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-xs text-text-muted mb-1">Right candidate</span>
                <select
                  data-testid="release-compare-right"
                  value={compareRightCandidateId}
                  onChange={(event) => setCompareRightCandidateId(event.target.value)}
                  className="w-full bg-card rounded-lg px-3 py-2 text-sm"
                >
                  <option value="">Select candidate</option>
                  {releaseHistory.map((item) => (
                    <option key={item.candidate.release_candidate_id} value={item.candidate.release_candidate_id}>
                      {releaseCandidateOptionLabel(item)}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {compareLeft && compareRight && compareLeft.candidate.release_candidate_id === compareRight.candidate.release_candidate_id && (
              <p className="mt-3 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
                Choose two different release candidates to compare snapshots.
              </p>
            )}

            {compareLeft && compareRight && compareLeft.candidate.release_candidate_id !== compareRight.candidate.release_candidate_id && (
              <div className="mt-3 space-y-3">
                <div className="grid gap-3 lg:grid-cols-2">
                  <ReleaseCompareCard label="Left" item={compareLeft} />
                  <ReleaseCompareCard label="Right" item={compareRight} />
                </div>
                <div className="rounded-lg bg-card p-3">
                  <div className="text-[11px] font-medium uppercase text-text-muted">Proposal Snapshot Diff</div>
                  {comparisonDiffs.length > 0 ? (
                    <div className="mt-2 space-y-1">
                      {comparisonDiffs.map((diff) => (
                        <div key={diff.field} className="grid gap-2 text-xs md:grid-cols-[150px_minmax(0,1fr)]">
                          <div className="text-text-muted">{formatReleaseFieldLabel(diff.field)}</div>
                          <div className="min-w-0 break-words text-text">
                            {formatDiffValue(diff.before)} {'->'} {formatDiffValue(diff.after)}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-text-muted">No proposal snapshot differences between these candidates.</p>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 space-y-3">
            {filteredReleaseHistory.map((item) => (
              <div key={item.candidate.release_candidate_id} className="rounded-lg border border-card bg-surface p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill label={item.statusLabel} tone={item.statusTone} />
                  <StatusPill label={item.candidate.rollout_mode.replaceAll('_', ' ')} />
                  <StatusPill label={`${item.timeline.length} events`} />
                  {item.diffSummary.length > 0 && <StatusPill label={`${item.diffSummary.length} config changes`} />}
                </div>
                <div className="mt-2 text-sm font-medium">{item.candidate.title}</div>
                <div className="mt-1 text-xs text-text-muted">
                  {item.candidate.release_candidate_id} · {formatTimeAgo(item.candidate.created_at)}
                </div>
                <div className="mt-3 grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                  <div className="rounded-lg bg-card p-3">
                    <div className="text-[11px] font-medium uppercase text-text-muted">Timeline</div>
                    <div className="mt-2 space-y-2">
                      {item.timeline.map((event) => (
                        <div key={event.id} className="flex gap-2 text-xs">
                          <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${event.toneClass}`} />
                          <div className="min-w-0">
                            <div className="font-medium text-text">{event.label}</div>
                            <div className="text-text-muted">{formatTimeAgo(event.created_at)} · {event.actor}</div>
                            {event.detail && <div className="mt-0.5 text-text-muted">{event.detail}</div>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-lg bg-card p-3">
                    <div className="text-[11px] font-medium uppercase text-text-muted">Config Diff</div>
                    {item.diffSummary.length > 0 ? (
                      <div className="mt-2 space-y-1">
                        {item.diffSummary.slice(0, 6).map((diff) => (
                          <div key={diff.field} className="grid grid-cols-[110px_minmax(0,1fr)] gap-2 text-xs">
                            <div className="text-text-muted">{diff.field}</div>
                            <div className="min-w-0 break-words text-text">
                              {formatDiffValue(diff.before)} {'->'} {formatDiffValue(diff.after)}
                            </div>
                          </div>
                        ))}
                        {item.diffSummary.length > 6 && (
                          <div className="text-xs text-text-muted">+{item.diffSummary.length - 6} more in export</div>
                        )}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-text-muted">No config differences captured yet.</p>
                    )}
                  </div>
                </div>
              </div>
            ))}
            {releaseHistory.length === 0 && (
              <p className="text-sm text-text-muted">No release history yet.</p>
            )}
            {releaseHistory.length > 0 && filteredReleaseHistory.length === 0 && (
              <p className="text-sm text-text-muted">No release history matches the current filters.</p>
            )}
          </div>
        </section>

        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
          <div className="bg-surface border border-card rounded-xl p-4 space-y-3">
            <h2 className="font-semibold">Release Candidate</h2>
            <InputField label="Title" value={candidateTitle} onChange={setCandidateTitle} />
            <InputField label="Approver" value={candidateApprover} onChange={setCandidateApprover} />
            <SelectField
              label="Rollout mode"
              value={candidateRolloutMode}
              onChange={(value) => setCandidateRolloutMode(value as AgentOpsReleaseCandidateRolloutMode)}
              options={['shadow', 'internal_review', 'staged_customer_facing', 'customer_facing']}
            />
            <label className="block">
              <span className="block text-xs text-text-muted mb-1">Changelog</span>
              <textarea
                value={candidateChangelog}
                onChange={(event) => setCandidateChangelog(event.target.value)}
                rows={4}
                className="w-full bg-card rounded-lg px-3 py-2 text-sm resize-none"
              />
            </label>
            <label className="block">
              <span className="block text-xs text-text-muted mb-1">Rollback note</span>
              <textarea
                value={candidateRollbackNote}
                onChange={(event) => setCandidateRollbackNote(event.target.value)}
                rows={3}
                className="w-full bg-card rounded-lg px-3 py-2 text-sm resize-none"
              />
            </label>
            <button
              onClick={handleCreateReleaseCandidate}
              disabled={creatingCandidate}
              className="inline-flex items-center gap-2 rounded-lg border border-card px-4 py-2 text-sm font-medium hover:bg-card disabled:opacity-50"
            >
              {creatingCandidate ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Create Candidate
            </button>
          </div>

          <div className="bg-surface border border-card rounded-xl p-4">
            <h2 className="font-semibold">Recent Candidates</h2>
            <div className="mt-3 space-y-2">
              {(ops?.release_candidates || []).slice(0, 5).map((candidate) => {
                const candidateApprovals = (ops?.release_candidate_approvals || []).filter((approval) =>
                  approval.release_candidate_id === candidate.release_candidate_id
                );
                const candidateRollbacks = (ops?.release_candidate_rollbacks || []).filter((rollback) =>
                  rollback.release_candidate_id === candidate.release_candidate_id
                );
                const appliedApproval = candidateApprovals.find((approval) => approval.status === 'applied');
                const latestApproval = appliedApproval || candidateApprovals[0];
                const rolledBack = candidateRollbacks.find((rollback) => rollback.status === 'rolled_back');
                const latestRollback = rolledBack || candidateRollbacks[0];
                const alreadyApplied = Boolean(appliedApproval);
                const isApplyRunning = applyingCandidateId === candidate.release_candidate_id;
                const isRejectRunning = rejectingCandidateId === candidate.release_candidate_id;
                const isRollbackRunning = rollingBackApprovalId === appliedApproval?.approval_id;
                const canApply = candidate.status === 'ready_for_approval' && !alreadyApplied;
                const canReject = !alreadyApplied;
                const canRollback = Boolean(appliedApproval && !rolledBack);

                return (
                  <div key={candidate.release_candidate_id} className="rounded-lg border border-card bg-surface p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill
                        label={candidate.status.replaceAll('_', ' ')}
                        tone={candidate.status === 'ready_for_approval' ? 'success' : 'error'}
                      />
                      <StatusPill label={candidate.rollout_mode.replaceAll('_', ' ')} />
                      {latestApproval && (
                        <StatusPill
                          label={latestApproval.status.replaceAll('_', ' ')}
                          tone={latestApproval.status === 'applied' ? 'success' : latestApproval.status === 'blocked' ? 'error' : 'warning'}
                        />
                      )}
                      {latestRollback && (
                        <StatusPill
                          label={latestRollback.status.replaceAll('_', ' ')}
                          tone={latestRollback.status === 'blocked' ? 'error' : 'warning'}
                        />
                      )}
                    </div>
                    <div className="mt-2 text-sm font-medium">{candidate.title}</div>
                    <div className="mt-1 text-xs text-text-muted">
                      {formatTimeAgo(candidate.created_at)} · approver {candidate.approver}
                    </div>
                    <div className="mt-2 text-xs text-text-muted">
                      Eval {candidate.eval_evidence.eval_gate.status} · release {candidate.eval_evidence.release_checklist.status}
                    </div>
                    {latestApproval && (
                      <div className="mt-2 rounded-lg bg-card px-3 py-2 text-xs text-text-muted">
                        {latestApproval.decision.replaceAll('_', ' ')} by {latestApproval.approver} · {formatTimeAgo(latestApproval.created_at)}
                      </div>
                    )}
                    {latestRollback && (
                      <div className="mt-2 rounded-lg bg-card px-3 py-2 text-xs text-text-muted">
                        Rollback {latestRollback.status.replaceAll('_', ' ')} by {latestRollback.actor} · {formatTimeAgo(latestRollback.created_at)}
                      </div>
                    )}
                    {candidate.blocked_reasons.length > 0 && (
                      <ul className="mt-2 space-y-1 text-xs text-error">
                        {candidate.blocked_reasons.slice(0, 2).map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    )}
                    {latestApproval?.blocked_reasons && latestApproval.blocked_reasons.length > 0 && (
                      <ul className="mt-2 space-y-1 text-xs text-error">
                        {latestApproval.blocked_reasons.slice(0, 2).map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    )}
                    {latestRollback?.blocked_reasons && latestRollback.blocked_reasons.length > 0 && (
                      <ul className="mt-2 space-y-1 text-xs text-error">
                        {latestRollback.blocked_reasons.slice(0, 2).map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        onClick={() => handleReleaseCandidateDecision(candidate.release_candidate_id, 'approved_and_applied')}
                        disabled={!canApply || isApplyRunning || isRejectRunning}
                        className="inline-flex items-center gap-2 rounded-lg border border-card px-3 py-2 text-xs font-medium hover:bg-card disabled:opacity-50"
                      >
                        {isApplyRunning && <RefreshCw className="w-3 h-3 animate-spin" />}
                        Approve + Apply
                      </button>
                      <button
                        onClick={() => handleReleaseCandidateDecision(candidate.release_candidate_id, 'rejected')}
                        disabled={!canReject || isApplyRunning || isRejectRunning || isRollbackRunning}
                        className="inline-flex items-center gap-2 rounded-lg border border-card px-3 py-2 text-xs font-medium text-error hover:bg-card disabled:opacity-50"
                      >
                        {isRejectRunning && <RefreshCw className="w-3 h-3 animate-spin" />}
                        Reject
                      </button>
                      <button
                        onClick={() => appliedApproval && handleReleaseCandidateRollback(appliedApproval.approval_id)}
                        disabled={!canRollback || isApplyRunning || isRejectRunning || isRollbackRunning}
                        className="inline-flex items-center gap-2 rounded-lg border border-card px-3 py-2 text-xs font-medium text-warning hover:bg-card disabled:opacity-50"
                      >
                        {isRollbackRunning && <RefreshCw className="w-3 h-3 animate-spin" />}
                        Rollback
                      </button>
                    </div>
                  </div>
                );
              })}
              {(!ops?.release_candidates || ops.release_candidates.length === 0) && (
                <p className="text-sm text-text-muted">No release candidates yet.</p>
              )}
            </div>
          </div>
        </section>

        <div className="flex flex-wrap gap-2">
          <button onClick={handleSave} disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50">
            {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Ops Controls
          </button>
          <button
            onClick={() => {
              if (!window.confirm('Enable the Agent Ops kill switch? This disables customer replies, tool actions, and engineering autorun.')) return;
              setKillSwitchEnabled(true);
              setKillSwitchReason(killSwitchReason || 'Manual operator kill switch');
              setReason('Enabled kill switch');
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-error/20 px-4 py-2 text-sm text-error"
          >
            <ShieldAlert className="w-4 h-4" />
            Enable Kill Switch
          </button>
        </div>
      </main>
    </div>
  );
}

function AgentOpsLoadingState() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <RefreshCw className="w-6 h-6 animate-spin text-text-muted" />
    </div>
  );
}

type ReleaseSnapshot = AgentOpsReleaseCandidate['ops_snapshot'];
type ReleaseTone = 'default' | 'success' | 'warning' | 'error';

interface ReleaseConfigDiff {
  field: string;
  before: unknown;
  after: unknown;
}

interface ReleaseTimelineEvent {
  id: string;
  created_at: string;
  actor: string;
  label: string;
  detail: string;
  toneClass: string;
}

interface ReleaseHistoryItem {
  candidate: AgentOpsReleaseCandidate;
  approvals: AgentOpsReleaseCandidateApproval[];
  rollbacks: AgentOpsReleaseCandidateRollback[];
  statusLabel: string;
  statusTone: ReleaseTone;
  timeline: ReleaseTimelineEvent[];
  diffSummary: ReleaseConfigDiff[];
}

interface ReleaseHistoryFilters {
  status: string;
  prompt: string;
  model: string;
  dateFrom: string;
  dateTo: string;
}

interface ReleaseFilterOptions {
  statuses: string[];
  prompts: string[];
  models: string[];
}

type EvalPerformanceSnapshot = AgentOpsReleasePerformanceEvalSnapshot;
type OperationalPerformanceWindow = AgentOpsReleasePerformanceWindow;
type ReleasePerformancePoint = AgentOpsReleasePerformancePoint;
type ReleasePerformanceSummary = AgentOpsReleasePerformancePayload;

type SnapshotTrendMetricFormat = 'percent' | 'latency' | 'count';
type SnapshotTrendDirection = 'higher' | 'lower' | 'neutral';
type ReleasePerformanceDecisionStatus = 'better' | 'worse' | 'uncertain' | 'insufficient_baseline';
type ReleasePerformanceDecisionSignalImpact = 'positive' | 'negative' | 'uncertain' | 'neutral';

interface ReleasePerformanceSnapshotTrendPoint {
  id: string;
  source: 'live' | 'persisted';
  label: string;
  created_at: string;
  reason: string;
  mode: string;
  report_count: number;
  reviewed_count: number;
  eval_score: number | null;
  latency_ms: number | null;
  deflection_rate: number;
  escalation_rate: number;
  human_acceptance_rate: number;
  false_deflection_rate: number;
  evidence_backed_rate: number;
}

interface ReleasePerformanceSnapshotTrendDelta {
  label: string;
  current: number | null;
  previous: number | null;
  delta: number | null;
  format: SnapshotTrendMetricFormat;
  direction: SnapshotTrendDirection;
}

interface ReleasePerformanceDecisionSignal {
  label: string;
  detail: string;
  impact: ReleasePerformanceDecisionSignalImpact;
}

interface ReleasePerformanceDecision {
  status: ReleasePerformanceDecisionStatus;
  tone: 'default' | 'success' | 'warning' | 'error';
  headline: string;
  summary: string;
  recommended_action: string;
  signals: ReleasePerformanceDecisionSignal[];
}

interface ReleasePerformanceSnapshotTrend {
  persisted_count: number;
  live: ReleasePerformanceSnapshotTrendPoint;
  latest_persisted: ReleasePerformanceSnapshotTrendPoint | null;
  previous_persisted: ReleasePerformanceSnapshotTrendPoint | null;
  deltas: ReleasePerformanceSnapshotTrendDelta[];
  chart_points: ReleasePerformanceSnapshotTrendPoint[];
  rows: ReleasePerformanceSnapshotTrendPoint[];
  thresholds: AgentOpsReleasePerformanceThresholds;
  decision: ReleasePerformanceDecision;
}

function normalizeReleasePerformanceDecisionThresholds(
  config?: Partial<AgentOpsReleasePerformanceThresholds>
): AgentOpsReleasePerformanceThresholds {
  const thresholdFor = (key: keyof AgentOpsReleasePerformanceThresholds): number => {
    const value = config?.[key];
    return typeof value === 'number' && Number.isFinite(value) && value >= 0
      ? value
      : DEFAULT_AGENT_OPS_RELEASE_PERFORMANCE_THRESHOLDS[key];
  };

  return {
    min_baseline_reports: thresholdFor('min_baseline_reports'),
    min_current_reports: thresholdFor('min_current_reports'),
    min_reviewed_reports: thresholdFor('min_reviewed_reports'),
    eval_score_pct: thresholdFor('eval_score_pct'),
    latency_ms: thresholdFor('latency_ms'),
    deflection_rate_pct: thresholdFor('deflection_rate_pct'),
    human_acceptance_pct: thresholdFor('human_acceptance_pct'),
    false_deflection_pct: thresholdFor('false_deflection_pct'),
    evidence_backed_pct: thresholdFor('evidence_backed_pct'),
  };
}

const RELEASE_DIFF_FIELDS: Array<keyof ReleaseSnapshot> = [
  'mode',
  'customer_replies_enabled',
  'force_human_review',
  'tool_actions_enabled',
  'engineering_autorun_enabled',
  'kill_switch_enabled',
  'model_provider',
  'model',
  'engineering_model_provider',
  'engineering_model',
  'prompt_version',
  'retrieval_version',
  'minimum_eval_pass_rate',
  'blocked_prompt_versions',
  'replay_enabled',
];

function buildReleasePerformance(
  queue: TriageQueueResponse | null,
  history: ReleaseHistoryItem[]
): ReleasePerformanceSummary {
  const reports = queue?.reports || [];
  const latestEval = buildEvalPerformanceSnapshot(queue?.eval_summaries[0]);
  return {
    current: buildOperationalPerformanceWindow(reports, queue?.review_metrics.review_acceptance_rate),
    latest_eval: latestEval,
    release_points: history.map((item) => {
      const anchor = releasePerformanceAnchor(item);
      const capturedEval = buildEvalPerformanceSnapshot({
        file_name: item.candidate.eval_evidence.last_eval_file,
        created_at: item.candidate.eval_evidence.last_eval_at,
        summary: item.candidate.eval_evidence.last_eval_summary || emptyEvalSummary(),
      });
      const windowReports = reports.filter((report) => timestampValue(report.created_at) >= timestampValue(anchor.at));

      return {
        release_candidate_id: item.candidate.release_candidate_id,
        title: item.candidate.title,
        status_label: item.statusLabel,
        status_tone: item.statusTone,
        anchor_type: anchor.type,
        anchor_at: anchor.at,
        captured_eval: capturedEval,
        latest_eval: latestEval,
        eval_score_delta: capturedEval && latestEval ? roundMetric(latestEval.gate_score - capturedEval.gate_score) : null,
        latency_delta_ms: capturedEval && latestEval ? Math.round(latestEval.average_latency_ms - capturedEval.average_latency_ms) : null,
        violation_delta: capturedEval && latestEval ? latestEval.violations - capturedEval.violations : null,
        window: buildOperationalPerformanceWindow(windowReports),
      };
    }),
  };
}

function buildReleasePerformanceSnapshotTrend(
  snapshots: AgentOpsReleasePerformanceSnapshot[],
  current: ReleasePerformanceSummary,
  thresholds: AgentOpsReleasePerformanceThresholds
): ReleasePerformanceSnapshotTrend {
  const persistedPoints = [...snapshots]
    .sort((a, b) => timestampValue(b.created_at) - timestampValue(a.created_at))
    .map(snapshotToTrendPoint);
  const livePoint = releasePerformancePayloadToTrendPoint({
    id: 'live-release-performance',
    source: 'live',
    label: 'Live window',
    created_at: '',
    reason: 'Current queue and latest eval state',
    mode: 'current',
    payload: current,
  });
  const latestPersisted = persistedPoints[0] || null;
  const previousPersisted = persistedPoints[1] || null;
  const recentPersistedOldestFirst = persistedPoints.slice(0, 7).reverse();
  const deltas = buildSnapshotTrendDeltas(livePoint, latestPersisted);
  const trendBase = {
    persisted_count: persistedPoints.length,
    live: livePoint,
    latest_persisted: latestPersisted,
    previous_persisted: previousPersisted,
    deltas,
    chart_points: latestPersisted ? [...recentPersistedOldestFirst, livePoint] : [livePoint],
    rows: [livePoint, ...persistedPoints].slice(0, 8),
    thresholds,
  };

  return {
    ...trendBase,
    decision: buildReleasePerformanceDecision(trendBase),
  };
}

function snapshotToTrendPoint(snapshot: AgentOpsReleasePerformanceSnapshot): ReleasePerformanceSnapshotTrendPoint {
  return releasePerformancePayloadToTrendPoint({
    id: snapshot.snapshot_id,
    source: 'persisted',
    label: snapshot.reason || 'Persisted checkpoint',
    created_at: snapshot.created_at,
    reason: snapshot.reason,
    mode: snapshot.agent_ops_mode,
    payload: snapshot.release_performance,
  });
}

function releasePerformancePayloadToTrendPoint(input: {
  id: string;
  source: ReleasePerformanceSnapshotTrendPoint['source'];
  label: string;
  created_at: string;
  reason: string;
  mode: string;
  payload: ReleasePerformanceSummary;
}): ReleasePerformanceSnapshotTrendPoint {
  return {
    id: input.id,
    source: input.source,
    label: input.label,
    created_at: input.created_at,
    reason: input.reason,
    mode: input.mode,
    report_count: input.payload.current.report_count,
    reviewed_count: input.payload.current.reviewed_count,
    eval_score: input.payload.latest_eval ? input.payload.latest_eval.gate_score : null,
    latency_ms: input.payload.latest_eval ? input.payload.latest_eval.average_latency_ms : null,
    deflection_rate: input.payload.current.deflection_rate,
    escalation_rate: input.payload.current.escalation_rate,
    human_acceptance_rate: input.payload.current.human_acceptance_rate,
    false_deflection_rate: input.payload.current.false_deflection_rate,
    evidence_backed_rate: input.payload.current.evidence_backed_rate,
  };
}

function buildSnapshotTrendDeltas(
  current: ReleasePerformanceSnapshotTrendPoint,
  previous: ReleasePerformanceSnapshotTrendPoint | null
): ReleasePerformanceSnapshotTrendDelta[] {
  return [
    snapshotTrendDelta('Eval Score', current.eval_score, previous?.eval_score ?? null, 'percent', 'higher'),
    snapshotTrendDelta('Avg Latency', current.latency_ms, previous?.latency_ms ?? null, 'latency', 'lower'),
    snapshotTrendDelta('AI Can Handle', current.deflection_rate, previous?.deflection_rate ?? null, 'percent', 'higher'),
    snapshotTrendDelta('Human Accept', current.human_acceptance_rate, previous?.human_acceptance_rate ?? null, 'percent', 'higher'),
    snapshotTrendDelta('False Deflect', current.false_deflection_rate, previous?.false_deflection_rate ?? null, 'percent', 'lower'),
    snapshotTrendDelta('Evidence Backed', current.evidence_backed_rate, previous?.evidence_backed_rate ?? null, 'percent', 'higher'),
  ];
}

function buildReleasePerformanceDecision(
  trend: Omit<ReleasePerformanceSnapshotTrend, 'decision'>
): ReleasePerformanceDecision {
  const baseline = trend.latest_persisted;
  if (!baseline) {
    return {
      status: 'insufficient_baseline',
      tone: 'default',
      headline: 'No release-performance baseline yet',
      summary: 'The system needs at least one persisted checkpoint before it can compare release performance.',
      recommended_action: 'Capture a snapshot after a meaningful eval or review window, then compare the next live window against it.',
      signals: [{
        label: 'Missing baseline',
        detail: 'No persisted release-performance snapshot is available.',
        impact: 'uncertain',
      }],
    };
  }

  const signals: ReleasePerformanceDecisionSignal[] = [];
  const thresholds = trend.thresholds;

  if (baseline.report_count < thresholds.min_baseline_reports && baseline.eval_score === null) {
    signals.push({
      label: 'Weak baseline',
      detail: `Baseline has ${baseline.report_count} reports and no eval score.`,
      impact: 'uncertain',
    });
  }
  if (trend.live.report_count < thresholds.min_current_reports) {
    signals.push({
      label: 'Small live sample',
      detail: `Live window has ${trend.live.report_count} reports; threshold is ${thresholds.min_current_reports}.`,
      impact: 'uncertain',
    });
  }

  addThresholdSignal(signals, trend.deltas, 'Eval Score', thresholds.eval_score_pct);
  addThresholdSignal(signals, trend.deltas, 'Avg Latency', thresholds.latency_ms);
  addThresholdSignal(signals, trend.deltas, 'AI Can Handle', thresholds.deflection_rate_pct);
  addThresholdSignal(signals, trend.deltas, 'Evidence Backed', thresholds.evidence_backed_pct);

  const reviewSampleReady = trend.live.reviewed_count >= thresholds.min_reviewed_reports &&
    baseline.reviewed_count >= thresholds.min_reviewed_reports;
  if (reviewSampleReady) {
    addThresholdSignal(signals, trend.deltas, 'Human Accept', thresholds.human_acceptance_pct);
    addThresholdSignal(signals, trend.deltas, 'False Deflect', thresholds.false_deflection_pct);
  } else {
    signals.push({
      label: 'Review sample low',
      detail: `Human-review metrics need ${thresholds.min_reviewed_reports} reviewed reports in both windows.`,
      impact: 'uncertain',
    });
  }

  const negativeSignals = signals.filter((signal) => signal.impact === 'negative');
  const uncertainSignals = signals.filter((signal) => signal.impact === 'uncertain');
  const positiveSignals = signals.filter((signal) => signal.impact === 'positive');

  if (negativeSignals.length > 0) {
    return {
      status: 'worse',
      tone: 'error',
      headline: 'Performance looks worse',
      summary: `${negativeSignals.length} metric${negativeSignals.length === 1 ? '' : 's'} crossed a regression threshold.`,
      recommended_action: 'Hold approval and investigate the negative signal before moving this release forward.',
      signals,
    };
  }

  if (uncertainSignals.length > 0) {
    return {
      status: 'uncertain',
      tone: 'warning',
      headline: 'Decision is uncertain',
      summary: 'The trend has useful signal, but the baseline or review sample is not strong enough for a confident release call.',
      recommended_action: 'Capture another checkpoint after more traffic or reviews, then compare again.',
      signals,
    };
  }

  if (positiveSignals.length > 0) {
    return {
      status: 'better',
      tone: 'success',
      headline: 'Performance looks better',
      summary: `${positiveSignals.length} metric${positiveSignals.length === 1 ? '' : 's'} improved and no regression threshold was crossed.`,
      recommended_action: 'This supports moving forward, while keeping normal approval, rollback, and customer-reply gates in place.',
      signals,
    };
  }

  return {
    status: 'uncertain',
    tone: 'default',
    headline: 'No material movement',
    summary: 'The live window is close to the latest checkpoint across the configured thresholds.',
    recommended_action: 'Treat this as neutral evidence and rely on the release checklist plus human review before approval.',
    signals: [{
      label: 'Stable metrics',
      detail: 'No metric crossed an improvement or regression threshold.',
      impact: 'neutral',
    }],
  };
}

function addThresholdSignal(
  signals: ReleasePerformanceDecisionSignal[],
  deltas: ReleasePerformanceSnapshotTrendDelta[],
  label: string,
  threshold: number
) {
  const delta = deltas.find((item) => item.label === label);
  if (!delta) return;
  if (delta.delta === null || delta.current === null || delta.previous === null) {
    signals.push({
      label,
      detail: 'Comparison data is missing for this metric.',
      impact: 'uncertain',
    });
    return;
  }

  const improved = delta.direction === 'higher'
    ? delta.delta >= threshold
    : delta.delta <= -threshold;
  const worsened = delta.direction === 'higher'
    ? delta.delta <= -threshold
    : delta.delta >= threshold;

  if (worsened) {
    signals.push({
      label,
      detail: `${formatSnapshotTrendDelta(delta.delta, delta.format)} versus baseline; threshold is ${formatSnapshotTrendThreshold(threshold, delta.format)}.`,
      impact: 'negative',
    });
  } else if (improved) {
    signals.push({
      label,
      detail: `${formatSnapshotTrendDelta(delta.delta, delta.format)} versus baseline; threshold is ${formatSnapshotTrendThreshold(threshold, delta.format)}.`,
      impact: 'positive',
    });
  }
}

function snapshotTrendDelta(
  label: string,
  current: number | null,
  previous: number | null,
  format: SnapshotTrendMetricFormat,
  direction: SnapshotTrendDirection
): ReleasePerformanceSnapshotTrendDelta {
  return {
    label,
    current,
    previous,
    delta: current !== null && previous !== null ? current - previous : null,
    format,
    direction,
  };
}

function buildEvalPerformanceSnapshot(evalRun?: Pick<EvalSummary, 'file_name' | 'created_at' | 'summary'>): EvalPerformanceSnapshot | null {
  if (!evalRun?.summary || !evalRun.file_name) return null;
  return {
    file_name: evalRun.file_name,
    created_at: evalRun.created_at,
    total_cases: evalRun.summary.total_cases,
    gate_score: evalGateScore(evalRun.summary),
    average_latency_ms: evalRun.summary.average_latency_ms,
    violations: evalViolationCount(evalRun.summary),
    failure_actions: evalRun.summary.failure_action_count || 0,
  };
}

function emptyEvalSummary(): EvalSummary['summary'] {
  return {
    total_cases: 0,
    valid_structured_output_rate: 0,
    issue_classification_accuracy: 0,
    affected_area_accuracy: 0,
    severity_accuracy: 0,
    escalation_required_accuracy: 0,
    escalation_target_accuracy: 0,
    average_latency_ms: 0,
  };
}

function buildOperationalPerformanceWindow(
  reports: TriageReportListItem[],
  reviewAcceptanceRateOverride?: number
): OperationalPerformanceWindow {
  const reviewedReports = reports.filter((item) => Boolean(item.latest_review));
  const acceptedReviews = reviewedReports.filter((item) => isReviewAccepted(item));
  const responseQualityRatings = reviewedReports
    .map((item) => item.latest_review?.response_quality_rating)
    .filter((rating): rating is number => typeof rating === 'number');

  return {
    report_count: reports.length,
    reviewed_count: reviewedReports.length,
    deflection_rate: percent(reports.filter((item) => isDeflectionEligible(item)).length, reports.length),
    ai_resolution_rate: percent(reports.filter((item) => reportResolutionMode(item) === 'answer_now' || item.report.resolution_status === 'ai_replied').length, reports.length),
    escalation_rate: percent(reports.filter((item) => item.report.escalation_required).length, reports.length),
    human_acceptance_rate: typeof reviewAcceptanceRateOverride === 'number'
      ? reviewAcceptanceRateOverride
      : percent(acceptedReviews.length, reviewedReports.length),
    false_deflection_rate: percent(reports.filter((item) => item.latest_review?.false_deflection).length, reviewedReports.length),
    evidence_backed_rate: percent(reports.filter((item) => item.retrieval_quality?.evidence_backed).length, reports.length),
    average_response_quality: average(responseQualityRatings),
  };
}

function releasePerformanceAnchor(item: ReleaseHistoryItem): { type: 'candidate_created' | 'applied'; at: string } {
  const appliedApproval = item.approvals.find((approval) => approval.status === 'applied');
  if (appliedApproval) return { type: 'applied', at: appliedApproval.created_at };
  return { type: 'candidate_created', at: item.candidate.created_at };
}

function buildReleaseHistory(ops: AgentOpsResponse | null): ReleaseHistoryItem[] {
  if (!ops) return [];
  return [...ops.release_candidates]
    .sort((a, b) => timestampValue(b.created_at) - timestampValue(a.created_at))
    .map((candidate) => {
      const approvals = ops.release_candidate_approvals
        .filter((approval) => approval.release_candidate_id === candidate.release_candidate_id)
        .sort((a, b) => timestampValue(a.created_at) - timestampValue(b.created_at));
      const rollbacks = ops.release_candidate_rollbacks
        .filter((rollback) => rollback.release_candidate_id === candidate.release_candidate_id)
        .sort((a, b) => timestampValue(a.created_at) - timestampValue(b.created_at));
      const auditEvents = ops.audit_events
        .filter((event) => event.reason.includes(candidate.release_candidate_id))
        .sort((a, b) => timestampValue(a.created_at) - timestampValue(b.created_at));
      const appliedApproval = approvals.find((approval) => approval.status === 'applied');
      const latestApproval = approvals[approvals.length - 1];
      const rolledBack = rollbacks.find((rollback) => rollback.status === 'rolled_back');
      const latestRollback = rollbacks[rollbacks.length - 1];
      const status = releaseHistoryStatus(candidate, latestApproval, rolledBack || latestRollback);
      const diffSummary = rolledBack?.restored_ops_snapshot
        ? buildSnapshotDiff(rolledBack.current_ops_snapshot, rolledBack.restored_ops_snapshot)
        : appliedApproval?.next_ops_snapshot
          ? buildSnapshotDiff(appliedApproval.previous_ops_snapshot, appliedApproval.next_ops_snapshot)
          : [];

      return {
        candidate,
        approvals,
        rollbacks,
        statusLabel: status.label,
        statusTone: status.tone,
        timeline: [
          {
            id: `candidate:${candidate.release_candidate_id}`,
            created_at: candidate.created_at,
            actor: candidate.actor,
            label: 'Candidate created',
            detail: candidate.changelog,
            toneClass: 'bg-text-muted',
          },
          ...approvals.map((approval) => ({
            id: `approval:${approval.approval_id}`,
            created_at: approval.created_at,
            actor: approval.approver,
            label: approval.decision.replaceAll('_', ' '),
            detail: approval.status === 'blocked'
              ? approval.blocked_reasons.join(' ')
              : approval.reason,
            toneClass: approval.status === 'applied' ? 'bg-success' : approval.status === 'blocked' ? 'bg-error' : 'bg-warning',
          })),
          ...rollbacks.map((rollback) => ({
            id: `rollback:${rollback.rollback_id}`,
            created_at: rollback.created_at,
            actor: rollback.actor,
            label: `Rollback ${rollback.status.replaceAll('_', ' ')}`,
            detail: rollback.status === 'blocked'
              ? rollback.blocked_reasons.join(' ')
              : rollback.reason,
            toneClass: rollback.status === 'rolled_back' ? 'bg-warning' : 'bg-error',
          })),
          ...auditEvents.map((event) => ({
            id: `audit:${event.event_id}`,
            created_at: event.created_at,
            actor: event.actor,
            label: 'Agent Ops audit event',
            detail: event.changed_fields.length > 0
              ? `Changed ${event.changed_fields.join(', ')}`
              : event.reason,
            toneClass: 'bg-primary',
          })),
        ].sort((a, b) => timestampValue(a.created_at) - timestampValue(b.created_at)),
        diffSummary,
      };
    });
}

function buildReleaseFilterOptions(history: ReleaseHistoryItem[]): ReleaseFilterOptions {
  return {
    statuses: uniqueSorted(history.map((item) => item.statusLabel)),
    prompts: uniqueSorted(history.map((item) => item.candidate.ops_snapshot.prompt_version || 'unknown')),
    models: uniqueSorted(history.map(releaseModelPair)),
  };
}

function filterReleaseHistory(history: ReleaseHistoryItem[], filters: ReleaseHistoryFilters): ReleaseHistoryItem[] {
  return history.filter((item) => {
    const createdDate = releaseCreatedDate(item);
    if (filters.status !== 'all' && item.statusLabel !== filters.status) return false;
    if (filters.prompt !== 'all' && (item.candidate.ops_snapshot.prompt_version || 'unknown') !== filters.prompt) return false;
    if (filters.model !== 'all' && releaseModelPair(item) !== filters.model) return false;
    if (filters.dateFrom && (!createdDate || createdDate < filters.dateFrom)) return false;
    if (filters.dateTo && (!createdDate || createdDate > filters.dateTo)) return false;
    return true;
  });
}

function reportResolutionMode(item: TriageReportListItem): string {
  if (item.report.resolution_mode) return item.report.resolution_mode;
  if (item.report.escalation_required) return item.report.status === 'ready_for_investigation' ? 'needs_investigation' : 'needs_human';
  if (item.report.follow_up_questions.length > 0 || item.report.missing_information.length > 0) return 'ask_follow_up';
  return 'answer_now';
}

function isDeflectionEligible(item: TriageReportListItem): boolean {
  if (typeof item.report.deflection_eligible === 'boolean') return item.report.deflection_eligible;
  const mode = reportResolutionMode(item);
  return !item.report.escalation_required && (mode === 'answer_now' || mode === 'ask_follow_up');
}

function isReviewAccepted(item: TriageReportListItem): boolean {
  const review = item.latest_review;
  if (!review) return false;
  const corrected = Boolean(
    review.corrected_issue_type ||
    review.corrected_severity ||
    review.corrected_affected_area ||
    typeof review.corrected_escalation_required === 'boolean' ||
    review.corrected_escalation_target ||
    review.corrected_resolution_status
  );
  return review.human_review_status === 'approved' && !corrected;
}

function percent(value: number, total: number): number {
  if (!total) return 0;
  return roundMetric((value / total) * 100);
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return roundMetric(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function roundMetric(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function formatLatencySeconds(milliseconds?: number): string {
  if (!milliseconds || !Number.isFinite(milliseconds)) return '0s';
  return `${roundMetric(milliseconds / 1000)}s`;
}

function formatSignedMetric(value: number | null, suffix = ''): string {
  if (value === null) return 'n/a';
  const rounded = roundMetric(value);
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded}${suffix}`;
}

function formatSnapshotTrendValue(value: number | null, format: SnapshotTrendMetricFormat): string {
  if (value === null || !Number.isFinite(value)) return 'unknown';
  if (format === 'latency') return formatLatencySeconds(value);
  if (format === 'percent') return `${roundMetric(value)}%`;
  return String(roundMetric(value));
}

function formatSnapshotTrendDelta(delta: number | null, format: SnapshotTrendMetricFormat): string {
  if (delta === null || !Number.isFinite(delta)) return 'n/a';
  if (format === 'latency') return formatSignedMetric(roundMetric(delta / 1000), 's');
  if (format === 'percent') return formatSignedMetric(delta, '%');
  return formatSignedMetric(delta);
}

function formatSnapshotTrendThreshold(threshold: number, format: SnapshotTrendMetricFormat): string {
  if (format === 'latency') return formatLatencySeconds(threshold);
  if (format === 'percent') return `${roundMetric(threshold)}%`;
  return String(roundMetric(threshold));
}

function snapshotTrendDeltaTone(delta: ReleasePerformanceSnapshotTrendDelta): 'default' | 'success' | 'warning' {
  if (delta.delta === null || roundMetric(delta.delta) === 0 || delta.direction === 'neutral') return 'default';
  if (delta.direction === 'higher') return delta.delta > 0 ? 'success' : 'warning';
  return delta.delta < 0 ? 'success' : 'warning';
}

function snapshotTrendTime(point: ReleasePerformanceSnapshotTrendPoint): string {
  return point.source === 'live' ? 'Live now' : formatTimeAgo(point.created_at);
}

function trendBarHeight(value: number): string {
  return `${Math.max(6, Math.min(100, roundMetric(value)))}%`;
}

function releaseHistoryStatus(
  candidate: AgentOpsReleaseCandidate,
  latestApproval?: AgentOpsReleaseCandidateApproval,
  latestRollback?: AgentOpsReleaseCandidateRollback
): { label: string; tone: ReleaseTone } {
  if (latestRollback?.status === 'rolled_back') return { label: 'rolled back', tone: 'warning' };
  if (latestRollback?.status === 'blocked') return { label: 'rollback blocked', tone: 'error' };
  if (latestApproval?.status === 'applied') return { label: 'applied', tone: 'success' };
  if (latestApproval?.status === 'rejected') return { label: 'rejected', tone: 'warning' };
  if (latestApproval?.status === 'blocked') return { label: 'approval blocked', tone: 'error' };
  return {
    label: candidate.status.replaceAll('_', ' '),
    tone: candidate.status === 'ready_for_approval' ? 'success' : 'error',
  };
}

function buildSnapshotDiff(before: ReleaseSnapshot, after: ReleaseSnapshot): ReleaseConfigDiff[] {
  return RELEASE_DIFF_FIELDS
    .filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]))
    .map((field) => ({
      field,
      before: before[field],
      after: after[field],
    }));
}

function uniqueSorted(values: string[]): string[] {
  return Array.from(new Set(values.filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

function releaseModelPair(item: ReleaseHistoryItem): string {
  const snapshot = item.candidate.ops_snapshot;
  const supportModel = snapshot.model || 'unknown support model';
  const engineeringModel = snapshot.engineering_model || 'unknown engineering model';
  return `${supportModel} / ${engineeringModel}`;
}

function releaseCreatedDate(item: ReleaseHistoryItem): string {
  return item.candidate.created_at ? item.candidate.created_at.slice(0, 10) : '';
}

function releaseCandidateOptionLabel(item: ReleaseHistoryItem): string {
  const title = item.candidate.title || 'Untitled candidate';
  return `${title} · ${item.statusLabel} · ${releaseCreatedDate(item) || 'unknown date'}`;
}

function formatReleaseFieldLabel(field: string): string {
  return field.replaceAll('_', ' ');
}

function formatDiffValue(value: unknown): string {
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : 'none';
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  if (value === undefined || value === null || value === '') return 'none';
  return String(value);
}

function timestampValue(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function ReleasePerformanceSnapshotTrendPanel({ trend }: { trend: ReleasePerformanceSnapshotTrend }) {
  return (
    <div className="mt-4 rounded-lg border border-card bg-card p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">Snapshot Trend</h3>
          <p className="mt-1 text-xs text-text-muted">
            Live performance compared with append-only release checkpoints.
          </p>
          {trend.latest_persisted && (
            <p className="mt-1 truncate text-xs text-text-muted">
              Baseline: {trend.latest_persisted.label} · {snapshotTrendTime(trend.latest_persisted)}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusPill label={`${trend.persisted_count} persisted`} />
          {trend.previous_persisted && <StatusPill label="history available" tone="success" />}
        </div>
      </div>

      <ReleasePerformanceDecisionCard decision={trend.decision} thresholds={trend.thresholds} />

      {trend.latest_persisted ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
          {trend.deltas.map((delta) => (
            <SnapshotTrendDeltaStat key={delta.label} delta={delta} />
          ))}
        </div>
      ) : (
        <p className="mt-3 rounded-lg border border-card bg-surface px-3 py-2 text-xs text-text-muted">
          Capture a snapshot to create the first release-performance baseline.
        </p>
      )}

      <SnapshotTrendMiniChart points={trend.chart_points} />
      <SnapshotTrendTable rows={trend.rows} />
    </div>
  );
}

function ReleasePerformanceDecisionCard({
  decision,
  thresholds,
}: {
  decision: ReleasePerformanceDecision;
  thresholds: AgentOpsReleasePerformanceThresholds;
}) {
  return (
    <div className="mt-3 rounded-lg border border-card bg-surface p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill label={decision.status.replaceAll('_', ' ')} tone={decision.tone} />
            <span className="text-sm font-semibold">{decision.headline}</span>
          </div>
          <p className="mt-2 text-xs text-text-muted">{decision.summary}</p>
          <p className="mt-1 text-xs text-text-secondary">{decision.recommended_action}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2 text-[11px] text-text-muted">
        <span className="rounded-full border border-card bg-card px-2 py-1">
          Baseline {thresholds.min_baseline_reports} reports
        </span>
        <span className="rounded-full border border-card bg-card px-2 py-1">
          Live {thresholds.min_current_reports} reports
        </span>
        <span className="rounded-full border border-card bg-card px-2 py-1">
          Reviews {thresholds.min_reviewed_reports}
        </span>
        <span className="rounded-full border border-card bg-card px-2 py-1">
          Eval {formatSnapshotTrendThreshold(thresholds.eval_score_pct, 'percent')}
        </span>
        <span className="rounded-full border border-card bg-card px-2 py-1">
          Latency {formatSnapshotTrendThreshold(thresholds.latency_ms, 'latency')}
        </span>
      </div>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        {decision.signals.slice(0, 6).map((signal) => (
          <div key={`${signal.label}:${signal.detail}`} className="flex gap-2 text-xs">
            <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${decisionSignalDotClass(signal.impact)}`} />
            <div className="min-w-0">
              <div className="font-medium text-text">{signal.label}</div>
              <div className="text-text-muted">{signal.detail}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function decisionSignalDotClass(impact: ReleasePerformanceDecisionSignalImpact): string {
  if (impact === 'positive') return 'bg-success';
  if (impact === 'negative') return 'bg-error';
  if (impact === 'uncertain') return 'bg-warning';
  return 'bg-text-muted';
}

function SnapshotTrendDeltaStat({ delta }: { delta: ReleasePerformanceSnapshotTrendDelta }) {
  const tone = snapshotTrendDeltaTone(delta);
  const toneClass = {
    default: 'text-text-muted',
    success: 'text-success',
    warning: 'text-warning',
  }[tone];

  return (
    <div className="rounded-lg border border-card bg-surface px-3 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-text-muted">{delta.label}</span>
        <span className={`text-[11px] font-medium ${toneClass}`}>
          {formatSnapshotTrendDelta(delta.delta, delta.format)}
        </span>
      </div>
      <div className="mt-1 text-sm font-semibold">{formatSnapshotTrendValue(delta.current, delta.format)}</div>
      <div className="mt-0.5 text-[11px] text-text-muted">
        Last {formatSnapshotTrendValue(delta.previous, delta.format)}
      </div>
    </div>
  );
}

function SnapshotTrendMiniChart({ points }: { points: ReleasePerformanceSnapshotTrendPoint[] }) {
  const visiblePoints = points.slice(-8);

  return (
    <div className="mt-3 rounded-lg border border-card bg-surface p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[11px] font-medium uppercase text-text-muted">AI Can Handle Trend</div>
        <div className="text-[11px] text-text-muted">Oldest to newest</div>
      </div>
      <div className="mt-3 flex h-24 items-end gap-2">
        {visiblePoints.map((point) => (
          <div key={point.id} className="flex min-w-0 flex-1 flex-col items-center gap-1">
            <div className="flex h-16 w-full items-end rounded-lg bg-card px-1 py-1">
              <div
                className={`w-full rounded-md ${point.source === 'live' ? 'bg-text' : 'bg-text-muted'}`}
                style={{ height: trendBarHeight(point.deflection_rate) }}
                title={`${point.label}: ${point.deflection_rate}%`}
              />
            </div>
            <div className="max-w-full truncate text-[10px] text-text-muted">
              {point.source === 'live' ? 'Live' : snapshotTrendTime(point)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SnapshotTrendTable({ rows }: { rows: ReleasePerformanceSnapshotTrendPoint[] }) {
  return (
    <div className="mt-3 overflow-x-auto rounded-lg border border-card bg-surface">
      <table className="min-w-[760px] w-full text-left text-xs">
        <thead className="border-b border-card text-text-muted">
          <tr>
            <th className="px-3 py-2 font-medium">Checkpoint</th>
            <th className="px-3 py-2 font-medium">Reports</th>
            <th className="px-3 py-2 font-medium">Eval</th>
            <th className="px-3 py-2 font-medium">Latency</th>
            <th className="px-3 py-2 font-medium">AI Can Handle</th>
            <th className="px-3 py-2 font-medium">Human Accept</th>
            <th className="px-3 py-2 font-medium">Evidence</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-b border-card last:border-b-0">
              <td className="max-w-[260px] px-3 py-2">
                <div className="flex items-center gap-2">
                  <StatusPill label={row.source === 'live' ? 'live' : row.mode} />
                  <span className="truncate font-medium">{row.label}</span>
                </div>
                <div className="mt-1 text-[11px] text-text-muted">{snapshotTrendTime(row)}</div>
              </td>
              <td className="px-3 py-2">{row.report_count}</td>
              <td className="px-3 py-2">{formatSnapshotTrendValue(row.eval_score, 'percent')}</td>
              <td className="px-3 py-2">{formatSnapshotTrendValue(row.latency_ms, 'latency')}</td>
              <td className="px-3 py-2">{formatSnapshotTrendValue(row.deflection_rate, 'percent')}</td>
              <td className="px-3 py-2">{formatSnapshotTrendValue(row.human_acceptance_rate, 'percent')}</td>
              <td className="px-3 py-2">{formatSnapshotTrendValue(row.evidence_backed_rate, 'percent')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReleasePerformanceCard({ item }: { item: ReleasePerformancePoint }) {
  return (
    <div className="rounded-lg border border-card bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill label={item.status_label} tone={item.status_tone} />
        <StatusPill label={item.anchor_type === 'applied' ? 'post apply' : 'post candidate'} />
        {item.eval_score_delta !== null && (
          <StatusPill
            label={`eval ${formatSignedMetric(item.eval_score_delta, '%')}`}
            tone={item.eval_score_delta >= 0 ? 'success' : 'warning'}
          />
        )}
      </div>
      <div className="mt-2 text-sm font-medium">{item.title || 'Untitled candidate'}</div>
      <div className="mt-1 text-xs text-text-muted">
        Window starts {formatTimeAgo(item.anchor_at)} · {item.window.report_count} report{item.window.report_count === 1 ? '' : 's'}
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <SmallStat label="AI Can Handle" value={`${item.window.deflection_rate}%`} />
        <SmallStat label="Escalation" value={`${item.window.escalation_rate}%`} />
        <SmallStat label="Human Accept" value={`${item.window.human_acceptance_rate}%`} />
        <SmallStat label="False Deflect" value={`${item.window.false_deflection_rate}%`} />
      </div>

      <div className="mt-3 rounded-lg bg-card p-3">
        <div className="text-[11px] font-medium uppercase text-text-muted">Captured Eval Baseline</div>
        {item.captured_eval ? (
          <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
            <div>
              <div className="text-text-muted">Score</div>
              <div className="mt-0.5 text-text">{item.captured_eval.gate_score}%</div>
            </div>
            <div>
              <div className="text-text-muted">Latency</div>
              <div className="mt-0.5 text-text">
                {formatLatencySeconds(item.captured_eval.average_latency_ms)}
                {item.latency_delta_ms !== null && (
                  <span className="text-text-muted"> ({formatSignedMetric(roundMetric(item.latency_delta_ms / 1000), 's')})</span>
                )}
              </div>
            </div>
            <div>
              <div className="text-text-muted">Violations</div>
              <div className="mt-0.5 text-text">
                {item.captured_eval.violations}
                {item.violation_delta !== null && <span className="text-text-muted"> ({formatSignedMetric(item.violation_delta)})</span>}
              </div>
            </div>
            <div>
              <div className="text-text-muted">Cases</div>
              <div className="mt-0.5 text-text">{item.captured_eval.total_cases}</div>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-xs text-text-muted">No eval baseline was captured for this candidate.</p>
        )}
      </div>
    </div>
  );
}

function ReleaseCompareCard({ label, item }: { label: string; item: ReleaseHistoryItem }) {
  const snapshot = item.candidate.ops_snapshot;
  return (
    <div className="rounded-lg border border-card bg-surface p-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill label={label} />
        <StatusPill label={item.statusLabel} tone={item.statusTone} />
        <StatusPill label={item.candidate.rollout_mode.replaceAll('_', ' ')} />
      </div>
      <div className="mt-2 text-sm font-medium">{item.candidate.title || 'Untitled candidate'}</div>
      <div className="mt-1 break-all text-xs text-text-muted">{item.candidate.release_candidate_id}</div>
      <div className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
        <div>
          <div className="text-text-muted">Prompt</div>
          <div className="mt-0.5 break-words text-text">{snapshot.prompt_version || 'unknown'}</div>
        </div>
        <div>
          <div className="text-text-muted">Created</div>
          <div className="mt-0.5 text-text">{formatTimeAgo(item.candidate.created_at)}</div>
        </div>
        <div>
          <div className="text-text-muted">Support model</div>
          <div className="mt-0.5 break-words text-text">{snapshot.model || 'unknown'}</div>
        </div>
        <div>
          <div className="text-text-muted">Engineering model</div>
          <div className="mt-0.5 break-words text-text">{snapshot.engineering_model || 'unknown'}</div>
        </div>
        <div>
          <div className="text-text-muted">Mode</div>
          <div className="mt-0.5 text-text">{snapshot.mode}</div>
        </div>
        <div>
          <div className="text-text-muted">Eval gate</div>
          <div className="mt-0.5 text-text">{snapshot.minimum_eval_pass_rate}%</div>
        </div>
      </div>
    </div>
  );
}

function StatusPill({ label, tone = 'default' }: { label: string; tone?: 'default' | 'success' | 'warning' | 'error' }) {
  const toneClass = {
    default: 'border-card bg-surface text-text-secondary',
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    error: 'border-error/30 bg-error/10 text-error',
  }[tone];
  return <span className={`rounded-lg border px-2 py-1 text-xs font-medium ${toneClass}`}>{label}</span>;
}

function SmallStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border border-card bg-surface px-3 py-2">
      <div className="text-sm font-semibold">{value}</div>
      <div className="text-[11px] text-text-muted">{label}</div>
    </div>
  );
}

function DateField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="block text-xs text-text-muted mb-1">{label}</span>
      <input
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-card rounded-lg px-3 py-2 text-sm"
      />
    </label>
  );
}

function InputField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="block text-xs text-text-muted mb-1">{label}</span>
      <input value={value} onChange={(e) => onChange(e.target.value)} className="w-full bg-card rounded-lg px-3 py-2 text-sm" />
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
  testId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  testId?: string;
}) {
  return (
    <label className="block">
      <span className="block text-xs text-text-muted mb-1">{label}</span>
      <select
        data-testid={testId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-card rounded-lg px-3 py-2 text-sm"
      >
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  );
}

function ToggleRow({ label, checked, onChange, tone = 'default' }: { label: string; checked: boolean; onChange: (value: boolean) => void; tone?: 'default' | 'error' }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex items-center justify-between rounded-lg border border-card bg-surface px-3 py-2 text-sm text-text-secondary transition-colors hover:border-primary/30"
    >
      <span>{label}</span>
      <span className={`h-5 w-9 rounded-full p-0.5 transition-colors ${checked ? 'bg-primary' : 'bg-card'}`}>
        <span className={`block h-4 w-4 rounded-full transition-transform ${checked ? 'translate-x-4 bg-white' : 'bg-white border border-card'}`} />
      </span>
    </button>
  );
}
