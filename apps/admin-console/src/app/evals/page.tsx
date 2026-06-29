'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Download, RefreshCw } from 'lucide-react';
import {
  exportGroundTruth,
  fetchCompanyProfiles,
  fetchTriageQueue,
  saveEvalFailureActionReview,
  type AgentOpsResponse,
  type AvailableCompanyProfile,
  type EvalFailureActionHistoryItem,
  type EvalFailureActionReleaseStatus,
  type EvalSummary,
  type EvalFailureActionReviewDecision,
  type GroundTruthExportResult,
  type TriageReviewMetrics,
  buildEvalFailureActionHistory,
  buildEvalReleaseChecklist,
  evalGateResult,
  evalRequiredEvidenceRate,
} from '@/lib/triage';
import { formatTimeAgo } from '@/lib/supabase';

export default function EvalsPage() {
  return (
    <Suspense fallback={<EvalsLoadingState />}>
      <EvalsContent />
    </Suspense>
  );
}

function EvalsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [evals, setEvals] = useState<EvalSummary[]>([]);
  const [metrics, setMetrics] = useState<TriageReviewMetrics | null>(null);
  const [agentOps, setAgentOps] = useState<AgentOpsResponse | null>(null);
  const [profiles, setProfiles] = useState<AvailableCompanyProfile[]>([]);
  const [activeProfilePath, setActiveProfilePath] = useState<string | undefined>();
  const [activeProfileName, setActiveProfileName] = useState('');
  const [exportResult, setExportResult] = useState<GroundTruthExportResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [savingActionId, setSavingActionId] = useState<string | null>(null);
  const [actionLayerFilter, setActionLayerFilter] = useState('all');
  const [actionSeverityFilter, setActionSeverityFilter] = useState('all');
  const [actionStatusFilter, setActionStatusFilter] = useState<'open' | EvalFailureActionReviewDecision | 'all'>('all');
  const [error, setError] = useState<string | null>(null);

  const loadEvals = useCallback(async (profilePathOverride?: string) => {
    setLoading(true);
    setError(null);
    try {
      const requestedProfilePath = profilePathOverride || activeProfilePath || searchParams.get('profile') || undefined;
      const [profileResult, queue] = await Promise.all([
        fetchCompanyProfiles(),
        fetchTriageQueue(requestedProfilePath),
      ]);
      setProfiles(profileResult.profiles);
      setEvals(queue.eval_summaries);
      setMetrics(queue.review_metrics);
      setAgentOps(queue.agent_ops);
      setActiveProfilePath(queue.active_profile.profile_path);
      setActiveProfileName(queue.active_profile.company.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load evals');
    } finally {
      setLoading(false);
    }
  }, [activeProfilePath, searchParams]);

  useEffect(() => {
    void loadEvals();
  }, [loadEvals]);

  function handleProfileChange(profilePath: string) {
    setActiveProfilePath(profilePath);
    router.push(`/evals?profile=${encodeURIComponent(profilePath)}`);
    void loadEvals(profilePath);
  }

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      const result = await exportGroundTruth(activeProfilePath);
      setExportResult(result);
      await loadEvals(activeProfilePath);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to export ground truth');
    } finally {
      setExporting(false);
    }
  }

  async function handleFailureActionReview(
    action: EvalFailureActionHistoryItem,
    decision: EvalFailureActionReviewDecision
  ) {
    setSavingActionId(action.action_id);
    setError(null);
    try {
      await saveEvalFailureActionReview({
        profilePath: activeProfilePath,
        eval_file_name: action.eval_file_name,
        action_id: action.action_id,
        case_id: action.case_id,
        layer: action.layer,
        severity: action.severity,
        decision,
        actor: 'operator',
        reason: decision === 'accepted'
          ? 'Accepted from Evals as a real system repair action.'
          : 'Dismissed from Evals as not actionable for the current system state.',
        source_ticket: action.source_ticket,
      });
      await loadEvals(activeProfilePath);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save failure action review');
    } finally {
      setSavingActionId(null);
    }
  }

  function handleExportFailureActions() {
    const releaseStatusByActionId = new Map(
      releaseChecklist.items.map((item) => [item.action_id, item])
    );
    const rows = filteredFailureActions.map((action) => [
      action.review_status || 'open',
      releaseStatusByActionId.get(action.action_id)?.release_status || '',
      action.layer,
      action.severity,
      action.case_id,
      action.finding,
      action.expected || '',
      action.actual || '',
      action.suggested_owner,
      action.recommended_action,
      action.eval_file_name,
      action.eval_created_at,
      action.source_ticket?.run_id || '',
      action.source_ticket?.trace_id || '',
      action.latest_review?.review_id || '',
      action.latest_review?.created_at || '',
      action.latest_review?.actor || '',
      releaseStatusByActionId.get(action.action_id)?.regression_eval_file_name || '',
      releaseStatusByActionId.get(action.action_id)?.release_reason || '',
    ]);
    const csv = toCsv([
      'status',
      'release_status',
      'layer',
      'severity',
      'case_id',
      'finding',
      'expected',
      'actual',
      'suggested_owner',
      'recommended_action',
      'eval_file_name',
      'eval_created_at',
      'source_run_id',
      'source_trace_id',
      'review_id',
      'reviewed_at',
      'review_actor',
      'regression_eval_file_name',
      'release_reason',
    ], rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${safeFilePart(activeProfileName || 'support-agent')}-failure-actions.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const latest = evals[0];
  const gateThreshold = agentOps?.state.minimum_eval_pass_rate ?? 95;
  const latestGate = evalGateResult(latest, gateThreshold);
  const triagePath = activeProfilePath ? `/triage?profile=${encodeURIComponent(activeProfilePath)}` : '/triage';
  const latestFailureActions = latest?.failure_actions || [];
  const failureActionHistory = buildEvalFailureActionHistory(evals);
  const releaseChecklist = buildEvalReleaseChecklist(evals, failureActionHistory);
  const filteredFailureActions = failureActionHistory.filter((action) => {
    const status = action.review_status || 'open';
    if (actionLayerFilter !== 'all' && action.layer !== actionLayerFilter) return false;
    if (actionSeverityFilter !== 'all' && action.severity !== actionSeverityFilter) return false;
    if (actionStatusFilter !== 'all' && status !== actionStatusFilter) return false;
    return true;
  });
  const openFailureActions = failureActionHistory.filter((action) => (action.review_status || 'open') === 'open').length;
  const acceptedFailureActions = failureActionHistory.filter((action) => action.review_status === 'accepted').length;
  const dismissedFailureActions = failureActionHistory.filter((action) => action.review_status === 'dismissed').length;
  const fixedReleaseItems = releaseChecklist.fixed_accepted_actions;
  const blockingReleaseItems = releaseChecklist.blocking_accepted_actions;
  const needsRegressionReleaseItems = releaseChecklist.needs_regression_actions;

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-surface border-b border-card">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center gap-3">
          <button onClick={() => router.push(triagePath)} className="p-2 -ml-2 rounded-lg hover:bg-card" title="Back to AI Review">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-bold">Evals</h1>
            <p className="text-xs text-text-muted">Prompt/model quality, human review metrics, and ground-truth exports.</p>
          </div>
          <button onClick={() => loadEvals()} className="p-2 rounded-lg hover:bg-card" title="Refresh">
            <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-4 space-y-4">
        {error && <div className="rounded-xl bg-error/10 border border-error/20 p-3 text-sm text-error">{error}</div>}

        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">Latest Eval</h2>
                <StatusPill label={latestGate.status} tone={latestGate.status === 'pass' ? 'success' : latestGate.status === 'fail' ? 'error' : 'default'} />
                {agentOps && <StatusPill label={`gate ${gateThreshold}%`} />}
              </div>
              <p className="text-xs text-text-muted">
                {activeProfileName || 'Active profile'} · {activeProfilePath || 'loading profile'}
              </p>
              <p className="text-xs text-text-muted">
                {latest ? `${formatTimeAgo(latest.created_at)} · ${latest.file_name}` : 'No eval summary found'}
              </p>
              {agentOps && (
                <p className="mt-1 text-xs text-text-muted">
                  Agent Ops sees this profile as <span className="font-medium text-text-secondary">{agentOps.state.last_eval_status}</span>
                  {agentOps.state.last_eval_file ? ` from ${agentOps.state.last_eval_file}` : ''}.
                </p>
              )}
              {profiles.length > 0 && (
                <select
                  value={activeProfilePath || ''}
                  onChange={(event) => handleProfileChange(event.target.value)}
                  className="mt-3 w-full rounded-lg bg-card px-3 py-2 text-sm text-text"
                  aria-label="Eval profile"
                >
                  {profiles.map((profile) => (
                    <option key={profile.profile_path} value={profile.profile_path}>
                      {profile.company.name} · {profile.project.slug}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <button onClick={handleExport} disabled={exporting} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50">
              {exporting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              Export Ground Truth
            </button>
          </div>
          {exportResult && (
            <p className="text-xs text-success mb-3">
              Exported {exportResult.records} labels · {exportResult.route_correction_records} route · {exportResult.resolution_label_records} resolution · {exportResult.sla_breached_records} SLA breached.
            </p>
          )}
          {latest ? (
            <div className="space-y-3">
              <div className={`rounded-lg px-3 py-2 text-sm ${latestGate.status === 'pass' ? 'bg-success/10 text-success' : 'bg-error/10 text-error'}`}>
                Gate score {latestGate.score}% · {latestGate.reason}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                <Metric label="Valid" value={latest.summary.valid_structured_output_rate} />
                <Metric label="Issue" value={latest.summary.issue_classification_accuracy} />
                <Metric label="Area" value={latest.summary.affected_area_accuracy} />
                <Metric label="Severity" value={latest.summary.severity_accuracy} />
                <Metric label="Esc Req" value={latest.summary.escalation_required_accuracy} />
                <Metric label="Esc Target" value={latest.summary.escalation_target_accuracy} />
                <Metric label="Evidence" value={evalRequiredEvidenceRate(latest.summary)} />
                <Metric label="Latency" value={latest.summary.average_latency_ms} suffix="ms" />
              </div>
              {Boolean(latest.summary.reviewed_ground_truth_cases) && (
                <div className="rounded-xl border border-card bg-card p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold">Reviewed-Label Eval</h3>
                      <p className="text-xs text-text-muted">
                        {latest.summary.reviewed_ground_truth_cases} Operator-reviewed label{latest.summary.reviewed_ground_truth_cases === 1 ? '' : 's'} replayed as eval cases.
                      </p>
                    </div>
                    <StatusPill label="ground truth" />
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
                    <Metric label="Route Queue" value={latest.summary.route_queue_accuracy || 0} />
                    <Metric label="Department" value={latest.summary.route_department_accuracy || 0} />
                    <Metric label="Owner" value={latest.summary.owner_accuracy || 0} />
                    <Metric label="Priority" value={latest.summary.priority_accuracy || 0} />
                    <Metric label="Action Class" value={latest.summary.allowed_action_class_accuracy || 0} />
                    <Metric label="SLA Policy" value={latest.summary.sla_policy_accuracy || 0} />
                    <Metric label="Resolution" value={latest.summary.resolution_alignment_rate || 0} />
                    <Metric label="False Deflect" value={latest.summary.false_deflection_guard_rate || 0} />
                  </div>
                </div>
              )}
              {failureActionHistory.length > 0 && (
                <div className="rounded-xl border border-warning/30 bg-warning/5 p-3">
                  <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <h3 className="text-sm font-semibold">Failure Actions</h3>
                      <p className="text-xs text-text-muted">
                        {openFailureActions} open · {acceptedFailureActions} accepted · {dismissedFailureActions} dismissed · {latestFailureActions.length} in latest eval.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={actionStatusFilter}
                        onChange={(event) => setActionStatusFilter(event.target.value as typeof actionStatusFilter)}
                        className="rounded-lg border border-card bg-surface px-2 py-1 text-xs"
                        aria-label="Failure action status filter"
                      >
                        <option value="open">Open</option>
                        <option value="accepted">Accepted</option>
                        <option value="dismissed">Dismissed</option>
                        <option value="all">All</option>
                      </select>
                      <select
                        value={actionLayerFilter}
                        onChange={(event) => setActionLayerFilter(event.target.value)}
                        className="rounded-lg border border-card bg-surface px-2 py-1 text-xs"
                        aria-label="Failure action layer filter"
                      >
                        <option value="all">All layers</option>
                        <option value="prompt">Prompt</option>
                        <option value="profile_routing">Profile routing</option>
                        <option value="retrieval_docs">Retrieval docs</option>
                        <option value="deterministic_policy">Policy code</option>
                      </select>
                      <select
                        value={actionSeverityFilter}
                        onChange={(event) => setActionSeverityFilter(event.target.value)}
                        className="rounded-lg border border-card bg-surface px-2 py-1 text-xs"
                        aria-label="Failure action severity filter"
                      >
                        <option value="all">All severity</option>
                        <option value="high">High</option>
                        <option value="medium">Medium</option>
                        <option value="low">Low</option>
                      </select>
                    </div>
                  </div>
                  <div className="space-y-2">
                    {filteredFailureActions.slice(0, 8).map((action) => (
                      <FailureActionCard
                        key={action.action_id}
                        action={action}
                        profilePath={activeProfilePath}
                        saving={savingActionId === action.action_id}
                        onReview={handleFailureActionReview}
                      />
                    ))}
                    {filteredFailureActions.length === 0 && (
                      <p className="rounded-lg border border-card bg-surface p-3 text-sm text-text-muted">No failure actions match the selected filters.</p>
                    )}
                  </div>
                </div>
              )}
              {releaseChecklist.items.length > 0 && (
                <div className="rounded-xl border border-card bg-surface p-3">
                  <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <h3 className="text-sm font-semibold">Release Checklist</h3>
                      <p className="text-xs text-text-muted">
                        Accepted repair actions must be fixed by a newer eval or explicitly deferred before prompt/profile/model changes ship.
                      </p>
                    </div>
                    <div className="grid grid-cols-3 gap-2 sm:min-w-[300px]">
                      <Metric label="Fixed" value={fixedReleaseItems} suffix="" />
                      <Metric label="Blocking" value={blockingReleaseItems} suffix="" />
                      <Metric label="Needs regression" value={needsRegressionReleaseItems} suffix="" />
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-left text-xs">
                      <thead className="border-b border-card text-text-muted">
                        <tr>
                          <th className="px-3 py-2 font-medium">Release status</th>
                          <th className="px-3 py-2 font-medium">Repair</th>
                          <th className="px-3 py-2 font-medium">Regression evidence</th>
                          <th className="px-3 py-2 font-medium">Ticket</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-card">
                        {releaseChecklist.items.map((item) => {
                          const triageHref = failureActionTriageHref(item, activeProfilePath);
                          return (
                            <tr key={`release:${item.action_id}`} className="align-top">
                              <td className="px-3 py-3">
                                <StatusPill
                                  label={releaseStatusLabel(item.release_status)}
                                  tone={item.release_status === 'fixed' ? 'success' : item.release_status === 'blocking' ? 'error' : 'default'}
                                />
                              </td>
                              <td className="px-3 py-3">
                                <div className="font-medium text-text-primary">{item.finding}</div>
                                <div className="mt-1 text-text-muted">
                                  {item.layer.replaceAll('_', ' ')} · {item.suggested_owner}
                                </div>
                              </td>
                              <td className="px-3 py-3">
                                <div className="max-w-[320px] break-all text-text-primary">{item.regression_eval_file_name}</div>
                                <div className="mt-1 text-text-muted">{item.release_reason}</div>
                              </td>
                              <td className="px-3 py-3">
                                {triageHref ? (
                                  <a href={triageHref} className="font-medium text-primary hover:underline">Open</a>
                                ) : (
                                  <span className="text-text-muted">None</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-text-muted">Run evals to populate this page.</p>
          )}
        </section>

        {metrics && (
          <section className="bg-surface border border-card rounded-xl p-4">
            <h2 className="font-semibold mb-3">Human Review Metrics</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              <Metric label="Reviewed" value={metrics.reviewed_reports} suffix="" />
              <Metric label="Accept" value={metrics.review_acceptance_rate} />
              <Metric label="Corrected" value={metrics.correction_rate} />
              <Metric label="Issue OK" value={metrics.issue_type_accuracy_after_review} />
              <Metric label="Area OK" value={metrics.affected_area_accuracy_after_review} />
              <Metric label="Severity OK" value={metrics.severity_accuracy_after_review} />
              <Metric label="Resp Quality" value={metrics.average_response_quality} suffix="/5" />
            </div>
          </section>
        )}

        {failureActionHistory.length > 0 && (
          <section className="bg-surface border border-card rounded-xl overflow-hidden">
            <div className="flex flex-col gap-3 px-4 py-3 border-b border-card sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-semibold">Failure Action History</h2>
                <p className="text-xs text-text-muted">
                  {filteredFailureActions.length} shown from {failureActionHistory.length} unique eval action{failureActionHistory.length === 1 ? '' : 's'}.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportFailureActions}
                disabled={filteredFailureActions.length === 0}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-card px-3 py-2 text-xs font-medium hover:bg-card disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                Export CSV
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="border-b border-card text-text-muted">
                  <tr>
                    <th className="px-4 py-2 font-medium">Status</th>
                    <th className="px-4 py-2 font-medium">Layer</th>
                    <th className="px-4 py-2 font-medium">Case</th>
                    <th className="px-4 py-2 font-medium">Mismatch</th>
                    <th className="px-4 py-2 font-medium">Owner</th>
                    <th className="px-4 py-2 font-medium">Eval</th>
                    <th className="px-4 py-2 font-medium">Ticket</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-card">
                  {filteredFailureActions.map((action) => {
                    const status = action.review_status || 'open';
                    const triageHref = failureActionTriageHref(action, activeProfilePath);
                    return (
                      <tr key={`${action.eval_file_name}:${action.action_id}`} className="align-top">
                        <td className="px-4 py-3">
                          <StatusPill label={status} tone={status === 'accepted' ? 'success' : status === 'open' ? 'error' : 'default'} />
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-medium text-text-primary">{action.layer.replaceAll('_', ' ')}</div>
                          <div className="mt-1 text-text-muted">{action.severity}</div>
                        </td>
                        <td className="px-4 py-3 font-medium text-text-primary">{action.case_id}</td>
                        <td className="px-4 py-3">
                          <div className="max-w-[360px] text-text-primary">{action.finding}</div>
                          <div className="mt-1 text-text-muted">
                            Expected {action.expected || 'none'} · Actual {action.actual || 'none'}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-text-muted">{action.suggested_owner}</td>
                        <td className="px-4 py-3">
                          <div className="max-w-[280px] break-all text-text-primary">{action.eval_file_name}</div>
                          <div className="mt-1 text-text-muted">{formatTimeAgo(action.eval_created_at)}</div>
                        </td>
                        <td className="px-4 py-3">
                          {triageHref ? (
                            <a href={triageHref} className="font-medium text-primary hover:underline">Open</a>
                          ) : (
                            <span className="text-text-muted">None</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className="bg-surface border border-card rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-card">
            <h2 className="font-semibold">Recent Eval Runs</h2>
          </div>
          <div className="divide-y divide-card">
            {evals.slice(0, 12).map((item) => (
              <div key={item.file_name} className="px-4 py-3 text-sm">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium break-all">{item.file_name}</div>
                    <div className="text-xs text-text-muted mt-1">
                      {formatTimeAgo(item.created_at)} · {item.summary.total_cases} cases
                      {item.summary.reviewed_ground_truth_cases ? ` · ${item.summary.reviewed_ground_truth_cases} reviewed labels` : ''}
                      {' · '}{item.summary.average_latency_ms}ms avg latency
                    </div>
                    <div className="text-xs text-text-muted mt-1">
                      {evalGateResult(item, gateThreshold).reason}
                    </div>
                  </div>
                  <StatusPill
                    label={`${evalGateResult(item, gateThreshold).status} ${evalGateResult(item, gateThreshold).score}%`}
                    tone={evalGateResult(item, gateThreshold).status === 'pass' ? 'success' : 'error'}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}

function EvalsLoadingState() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <RefreshCw className="w-6 h-6 animate-spin text-text-muted" />
    </div>
  );
}

function safeFilePart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'export';
}

function csvCell(value: unknown): string {
  const text = String(value ?? '');
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function toCsv(headers: string[], rows: unknown[][]): string {
  return [
    headers.map(csvCell).join(','),
    ...rows.map((row) => row.map(csvCell).join(',')),
  ].join('\n');
}

function StatusPill({ label, tone = 'default' }: { label: string; tone?: 'default' | 'success' | 'error' }) {
  const toneClass = {
    default: 'border-card bg-surface text-text-muted',
    success: 'border-success/30 bg-success/10 text-success',
    error: 'border-error/30 bg-error/10 text-error',
  }[tone];
  return <span className={`inline-flex rounded-lg border px-2 py-1 text-xs font-medium ${toneClass}`}>{label}</span>;
}

function failureActionTriageHref(action: EvalFailureActionHistoryItem, profilePath?: string): string {
  return action.source_ticket
    ? `/triage?${new URLSearchParams({
      ...(profilePath ? { profile: profilePath } : {}),
      run_id: action.source_ticket.run_id,
    }).toString()}`
    : '';
}

function releaseStatusLabel(status: EvalFailureActionReleaseStatus): string {
  return status.replaceAll('_', ' ');
}

function FailureActionCard({
  action,
  profilePath,
  saving,
  onReview,
}: {
  action: EvalFailureActionHistoryItem;
  profilePath?: string;
  saving: boolean;
  onReview: (action: EvalFailureActionHistoryItem, decision: EvalFailureActionReviewDecision) => void;
}) {
  const status = action.review_status || 'open';
  const triageHref = failureActionTriageHref(action, profilePath);

  return (
    <div className="rounded-lg border border-card bg-surface p-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill label={action.layer.replaceAll('_', ' ')} tone={action.severity === 'high' ? 'error' : 'default'} />
            <StatusPill label={status} tone={status === 'accepted' ? 'success' : 'default'} />
            <span className="text-xs text-text-muted">{action.case_id}</span>
          </div>
          <p className="mt-2 text-sm font-medium text-text-primary">{action.finding}</p>
          <p className="mt-1 text-xs text-text-muted">{action.recommended_action}</p>
          <div className="mt-2 grid gap-2 text-xs sm:grid-cols-2">
            <div className="rounded-md bg-card px-2 py-1">
              <span className="text-text-muted">Expected </span>
              <span className="font-medium text-text-primary break-all">{action.expected || 'none'}</span>
            </div>
            <div className="rounded-md bg-card px-2 py-1">
              <span className="text-text-muted">Actual </span>
              <span className="font-medium text-text-primary break-all">{action.actual || 'none'}</span>
            </div>
          </div>
          {action.latest_review && (
            <p className="mt-2 text-xs text-text-muted">
              Reviewed by {action.latest_review.actor} · {formatTimeAgo(action.latest_review.created_at)}
            </p>
          )}
          <p className="mt-1 text-xs text-text-muted">
            {action.eval_is_latest ? 'Latest eval' : 'Older eval'} · {formatTimeAgo(action.eval_created_at)} · {action.eval_file_name}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2 sm:flex-col">
          {triageHref && (
            <a href={triageHref} className="inline-flex items-center justify-center rounded-lg border border-card px-3 py-2 text-xs font-medium hover:bg-card">
              Open ticket
            </a>
          )}
          <button
            type="button"
            disabled={saving || status === 'accepted'}
            onClick={() => onReview(action, 'accepted')}
            className="rounded-lg border border-card px-3 py-2 text-xs font-medium hover:bg-card disabled:opacity-50"
          >
            Accept
          </button>
          <button
            type="button"
            disabled={saving || status === 'dismissed'}
            onClick={() => onReview(action, 'dismissed')}
            className="rounded-lg border border-card px-3 py-2 text-xs font-medium hover:bg-card disabled:opacity-50"
          >
            Dismiss
          </button>
        </div>
      </div>
    </div>
  );
}

function Metric({ label, value, suffix = '%' }: { label: string; value: number; suffix?: string }) {
  return (
    <div className="rounded-lg border border-card bg-surface px-3 py-2">
      <div className="text-sm font-semibold">{value}{suffix}</div>
      <div className="text-[11px] text-text-muted">{label}</div>
    </div>
  );
}
