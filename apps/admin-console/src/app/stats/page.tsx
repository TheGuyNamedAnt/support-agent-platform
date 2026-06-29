'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CheckCircle,
  Clock,
  RefreshCw,
  Route,
  ShieldAlert,
} from 'lucide-react';
import {
  buildEvalFailureActionHistory,
  buildEvalReleaseChecklist,
  evalViolationCount,
  fetchCompanyProfiles,
  fetchTriageQueue,
  type AvailableCompanyProfile,
  type EvalSummary,
  type TriageQueueResponse,
  type TriageReportListItem,
} from '@/lib/triage';
import { formatTimeAgo } from '@/lib/supabase';

type Tone = 'default' | 'primary' | 'success' | 'warning' | 'error';

const LIVE_REFRESH_INTERVAL_MS = 5000;

interface CountRow {
  label: string;
  value: number;
}

interface TrendRow {
  label: string;
  value: number;
}

interface StatsSummary {
  total: number;
  ticketSpineReady: number;
  activeTickets: number;
  resolvedTickets: number;
  slaBreached: number;
  slaDueSoon: number;
  routeGaps: number;
  deflectionEligible: number;
  aiHandled: number;
  waitingCustomer: number;
  confirmationNeeded: number;
  autoSendEligible: number;
  draftForHuman: number;
  blockedReplies: number;
  confirmedResolved: number;
  notResolved: number;
  falseDeflections: number;
  needsHuman: number;
  needsReview: number;
  reviewed: number;
  escalated: number;
  criticalHigh: number;
  investigations: number;
  investigationsReady: number;
  investigationsNeedClarification: number;
  investigationsNeedHuman: number;
  investigationsBlocked: number;
  lowConfidence: number;
  privacyOrSafetyRisk: number;
  evidenceBacked: number;
  routeCovered: number;
  averageMissingInfo: number;
  averageFollowUps: number;
  currentSchema: number;
  legacySchema: number;
  missingRoute: number;
  missingReplyGate: number;
  missingReplayInput: number;
}

interface EvalActionSummary {
  total: number;
  open: number;
  accepted: number;
  dismissed: number;
  highPriority: number;
  profileRouting: number;
  latest: number;
  fixedAccepted: number;
  blockingAccepted: number;
  needsRegression: number;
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

function replyGateDecision(item: TriageReportListItem): string {
  return item.report.reply_gate?.decision || item.report.reply_delivery_mode || 'draft_for_human';
}

function hasCurrentReportSchema(item: TriageReportListItem): boolean {
  return Boolean(
    item.ticket &&
    item.report.support_route &&
    item.report.reply_gate &&
    item.report.resolution_mode &&
    item.report.resolution_status &&
    item.report.replay_input
  );
}

export default function StatsPage() {
  return (
    <Suspense fallback={<StatsLoadingState />}>
      <StatsContent />
    </Suspense>
  );
}

function StatsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [queue, setQueue] = useState<TriageQueueResponse | null>(null);
  const [profiles, setProfiles] = useState<AvailableCompanyProfile[]>([]);
  const [selectedProfilePath, setSelectedProfilePath] = useState(searchParams.get('profile') || '');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const loadStats = useCallback(async (
    mode: 'blocking' | 'background' = 'background',
    profilePathOverride?: string
  ) => {
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    if (mode === 'blocking') {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    setError(null);
    try {
      const requestedProfilePath = profilePathOverride || selectedProfilePath || searchParams.get('profile') || undefined;
      const [profileResult, nextQueue] = await Promise.all([
        fetchCompanyProfiles(),
        fetchTriageQueue(requestedProfilePath),
      ]);
      if (requestId !== requestIdRef.current) return;
      setProfiles(profileResult.profiles);
      setSelectedProfilePath(requestedProfilePath || nextQueue.active_profile.profile_path);
      setQueue(nextQueue);
      setLastUpdatedAt(new Date());
    } catch (e) {
      if (requestId !== requestIdRef.current) return;
      setError(e instanceof Error ? e.message : 'Failed to load stats');
    } finally {
      if (requestId !== requestIdRef.current) return;
      setLoading(false);
      setRefreshing(false);
    }
  }, [searchParams, selectedProfilePath]);

  useEffect(() => {
    void loadStats('blocking');
  }, [loadStats]);

  function handleProfileChange(profilePath: string) {
    setSelectedProfilePath(profilePath);
    router.push(`/stats?profile=${encodeURIComponent(profilePath)}`);
    void loadStats('blocking', profilePath);
  }

  useEffect(() => {
    function refreshIfVisible() {
      if (document.visibilityState === 'visible') {
        void loadStats('background');
      }
    }

    const intervalId = window.setInterval(refreshIfVisible, LIVE_REFRESH_INTERVAL_MS);

    function handleVisibilityChange() {
      refreshIfVisible();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [loadStats]);

  const reports = useMemo(() => queue?.reports || [], [queue]);
  const latestEval = queue?.eval_summaries[0];
  const evalActionSummary = useMemo(() => buildEvalActionSummary(queue?.eval_summaries || []), [queue]);
  const reviewEvents = queue?.reviews.length || 0;
  const investigationEvents = queue?.investigations.length || 0;
  const summary = useMemo(() => buildStatsSummary(reports), [reports]);
  const distributions = useMemo(() => buildDistributions(reports), [reports]);
  const recentTrend = useMemo(() => buildRecentTrend(reports), [reports]);
  const recentTrendMax = useMemo(() => Math.max(...recentTrend.map((item) => item.value), 1), [recentTrend]);
  const health = useMemo(() => buildHealthSignals(summary, reports.length, latestEval, evalActionSummary), [summary, reports.length, latestEval, evalActionSummary]);
  const showInitialLoading = loading && !queue;
  const triagePath = selectedProfilePath ? `/triage?profile=${encodeURIComponent(selectedProfilePath)}` : '/triage';

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-surface border-b border-card">
        <div className="max-w-6xl mx-auto px-4 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push(triagePath)}
              className="p-2 -ml-2 rounded-lg hover:bg-card transition-colors"
              title="Back to AI Review"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-primary" />
                <h1 className="text-xl font-bold">Stats</h1>
              </div>
              <p className="text-xs text-text-muted truncate">
                Queue health, review quality, routing coverage, and agent performance signals.
              </p>
            </div>
            <div className="hidden sm:flex flex-col items-end text-xs text-text-muted">
              <div className="flex items-center gap-1.5 text-success">
                <span className="h-2 w-2 rounded-full bg-success animate-pulse" />
                <span>Live</span>
              </div>
              <span>{refreshing ? 'Updating now' : formatLiveTimestamp(lastUpdatedAt)}</span>
            </div>
            <button
              onClick={() => loadStats('background')}
              className="p-2 rounded-lg hover:bg-card active:bg-card/50 transition-colors"
              title="Refresh stats"
            >
              <RefreshCw className={`w-5 h-5 ${loading || refreshing ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-4 space-y-4">
        {error && (
          <div className="rounded-xl bg-error/10 border border-error/20 p-3 text-sm text-error">
            {error}
          </div>
        )}

        {showInitialLoading && <StatsLoadingState />}

        {!showInitialLoading && (
        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-semibold">Operational Snapshot</h2>
              <p className="text-xs text-text-muted mt-1">
                {queue?.active_profile.company.name || 'Active profile'} · {queue?.active_profile.profile_path || 'loading profile'}
              </p>
              {profiles.length > 0 && (
                <select
                  value={selectedProfilePath}
                  onChange={(event) => handleProfileChange(event.target.value)}
                  className="mt-3 w-full rounded-lg bg-card px-3 py-2 text-sm text-text"
                  aria-label="Stats profile"
                >
                  {profiles.map((profile) => (
                    <option key={profile.profile_path} value={profile.profile_path}>
                      {profile.company.name} · {profile.project.slug}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2 lg:min-w-[760px]">
              <Metric label="Reports" value={summary.total} suffix="" />
              <Metric label="Active Tickets" value={summary.activeTickets} suffix="" tone="primary" />
              <Metric label="AI Can Handle" value={summary.deflectionEligible} suffix="" tone="success" />
              <Metric label="Resolved" value={summary.resolvedTickets} suffix="" tone="success" />
              <Metric label="Confirming" value={summary.confirmationNeeded} suffix="" tone="primary" />
              <Metric label="False Deflect" value={summary.falseDeflections} suffix="" tone={summary.falseDeflections > 0 ? 'warning' : 'default'} />
              <Metric label="Needs Human" value={summary.needsHuman} suffix="" tone="warning" />
              <Metric label="Escalated" value={summary.escalated} suffix="" tone="warning" />
              <Metric label="Reviewed" value={summary.reviewed} suffix="" tone="primary" />
              <Metric label="Handoffs" value={investigationEvents} suffix="" tone="primary" />
            </div>
          </div>
        </section>
        )}

        {!showInitialLoading && (
        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-semibold">Schema Coverage</h2>
              <p className="mt-1 text-xs text-text-muted">
                Separates current production-shaped reports from legacy reports that use fallback-derived metrics.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 lg:min-w-[680px]">
              <Metric label="Current Schema" value={summary.currentSchema} suffix="" tone="success" />
              <Metric label="Ticket Spine" value={summary.ticketSpineReady} suffix="" tone={summary.ticketSpineReady === summary.total ? 'success' : 'warning'} />
              <Metric label="Legacy/Fallback" value={summary.legacySchema} suffix="" tone={summary.legacySchema > 0 ? 'warning' : 'default'} />
              <Metric label="SLA Breached" value={summary.slaBreached} suffix="" tone={summary.slaBreached > 0 ? 'error' : 'success'} />
              <Metric label="SLA Due Soon" value={summary.slaDueSoon} suffix="" tone={summary.slaDueSoon > 0 ? 'warning' : 'success'} />
              <Metric label="Route Gaps" value={summary.routeGaps} suffix="" tone={summary.routeGaps > 0 ? 'warning' : 'success'} />
              <Metric label="Missing Route" value={summary.missingRoute} suffix="" tone={summary.missingRoute > 0 ? 'warning' : 'success'} />
              <Metric label="Missing Reply Gate" value={summary.missingReplyGate} suffix="" tone={summary.missingReplyGate > 0 ? 'warning' : 'success'} />
              <Metric label="Missing Replay" value={summary.missingReplayInput} suffix="" tone={summary.missingReplayInput > 0 ? 'warning' : 'success'} />
            </div>
          </div>
        </section>
        )}

        {!showInitialLoading && (
        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-semibold">Engineering Readiness</h2>
              <p className="mt-1 text-xs text-text-muted">
                Shows whether investigation handoffs are ready for repo inspection, need more customer detail, or must stay with a human.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 lg:min-w-[680px]">
              <Metric label="Handoffs" value={investigationEvents} suffix="" tone="primary" />
              <Metric label="Ready" value={summary.investigationsReady} suffix="" tone="success" />
              <Metric label="Clarify" value={summary.investigationsNeedClarification} suffix="" tone="warning" />
              <Metric label="Human Eng" value={summary.investigationsNeedHuman} suffix="" tone="warning" />
              <Metric label="Blocked" value={summary.investigationsBlocked} suffix="" tone={summary.investigationsBlocked > 0 ? 'warning' : 'default'} />
            </div>
          </div>
        </section>
        )}

        {!showInitialLoading && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-4">
            <section className="bg-surface border border-card rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <CheckCircle className="w-4 h-4 text-success" />
                <h2 className="font-semibold">Resolution And Deflection</h2>
              </div>
              <p className="mb-3 text-xs text-text-muted">
                These metrics show whether the agent is reducing human work, not just classifying tickets.
              </p>
              <div className="grid sm:grid-cols-2 gap-3">
                <RateBar label="AI can handle" value={percent(summary.deflectionEligible, summary.total)} tone="success" />
                <RateBar label="AI resolved" value={percent(summary.confirmedResolved, summary.reviewed)} tone="success" />
                <RateBar label="False deflection" value={percent(summary.falseDeflections, summary.reviewed)} tone="warning" />
                <RateBar label="Auto-send eligible" value={percent(summary.autoSendEligible, summary.total)} tone="primary" />
                <RateBar label="Draft for human" value={percent(summary.draftForHuman, summary.total)} tone="primary" />
                <RateBar label="Waiting on customer" value={percent(summary.waitingCustomer, summary.total)} tone="primary" />
                <RateBar label="Blocked reply" value={percent(summary.blockedReplies, summary.total)} tone="warning" />
                <RateBar label="Human-required rate" value={percent(summary.needsHuman, summary.total)} tone="warning" />
                <RateBar label="Escalation rate" value={percent(summary.escalated, summary.total)} tone="warning" />
              </div>
            </section>

            <section className="bg-surface border border-card rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <CheckCircle className="w-4 h-4 text-success" />
                <h2 className="font-semibold">Agent Quality</h2>
              </div>
              <p className="mb-3 text-xs text-text-muted">
                Accuracy metrics are based on {summary.reviewed} reviewed report{summary.reviewed === 1 ? '' : 's'} and {reviewEvents} human review event{reviewEvents === 1 ? '' : 's'}.
              </p>
              <div className="grid sm:grid-cols-2 gap-3">
                <RateBar label="Human acceptance" value={queue?.review_metrics.review_acceptance_rate || 0} tone="success" />
                <RateBar label="Correction rate" value={queue?.review_metrics.correction_rate || 0} tone="warning" />
                <RateBar label="Escalation accepted" value={queue?.review_metrics.escalation_acceptance_rate || 0} tone="primary" />
                <RateBar label="Resolution accepted" value={queue?.review_metrics.resolution_acceptance_rate || 0} tone="success" />
                <RateBar label="Route corrected" value={queue?.review_metrics.route_correction_rate || 0} tone="warning" />
                <RateBar label="SLA breached labels" value={queue?.review_metrics.sla_breached_review_rate || 0} tone="warning" />
                <RateBar label="Evidence backed reports" value={percent(summary.evidenceBacked, summary.total)} tone="success" />
              </div>
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <Metric label="Issue Accuracy" value={queue?.review_metrics.issue_type_accuracy_after_review || 0} />
                <Metric label="Area Accuracy" value={queue?.review_metrics.affected_area_accuracy_after_review || 0} />
                <Metric label="Severity Accuracy" value={queue?.review_metrics.severity_accuracy_after_review || 0} />
                <Metric label="Resp Quality" value={queue?.review_metrics.average_response_quality || 0} suffix="/5" />
                <Metric label="Label Records" value={queue?.review_metrics.review_label_records || 0} suffix="" />
                <Metric label="Route Fixes" value={queue?.review_metrics.route_corrections || 0} suffix="" />
                <Metric label="Owner Fixes" value={queue?.review_metrics.owner_corrections || 0} suffix="" />
                <Metric label="False Deflect" value={queue?.review_metrics.false_deflection_reviews || 0} suffix="" />
              </div>
            </section>

            <section className="bg-surface border border-card rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <Route className="w-4 h-4 text-primary" />
                <h2 className="font-semibold">Routing And Risk</h2>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <RateBar label="Route coverage" value={percent(summary.routeCovered, summary.total)} tone="primary" />
                <RateBar label="Escalation rate" value={percent(summary.escalated, summary.total)} tone="warning" />
                <RateBar label="Privacy/safety risk rate" value={percent(summary.privacyOrSafetyRisk, summary.total)} tone="error" />
                <RateBar label="Low confidence rate" value={percent(summary.lowConfidence, summary.total)} tone="warning" />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Metric label="Avg missing info" value={summary.averageMissingInfo} suffix="" />
                <Metric label="Avg follow-ups" value={summary.averageFollowUps} suffix="" />
              </div>
            </section>

	            <section className="grid gap-4 lg:grid-cols-2">
	              <DistributionPanel title="Issue Types" rows={distributions.issueTypes} />
	              <DistributionPanel title="Affected Areas" rows={distributions.affectedAreas} />
	              <DistributionPanel title="Severity" rows={distributions.severities} />
	              <DistributionPanel title="Resolution Modes" rows={distributions.resolutionModes} />
	              <DistributionPanel title="Ticket States" rows={distributions.ticketStates} />
	              <DistributionPanel title="Review Deadlines" rows={distributions.reviewDeadlines} />
	              <DistributionPanel title="Reply Gate" rows={distributions.replyGateDecisions} />
	              <DistributionPanel title="Queues" rows={distributions.queues} />
	            </section>
          </div>

          <aside className="space-y-4">
            <section className="bg-surface border border-card rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <ShieldAlert className="w-4 h-4 text-warning" />
                <h2 className="font-semibold">Health Signals</h2>
              </div>
              <div className="space-y-2">
                {health.map((signal) => (
                  <HealthSignal key={signal.label} {...signal} />
                ))}
              </div>
            </section>

            <section className="bg-surface border border-card rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <Clock className="w-4 h-4 text-primary" />
                <h2 className="font-semibold">Last 7 Days</h2>
              </div>
              <div className="space-y-2">
                {recentTrend.map((row) => (
                  <TrendBar key={row.label} row={row} max={recentTrendMax} />
                ))}
              </div>
            </section>

            <section className="bg-surface border border-card rounded-xl p-4">
              <h2 className="font-semibold">Latest Eval</h2>
              {latestEval ? (
                <div className="mt-3 space-y-2">
                  <p className="text-xs text-text-muted">
                    {formatTimeAgo(latestEval.created_at)} · {latestEval.summary.total_cases} cases
                  </p>
                  <Metric label="Valid structured output" value={latestEval.summary.valid_structured_output_rate} />
                  {Boolean(latestEval.summary.reviewed_ground_truth_cases) && (
                    <Metric label="Reviewed label cases" value={latestEval.summary.reviewed_ground_truth_cases || 0} suffix="" />
                  )}
                  {Boolean(latestEval.summary.reviewed_ground_truth_cases) && (
                    <Metric label="Owner accuracy" value={latestEval.summary.owner_accuracy || 0} />
                  )}
                  {Boolean(latestEval.summary.reviewed_ground_truth_cases) && (
                    <Metric label="Route accuracy" value={latestEval.summary.route_queue_accuracy || 0} />
                  )}
                  {Boolean(latestEval.summary.failure_action_count) && (
                    <Metric
                      label="Failure actions"
                      value={latestEval.summary.failure_action_count || 0}
                      suffix=""
                      tone={(latestEval.summary.high_priority_failure_actions || 0) > 0 ? 'error' : 'warning'}
                    />
                  )}
                  {Boolean(latestEval.summary.failure_action_count) && (
                    <Metric
                      label="Profile routing fixes"
                      value={latestEval.summary.profile_routing_action_count || 0}
                      suffix=""
                      tone={(latestEval.summary.profile_routing_action_count || 0) > 0 ? 'warning' : 'success'}
                    />
                  )}
                  {evalActionSummary.total > 0 && (
                    <Metric label="Action history" value={evalActionSummary.total} suffix="" tone={evalActionSummary.open > 0 ? 'warning' : 'success'} />
                  )}
                  {evalActionSummary.total > 0 && (
                    <Metric label="Open actions" value={evalActionSummary.open} suffix="" tone={evalActionSummary.open > 0 ? 'warning' : 'success'} />
                  )}
                  {evalActionSummary.total > 0 && (
                    <Metric label="Accepted repairs" value={evalActionSummary.accepted} suffix="" tone={evalActionSummary.accepted > 0 ? 'primary' : 'default'} />
                  )}
                  {evalActionSummary.accepted > 0 && (
                    <Metric label="Fixed repairs" value={evalActionSummary.fixedAccepted} suffix="" tone={evalActionSummary.fixedAccepted === evalActionSummary.accepted ? 'success' : 'default'} />
                  )}
                  {evalActionSummary.accepted > 0 && (
                    <Metric label="Blocking repairs" value={evalActionSummary.blockingAccepted} suffix="" tone={evalActionSummary.blockingAccepted > 0 ? 'error' : 'success'} />
                  )}
                  {evalActionSummary.accepted > 0 && (
                    <Metric label="Needs regression" value={evalActionSummary.needsRegression} suffix="" tone={evalActionSummary.needsRegression > 0 ? 'warning' : 'success'} />
                  )}
                  <Metric label="Forbidden response violations" value={evalViolationCount(latestEval.summary)} suffix="" tone={evalViolationCount(latestEval.summary) > 0 ? 'error' : 'success'} />
                  <Metric label="Avg latency" value={formatLatencySeconds(latestEval.summary.average_latency_ms)} suffix="s" />
                </div>
              ) : (
                <p className="mt-2 text-sm text-text-muted">No eval summary found.</p>
              )}
            </section>
          </aside>
        </div>
        )}
      </main>
    </div>
  );
}

function buildStatsSummary(reports: TriageReportListItem[]): StatsSummary {
  const total = reports.length;
  const ticketSpineReady = reports.filter((item) => item.ticket).length;
  const activeTickets = reports.filter((item) => item.ticket && item.ticket.state !== 'resolved').length;
  const resolvedTickets = reports.filter((item) => item.ticket?.state === 'resolved').length;
  const slaBreached = reports.filter((item) =>
    item.ticket?.sla?.first_response_breached ||
    item.ticket?.sla?.human_review_breached ||
    item.ticket?.sla?.escalation_breached
  ).length;
  const slaDueSoon = reports.filter((item) => item.ticket?.review_control.deadline_status === 'due_soon').length;
  const routeGaps = reports.filter((item) => item.ticket?.review_control.route_correction_required).length;
  const deflectionEligible = reports.filter((item) => isDeflectionEligible(item)).length;
  const aiHandled = reports.filter((item) => item.report.resolution_status === 'ai_replied' || reportResolutionMode(item) === 'answer_now').length;
  const waitingCustomer = reports.filter((item) => item.report.resolution_status === 'waiting_customer' || reportResolutionMode(item) === 'ask_follow_up').length;
  const confirmationNeeded = reports.filter((item) =>
    item.report.reply_gate?.customer_confirmation_required ||
    item.report.requires_customer_confirmation ||
    item.latest_review?.customer_confirmation_needed
  ).length;
  const autoSendEligible = reports.filter((item) => replyGateDecision(item) === 'auto_send_eligible').length;
  const draftForHuman = reports.filter((item) => replyGateDecision(item) === 'draft_for_human').length;
  const blockedReplies = reports.filter((item) => replyGateDecision(item) === 'blocked').length;
  const confirmedResolved = reports.filter((item) => item.latest_review?.confirmed_resolution_outcome === 'resolved').length;
  const notResolved = reports.filter((item) =>
    item.latest_review?.confirmed_resolution_outcome === 'not_resolved' ||
    item.latest_review?.confirmed_resolution_outcome === 'reopened' ||
    item.latest_review?.confirmed_resolution_outcome === 'human_takeover'
  ).length;
  const falseDeflections = reports.filter((item) => item.latest_review?.false_deflection).length;
  const needsHuman = reports.filter((item) =>
    item.report.escalation_required ||
    reportResolutionMode(item) === 'needs_human' ||
    reportResolutionMode(item) === 'needs_investigation' ||
    reportResolutionMode(item) === 'blocked'
  ).length;
  const needsReview = reports.filter((item) => item.report.human_review_status === 'pending' && !item.latest_review).length;
  const reviewed = reports.filter((item) => Boolean(item.latest_review)).length;
  const escalated = reports.filter((item) => item.report.escalation_required).length;
  const criticalHigh = reports.filter((item) => item.report.severity === 'critical' || item.report.severity === 'high').length;
  const investigations = reports.filter((item) => Boolean(item.latest_investigation)).length;
  const investigationsReady = reports.filter((item) => item.latest_investigation?.status === 'queued_for_investigation').length;
  const investigationsNeedClarification = reports.filter((item) => item.latest_investigation?.status === 'needs_customer_clarification').length;
  const investigationsNeedHuman = reports.filter((item) => item.latest_investigation?.status === 'needs_human_engineer').length;
  const investigationsBlocked = reports.filter((item) =>
    item.latest_investigation?.status === 'forbidden_for_engineering_agent' ||
    item.latest_investigation?.status === 'not_engineering_issue' ||
    item.latest_investigation?.status === 'duplicate_known_issue'
  ).length;
  const lowConfidence = reports.filter((item) => item.report.confidence === 'low').length;
  const privacyOrSafetyRisk = reports.filter((item) => item.report.privacy_or_data_risk || item.report.trust_or_safety_risk).length;
  const evidenceBacked = reports.filter((item) => item.retrieval_quality?.evidence_backed).length;
  const routeCovered = reports.filter((item) => item.report.support_route).length;
  const averageMissingInfo = average(reports.map((item) => item.report.missing_information.length));
  const averageFollowUps = average(reports.map((item) => item.report.follow_up_questions.length));
  const currentSchema = reports.filter((item) => hasCurrentReportSchema(item)).length;
  const legacySchema = total - currentSchema;
  const missingRoute = reports.filter((item) => !item.report.support_route).length;
  const missingReplyGate = reports.filter((item) => !item.report.reply_gate).length;
  const missingReplayInput = reports.filter((item) => !item.report.replay_input).length;

  return {
    total,
    ticketSpineReady,
    activeTickets,
    resolvedTickets,
    slaBreached,
    slaDueSoon,
    routeGaps,
    deflectionEligible,
    aiHandled,
    waitingCustomer,
    confirmationNeeded,
    autoSendEligible,
    draftForHuman,
    blockedReplies,
    confirmedResolved,
    notResolved,
    falseDeflections,
    needsHuman,
    needsReview,
    reviewed,
    escalated,
    criticalHigh,
    investigations,
    investigationsReady,
    investigationsNeedClarification,
    investigationsNeedHuman,
    investigationsBlocked,
    lowConfidence,
    privacyOrSafetyRisk,
    evidenceBacked,
    routeCovered,
    averageMissingInfo,
    averageFollowUps,
    currentSchema,
    legacySchema,
    missingRoute,
    missingReplyGate,
    missingReplayInput,
  };
}

function buildDistributions(reports: TriageReportListItem[]) {
  return {
    issueTypes: countBy(reports, (item) => item.report.issue_type),
    affectedAreas: countBy(reports, (item) => item.report.affected_area),
    severities: countBy(reports, (item) => item.report.severity),
    resolutionModes: countBy(reports, (item) => reportResolutionMode(item)),
    ticketStates: countBy(reports, (item) => item.ticket?.state || 'no_ticket_spine'),
    reviewDeadlines: countBy(reports, (item) => item.ticket?.review_control.deadline_status || 'no_review_control'),
    replyGateDecisions: countBy(reports, (item) => replyGateDecision(item)),
    queues: countBy(reports, (item) => item.report.support_route?.queue.name || 'No route'),
  };
}

function buildRecentTrend(reports: TriageReportListItem[]): TrendRow[] {
  const formatter = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - (6 - index));
    return date;
  });

  return days.map((day) => {
    const next = new Date(day);
    next.setDate(next.getDate() + 1);
    const value = reports.filter((item) => {
      const created = new Date(item.created_at);
      return created >= day && created < next;
    }).length;
    return { label: formatter.format(day), value };
  });
}

function buildEvalActionSummary(evals: EvalSummary[]): EvalActionSummary {
  const actions = buildEvalFailureActionHistory(evals);
  const checklist = buildEvalReleaseChecklist(evals, actions);

  return {
    total: actions.length,
    open: checklist.open_failure_actions,
    accepted: checklist.accepted_failure_actions,
    dismissed: checklist.dismissed_failure_actions,
    highPriority: actions.filter((action) => action.severity === 'high').length,
    profileRouting: actions.filter((action) => action.layer === 'profile_routing').length,
    latest: evals[0]?.failure_actions?.length || 0,
    fixedAccepted: checklist.fixed_accepted_actions,
    blockingAccepted: checklist.blocking_accepted_actions,
    needsRegression: checklist.needs_regression_actions,
  };
}

function buildHealthSignals(summary: StatsSummary, total: number, latestEval?: EvalSummary, evalActions?: EvalActionSummary) {
  return [
    {
      label: 'Deflection path',
      value: `${percent(summary.deflectionEligible, total)}% can handle`,
      detail: `${summary.confirmedResolved} confirmed resolved, ${summary.falseDeflections} false deflections`,
      tone: percent(summary.deflectionEligible, total) >= 30 ? 'success' as const : 'default' as const,
    },
    {
      label: 'Reply gate',
      value: `${summary.autoSendEligible} auto-ready`,
      detail: `${summary.draftForHuman} drafts need review, ${summary.blockedReplies} blocked`,
      tone: summary.falseDeflections > 0 ? 'warning' as const : 'default' as const,
    },
    {
      label: 'Outcome quality',
      value: `${summary.confirmedResolved} resolved`,
      detail: `${summary.confirmationNeeded} still need customer confirmation`,
      tone: summary.falseDeflections > 0 || summary.notResolved > summary.confirmedResolved ? 'warning' as const : 'success' as const,
    },
    {
      label: 'Human-required load',
      value: `${summary.needsHuman} human`,
      detail: `${percent(summary.needsHuman, total)}% cannot be fully resolved by AI`,
      tone: summary.needsHuman > total * 0.4 ? 'warning' as const : 'default' as const,
    },
    {
      label: 'Review backlog',
      value: `${summary.needsReview} pending`,
      detail: `${percent(summary.needsReview, total)}% of reports need review`,
      tone: summary.needsReview > 10 ? 'warning' as const : 'success' as const,
    },
    {
      label: 'Review SLA',
      value: `${summary.slaBreached} breached`,
      detail: `${summary.slaDueSoon} due soon, ${summary.routeGaps} route gaps`,
      tone: summary.slaBreached > 0 ? 'error' as const : summary.slaDueSoon > 0 || summary.routeGaps > 0 ? 'warning' as const : 'success' as const,
    },
    {
      label: 'Escalation load',
      value: `${summary.escalated} escalated`,
      detail: `${percent(summary.escalated, total)}% escalation rate`,
      tone: summary.escalated > total * 0.4 ? 'warning' as const : 'default' as const,
    },
    {
      label: 'Engineering readiness',
      value: `${summary.investigationsReady} ready`,
      detail: `${summary.investigationsNeedClarification} need clarification, ${summary.investigationsNeedHuman} need human engineer`,
      tone: summary.investigationsNeedHuman > 0 || summary.investigationsBlocked > 0 ? 'warning' as const : 'default' as const,
    },
    {
      label: 'Evidence coverage',
      value: `${percent(summary.evidenceBacked, total)}% backed`,
      detail: `${summary.evidenceBacked} reports have matched retrieval evidence`,
      tone: percent(summary.evidenceBacked, total) >= 80 ? 'success' as const : 'warning' as const,
    },
    {
      label: 'Schema coverage',
      value: `${percent(summary.currentSchema, total)}% current`,
      detail: `${summary.legacySchema} reports still use legacy or fallback-derived fields`,
      tone: summary.legacySchema === 0 ? 'success' as const : 'warning' as const,
    },
    {
      label: 'Eval safety',
      value: latestEval ? `${evalActions?.open || 0} open` : 'No eval',
      detail: latestEval
        ? `${evalActions?.fixedAccepted || 0} fixed repairs, ${evalActions?.blockingAccepted || 0} blocking, ${evalActions?.needsRegression || 0} need regression, ${evalViolationCount(latestEval.summary)} violations`
        : 'Run evals to populate this signal',
      tone: latestEval &&
        evalViolationCount(latestEval.summary) === 0 &&
        !(evalActions?.open || 0) &&
        !(evalActions?.blockingAccepted || 0) &&
        !(evalActions?.needsRegression || 0)
        ? 'success' as const
        : 'warning' as const,
    },
  ];
}

function countBy(reports: TriageReportListItem[], keyFn: (item: TriageReportListItem) => string): CountRow[] {
  const counts = new Map<string, number>();
  for (const item of reports) {
    const key = keyFn(item) || 'Unknown';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
}

function percent(value: number, total: number): number {
  if (!total) return 0;
  return Math.round((value / total) * 1000) / 10;
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10;
}

function formatLatencySeconds(milliseconds: number): number {
  if (!Number.isFinite(milliseconds)) return 0;
  return Math.round((milliseconds / 1000) * 10) / 10;
}

function formatLiveTimestamp(value: Date | null): string {
  if (!value) return 'Waiting for first update';
  return `Updated ${value.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`;
}

function toneClass(tone: Tone): string {
  return {
    default: 'border-card bg-surface text-text-secondary',
    primary: 'border-primary/20 bg-primary/10 text-primary',
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    error: 'border-error/30 bg-error/10 text-error',
  }[tone];
}

function barFillClass(tone: Tone): string {
  return {
    default: 'bg-text-muted',
    primary: 'bg-primary',
    success: 'bg-success',
    warning: 'bg-warning',
    error: 'bg-error',
  }[tone];
}

function StatsLoadingState() {
  return (
    <div className="space-y-4" aria-label="Loading stats">
      <section className="bg-surface border border-card rounded-xl p-4">
        <div className="h-4 w-44 rounded bg-card animate-pulse" />
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-2">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="h-16 rounded-lg bg-card animate-pulse" />
          ))}
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <div className="h-64 rounded-xl bg-surface border border-card animate-pulse" />
          <div className="h-64 rounded-xl bg-surface border border-card animate-pulse" />
        </div>
        <div className="h-80 rounded-xl bg-surface border border-card animate-pulse" />
      </div>
    </div>
  );
}

function Metric({ label, value, suffix = '%', tone = 'default' }: { label: string; value: number; suffix?: string; tone?: Tone }) {
  return (
    <div className={`rounded-lg border px-3 py-2 ${toneClass(tone)}`}>
      <div className="text-sm font-semibold">{value}{suffix}</div>
      <div className="text-[11px] leading-tight text-current/75">{label}</div>
    </div>
  );
}

function RateBar({ label, value, tone = 'default' }: { label: string; value: number; tone?: Tone }) {
  const clampedValue = Math.max(0, Math.min(value, 100));
  return (
    <div className="rounded-xl border border-card bg-surface p-3">
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-text-muted">{value}%</span>
      </div>
      <div className="mt-2 h-2 rounded-full bg-card overflow-hidden">
        <div className={`h-full rounded-full ${barFillClass(tone)}`} style={{ width: `${clampedValue}%` }} />
      </div>
    </div>
  );
}

function DistributionPanel({ title, rows }: { title: string; rows: CountRow[] }) {
  const max = Math.max(...rows.map((row) => row.value), 1);
  return (
    <div className="bg-surface border border-card rounded-xl p-4">
      <h2 className="font-semibold mb-3">{title}</h2>
      <div className="space-y-2">
        {rows.length === 0 ? (
          <p className="text-sm text-text-muted">No data yet.</p>
        ) : rows.map((row) => (
          <div key={row.label}>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate text-text-secondary">{row.label}</span>
              <span className="text-text-muted">{row.value}</span>
            </div>
            <div className="mt-1 h-1.5 rounded-full bg-card overflow-hidden">
              <div className="h-full rounded-full bg-primary/60" style={{ width: `${(row.value / max) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function HealthSignal({ label, value, detail, tone }: { label: string; value: string; detail: string; tone: Tone }) {
  const Icon = tone === 'warning' || tone === 'error' ? AlertTriangle : CheckCircle;
  return (
    <div className="rounded-xl border border-card bg-surface p-3">
      <div className="flex items-start gap-2">
        <div className={`rounded-lg border p-1.5 ${toneClass(tone)}`}>
          <Icon className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <div className="text-sm font-medium">{label}</div>
          <div className="text-sm text-text-secondary">{value}</div>
          <div className="mt-1 text-xs leading-5 text-text-muted">{detail}</div>
        </div>
      </div>
    </div>
  );
}

function TrendBar({ row, max }: { row: TrendRow; max: number }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-text-secondary">{row.label}</span>
        <span className="text-text-muted">{row.value}</span>
      </div>
      <div className="mt-1 h-2 rounded-full bg-card overflow-hidden">
        <div className="h-full rounded-full bg-primary/60" style={{ width: `${(row.value / max) * 100}%` }} />
      </div>
    </div>
  );
}
