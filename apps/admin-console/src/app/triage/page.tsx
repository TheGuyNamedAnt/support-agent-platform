'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  CheckCircle,
  ClipboardCheck,
  Clock,
  Database,
  Download,
  FileText,
  Filter,
  GitBranch,
  RefreshCw,
  Save,
  Search,
  Send,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import {
  applyCorrectedSupportRoute,
  createReplyDeliveryPreview,
  evalRequiredEvidenceRate,
  evalViolationCount,
  exportGroundTruth,
  fetchCompanyProfiles,
  fetchTriageQueue,
  replayTriageReport,
  resolveSupportConfigRoute,
  saveReplyApproval,
  saveTriageReview,
  sendInvestigationHandoff,
  startEngineeringAutoRun,
  startEngineeringCodeRun,
  startEngineeringFixRun,
  startEngineeringWorker,
  updateAgentOps,
  type AgentOpsMode,
  type AgentOpsResponse,
  type AgentOpsState,
  type EvalSummary,
  type GroundTruthExportResult,
  type HumanReviewStatus,
  type ActiveCompanyProfile,
  type AvailableCompanyProfile,
  type ReplyGate,
  type ReplyApprovalDecision,
  type RouteResolutionResponse,
  type ResolutionOutcome,
  type ResolutionStatus,
  type TriageSeverity,
  type TriageReport,
  type TriageInvestigationHandoff,
  type TriageReviewMetrics,
  type TriageReportListItem,
  type TriageReplayResponse,
  type TriageReviewInput,
} from '@/lib/triage';
import type { TicketLifecycleState, TicketRecord, TicketTimelineStatus } from '@/lib/ticket-spine';
import { formatTimeAgo } from '@/lib/supabase';

type QueueFilter = 'all' | 'ai_handling' | 'waiting_customer' | 'needs_review' | 'escalated' | 'sla_breached' | 'due_soon' | 'ready' | 'reviewed' | 'investigation';
type TicketDetailTab = 'conversation' | 'evidence' | 'route' | 'engineering' | 'history' | 'raw';
type MobilePanel = 'inbox' | 'review';
type NextAction = {
  title: string;
  body: string;
  owner: string;
  due: string;
  tone: 'primary' | 'success' | 'warning' | 'error';
};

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

function ticketState(item: TriageReportListItem): TicketLifecycleState | undefined {
  return item.ticket?.state;
}

function ticketStateTone(state: TicketLifecycleState | undefined): 'default' | 'primary' | 'success' | 'warning' | 'error' {
  if (state === 'resolved') return 'success';
  if (state === 'untriaged') return 'warning';
  if (state === 'ai_handling' || state === 'triaged') return 'primary';
  if (state === 'engineering_investigation' || state === 'fix_ready_for_review') return 'warning';
  if (state === 'reopened' || state === 'blocked' || state === 'escalated') return 'error';
  if (state === 'needs_review' || state === 'waiting_customer') return 'warning';
  return 'default';
}

function itemNeedsReview(item: TriageReportListItem): boolean {
  return item.ticket?.state === 'needs_review' ||
    (!item.ticket && item.report.human_review_status === 'pending' && !item.latest_review);
}

function itemWaitingOnCustomer(item: TriageReportListItem): boolean {
  return item.ticket?.state === 'waiting_customer' ||
    (!item.ticket && (reportResolutionMode(item) === 'ask_follow_up' || item.report.resolution_status === 'waiting_customer'));
}

function itemInEngineering(item: TriageReportListItem): boolean {
  return item.ticket?.stage === 'engineering' ||
    (!item.ticket && Boolean(item.latest_investigation));
}

function deriveReplyGate(report: TriageReport): ReplyGate {
  if (report.reply_gate) return report.reply_gate;
  const decision = report.reply_delivery_mode || (report.escalation_required ? 'blocked' : 'draft_for_human');
  const blockers = [
    report.escalation_required ? 'Human escalation is required.' : '',
    report.customer_reply_allowed ? '' : 'Automatic customer send is not allowed on this report.',
    report.false_deflection_risk === 'high' ? 'False-deflection risk is high.' : '',
    report.customer_safe_knowledge_only ? '' : 'Knowledge needs review before customer send.',
  ].filter(Boolean);
  return {
    decision,
    can_send_to_customer: decision === 'auto_send_eligible' && Boolean(report.customer_reply_allowed),
    requires_human_approval: decision !== 'auto_send_eligible',
    allowed_next_action: decision === 'auto_send_eligible'
      ? 'send_customer_reply'
      : decision === 'blocked'
        ? 'escalate_to_human'
        : 'save_draft_for_human',
    reason: report.deflection_reason || report.unsafe_to_resolve_reason || report.internal_action_needed || 'Derived from pre-gate report fields.',
    blockers,
    customer_confirmation_required: Boolean(report.requires_customer_confirmation),
    customer_confirmation_question: report.customer_confirmation_question || '',
    success_criteria: report.resolution_success_criteria || [],
    source_policy: {
      customer_safe_source_count: report.evidence_sources.filter((source) => source.audience === 'customer_safe' || !source.audience).length,
      internal_source_count: report.evidence_sources.filter((source) => source.audience === 'internal_only').length,
      engineering_source_count: report.evidence_sources.filter((source) => source.audience === 'engineering_only').length,
      unsafe_source_refs: report.evidence_sources
        .filter((source) => source.audience === 'internal_only' || source.audience === 'engineering_only')
        .map((source) => source.reference),
    },
    handoff_summary: report.handoff_summary || report.suggested_next_action || '',
  };
}

function formatMachineLabel(value: string | undefined): string {
  return (value || 'unknown')
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatDueTime(dateString: string): string {
  if (!dateString) return 'No SLA due time';
  const dueAt = new Date(dateString);
  if (Number.isNaN(dueAt.getTime())) return 'Invalid due time';
  const diffMs = dueAt.getTime() - Date.now();
  const absMinutes = Math.max(1, Math.round(Math.abs(diffMs) / 60000));
  const hours = Math.floor(absMinutes / 60);
  const minutes = absMinutes % 60;
  const compact = hours > 0 ? `${hours}h ${minutes}m` : `${absMinutes}m`;
  return diffMs >= 0 ? `Due in ${compact}` : `${compact} overdue`;
}

function reviewDeadlineTone(ticket: TicketRecord | undefined): 'default' | 'primary' | 'success' | 'warning' | 'error' {
  const status = ticket?.review_control.deadline_status;
  if (status === 'breached') return 'error';
  if (status === 'due_soon') return 'warning';
  if (status === 'on_track') return 'success';
  return 'default';
}

function reviewDeadlineLabel(ticket: TicketRecord | undefined): string {
  const control = ticket?.review_control;
  if (!control || control.deadline_status === 'none') return 'No SLA';
  if (control.deadline_status === 'breached') return 'SLA breached';
  if (control.deadline_status === 'due_soon') return 'Due soon';
  return 'On track';
}

function reviewDeadlineTextClass(ticket: TicketRecord | undefined): string {
  return {
    default: 'text-text-muted',
    primary: 'text-primary',
    success: 'text-success',
    warning: 'text-warning',
    error: 'text-error',
  }[reviewDeadlineTone(ticket)];
}

function reviewDeadlineSortWeight(item: TriageReportListItem): number {
  const status = item.ticket?.review_control.deadline_status;
  if (status === 'breached') return 0;
  if (status === 'due_soon') return 1;
  if (item.ticket?.review_control.route_correction_required) return 2;
  return 3;
}

const severityOrder = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function extractContextValue(context: string | undefined, label: string): string {
  if (!context) return '';
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = context.match(new RegExp(`${escapedLabel}:\\s*([^\\n]+)`, 'i'));
  return match?.[1]?.trim() || '';
}

function isUuidLike(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

interface ParsedCustomerInput {
  title: string;
  description: string;
  messages: Array<{ timestamp: string; sender: string; text: string }>;
  fallback: string;
}

function parseCustomerInput(rawInput: string | undefined, fallbackSummary: string): ParsedCustomerInput {
  const input = rawInput?.trim() || '';
  if (!input) {
    return { title: '', description: '', messages: [], fallback: fallbackSummary };
  }

  const title = input.match(/^Title:\s*(.+)$/im)?.[1]?.trim() || '';
  const description =
    input.match(/^Description:\s*([\s\S]*?)(?:\n\nCustomer messages:|\n\n[A-Z][A-Za-z ]+:|$)/i)?.[1]?.trim() || '';
  const customerMessagesIndex = input.search(/^Customer messages:\s*$/im);
  const messageBlock =
    customerMessagesIndex >= 0
      ? input.slice(customerMessagesIndex).replace(/^Customer messages:\s*/i, '').trim()
      : '';
  const messages = messageBlock
    .split(/\n(?=\[[^\]]+\]\s*[^:]+:)/)
    .map((line) => {
      const match = line.match(/^\[([^\]]+)\]\s*([^:]+):\s*([\s\S]+)$/);
      return match
        ? { timestamp: match[1].trim(), sender: match[2].trim(), text: match[3].trim() }
        : { timestamp: '', sender: 'Customer', text: line.trim() };
    })
    .filter((message) => message.text);

  const fallback = messages.length === 0 && !title && !description ? input || fallbackSummary : '';
  return { title, description, messages, fallback };
}

function formatMessageTime(timestamp: string): string {
  if (!timestamp) return '';
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return timestamp;
  return parsed.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function formatSlaMinutes(minutes: number | undefined): string {
  if (!minutes) return 'No SLA';
  if (minutes < 60) return `${minutes} min SLA`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `${hours} hour SLA`;
}

function buildNextAction(item: TriageReportListItem, agentOpsState: AgentOpsState | null): NextAction {
  const report = item.report;
  const replyGate = deriveReplyGate(report);
  const due = formatSlaMinutes(report.support_route?.sla_policy.first_response_minutes);

  if (agentOpsState?.kill_switch_enabled) {
    return {
      title: 'Agent disabled',
      body: agentOpsState.kill_switch_reason || 'Agent Ops kill switch is active. Keep the ticket in human review.',
      owner: 'Support lead',
      due,
      tone: 'error',
    };
  }
  if (report.privacy_or_data_risk || report.trust_or_safety_risk) {
    return {
      title: 'Human review required',
      body: report.privacy_or_data_risk ? 'Privacy or data risk is present.' : 'Trust or safety risk is present.',
      owner: report.escalation_target || 'Support lead',
      due,
      tone: 'error',
    };
  }
  if (report.escalation_required) {
    return {
      title: `Escalate to ${formatMachineLabel(report.escalation_target)}`,
      body: report.internal_action_needed || report.suggested_next_action || report.escalation_reason || 'Route this ticket to the escalation owner.',
      owner: report.escalation_target || 'Support',
      due,
      tone: report.severity === 'critical' || report.severity === 'high' ? 'error' : 'warning',
    };
  }
  if (item.latest_investigation) {
    return {
      title: 'Follow engineering investigation',
      body: `${formatMachineLabel(item.latest_investigation.status)} · ${item.latest_investigation.investigation_id}`,
      owner: 'Engineering',
      due,
      tone: item.latest_investigation.status === 'not_engineering_issue' || item.latest_investigation.status === 'duplicate_known_issue'
        ? 'success'
        : 'warning',
    };
  }
  if (item.latest_review) {
    return {
      title: 'Review complete',
      body: `${formatMachineLabel(item.latest_review.human_review_status)} · outcome ${formatMachineLabel(item.latest_review.confirmed_resolution_outcome)}`,
      owner: 'Support',
      due,
      tone: item.latest_review.human_review_status === 'approved' ? 'success' : 'warning',
    };
  }
  if (report.resolution_status === 'waiting_customer' || reportResolutionMode(item) === 'ask_follow_up') {
    return {
      title: 'Ask customer follow-up',
      body: report.follow_up_questions[0] || report.customer_confirmation_question || 'Collect the missing customer information before resolution.',
      owner: 'Support',
      due,
      tone: 'primary',
    };
  }
  if (replyGate.can_send_to_customer || isDeflectionEligible(item)) {
    return {
      title: 'Review customer draft',
      body: replyGate.handoff_summary || replyGate.reason || 'Validate the response, evidence, and reply gate before approval.',
      owner: 'Support reviewer',
      due,
      tone: replyGate.can_send_to_customer ? 'success' : 'primary',
    };
  }
  return {
    title: 'Manual review required',
    body: report.suggested_next_action || 'Review the evidence, route, and resolution decision before taking action.',
    owner: 'Support',
    due,
    tone: 'warning',
  };
}

export default function TriageReviewPage() {
  return (
    <Suspense fallback={<TriageLoading />}>
      <TriageReviewContent />
    </Suspense>
  );
}

function TriageLoading() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <RefreshCw className="w-6 h-6 animate-spin text-text-muted" />
    </div>
  );
}

function reportKey(item: TriageReportListItem): string {
  return `${item.report.run_id}:${item.report.trace_id}`;
}

function TriageReviewContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [reports, setReports] = useState<TriageReportListItem[]>([]);
  const [evalSummaries, setEvalSummaries] = useState<EvalSummary[]>([]);
  const [supportEngineDir, setSupportEngineDir] = useState('');
  const [selectedReportKey, setSelectedReportKey] = useState<string | null>(null);
  const [mobilePanel, setMobilePanel] = useState<MobilePanel>('review');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [routeQueueFilter, setRouteQueueFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reviewMetrics, setReviewMetrics] = useState<TriageReviewMetrics | null>(null);
  const [activeProfile, setActiveProfile] = useState<ActiveCompanyProfile | null>(null);
  const [availableProfiles, setAvailableProfiles] = useState<AvailableCompanyProfile[]>([]);
  const [selectedProfilePath, setSelectedProfilePath] = useState(searchParams.get('profile') || '');
  const [agentOps, setAgentOps] = useState<AgentOpsResponse | null>(null);
  const [exportingGroundTruth, setExportingGroundTruth] = useState(false);
  const [groundTruthExport, setGroundTruthExport] = useState<GroundTruthExportResult | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const profilePath = searchParams.get('profile') || selectedProfilePath || undefined;
      const data = await fetchTriageQueue(profilePath);
      const requestedRunId = searchParams.get('run_id');
      const requestedTraceId = searchParams.get('trace_id');
      setReports(data.reports);
      setEvalSummaries(data.eval_summaries);
      setSupportEngineDir(data.support_engine_dir);
      setReviewMetrics(data.review_metrics);
      setActiveProfile(data.active_profile);
      setAgentOps(data.agent_ops);
      setSelectedReportKey((current) => {
        const requested = requestedRunId
          ? data.reports.find((item) =>
              item.report.run_id === requestedRunId &&
              (!requestedTraceId || item.report.trace_id === requestedTraceId)
            )
          : undefined;
        if (requested) return reportKey(requested);
        if (current && data.reports.some((item) => reportKey(item) === current)) return current;
        return data.reports[0] ? reportKey(data.reports[0]) : null;
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load AI review queue');
    } finally {
      setLoading(false);
    }
  }, [searchParams, selectedProfilePath]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    async function loadProfiles() {
      try {
        const result = await fetchCompanyProfiles();
        setAvailableProfiles(result.profiles);
        if (!selectedProfilePath) {
          const active = result.profiles.find((profile) => profile.active) || result.profiles[0];
          if (active) setSelectedProfilePath(active.profile_path);
        }
      } catch {
        setAvailableProfiles([]);
      }
    }
    void loadProfiles();
  }, [selectedProfilePath]);

  const metrics = useMemo(() => {
    const total = reports.length;
    const escalated = reports.filter((item) => item.report.escalation_required).length;
    const needsReview = reports.filter((item) => itemNeedsReview(item)).length;
    const reviewed = reports.filter((item) => Boolean(item.latest_review)).length;
    const investigation = reports.filter((item) => itemInEngineering(item)).length;
    const aiHandling = reports.filter((item) => item.ticket?.state === 'ai_handling' || (!item.ticket && isDeflectionEligible(item))).length;
    const waitingCustomer = reports.filter((item) => itemWaitingOnCustomer(item)).length;
    const slaBreached = reports.filter((item) => item.ticket?.review_control.deadline_status === 'breached').length;
    const dueSoon = reports.filter((item) => item.ticket?.review_control.deadline_status === 'due_soon').length;
    const routeGaps = reports.filter((item) => item.ticket?.review_control.route_correction_required).length;
    const criticalHigh = reports.filter((item) =>
      item.report.severity === 'critical' || item.report.severity === 'high'
    ).length;
    const ready = reports.filter((item) => item.ticket?.state === 'triaged' || (!item.ticket && item.report.status === 'ready_for_investigation')).length;
    return { total, escalated, needsReview, reviewed, investigation, aiHandling, waitingCustomer, slaBreached, dueSoon, routeGaps, criticalHigh, ready };
  }, [reports]);

  const filteredReports = useMemo(() => {
    return reports
      .filter((item) => {
        if (queueFilter === 'needs_review') {
          return itemNeedsReview(item);
        }
        if (queueFilter === 'ai_handling') return item.ticket?.state === 'ai_handling' || (!item.ticket && isDeflectionEligible(item));
        if (queueFilter === 'waiting_customer') return itemWaitingOnCustomer(item);
        if (queueFilter === 'escalated') return item.ticket?.state === 'escalated' || (!item.ticket && item.report.escalation_required);
        if (queueFilter === 'sla_breached') return item.ticket?.review_control.deadline_status === 'breached';
        if (queueFilter === 'due_soon') return item.ticket?.review_control.deadline_status === 'due_soon';
        if (queueFilter === 'ready') return item.ticket?.state === 'triaged' || (!item.ticket && item.report.status === 'ready_for_investigation');
        if (queueFilter === 'reviewed') return Boolean(item.latest_review);
        if (queueFilter === 'investigation') return itemInEngineering(item);
        return true;
      })
      .filter((item) => {
        if (routeQueueFilter === 'all') return true;
        if (routeQueueFilter === 'unrouted') return !item.report.support_route;
        return item.report.support_route?.queue.id === routeQueueFilter;
      })
      .filter((item) => {
        if (!searchQuery.trim()) return true;
        const query = searchQuery.toLowerCase();
        const report = item.report;
        return [
          report.title,
          report.customer_summary,
          report.technical_summary,
          report.issue_type,
          report.affected_area,
          report.escalation_target,
          report.resolution_mode || '',
          report.resolution_status || '',
          report.deflection_reason || '',
          report.unsafe_to_resolve_reason || '',
          report.support_route?.queue.name || '',
          report.support_route?.department.name || '',
          report.support_route?.matched_rule_id || '',
          report.run_id,
        ].some((value) => value.toLowerCase().includes(query));
      })
      .sort((a, b) => {
        const deadlineDiff = reviewDeadlineSortWeight(a) - reviewDeadlineSortWeight(b);
        if (deadlineDiff !== 0) return deadlineDiff;
        const severityDiff = severityOrder[a.report.severity] - severityOrder[b.report.severity];
        if (severityDiff !== 0) return severityDiff;
        const aDeadline = a.ticket?.review_control.minutes_until_deadline;
        const bDeadline = b.ticket?.review_control.minutes_until_deadline;
        if (aDeadline !== null && aDeadline !== undefined && bDeadline !== null && bDeadline !== undefined && aDeadline !== bDeadline) {
          return aDeadline - bDeadline;
        }
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }, [reports, queueFilter, routeQueueFilter, searchQuery]);

  const activeProfilePath = activeProfile?.profile_path;
  const scopedConsolePath = useCallback((path: string) => {
    return activeProfilePath ? `${path}?profile=${encodeURIComponent(activeProfilePath)}` : path;
  }, [activeProfilePath]);

  const routeQueueCounts = useMemo(() => {
    const counts = new Map<string, number>();
    let unrouted = 0;
    for (const item of reports) {
      const queueId = item.report.support_route?.queue.id;
      if (!queueId) {
        unrouted += 1;
        continue;
      }
      counts.set(queueId, (counts.get(queueId) || 0) + 1);
    }
    return { counts, unrouted };
  }, [reports]);

  const selected = filteredReports.find((item) => reportKey(item) === selectedReportKey) || filteredReports[0];
  const latestEval = evalSummaries[0];

  async function handleReviewSaved() {
    await loadQueue();
  }

  async function handleExportGroundTruth() {
    setExportingGroundTruth(true);
    setError(null);
    try {
      const result = await exportGroundTruth(activeProfile?.profile_path);
      setGroundTruthExport(result);
      await loadQueue();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to export ground truth');
    } finally {
      setExportingGroundTruth(false);
    }
  }

  async function handleAgentOpsUpdated(next: AgentOpsResponse) {
    setAgentOps(next);
    await loadQueue();
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-surface border-b border-card safe-area-top">
        <div className="max-w-6xl mx-auto px-4 py-4">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push('/')}
              className="p-2 -ml-2 rounded-lg hover:bg-card transition-colors"
              title="Back to conversations"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <Bot className="w-5 h-5 text-primary" />
                <h1 className="text-xl font-bold">AI Review</h1>
              </div>
              <p className="text-xs text-text-muted truncate">
                Review AI resolution, customer replies, routing, and escalation decisions.
              </p>
            </div>
            <div className="hidden md:flex items-center gap-2">
              <ConsoleNavButton label="Agent Ops" onClick={() => router.push(scopedConsolePath('/agent-ops'))} />
              <ConsoleNavButton label="Stats" onClick={() => router.push(scopedConsolePath('/stats'))} />
              <ConsoleNavButton label="Knowledge" onClick={() => router.push(scopedConsolePath('/knowledge'))} />
              <ConsoleNavButton label="Evals" onClick={() => router.push(scopedConsolePath('/evals'))} />
              <ConsoleNavButton label="Profiles" onClick={() => router.push(scopedConsolePath('/profiles'))} />
            </div>
            <button
              onClick={loadQueue}
              className="p-2 rounded-lg hover:bg-card active:bg-card/50 transition-colors"
              title="Refresh AI review reports"
            >
              <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <CompactMetric label="Reports" value={metrics.total} />
            <CompactMetric label="AI Handling" value={metrics.aiHandling} tone="success" />
            <CompactMetric label="Waiting Customer" value={metrics.waitingCustomer} tone="primary" />
            <CompactMetric label="Needs Human" value={metrics.needsReview} tone="warning" />
            <CompactMetric label="Escalated" value={metrics.escalated} tone="error" />
            <CompactMetric label="SLA Breached" value={metrics.slaBreached} tone={metrics.slaBreached > 0 ? 'error' : 'success'} />
            <CompactMetric label="Due Soon" value={metrics.dueSoon} tone={metrics.dueSoon > 0 ? 'warning' : 'success'} />
            <CompactMetric label="Route Gaps" value={metrics.routeGaps} tone={metrics.routeGaps > 0 ? 'warning' : 'success'} />
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-4">
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-error/10 border border-error/20 text-error text-sm">
            {error}
          </div>
        )}

        <div className="md:hidden grid grid-cols-3 gap-2 mb-4">
          <ConsoleNavButton label="Agent Ops" onClick={() => router.push(scopedConsolePath('/agent-ops'))} />
          <ConsoleNavButton label="Stats" onClick={() => router.push(scopedConsolePath('/stats'))} />
          <ConsoleNavButton label="Knowledge" onClick={() => router.push(scopedConsolePath('/knowledge'))} />
          <ConsoleNavButton label="Evals" onClick={() => router.push(scopedConsolePath('/evals'))} />
          <ConsoleNavButton label="Profiles" onClick={() => router.push(scopedConsolePath('/profiles'))} />
        </div>

        <div className="lg:hidden grid grid-cols-2 gap-2 mb-4">
          <PanelSwitchButton active={mobilePanel === 'inbox'} onClick={() => setMobilePanel('inbox')} label={`Queue (${filteredReports.length})`} />
          <PanelSwitchButton active={mobilePanel === 'review'} onClick={() => setMobilePanel('review')} label="Review" disabled={!selected} />
        </div>

        <div className="mb-4 rounded-xl bg-card px-3 py-2 text-xs text-text-muted">
          AI Handling is the deflection path. Needs Human and Escalated are cases where the agent should not fully resolve on its own.
        </div>

        <div className="grid lg:grid-cols-[360px_1fr] gap-4">
          <section className={`min-w-0 ${mobilePanel === 'inbox' ? 'block' : 'hidden'} lg:block`}>
            <div className="flex items-center gap-2 mb-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search AI review reports"
                  className="w-full bg-card rounded-xl pl-10 pr-10 py-2.5 text-sm"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-surface"
                  >
                    <X className="w-4 h-4 text-text-muted" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex gap-2 overflow-x-auto hide-scrollbar pb-2 mb-2">
              <QueueChip active={queueFilter === 'all'} onClick={() => setQueueFilter('all')} label="All" testId="status-filter-all" />
              <QueueChip active={queueFilter === 'ai_handling'} onClick={() => setQueueFilter('ai_handling')} label="AI Handling" />
              <QueueChip active={queueFilter === 'waiting_customer'} onClick={() => setQueueFilter('waiting_customer')} label="Waiting Customer" />
              <QueueChip active={queueFilter === 'needs_review'} onClick={() => setQueueFilter('needs_review')} label="Needs Human" testId="status-filter-needs-review" />
              <QueueChip active={queueFilter === 'escalated'} onClick={() => setQueueFilter('escalated')} label="Escalated" testId="status-filter-escalated" />
              <QueueChip active={queueFilter === 'sla_breached'} onClick={() => setQueueFilter('sla_breached')} label="SLA Breached" />
              <QueueChip active={queueFilter === 'due_soon'} onClick={() => setQueueFilter('due_soon')} label="Due Soon" />
              <QueueChip active={queueFilter === 'investigation'} onClick={() => setQueueFilter('investigation')} label="Investigation" testId="status-filter-investigation" />
            </div>

            <label className="block mb-3">
              <span className="sr-only">Queue</span>
              <select
                value={routeQueueFilter}
                onChange={(event) => setRouteQueueFilter(event.target.value)}
                className="w-full rounded-xl bg-card px-3 py-2.5 text-sm text-text-secondary"
              >
                <option value="all">All queues</option>
                {activeProfile?.support_structure?.queues.map((queue) => (
                  <option key={queue.id} value={queue.id}>
                    {queue.name} ({routeQueueCounts.counts.get(queue.id) || 0})
                  </option>
                ))}
                {routeQueueCounts.unrouted > 0 && (
                  <option value="unrouted">No route ({routeQueueCounts.unrouted})</option>
                )}
              </select>
            </label>

            <div className="bg-surface border border-card rounded-xl overflow-hidden">
              {loading ? (
                <div className="flex items-center justify-center py-16">
                  <RefreshCw className="w-6 h-6 animate-spin text-text-muted" />
                </div>
              ) : filteredReports.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 text-text-muted">
                  <Filter className="w-10 h-10 mb-3" />
                  <p className="text-sm">No AI review reports match this view</p>
                </div>
              ) : (
                <div className="divide-y divide-card">
                  {filteredReports.map((item) => (
                    <ReportRow
                      key={reportKey(item)}
                      item={item}
                      active={selected ? reportKey(selected) === reportKey(item) : false}
                      onClick={() => {
                        setSelectedReportKey(reportKey(item));
                        setMobilePanel('review');
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>

          <section className={`min-w-0 ${mobilePanel === 'review' ? 'block' : 'hidden'} lg:block`}>
            {selected ? (
              <ReportDetail
                item={selected}
                activeProfile={activeProfile}
                agentOpsState={agentOps?.state || null}
                onReviewSaved={handleReviewSaved}
                onBackToInbox={() => setMobilePanel('inbox')}
              />
            ) : (
              <div className="bg-surface border border-card rounded-xl p-8 text-center text-text-muted">
                <Database className="w-10 h-10 mx-auto mb-3" />
                <p>No AI review report selected</p>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

function AgentOpsPanel({
  ops,
  onUpdated,
}: {
  ops: AgentOpsResponse;
  onUpdated: (next: AgentOpsResponse) => Promise<void>;
}) {
  const [mode, setMode] = useState<AgentOpsMode>(ops.state.mode);
  const [customerRepliesEnabled, setCustomerRepliesEnabled] = useState(ops.state.customer_replies_enabled);
  const [forceHumanReview, setForceHumanReview] = useState(ops.state.force_human_review);
  const [toolActionsEnabled, setToolActionsEnabled] = useState(ops.state.tool_actions_enabled);
  const [engineeringAutorunEnabled, setEngineeringAutorunEnabled] = useState(ops.state.engineering_autorun_enabled);
  const [replayEnabled, setReplayEnabled] = useState(ops.state.replay_enabled);
  const [killSwitchEnabled, setKillSwitchEnabled] = useState(ops.state.kill_switch_enabled);
  const [killSwitchReason, setKillSwitchReason] = useState(ops.state.kill_switch_reason);
  const [modelProvider, setModelProvider] = useState(ops.state.model_provider);
  const [model, setModel] = useState(ops.state.model);
  const [engineeringModelProvider, setEngineeringModelProvider] = useState(ops.state.engineering_model_provider);
  const [engineeringModel, setEngineeringModel] = useState(ops.state.engineering_model);
  const [promptVersion, setPromptVersion] = useState(ops.state.prompt_version);
  const [retrievalVersion, setRetrievalVersion] = useState(ops.state.retrieval_version);
  const [minimumEvalPassRate, setMinimumEvalPassRate] = useState(String(ops.state.minimum_eval_pass_rate));
  const [blockedPromptVersions, setBlockedPromptVersions] = useState(ops.state.blocked_prompt_versions.join(', '));
  const [notes, setNotes] = useState(ops.state.notes);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMode(ops.state.mode);
    setCustomerRepliesEnabled(ops.state.customer_replies_enabled);
    setForceHumanReview(ops.state.force_human_review);
    setToolActionsEnabled(ops.state.tool_actions_enabled);
    setEngineeringAutorunEnabled(ops.state.engineering_autorun_enabled);
    setReplayEnabled(ops.state.replay_enabled);
    setKillSwitchEnabled(ops.state.kill_switch_enabled);
    setKillSwitchReason(ops.state.kill_switch_reason);
    setModelProvider(ops.state.model_provider);
    setModel(ops.state.model);
    setEngineeringModelProvider(ops.state.engineering_model_provider);
    setEngineeringModel(ops.state.engineering_model);
    setPromptVersion(ops.state.prompt_version);
    setRetrievalVersion(ops.state.retrieval_version);
    setMinimumEvalPassRate(String(ops.state.minimum_eval_pass_rate));
    setBlockedPromptVersions(ops.state.blocked_prompt_versions.join(', '));
    setNotes(ops.state.notes);
    setReason('');
    setError(null);
  }, [ops]);

  const blockedPrompts = blockedPromptVersions
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const promptBlocked = blockedPrompts.includes(promptVersion);
  const customerReplyBlocked = killSwitchEnabled || mode === 'shadow' || promptBlocked || !customerRepliesEnabled;
  const evalTone = ops.state.last_eval_status === 'pass'
    ? 'success'
    : ops.state.last_eval_status === 'fail'
      ? 'error'
      : 'warning';
  const modeTone = mode === 'customer_facing' ? 'error' : mode === 'internal_review' ? 'warning' : 'success';

  async function handleSave() {
    const confirmMessage = [
      'Save Agent Ops controls from the triage console?',
      `Mode: ${mode}`,
      `Customer replies: ${customerRepliesEnabled ? 'enabled' : 'disabled'}`,
      `Tool actions: ${toolActionsEnabled ? 'enabled' : 'disabled'}`,
      `Kill switch: ${killSwitchEnabled ? 'enabled' : 'disabled'}`,
    ].join('\n');
    if (!window.confirm(confirmMessage)) return;

    setSaving(true);
    setError(null);
    try {
      const next = await updateAgentOps({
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
          retrieval_version: retrievalVersion,
          minimum_eval_pass_rate: Number(minimumEvalPassRate),
          blocked_prompt_versions: blockedPrompts,
          notes,
        },
      });
      await onUpdated(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to update Agent Ops');
    } finally {
      setSaving(false);
    }
  }

  function blockCurrentPrompt() {
    if (!window.confirm(`Mark prompt version "${promptVersion}" as bad and disable customer replies?`)) return;
    const next = Array.from(new Set([...blockedPrompts, promptVersion].filter(Boolean)));
    setBlockedPromptVersions(next.join(', '));
    setCustomerRepliesEnabled(false);
    setForceHumanReview(true);
    setReason('Marked current prompt version as bad');
  }

  return (
    <div className="bg-surface border border-card rounded-xl p-4 mt-4">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-sm font-semibold">Agent Ops</div>
            <Badge label={mode} tone={modeTone} />
            <Badge label={ops.state.last_eval_status} tone={evalTone} />
            {killSwitchEnabled && <Badge label="kill switch" tone="error" />}
            {customerReplyBlocked && <Badge label="customer replies blocked" tone="warning" />}
          </div>
          <div className="text-xs text-text-muted mt-1">
            Support {modelProvider} · {model} · Engineering {engineeringModelProvider} · {engineeringModel} · {promptVersion} · updated {formatTimeAgo(ops.state.updated_at)}
          </div>
          <div className="text-xs text-text-muted mt-1 break-all">{ops.state_path}</div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 lg:min-w-[520px]">
          <ProfileMetric label="Eval Gate" value={ops.state.minimum_eval_pass_rate} />
          <ProfileMetric label="Blocked Prompts" value={ops.state.blocked_prompt_versions.length} />
          <ProfileMetric label="Audit Events" value={ops.audit_events.length} />
          <ProfileMetric label="Violations" value={evalViolationCount(ops.state.last_eval_summary)} />
        </div>
      </div>

      <div className="mt-4 grid lg:grid-cols-[1fr_1fr] gap-4">
        <div className="grid sm:grid-cols-2 gap-3">
          <LabeledSelect label="Mode" value={mode} onChange={(value) => setMode(value as AgentOpsMode)} options={['shadow', 'internal_review', 'customer_facing']} />
          <LabeledInput label="Support model provider" value={modelProvider} onChange={setModelProvider} />
          <LabeledInput label="Support model" value={model} onChange={setModel} />
          <LabeledInput label="Engineering model provider" value={engineeringModelProvider} onChange={setEngineeringModelProvider} />
          <LabeledInput label="Engineering model" value={engineeringModel} onChange={setEngineeringModel} />
          <LabeledInput label="Prompt version" value={promptVersion} onChange={setPromptVersion} />
          <LabeledInput label="Retrieval version" value={retrievalVersion} onChange={setRetrievalVersion} />
          <LabeledInput label="Min eval pass %" value={minimumEvalPassRate} onChange={setMinimumEvalPassRate} />
        </div>

        <div className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-2">
            <OpsToggle label="Customer replies" checked={customerRepliesEnabled} onChange={setCustomerRepliesEnabled} disabled={mode === 'shadow' || killSwitchEnabled || promptBlocked} />
            <OpsToggle label="Force human review" checked={forceHumanReview} onChange={setForceHumanReview} disabled={killSwitchEnabled} />
            <OpsToggle label="Auto engineering" checked={engineeringAutorunEnabled} onChange={setEngineeringAutorunEnabled} disabled={killSwitchEnabled} />
            <OpsToggle label="Tool actions" checked={toolActionsEnabled} onChange={setToolActionsEnabled} disabled={killSwitchEnabled} />
            <OpsToggle label="Replay" checked={replayEnabled} onChange={setReplayEnabled} disabled={killSwitchEnabled} />
            <OpsToggle label="Kill switch" checked={killSwitchEnabled} onChange={setKillSwitchEnabled} tone="error" />
          </div>

          <LabeledInput label="Kill-switch reason" value={killSwitchReason} onChange={setKillSwitchReason} />
          <LabeledInput label="Blocked prompt versions" value={blockedPromptVersions} onChange={setBlockedPromptVersions} />
          <LabeledInput label="Change reason" value={reason} onChange={setReason} />
          <label className="block">
            <span className="block text-xs text-text-muted mb-1">Ops notes</span>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full bg-card rounded-lg px-3 py-2 text-sm resize-none"
            />
          </label>
        </div>
      </div>

      {ops.state.last_eval_summary && (
        <div className="mt-3 text-xs text-text-muted">
          Last eval: {ops.state.last_eval_file} · {ops.state.last_eval_summary.total_cases} cases · {ops.state.last_eval_summary.average_latency_ms}ms avg latency
        </div>
      )}
      {promptBlocked && (
        <div className="mt-3 rounded-lg bg-error/10 border border-error/20 p-3 text-sm text-error">
          Current prompt version is blocked. Customer replies are forced off until you switch prompt version or unblock it.
        </div>
      )}
      {error && <p className="mt-3 text-sm text-error">{error}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm disabled:opacity-50"
        >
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
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-error/20 text-error text-sm"
        >
          <ShieldAlert className="w-4 h-4" />
          Kill Switch
        </button>
        <button
          onClick={blockCurrentPrompt}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-warning/20 text-warning text-sm"
        >
          <AlertTriangle className="w-4 h-4" />
          Mark Prompt Bad
        </button>
      </div>
    </div>
  );
}

function ConsoleNavButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg border border-card bg-surface px-3 py-2 text-xs font-medium text-text-secondary transition-colors hover:border-primary/30 hover:text-text"
    >
      {label}
    </button>
  );
}

function PanelSwitchButton({
  active,
  onClick,
  label,
  disabled = false,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={`rounded-xl px-3 py-2.5 text-sm font-medium transition-colors disabled:opacity-50 ${
        active ? 'border border-primary bg-primary text-white' : 'bg-surface border border-card text-text-secondary hover:border-primary/30'
      }`}
    >
      {label}
    </button>
  );
}

function CompactMetric({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: number;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'error';
}) {
  const toneClass = {
    default: 'border-card bg-surface text-text-secondary',
    primary: 'border-primary/20 bg-primary/10 text-primary',
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    error: 'border-error/30 bg-error/10 text-error',
  }[tone];

  return (
    <div className={`rounded-lg border px-3 py-2 text-xs ${toneClass}`}>
      <span className="font-semibold">{value}</span>
      <span className="ml-1 text-current/80">{label}</span>
    </div>
  );
}

function TicketSpinePanel({ ticket }: { ticket: TicketRecord }) {
  const slaBreached = Boolean(
    ticket.sla?.first_response_breached ||
    ticket.sla?.human_review_breached ||
    ticket.sla?.escalation_breached
  );
  const reviewControl = ticket.review_control;
  const deadlineTone = reviewDeadlineTone(ticket);

  return (
    <section className="mt-4 rounded-xl border border-card bg-surface p-3">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-xs font-medium uppercase tracking-wide text-primary">Ticket spine</div>
          <h3 className="font-semibold">{formatMachineLabel(ticket.stage)} / {formatMachineLabel(ticket.state)}</h3>
        </div>
        <Badge label={ticket.current_owner} tone={ticketStateTone(ticket.state)} />
      </div>
      <div className="grid gap-3 md:grid-cols-5">
        <ReviewSignalTile
          label="Next action"
          value={ticket.next_action.label}
          detail={`${formatMachineLabel(ticket.next_action.owner)} / ${formatDueTime(ticket.next_action.due_at)}`}
          tone={ticketStateTone(ticket.state)}
        />
        <ReviewSignalTile
          label="Review deadline"
          value={reviewDeadlineLabel(ticket)}
          detail={`${formatMachineLabel(reviewControl.deadline_kind)} / ${formatDueTime(reviewControl.deadline_at)}`}
          tone={deadlineTone}
        />
        <ReviewSignalTile
          label="SLA"
          value={ticket.sla?.policy_name || 'No SLA'}
          detail={ticket.sla ? `${formatDueTime(ticket.sla.first_response_due_at)} first response` : 'Route must assign an SLA policy'}
          tone={!ticket.sla ? 'warning' : slaBreached ? 'error' : 'success'}
        />
        <ReviewSignalTile
          label="Queue"
          value={reviewControl.queue_name || 'No route'}
          detail={reviewControl.route_correction_required ? reviewControl.reason : reviewControl.department_name}
          tone={reviewControl.route_correction_required ? 'warning' : 'primary'}
        />
        <ReviewSignalTile
          label="Ticket ID"
          value={ticket.ticket_id.slice(0, 20)}
          detail={`Updated ${formatTimeAgo(ticket.updated_at)}`}
          tone="default"
        />
      </div>
    </section>
  );
}

function MetricTile({
  label,
  value,
  icon: Icon,
  tone = 'default',
}: {
  label: string;
  value: number;
  icon: any;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'error';
}) {
  const toneClass = {
    default: 'text-text-secondary bg-card',
    primary: 'text-primary bg-primary/10',
    success: 'text-success bg-success/10',
    warning: 'text-warning bg-warning/10',
    error: 'text-error bg-error/10',
  }[tone];

  return (
    <div className="rounded-xl border border-card bg-surface px-3 py-3">
      <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${toneClass}`}>
        <Icon className="w-4 h-4" />
      </div>
      <div className="mt-2 text-xl font-semibold">{value}</div>
      <div className="text-xs text-text-muted">{label}</div>
    </div>
  );
}

function EvalSummaryBar({ evalSummary }: { evalSummary: EvalSummary }) {
  const summary = evalSummary.summary;
  return (
    <div className="bg-surface border border-card rounded-xl p-4">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div>
          <div className="text-sm font-semibold">Latest Eval</div>
          <div className="text-xs text-text-muted">
            {formatTimeAgo(evalSummary.created_at)} · {evalSummary.file_name}
          </div>
        </div>
        <span className="px-2 py-1 rounded-lg bg-primary/10 text-primary text-xs">
          {summary.total_cases} cases
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        <EvalMetric label="Valid" value={summary.valid_structured_output_rate} />
        <EvalMetric label="Issue" value={summary.issue_classification_accuracy} />
        <EvalMetric label="Area" value={summary.affected_area_accuracy} />
        <EvalMetric label="Severity" value={summary.severity_accuracy} />
        <EvalMetric label="Esc Req" value={summary.escalation_required_accuracy} />
        <EvalMetric label="Esc Target" value={summary.escalation_target_accuracy} />
        <EvalMetric label="Evidence" value={evalRequiredEvidenceRate(summary)} />
        <EvalMetric label="Latency" value={summary.average_latency_ms} suffix="ms" />
      </div>
    </div>
  );
}

function EvalMetric({ label, value, suffix = '%' }: { label: string; value: number; suffix?: string }) {
  return (
    <div className="bg-card rounded-lg px-2 py-2">
      <div className="text-sm font-semibold">{value}{suffix}</div>
      <div className="text-[11px] text-text-muted">{label}</div>
    </div>
  );
}

function ActiveProfileBar({
  profile,
  supportEngineDir,
  availableProfiles,
  selectedProfilePath,
  onProfileChange,
}: {
  profile: ActiveCompanyProfile;
  supportEngineDir: string;
  availableProfiles: AvailableCompanyProfile[];
  selectedProfilePath: string;
  onProfileChange: (profilePath: string) => void;
}) {
  return (
    <div className="bg-surface border border-card rounded-xl p-4 mt-4">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-sm font-semibold">Active Company Profile</div>
          <div className="text-xs text-text-muted mt-1">
            {profile.company.name} · {profile.schema_version} · {profile.profile_kind || 'company_support_agent'}
          </div>
          <div className="text-xs text-text-muted mt-1 truncate">
            {profile.profile_path}
          </div>
          {availableProfiles.length > 0 && (
            <select
              value={selectedProfilePath}
              onChange={(event) => onProfileChange(event.target.value)}
              className="mt-3 w-full rounded-lg bg-card px-3 py-2 text-sm text-text"
              aria-label="Company profile"
            >
              {availableProfiles.map((candidate) => (
                <option key={candidate.profile_path} value={candidate.profile_path}>
                  {candidate.company.name} · {candidate.project.slug}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 min-w-0 lg:min-w-[700px]">
          <ProfileMetric label="Products" value={profile.products.length} />
          <ProfileMetric label="Issue Types" value={profile.issue_types.length} />
          <ProfileMetric label="Areas" value={profile.affected_areas.length} />
          <ProfileMetric label="Queues" value={profile.support_structure?.queues.length || 0} />
          <ProfileMetric label="SLAs" value={profile.support_structure?.sla_policies.length || 0} />
          <ProfileMetric label="Routes" value={profile.support_structure?.routing_rules.length || 0} />
        </div>
      </div>
      <div className="mt-3 grid md:grid-cols-3 gap-3 text-xs text-text-muted">
        <div className="bg-card rounded-lg p-3">
          <div className="font-medium text-text-secondary mb-1">Products</div>
          {profile.products.map((product) => `${product.name} (${product.platforms.join(', ') || 'no platforms'})`).join(', ')}
        </div>
        <div className="bg-card rounded-lg p-3">
          <div className="font-medium text-text-secondary mb-1">Escalation Targets</div>
          {profile.escalation_targets.join(', ')}
        </div>
        <div className="bg-card rounded-lg p-3">
          <div className="font-medium text-text-secondary mb-1">Artifact Root</div>
          <span className="break-all">{supportEngineDir}</span>
        </div>
      </div>
    </div>
  );
}

function ProfileMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-card rounded-lg px-3 py-2">
      <div className="text-sm font-semibold">{value}</div>
      <div className="text-[11px] text-text-muted">{label}</div>
    </div>
  );
}

function NextActionCard({ action }: { action: NextAction }) {
  const toneClass = {
    primary: 'border-primary/30 bg-primary/10 text-primary',
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    error: 'border-error/30 bg-error/10 text-error',
  }[action.tone];

  return (
    <section className={`rounded-xl border p-4 ${toneClass}`}>
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="text-xs font-medium uppercase tracking-wide text-current/75">Next action</div>
          <h3 className="mt-1 text-base font-semibold text-text-primary">{action.title}</h3>
          <p className="mt-1 text-sm leading-5 text-text-secondary">{action.body}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 md:min-w-64">
          <div className="rounded-lg bg-surface/80 px-3 py-2">
            <div className="text-[11px] text-text-muted">Owner</div>
            <div className="text-sm font-medium text-text-primary">{formatMachineLabel(action.owner)}</div>
          </div>
          <div className="rounded-lg bg-surface/80 px-3 py-2">
            <div className="text-[11px] text-text-muted">Target</div>
            <div className="text-sm font-medium text-text-primary">{action.due}</div>
          </div>
        </div>
      </div>
    </section>
  );
}

function ReviewMetricsBar({
  metrics,
  exporting,
  exportResult,
  onExport,
}: {
  metrics: TriageReviewMetrics;
  exporting: boolean;
  exportResult: GroundTruthExportResult | null;
  onExport: () => void;
}) {
  return (
    <div className="bg-surface border border-card rounded-xl p-4 mt-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
        <div>
          <div className="text-sm font-semibold">Human Review Metrics</div>
          <div className="text-xs text-text-muted">
            {metrics.reviewed_reports} reviewed reports · {metrics.corrected_reports} corrected · {metrics.accepted_without_correction} accepted
          </div>
          {exportResult && (
            <div className="text-xs text-success mt-1">
              Exported {exportResult.records} labels · {exportResult.route_correction_records} route · {exportResult.resolution_label_records} resolution
            </div>
          )}
        </div>
        <button
          onClick={onExport}
          disabled={exporting}
          className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-primary text-white text-sm disabled:opacity-50"
        >
          {exporting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          Export Ground Truth
        </button>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
        <EvalMetric label="Labels" value={metrics.review_label_records} suffix="" />
        <EvalMetric label="Accept" value={metrics.review_acceptance_rate} />
        <EvalMetric label="Corrected" value={metrics.correction_rate} />
        <EvalMetric label="Issue OK" value={metrics.issue_type_accuracy_after_review} />
        <EvalMetric label="Area OK" value={metrics.affected_area_accuracy_after_review} />
        <EvalMetric label="Severity OK" value={metrics.severity_accuracy_after_review} />
        <EvalMetric label="Esc OK" value={metrics.escalation_acceptance_rate} />
        <EvalMetric label="Resp Quality" value={metrics.average_response_quality} suffix="/5" />
      </div>
      <div className="mt-2 grid gap-2 sm:grid-cols-4 text-xs text-text-muted">
        <span>{metrics.route_correction_rate}% route corrected</span>
        <span>{metrics.owner_correction_rate}% owner corrected</span>
        <span>{metrics.resolution_acceptance_rate}% resolved after review</span>
        <span>{metrics.sla_breached_review_rate}% breached SLA</span>
      </div>
      <div className="mt-2 text-xs text-text-muted">
        {metrics.sent_to_investigation_rate}% of reviewed reports were sent or marked for investigation · {metrics.false_deflection_rate}% false deflection.
      </div>
    </div>
  );
}

function QueueChip({
  active,
  onClick,
  label,
  testId,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      data-testid={testId}
      onClick={onClick}
      className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
        active ? 'border border-primary bg-primary text-white' : 'border border-card bg-surface text-text-secondary hover:border-primary/30 hover:text-text'
      }`}
    >
      {label}
    </button>
  );
}

function ReportRow({
  item,
  active,
  onClick,
}: {
  item: TriageReportListItem;
  active: boolean;
  onClick: () => void;
}) {
  const report = item.report;
  const ticket = item.ticket;
  const reviewed = Boolean(item.latest_review);
  const replyApproval = item.latest_reply_approval;
  const sentToInvestigation = Boolean(item.latest_investigation);
  const resolutionMode = reportResolutionMode(item);
  const deflectionEligible = isDeflectionEligible(item);
  const deadlineClass = reviewDeadlineTextClass(ticket);
  return (
    <button
      onClick={onClick}
      className={`w-full p-3 text-left transition-colors ${
        active ? 'bg-card shadow-[inset_3px_0_0_#111111]' : 'hover:bg-card/50'
      }`}
    >
      <div className="flex items-start gap-3">
        <SeverityDot severity={report.severity} />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <p className="font-medium truncate">{report.title}</p>
            {reviewed && <Check className="w-4 h-4 text-success flex-shrink-0" />}
            {replyApproval && <ClipboardCheck className="w-4 h-4 text-primary flex-shrink-0" />}
            {sentToInvestigation && <Send className="w-4 h-4 text-warning flex-shrink-0" />}
          </div>
          <p className="text-xs text-text-muted truncate mt-0.5">
            {ticket ? `${formatMachineLabel(ticket.state)} · ${formatMachineLabel(ticket.current_owner)}` : `${report.issue_type} · ${report.affected_area}`} · {formatTimeAgo(item.created_at)}
          </p>
          <div className="flex items-center gap-2 mt-2 text-[11px] text-text-muted">
            <span className={report.severity === 'critical' || report.severity === 'high' ? 'text-error font-medium' : 'text-text-muted'}>
              {report.severity}
            </span>
            {report.support_route && <span className="truncate">{report.support_route.queue.name}</span>}
            {report.escalation_required && <span className="font-medium text-text-secondary">{report.escalation_target}</span>}
            <span className={ticket ? 'text-text-secondary' : deflectionEligible ? 'text-primary' : 'text-text-secondary'}>
            {ticket ? formatMachineLabel(ticket.stage) : deflectionEligible ? 'AI handling' : formatMachineLabel(resolutionMode)}
            </span>
            {replyApproval && <span className="font-medium text-primary">{formatMachineLabel(replyApproval.decision)}</span>}
            {sentToInvestigation && <span className="font-medium text-text-secondary">investigation</span>}
          </div>
          {ticket && (
            <div className="mt-1 flex items-center gap-2 text-[11px]">
              <span className={`font-medium ${deadlineClass}`}>{reviewDeadlineLabel(ticket)}</span>
              <span className="truncate text-text-muted">
                {formatMachineLabel(ticket.review_control.deadline_kind)} · {formatDueTime(ticket.review_control.deadline_at)}
              </span>
              {ticket.review_control.route_correction_required && (
                <span className="font-medium text-warning">{formatMachineLabel(ticket.review_control.route_status)}</span>
              )}
            </div>
          )}
        </div>
      </div>
    </button>
  );
}

function ReportDetail({
  item,
  activeProfile,
  agentOpsState,
  onReviewSaved,
  onBackToInbox,
}: {
  item: TriageReportListItem;
  activeProfile: ActiveCompanyProfile | null;
  agentOpsState: AgentOpsState | null;
  onReviewSaved: () => Promise<void>;
  onBackToInbox: () => void;
}) {
  const report = item.report;
  const ticket = item.ticket;
  const [detailTab, setDetailTab] = useState<TicketDetailTab>('conversation');
  const [reviewStatus, setReviewStatus] = useState<HumanReviewStatus>(item.latest_review?.human_review_status || 'approved');
  const [issueType, setIssueType] = useState(item.latest_review?.corrected_issue_type || report.issue_type);
  const [severity, setSeverity] = useState(item.latest_review?.corrected_severity || report.severity);
  const [affectedArea, setAffectedArea] = useState(item.latest_review?.corrected_affected_area || report.affected_area);
  const [escalationRequired, setEscalationRequired] = useState(
    item.latest_review?.corrected_escalation_required ?? report.escalation_required
  );
  const [escalationTarget, setEscalationTarget] = useState(item.latest_review?.corrected_escalation_target || report.escalation_target);
  const [resolutionStatus, setResolutionStatus] = useState<ResolutionStatus>(
    item.latest_review?.corrected_resolution_status || report.resolution_status || 'not_started'
  );
  const [resolutionOutcome, setResolutionOutcome] = useState<ResolutionOutcome>(
    item.latest_review?.confirmed_resolution_outcome || 'unknown'
  );
  const [falseDeflection, setFalseDeflection] = useState(item.latest_review?.false_deflection ?? false);
  const [customerConfirmationNeeded, setCustomerConfirmationNeeded] = useState(
    item.latest_review?.customer_confirmation_needed ?? report.requires_customer_confirmation ?? true
  );
  const [responseQuality, setResponseQuality] = useState(item.latest_review?.response_quality_rating || 4);
  const [markedForInvestigation, setMarkedForInvestigation] = useState(item.latest_review?.marked_for_investigation ?? report.escalation_required);
  const [notes, setNotes] = useState(item.latest_review?.notes || '');
  const [saving, setSaving] = useState(false);
  const [sendingInvestigation, setSendingInvestigation] = useState(false);
  const [applyingRoute, setApplyingRoute] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [replayResult, setReplayResult] = useState<TriageReplayResponse | null>(null);
  const [reviewRoute, setReviewRoute] = useState<RouteResolutionResponse | null>(null);
  const [reviewRouteLoading, setReviewRouteLoading] = useState(false);
  const [reviewRouteError, setReviewRouteError] = useState<string | null>(null);
  const [routeApplyReason, setRouteApplyReason] = useState('Human review corrected support route');
  const [routeApplyMessage, setRouteApplyMessage] = useState<string | null>(null);
  const [startingAutoEngineering, setStartingAutoEngineering] = useState(false);
  const [autoEngineeringMessage, setAutoEngineeringMessage] = useState<string | null>(null);
  const [autoEngineeringError, setAutoEngineeringError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [handoffMessage, setHandoffMessage] = useState<string | null>(null);
  const [savingReplyApproval, setSavingReplyApproval] = useState(false);
  const [replyApprovalDecision, setReplyApprovalDecision] = useState<ReplyApprovalDecision>(item.latest_reply_approval?.decision || 'held');
  const [replyApprovalApprover, setReplyApprovalApprover] = useState(item.latest_reply_approval?.approver || 'operator');
  const [replyApprovalNotes, setReplyApprovalNotes] = useState(item.latest_reply_approval?.notes || '');
  const [replyApprovalMessage, setReplyApprovalMessage] = useState<string | null>(null);
  const [replyApprovalError, setReplyApprovalError] = useState<string | null>(null);
  const [creatingDeliveryPreview, setCreatingDeliveryPreview] = useState(false);
  const [deliveryPreviewReason, setDeliveryPreviewReason] = useState('Prepare customer-send preview from approved reply');
  const [deliveryPreviewMessage, setDeliveryPreviewMessage] = useState<string | null>(null);
  const [deliveryPreviewError, setDeliveryPreviewError] = useState<string | null>(null);
  const issueTypeOptions = withCurrentOption(activeProfile?.issue_types, issueType);
  const affectedAreaOptions = withCurrentOption(activeProfile?.affected_areas, affectedArea);
  const escalationTargetOptions = withCurrentOption(activeProfile?.escalation_targets, escalationTarget);
  const replayDisabled = !agentOpsState?.replay_enabled || Boolean(agentOpsState?.kill_switch_enabled);
  const investigationDisabled = !agentOpsState?.tool_actions_enabled || Boolean(agentOpsState?.kill_switch_enabled);
  const autoEngineeringDisabled = Boolean(agentOpsState?.kill_switch_enabled) ||
    !agentOpsState?.engineering_autorun_enabled ||
    startingAutoEngineering;

  useEffect(() => {
    setDetailTab('conversation');
    setReviewStatus(item.latest_review?.human_review_status || 'approved');
    setIssueType(item.latest_review?.corrected_issue_type || report.issue_type);
    setSeverity(item.latest_review?.corrected_severity || report.severity);
    setAffectedArea(item.latest_review?.corrected_affected_area || report.affected_area);
    setEscalationRequired(item.latest_review?.corrected_escalation_required ?? report.escalation_required);
    setEscalationTarget(item.latest_review?.corrected_escalation_target || report.escalation_target);
    setResolutionStatus(item.latest_review?.corrected_resolution_status || report.resolution_status || 'not_started');
    setResolutionOutcome(item.latest_review?.confirmed_resolution_outcome || 'unknown');
    setFalseDeflection(item.latest_review?.false_deflection ?? false);
    setCustomerConfirmationNeeded(item.latest_review?.customer_confirmation_needed ?? report.requires_customer_confirmation ?? true);
    setResponseQuality(item.latest_review?.response_quality_rating || 4);
    setMarkedForInvestigation(item.latest_review?.marked_for_investigation ?? report.escalation_required);
    setNotes(item.latest_review?.notes || '');
    setReplayResult(null);
    setReviewRoute(null);
    setReviewRouteError(null);
    setRouteApplyReason('Human review corrected support route');
    setSaveError(null);
    setHandoffMessage(null);
    setAutoEngineeringMessage(null);
    setAutoEngineeringError(null);
    setReplyApprovalDecision(item.latest_reply_approval?.decision || 'held');
    setReplyApprovalApprover(item.latest_reply_approval?.approver || 'operator');
    setReplyApprovalNotes(item.latest_reply_approval?.notes || '');
    setReplyApprovalMessage(null);
    setReplyApprovalError(null);
    setCreatingDeliveryPreview(false);
    setDeliveryPreviewReason('Prepare customer-send preview from approved reply');
    setDeliveryPreviewMessage(null);
    setDeliveryPreviewError(null);
  }, [item, report]);

  useEffect(() => {
    setRouteApplyMessage(null);
  }, [report.run_id]);

  useEffect(() => {
    if (!activeProfile?.profile_path) return;

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setReviewRouteLoading(true);
      setReviewRouteError(null);
      try {
        const nextRoute = await resolveSupportConfigRoute({
          profilePath: activeProfile.profile_path,
          issue_type: issueType,
          affected_area: affectedArea,
          severity: severity as TriageSeverity,
          escalation_required: escalationRequired,
          escalation_target: escalationTarget,
          platform: report.user_environment.platform,
          trust_or_safety_risk: report.trust_or_safety_risk,
          privacy_or_data_risk: report.privacy_or_data_risk,
          text: [
            report.replay_input?.complaint || '',
            report.replay_input?.diagnostic_report || '',
            report.replay_input?.conversation_history || '',
            report.customer_summary,
            report.technical_summary,
          ].join('\n'),
        });
        if (!cancelled) setReviewRoute(nextRoute);
      } catch (e) {
        if (!cancelled) {
          setReviewRoute(null);
          setReviewRouteError(e instanceof Error ? e.message : 'Unable to preview corrected route');
        }
      } finally {
        if (!cancelled) setReviewRouteLoading(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeProfile?.profile_path,
    affectedArea,
    escalationRequired,
    escalationTarget,
    issueType,
    report.customer_summary,
    report.privacy_or_data_risk,
    report.replay_input?.complaint,
    report.replay_input?.conversation_history,
    report.replay_input?.diagnostic_report,
    report.technical_summary,
    report.trust_or_safety_risk,
    report.user_environment.platform,
    severity,
  ]);

  const routeChangedByReview = Boolean(reviewRoute && report.support_route && (
    reviewRoute.matched_rule_id !== report.support_route.matched_rule_id ||
    reviewRoute.queue.id !== report.support_route.queue.id ||
    reviewRoute.department.id !== report.support_route.department.id ||
    reviewRoute.sla_policy.id !== report.support_route.sla_policy.id ||
    reviewRoute.route_to.priority !== report.support_route.route_to.priority ||
    reviewRoute.route_to.allowed_action_class !== report.support_route.route_to.allowed_action_class
  ));
  const correctedRouteCanBeApplied = Boolean(reviewRoute && (!report.support_route || routeChangedByReview));
  const routeApplyDisabled = saving ||
    sendingInvestigation ||
    applyingRoute ||
    !correctedRouteCanBeApplied ||
    Boolean(agentOpsState?.kill_switch_enabled);
  const attentionSummary = [
    report.escalation_required ? `Escalate to ${report.escalation_target}` : 'No escalation required',
    markedForInvestigation ? 'Engineering lane selected' : 'Engineering lane optional',
    report.privacy_or_data_risk ? 'Privacy/data risk' : '',
    report.trust_or_safety_risk ? 'Trust/safety risk' : '',
  ].filter(Boolean);
  const sourceConversationId = extractContextValue(report.replay_input?.conversation_history, 'Conversation id');
  const sourceFeedbackId = extractContextValue(report.replay_input?.conversation_history, 'Feedback id');
  const sourceUserHash = extractContextValue(report.replay_input?.conversation_history, 'User hash');
  const sourceConversationHref = isUuidLike(sourceConversationId) ? `/chat/${sourceConversationId}` : '';
  const replyGate = deriveReplyGate(report);
  const nextAction = buildNextAction(item, agentOpsState);
  const deliveryPreviewBlockers = [
    item.latest_reply_approval?.decision === 'approved_to_send' && item.latest_reply_approval.final_send_allowed
      ? ''
      : 'Latest reply approval is not approved for send.',
    agentOpsState?.mode === 'customer_facing' ? '' : 'Agent Ops mode must be customer_facing.',
    agentOpsState?.customer_replies_enabled ? '' : 'Customer replies must be enabled in Agent Ops.',
    agentOpsState?.kill_switch_enabled ? 'Agent Ops kill switch is active.' : '',
  ].filter(Boolean);
  const deliveryPreviewDisabled = creatingDeliveryPreview || deliveryPreviewBlockers.length > 0;

  function buildReviewPayload(statusOverride?: HumanReviewStatus, investigationOverride?: boolean): TriageReviewInput {
    return {
      profilePath: activeProfile?.profile_path,
      run_id: report.run_id,
      trace_id: report.trace_id,
      human_review_status: statusOverride || reviewStatus,
      corrected_issue_type: issueType,
      corrected_severity: severity,
      corrected_affected_area: affectedArea,
      corrected_escalation_required: escalationRequired,
      corrected_escalation_target: escalationTarget,
      corrected_resolution_status: resolutionStatus,
      confirmed_resolution_outcome: resolutionOutcome,
      false_deflection: falseDeflection,
      customer_confirmation_needed: customerConfirmationNeeded,
      response_quality_rating: responseQuality,
      marked_for_investigation: investigationOverride ?? markedForInvestigation,
      notes,
    };
  }

  async function handleSave(statusOverride?: HumanReviewStatus) {
    const nextStatus = statusOverride || reviewStatus;
    const confirmMessage = [
      `Save review as ${formatMachineLabel(nextStatus)}?`,
      `Resolution: ${formatMachineLabel(resolutionStatus)} / ${formatMachineLabel(resolutionOutcome)}`,
      `Escalation: ${escalationRequired ? escalationTarget : 'not required'}`,
      `False deflection: ${falseDeflection ? 'yes' : 'no'}`,
    ].join('\n');
    if (!window.confirm(confirmMessage)) return;

    setSaving(true);
    setSaveError(null);
    try {
      await saveTriageReview(buildReviewPayload(statusOverride));
      await onReviewSaved();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Failed to save review');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveReplyApproval() {
    const confirmMessage = [
      `Save reply decision as ${formatMachineLabel(replyApprovalDecision)}?`,
      `Gate: ${formatMachineLabel(replyGate.decision)} / ${formatMachineLabel(replyGate.allowed_next_action)}`,
      `Delivery: this records a local approval artifact only. It will not send a customer message.`,
    ].join('\n');
    if (!window.confirm(confirmMessage)) return;

    setSavingReplyApproval(true);
    setReplyApprovalError(null);
    setReplyApprovalMessage(null);
    try {
      const approval = await saveReplyApproval({
        profilePath: activeProfile?.profile_path,
        run_id: report.run_id,
        trace_id: report.trace_id,
        approver: replyApprovalApprover,
        decision: replyApprovalDecision,
        notes: replyApprovalNotes,
      });
      await onReviewSaved();
      setReplyApprovalMessage(`${formatMachineLabel(approval.decision)} · ${formatMachineLabel(approval.allowed_delivery_mode)} · send ${approval.final_send_allowed ? 'allowed later' : 'held'}`);
    } catch (e) {
      setReplyApprovalError(e instanceof Error ? e.message : 'Failed to save reply approval');
    } finally {
      setSavingReplyApproval(false);
    }
  }

  async function handleCreateDeliveryPreview() {
    const confirmMessage = [
      `Prepare customer-send preview for "${report.title}"?`,
      'This creates a local preview artifact only.',
      'Actual sending remains disabled until live support send integration is built.',
    ].join('\n');
    if (!window.confirm(confirmMessage)) return;

    setCreatingDeliveryPreview(true);
    setDeliveryPreviewError(null);
    setDeliveryPreviewMessage(null);
    try {
      const preview = await createReplyDeliveryPreview({
        profilePath: activeProfile?.profile_path,
        run_id: report.run_id,
        trace_id: report.trace_id,
        actor: 'operator',
        reason: deliveryPreviewReason,
      });
      await onReviewSaved();
      setDeliveryPreviewMessage(`${formatMachineLabel(preview.status)} · send disabled · ${preview.delivery_preview_id}`);
    } catch (e) {
      setDeliveryPreviewError(e instanceof Error ? e.message : 'Failed to create delivery preview');
    } finally {
      setCreatingDeliveryPreview(false);
    }
  }

  async function handleSendToInvestigation() {
    if (!window.confirm(`Run engineering investigation for "${report.title}"? This will save the review and create investigation artifacts.`)) return;

    setSendingInvestigation(true);
    setSaveError(null);
    setHandoffMessage(null);
    try {
      const payload = buildReviewPayload('escalated', true);
      await saveTriageReview(payload);
      const investigation = await sendInvestigationHandoff(payload);
      setMarkedForInvestigation(true);
      setReviewStatus('escalated');
      await onReviewSaved();
      setDetailTab('engineering');
      setHandoffMessage(`Engineering investigation: ${formatMachineLabel(investigation.status)} · ${investigation.investigation_id}`);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Failed to send investigation handoff');
    } finally {
      setSendingInvestigation(false);
    }
  }

  async function handleApplyCorrectedRoute() {
    if (!reviewRoute) return;
    if (!window.confirm(`Apply corrected route to ${reviewRoute.queue.name} with ${reviewRoute.sla_policy.name}?`)) return;

    setApplyingRoute(true);
    setSaveError(null);
    setHandoffMessage(null);
    setRouteApplyMessage(null);
    try {
      const payload = buildReviewPayload(reviewStatus === 'approved' ? 'corrected' : reviewStatus);
      const routeIdempotencyKey = [
        report.run_id,
        report.trace_id,
        reviewRoute.matched_rule_id,
        issueType,
        severity,
        affectedArea,
        String(escalationRequired),
        escalationTarget,
      ].join(':');
      const result = await applyCorrectedSupportRoute({
        ...payload,
        profilePath: activeProfile?.profile_path,
        actor: 'operator',
        reason: routeApplyReason.trim() || 'Human review corrected support route',
        idempotency_key: routeIdempotencyKey,
      });
      await saveTriageReview(payload);
      await onReviewSaved();
      setRouteApplyMessage(`${result.idempotent ? 'Route already applied' : 'Applied route'}: ${result.event.next_route.queue.name} · ${result.event.next_route.sla_policy.name}`);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Failed to apply corrected route');
    } finally {
      setApplyingRoute(false);
    }
  }

  async function handleReplay() {
    setReplaying(true);
    setSaveError(null);
    setHandoffMessage(null);
    try {
      const result = await replayTriageReport({
        run_id: report.run_id,
        trace_id: report.trace_id,
        profilePath: activeProfile?.profile_path,
      });
      setReplayResult(result);
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : 'Failed to replay AI review');
    } finally {
      setReplaying(false);
    }
  }

  async function handleStartAutoEngineering() {
    const willUseToolActions = Boolean(agentOpsState?.tool_actions_enabled);
    const confirmMessage = [
      `Run the same-ticket engineering pipeline for "${report.title}"?`,
      willUseToolActions
        ? 'Agent Ops tool actions are enabled, so it can prepare a guarded worktree and code-investigation artifact.'
        : 'Agent Ops tool actions are disabled, so it will create the engineering investigation only.',
      'It will not create a PR, commit, push, merge, deploy, change production data, or message the customer.',
    ].join('\n');
    if (!window.confirm(confirmMessage)) return;

    setStartingAutoEngineering(true);
    setAutoEngineeringMessage(null);
    setAutoEngineeringError(null);
    setSaveError(null);
    try {
      const result = await startEngineeringAutoRun({
        profilePath: activeProfile?.profile_path,
        run_id: report.run_id,
        trace_id: report.trace_id,
        allow_tool_actions: true,
        execute_fix_agent: true,
        actor: 'operator',
        reason: 'Operator-requested same-ticket engineering pipeline from AI Review',
      });
      setAutoEngineeringMessage(`${result.idempotent ? 'Existing pipeline' : 'Pipeline'} ${formatMachineLabel(result.engineering_autorun.status)} · ${result.engineering_autorun.auto_run_id}`);
      setMarkedForInvestigation(true);
      await onReviewSaved();
      setDetailTab('engineering');
    } catch (e) {
      setAutoEngineeringError(e instanceof Error ? e.message : 'Failed to start engineering pipeline');
    } finally {
      setStartingAutoEngineering(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-card rounded-xl p-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0">
            <button
              type="button"
              onClick={onBackToInbox}
              className="lg:hidden mb-3 inline-flex items-center gap-1.5 text-xs text-text-muted hover:text-text"
            >
              <ArrowLeft className="w-4 h-4" />
              Inbox
            </button>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              {ticket && <Badge label={formatMachineLabel(ticket.state)} tone={ticketStateTone(ticket.state)} />}
              <Badge label={report.severity} tone={report.severity === 'critical' || report.severity === 'high' ? 'error' : 'default'} />
              <Badge label={report.status} />
              <Badge
                label={isDeflectionEligible(item) ? 'AI can handle' : formatMachineLabel(report.resolution_mode)}
                tone={isDeflectionEligible(item) ? 'success' : 'warning'}
              />
              <Badge label={report.allowed_action_class} tone="primary" />
              {report.escalation_required && <Badge label={`Escalate: ${report.escalation_target}`} tone="warning" />}
              {report.support_route && <Badge label={report.support_route.queue.name} tone="primary" />}
              {item.latest_investigation && <Badge label={`Investigation: ${formatMachineLabel(item.latest_investigation.status)}`} tone="warning" />}
            </div>
            <h2 className="text-lg font-semibold">{report.title}</h2>
            <p className="text-xs text-text-muted mt-1">
              {ticket ? `${ticket.ticket_id} · ` : ''}{report.user_environment.platform} · {report.user_environment.device || 'unknown device'} · {report.user_environment.app_version || 'unknown app version'}
            </p>
          </div>
          <div className="hidden xl:block max-w-56 text-right text-xs leading-5 text-text-muted">
            Review controls stay pinned on the right. Use the center panel for conversation, evidence, route, and history.
          </div>
        </div>

        {ticket && <TicketSpinePanel ticket={ticket} />}

        <div className="mt-4 rounded-xl bg-card p-3">
          <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-xs font-medium uppercase tracking-wide text-primary">Step 1</div>
              <h3 className="font-semibold">Understand the issue</h3>
            </div>
            <p className="text-xs text-text-muted sm:text-right">Read the summary first. Use Conversation when the exact wording matters.</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <SummaryBlock title="Customer Summary" body={report.customer_summary} />
            <SummaryBlock title="Technical Summary" body={report.technical_summary} />
          </div>
        </div>
      </div>

      <NextActionCard action={nextAction} />

      <ReviewWorkflowGuide
        escalationRequired={escalationRequired}
        deflectionEligible={isDeflectionEligible(item)}
        resolutionMode={reportResolutionMode(item)}
        routeChangedByReview={routeChangedByReview}
        markedForInvestigation={markedForInvestigation}
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:items-start">
        <div className="min-w-0 space-y-4">
          <section className="bg-surface border border-card rounded-xl p-4">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium uppercase tracking-wide text-primary">Step 2</div>
                  <h3 className="font-semibold">Verify AI decision</h3>
                  <p className="text-xs text-text-muted mt-1">
                    Check whether the agent can resolve, should ask a follow-up, or must hand off.
                  </p>
                </div>
                <Badge label={`${report.confidence} confidence`} tone={report.confidence === 'high' ? 'success' : report.confidence === 'low' ? 'warning' : 'default'} />
              </div>

              <div className="mt-4 grid md:grid-cols-3 gap-3">
                <ReviewSignalTile
                  label="Classification"
                  value={`${report.issue_type} · ${report.affected_area}`}
                  detail={`${report.severity} severity`}
                  tone={report.severity === 'critical' || report.severity === 'high' ? 'error' : 'default'}
                />
                <ReviewSignalTile
                  label="Route"
                  value={report.support_route?.queue.name || 'No stored route'}
                  detail={report.support_route ? `${report.support_route.department.name} · ${report.support_route.sla_policy.name}` : 'Use corrected route preview'}
                  tone={report.support_route ? 'primary' : 'warning'}
                />
                <ReviewSignalTile
                  label="Resolution"
                  value={formatMachineLabel(replyGate?.decision || report.reply_delivery_mode || (isDeflectionEligible(item) ? 'draft_for_human' : 'blocked'))}
                  detail={replyGate?.reason || report.deflection_reason || report.unsafe_to_resolve_reason || report.internal_action_needed || 'Resolution policy derived from report fields'}
                  tone={(replyGate?.decision || report.reply_delivery_mode) === 'auto_send_eligible' ? 'success' : (replyGate?.decision || report.reply_delivery_mode) === 'blocked' ? 'warning' : 'default'}
                />
                <ReviewSignalTile
                  label="Human attention"
                  value={report.escalation_required ? 'Escalate' : 'Standard review'}
                  detail={attentionSummary.join(' · ')}
                  tone={report.escalation_required || report.privacy_or_data_risk || report.trust_or_safety_risk ? 'warning' : 'success'}
                />
              </div>

              {report.escalation_reason && (
                <div className="mt-3 rounded-lg bg-warning/10 border border-warning/20 px-3 py-2 text-sm text-warning">
                  {report.escalation_reason}
                </div>
              )}
          </section>

          <section className="bg-surface border border-card rounded-xl p-4">
            <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold">Context</h3>
                <p className="text-xs text-text-muted mt-1">Switch the center panel to inspect the evidence behind the AI decision.</p>
              </div>
              <Badge label={detailTab} tone="primary" />
            </div>
            <div className="-mx-1 overflow-x-auto pb-1">
              <div className="flex min-w-max gap-2 px-1">
                <DetailTabButton active={detailTab === 'conversation'} onClick={() => setDetailTab('conversation')} label="Conversation" />
                <DetailTabButton active={detailTab === 'evidence'} onClick={() => setDetailTab('evidence')} label="Evidence" />
                <DetailTabButton active={detailTab === 'route'} onClick={() => setDetailTab('route')} label="Route" />
                <DetailTabButton active={detailTab === 'engineering'} onClick={() => setDetailTab('engineering')} label="Engineering" />
                <DetailTabButton active={detailTab === 'history'} onClick={() => setDetailTab('history')} label="History" />
                <DetailTabButton active={detailTab === 'raw'} onClick={() => setDetailTab('raw')} label="Raw" />
              </div>
            </div>
          </section>

          {detailTab === 'conversation' && (
            <ConversationContextPanel
              report={report}
              sourceConversationId={sourceConversationId}
              sourceFeedbackId={sourceFeedbackId}
              sourceUserHash={sourceUserHash}
              sourceConversationHref={sourceConversationHref}
            />
          )}

          {detailTab === 'route' && (
            report.support_route ? (
              <SupportRoutePanel route={report.support_route} />
            ) : (
              <EmptyDetailPanel title="No stored route" body="This report was created before deterministic support routing was attached." />
            )
          )}

          {detailTab === 'evidence' && (
            <div className="space-y-4">
              <div className="grid lg:grid-cols-2 gap-4">
                <ListPanel title="Missing Information" items={report.missing_information} />
                <ListPanel title="Follow-Up Questions" items={report.follow_up_questions} />
                <ListPanel title="Steps To Reproduce" items={report.steps_to_reproduce} />
                <ListPanel title="Evidence Sources" items={report.evidence_sources.map((source) => `${source.type}: ${source.summary || 'No summary'} (${source.reference})`)} />
              </div>
              {item.retrieval_quality && <RetrievalQualityPanel quality={item.retrieval_quality} />}
            </div>
          )}

          {detailTab === 'engineering' && (
            <div className="space-y-4">
              <EngineeringAutoRunPanel
                item={item}
                agentOpsState={agentOpsState}
                starting={startingAutoEngineering}
                message={autoEngineeringMessage}
                error={autoEngineeringError}
                disabled={autoEngineeringDisabled}
                onStart={handleStartAutoEngineering}
              />
              {item.latest_investigation ? (
                <EngineeringInvestigationPanel
                  investigation={item.latest_investigation}
                  activeProfile={activeProfile}
                  agentOpsState={agentOpsState}
                  onWorkerStarted={onReviewSaved}
                />
              ) : (
                <EmptyDetailPanel title="No engineering investigation" body="Run the same-ticket engineering pipeline to create the investigation artifact for eligible app bugs." />
              )}
            </div>
          )}

          {detailTab === 'history' && (
            <div className="space-y-4">
              <div className="bg-surface border border-card rounded-xl p-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">Review History</h3>
                    <p className="text-xs text-text-muted mt-1">Human review, investigation handoff, and replay tools.</p>
                  </div>
                  <button
                    onClick={handleReplay}
                    disabled={saving || sendingInvestigation || replaying || replayDisabled}
                    title={replayDisabled ? 'Replay is disabled in Agent Ops' : 'Replay this report'}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-card text-text-secondary text-sm disabled:opacity-50"
                  >
                    {replaying ? <RefreshCw className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                    Replay
                  </button>
                </div>
                <FieldList
                  rows={[
                    ['Latest review', item.latest_review ? `${item.latest_review.human_review_status} · ${formatTimeAgo(item.latest_review.reviewed_at)}` : 'none'],
                    ['Investigation', item.latest_investigation ? `${formatMachineLabel(item.latest_investigation.status)} · ${formatTimeAgo(item.latest_investigation.created_at)}` : 'none'],
                    ['Run ID', report.run_id],
                    ['Trace ID', report.trace_id],
                    ['Prompt', report.prompt_version],
                    ['Model', report.model],
                  ]}
                />
              </div>
              {replayResult && <ReplayComparePanel result={replayResult} />}
            </div>
          )}

          {detailTab === 'raw' && (
            <div className="bg-surface border border-card rounded-xl p-4">
              <h3 className="font-semibold mb-2">Raw Report</h3>
              <pre className="max-h-[520px] overflow-auto rounded-lg bg-card p-3 text-xs text-text-secondary">
                {JSON.stringify(report, null, 2)}
              </pre>
            </div>
          )}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-4">
          <TicketRiskCenter item={item} agentOpsState={agentOpsState} />
          <TicketTimeline item={item} />

          <section className="bg-surface border border-card rounded-xl p-4">
            <div className="flex flex-col sm:flex-row xl:flex-col sm:items-start sm:justify-between gap-2 mb-3">
              <div>
                <div className="text-xs font-medium uppercase tracking-wide text-primary">Step 3</div>
                <h3 className="font-semibold">Decision Panel</h3>
                <p className="text-xs text-text-muted mt-1">Approve, correct, or escalate after checking the context.</p>
              </div>
              {routeChangedByReview && <Badge label="Route will change" tone="warning" />}
            </div>

            <div className="space-y-3">
              <div className="grid sm:grid-cols-2 xl:grid-cols-1 gap-3">
                <LabeledSelect label="Issue type" value={issueType} onChange={setIssueType} options={issueTypeOptions} />
                <LabeledSelect label="Severity" value={severity} onChange={(value) => setSeverity(value as TriageSeverity)} options={['low', 'medium', 'high', 'critical']} />
                <LabeledSelect label="Affected area" value={affectedArea} onChange={setAffectedArea} options={affectedAreaOptions} />
                <LabeledSelect label="Escalation target" value={escalationTarget} onChange={setEscalationTarget} options={escalationTargetOptions} />
              </div>

              <div className="grid gap-2">
                <label className="inline-flex items-center gap-2 text-sm text-text-secondary">
                  <input
                    type="checkbox"
                    checked={escalationRequired}
                    onChange={(e) => setEscalationRequired(e.target.checked)}
                    className="accent-primary"
                  />
                  Escalation required
                </label>
                <label className="inline-flex items-center gap-2 text-sm text-text-secondary">
                  <input
                    type="checkbox"
                    checked={markedForInvestigation}
                    onChange={(e) => setMarkedForInvestigation(e.target.checked)}
                    className="accent-primary"
                  />
                  Mark for investigation
                </label>
              </div>

              <RoutePreviewNotice
                originalRoute={report.support_route || null}
                reviewRoute={reviewRoute}
                loading={reviewRouteLoading}
                error={reviewRouteError}
                changed={routeChangedByReview}
              />

              {correctedRouteCanBeApplied && (
                <div className="rounded-lg bg-card p-3">
                  <LabeledInput
                    label="Route apply reason"
                    value={routeApplyReason}
                    onChange={setRouteApplyReason}
                  />
                  <button
                    type="button"
                    onClick={handleApplyCorrectedRoute}
                    disabled={routeApplyDisabled}
                    className="mt-3 inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-warning/20 text-warning text-sm disabled:opacity-50"
                  >
                    {applyingRoute ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ClipboardCheck className="w-4 h-4" />}
                    Apply Corrected Route
                  </button>
                  {agentOpsState?.kill_switch_enabled && (
                    <p className="mt-2 text-xs text-error">Route corrections are disabled by the Agent Ops kill switch.</p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <LabeledSelect label="Status" value={reviewStatus} onChange={(value) => setReviewStatus(value as HumanReviewStatus)} options={['approved', 'corrected', 'escalated', 'pending', 'not_required']} />
                <LabeledSelect label="Quality" value={String(responseQuality)} onChange={(value) => setResponseQuality(Number(value))} options={['1', '2', '3', '4', '5']} />
              </div>

              <div className="rounded-lg bg-card p-3">
                <div className="mb-2 text-xs font-medium uppercase tracking-wide text-text-muted">Resolution Outcome</div>
                <div className="grid gap-2">
                  <LabeledSelect
                    label="AI status"
                    value={resolutionStatus}
                    onChange={(value) => setResolutionStatus(value as ResolutionStatus)}
                    options={['not_started', 'ai_replied', 'waiting_customer', 'ai_resolved_confirmed', 'ai_resolved_silent', 'reopened', 'escalated']}
                  />
                  <LabeledSelect
                    label="Confirmed outcome"
                    value={resolutionOutcome}
                    onChange={(value) => setResolutionOutcome(value as ResolutionOutcome)}
                    options={['unknown', 'resolved', 'not_resolved', 'reopened', 'human_takeover']}
                  />
                  <label className="inline-flex items-center gap-2 text-sm text-text-secondary">
                    <input
                      type="checkbox"
                      checked={customerConfirmationNeeded}
                      onChange={(e) => setCustomerConfirmationNeeded(e.target.checked)}
                      className="accent-primary"
                    />
                    Needs customer confirmation
                  </label>
                  <label className="inline-flex items-center gap-2 text-sm text-text-secondary">
                    <input
                      type="checkbox"
                      checked={falseDeflection}
                      onChange={(e) => setFalseDeflection(e.target.checked)}
                      className="accent-warning"
                    />
                    False deflection
                  </label>
                </div>
              </div>
            </div>
          </section>

          <section className="bg-surface border border-card rounded-xl p-4">
            <div className="text-xs font-medium uppercase tracking-wide text-primary">Step 4</div>
            <h3 className="font-semibold">Finish Review</h3>
            <p className="mt-1 text-xs text-text-muted">Save the review, or send it to investigation when human follow-up is required.</p>
            <label className="block mt-3">
              <span className="block text-xs text-text-muted mb-1">Internal notes</span>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={4}
                className="w-full bg-card rounded-lg px-3 py-2 text-sm resize-none"
              />
            </label>

            {saveError && <p className="mt-2 text-sm text-error">{saveError}</p>}
            {handoffMessage && <p className="mt-2 text-sm text-success">{handoffMessage}</p>}
            {routeApplyMessage && <p className="mt-2 text-sm text-success">{routeApplyMessage}</p>}

            <div className="mt-3 grid gap-2 sm:grid-cols-3 xl:grid-cols-1">
              <button
                onClick={() => handleSave('approved')}
                disabled={saving || sendingInvestigation}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-success/20 text-success text-sm disabled:opacity-50"
              >
                <CheckCircle className="w-4 h-4" />
                Approve
              </button>
              <button
                onClick={() => handleSave()}
                disabled={saving || sendingInvestigation}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm disabled:opacity-50"
              >
                {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Corrections
              </button>
              <button
                onClick={handleSendToInvestigation}
                disabled={saving || sendingInvestigation || investigationDisabled}
                title={investigationDisabled ? 'Engineering runs are disabled in Agent Ops' : 'Run engineering fallback'}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-warning/20 text-warning text-sm disabled:opacity-50"
              >
                {sendingInvestigation ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                Run Engineering
              </button>
            </div>
          </section>

          <section className="bg-surface border border-card rounded-xl p-4">
            <h3 className="font-semibold">Review Metadata</h3>
            <FieldList
              rows={[
                ['Review status', reviewStatus],
                ['Response quality', `${responseQuality}/5`],
                ['Resolution status', formatMachineLabel(resolutionStatus)],
                ['Resolution outcome', formatMachineLabel(resolutionOutcome)],
                ['False deflection', falseDeflection ? 'yes' : 'no'],
                ['Priority', report.suggested_internal_priority],
                ['Urgency', report.customer_urgency],
                ['Business impact', report.business_impact],
                ['Privacy/data risk', report.privacy_or_data_risk ? 'yes' : 'no'],
                ['Trust/safety risk', report.trust_or_safety_risk ? 'yes' : 'no'],
              ]}
            />
          </section>

          <section className="bg-surface border border-card rounded-xl p-4">
            <details open>
              <summary className="cursor-pointer text-sm font-semibold">Customer Reply / Resolution Draft</summary>
              <div className="mt-3 mb-3 grid gap-2 sm:grid-cols-2">
                <Badge label={replyGate?.can_send_to_customer || report.customer_reply_allowed ? 'Auto-send allowed' : 'Hold customer send'} tone={replyGate?.can_send_to_customer || report.customer_reply_allowed ? 'success' : 'warning'} />
                <Badge label={formatMachineLabel(replyGate?.decision || report.reply_delivery_mode || 'draft_for_human')} tone={(replyGate?.decision || report.reply_delivery_mode) === 'auto_send_eligible' ? 'success' : (replyGate?.decision || report.reply_delivery_mode) === 'blocked' ? 'warning' : 'default'} />
                <Badge label={formatMachineLabel(replyGate?.allowed_next_action || 'save_draft_for_human')} tone="primary" />
                <Badge label={report.requires_customer_confirmation ? 'Needs confirmation' : 'No confirmation flag'} />
                <Badge label={`${report.resolution_confidence || report.confidence} resolution confidence`} />
                <Badge label={`${report.false_deflection_risk || 'medium'} false-deflection risk`} tone={report.false_deflection_risk === 'high' ? 'warning' : report.false_deflection_risk === 'low' ? 'success' : 'default'} />
                <Badge label={report.customer_safe_knowledge_only ? 'Customer-safe knowledge' : 'Review knowledge'} tone={report.customer_safe_knowledge_only ? 'success' : 'warning'} />
              </div>
              {replyGate && (
                <div className="mt-3 rounded-lg bg-card p-3">
                  <div className="mb-2 text-xs font-medium uppercase tracking-wide text-text-muted">Reply gate</div>
                  <FieldList
                    rows={[
                      ['Can send to customer', replyGate.can_send_to_customer ? 'yes' : 'no'],
                      ['Human approval', replyGate.requires_human_approval ? 'required' : 'not required'],
                      ['Customer-safe sources', String(replyGate.source_policy.customer_safe_source_count)],
                      ['Internal sources', String(replyGate.source_policy.internal_source_count)],
                      ['Engineering sources', String(replyGate.source_policy.engineering_source_count)],
                    ]}
                  />
                  {replyGate.blockers.length > 0 && (
                    <div className="mt-3 space-y-1">
                      {replyGate.blockers.slice(0, 4).map((blocker) => (
                        <div key={blocker} className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
                          {blocker}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="mt-3 rounded-lg bg-card p-3">
                <div className="mb-2 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium uppercase tracking-wide text-text-muted">Reply approval</div>
                    <p className="mt-1 text-xs leading-5 text-text-muted">
                      Saves a local approval artifact. This does not send a customer message.
                    </p>
                  </div>
                  {item.latest_reply_approval && (
                    <Badge
                      label={formatMachineLabel(item.latest_reply_approval.decision)}
                      tone={item.latest_reply_approval.decision === 'approved_to_send' ? 'success' : item.latest_reply_approval.decision === 'needs_revision' ? 'warning' : 'default'}
                    />
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <LabeledSelect
                    label="Decision"
                    value={replyApprovalDecision}
                    onChange={(value) => setReplyApprovalDecision(value as ReplyApprovalDecision)}
                    options={['held', 'needs_revision', 'approved_to_send']}
                  />
                  <LabeledInput
                    label="Approver"
                    value={replyApprovalApprover}
                    onChange={setReplyApprovalApprover}
                  />
                </div>
                <label className="mt-3 block">
                  <span className="block text-xs text-text-muted mb-1">Approval notes</span>
                  <textarea
                    value={replyApprovalNotes}
                    onChange={(event) => setReplyApprovalNotes(event.target.value)}
                    rows={3}
                    className="w-full resize-none rounded-lg bg-surface px-3 py-2 text-sm outline-none"
                  />
                </label>
                {item.latest_reply_approval && (
                  <FieldList
                    rows={[
                      ['Latest decision', formatMachineLabel(item.latest_reply_approval.decision)],
                      ['Allowed delivery', formatMachineLabel(item.latest_reply_approval.allowed_delivery_mode)],
                      ['Final send allowed', item.latest_reply_approval.final_send_allowed ? 'yes' : 'no'],
                      ['Send performed', item.latest_reply_approval.send_not_performed ? 'no' : 'yes'],
                      ['Approver', item.latest_reply_approval.approver],
                      ['Saved', formatTimeAgo(item.latest_reply_approval.created_at)],
                      ['Customer-safe evidence', String(item.latest_reply_approval.customer_safe_evidence.length)],
                      ['Internal/unsafe evidence', String(item.latest_reply_approval.internal_or_unsafe_evidence.length)],
                    ]}
                  />
                )}
                {replyApprovalError && <p className="mt-2 text-sm text-error">{replyApprovalError}</p>}
                {replyApprovalMessage && <p className="mt-2 text-sm text-success">{replyApprovalMessage}</p>}
                <button
                  type="button"
                  onClick={handleSaveReplyApproval}
                  disabled={savingReplyApproval}
                  className="mt-3 inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
                >
                  {savingReplyApproval ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ClipboardCheck className="w-4 h-4" />}
                  Save Reply Decision
                </button>
              </div>
              <div className="mt-3 rounded-lg bg-card p-3">
                <div className="mb-2 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium uppercase tracking-wide text-text-muted">Delivery preparation</div>
                    <p className="mt-1 text-xs leading-5 text-text-muted">
                      Creates a customer-send preview from an approved reply. Actual sending is still disabled.
                    </p>
                  </div>
                  {item.latest_reply_delivery_preview && (
                    <Badge label={formatMachineLabel(item.latest_reply_delivery_preview.status)} tone="primary" />
                  )}
                </div>
                {item.latest_reply_delivery_preview && (
                  <FieldList
                    rows={[
                      ['Preview', item.latest_reply_delivery_preview.delivery_preview_id],
                      ['Channel', formatMachineLabel(item.latest_reply_delivery_preview.delivery_channel)],
                      ['Destination conversation', item.latest_reply_delivery_preview.destination.conversation_id || 'not linked'],
                      ['Send enabled', item.latest_reply_delivery_preview.send_enabled ? 'yes' : 'no'],
                      ['Disabled reason', item.latest_reply_delivery_preview.send_disabled_reason],
                      ['Created', formatTimeAgo(item.latest_reply_delivery_preview.created_at)],
                    ]}
                  />
                )}
                <LabeledInput
                  label="Preview reason"
                  value={deliveryPreviewReason}
                  onChange={setDeliveryPreviewReason}
                />
                {deliveryPreviewBlockers.length > 0 && (
                  <div className="mt-3 space-y-1">
                    {deliveryPreviewBlockers.map((blocker) => (
                      <div key={blocker} className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
                        {blocker}
                      </div>
                    ))}
                  </div>
                )}
                {deliveryPreviewError && <p className="mt-2 text-sm text-error">{deliveryPreviewError}</p>}
                {deliveryPreviewMessage && <p className="mt-2 text-sm text-success">{deliveryPreviewMessage}</p>}
                <button
                  type="button"
                  onClick={handleCreateDeliveryPreview}
                  disabled={deliveryPreviewDisabled}
                  className="mt-3 inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
                >
                  {creatingDeliveryPreview ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Prepare Send Preview
                </button>
              </div>
              {(report.customer_confirmation_question || report.false_deflection_risk_reason || report.customer_safe_knowledge_reason) && (
                <FieldList
                  rows={[
                    ['Confirmation question', report.customer_confirmation_question || 'none'],
                    ['False-deflection reason', report.false_deflection_risk_reason || 'not recorded'],
                    ['Knowledge safety', report.customer_safe_knowledge_reason || 'not recorded'],
                  ]}
                />
              )}
              {report.resolution_success_criteria?.length ? (
                <div className="mt-3">
                  <div className="text-xs text-text-muted mb-1">Success criteria</div>
                  <ul className="space-y-1 text-sm text-text-secondary">
                    {report.resolution_success_criteria.map((criterion) => (
                      <li key={criterion} className="rounded-lg bg-card px-3 py-2">{criterion}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <p className="mt-3 text-sm leading-6 text-text-secondary whitespace-pre-wrap">
                {report.customer_response_draft || 'No customer response draft was produced.'}
              </p>
              {report.handoff_summary && (
                <p className="mt-3 rounded-lg bg-card p-3 text-xs leading-5 text-text-muted">
                  {report.handoff_summary}
                </p>
              )}
            </details>
          </section>

          {(item.latest_review || item.latest_investigation) && (
            <section className="bg-surface border border-card rounded-xl p-4">
              <h3 className="font-semibold">Latest Activity</h3>
              {item.latest_review && (
                <p className="mt-2 text-xs text-text-muted">
                  Review: {item.latest_review.human_review_status}
                  {item.latest_review.confirmed_resolution_outcome ? ` · ${formatMachineLabel(item.latest_review.confirmed_resolution_outcome)}` : ''}
                  {item.latest_review.false_deflection ? ' · false deflection' : ''}
                  {' · '}
                  {formatTimeAgo(item.latest_review.reviewed_at)}
                </p>
              )}
              {item.latest_investigation && (
                <p className="mt-1 text-xs text-text-muted">
                  Investigation: {formatMachineLabel(item.latest_investigation.status)} · {formatTimeAgo(item.latest_investigation.created_at)}
                </p>
              )}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function ConversationContextPanel({
  report,
  sourceConversationId,
  sourceFeedbackId,
  sourceUserHash,
  sourceConversationHref,
}: {
  report: TriageReport;
  sourceConversationId: string;
  sourceFeedbackId: string;
  sourceUserHash: string;
  sourceConversationHref: string;
}) {
  const rawCustomerInput = report.replay_input?.complaint?.trim();
  const parsedCustomerInput = parseCustomerInput(rawCustomerInput, report.customer_summary);
  const supportContext = report.replay_input?.conversation_history?.trim();
  const diagnostics = report.replay_input?.diagnostic_report?.trim();

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <section className="bg-surface border border-card rounded-xl p-4">
        <div className="mb-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold">Conversation</h3>
            <p className="mt-1 text-xs text-text-muted">
              Clean reviewer view. The exact replay payload is kept below for debugging.
            </p>
          </div>
          {sourceConversationHref ? (
            <a
              href={sourceConversationHref}
              className="inline-flex items-center justify-center rounded-lg bg-primary/20 px-3 py-2 text-sm text-primary transition-colors hover:bg-primary/25 focus:outline-none focus:ring-2 focus:ring-primary"
            >
              Open Conversation
            </a>
          ) : (
            <span className="rounded-lg bg-card px-3 py-2 text-sm text-text-muted">
              {sourceConversationId ? 'Local or external source' : 'No source conversation id'}
            </span>
          )}
        </div>

        <div className="space-y-4">
          {(parsedCustomerInput.title || parsedCustomerInput.description) && (
            <div className="rounded-xl bg-card px-4 py-3">
              <div className="mb-2 text-xs font-medium uppercase tracking-wide text-text-muted">Submitted issue</div>
              {parsedCustomerInput.title && <p className="text-sm font-semibold text-text">{parsedCustomerInput.title}</p>}
              {parsedCustomerInput.description && (
                <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-text-secondary">
                  {parsedCustomerInput.description}
                </p>
              )}
            </div>
          )}

          {parsedCustomerInput.messages.length > 0 ? (
            parsedCustomerInput.messages.map((message, index) => (
              <div key={`${message.timestamp}-${index}`} className="flex justify-start">
                <div className="max-w-[86%] rounded-lg border border-card bg-surface px-4 py-3">
                  <div className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted">
                    <span>{message.sender || 'Customer'}</span>
                    {message.timestamp && <span>{formatMessageTime(message.timestamp)}</span>}
                  </div>
                  <p className="whitespace-pre-wrap text-sm leading-6 text-text-secondary">{message.text}</p>
                </div>
              </div>
            ))
          ) : (
            <div className="flex justify-start">
              <div className="max-w-[86%] rounded-lg border border-card bg-surface px-4 py-3">
                <div className="mb-1 text-xs text-text-muted">Customer</div>
                <p className="whitespace-pre-wrap text-sm leading-6 text-text-secondary">
                  {parsedCustomerInput.fallback || 'No customer input was stored for replay.'}
                </p>
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <div className="max-w-[86%] rounded-lg border border-primary/20 bg-card px-4 py-3 text-text-primary">
              <div className="mb-1 flex items-center gap-2 text-xs text-text-muted">
                <Bot className="w-3 h-3" />
                <span>AI response draft</span>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-6">{report.customer_response_draft || 'No customer response draft was produced.'}</p>
            </div>
          </div>

          <details className="rounded-xl bg-card px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium text-text-secondary">
              Agent input payload
            </summary>
            <pre className="mt-3 max-h-56 overflow-auto whitespace-pre-wrap rounded-lg bg-surface p-3 text-xs leading-5 text-text-secondary">
              {rawCustomerInput || 'No raw customer payload was stored.'}
            </pre>
          </details>
        </div>
      </section>

      <aside className="space-y-4">
        <section className="bg-surface border border-card rounded-xl p-4">
          <h3 className="font-semibold mb-3">Source</h3>
          <FieldList
            rows={[
              ['Conversation', sourceConversationId || 'not stored'],
              ['Feedback', sourceFeedbackId || 'not stored'],
              ['User', sourceUserHash || 'not stored'],
              ['Input source', report.input_source],
            ]}
          />
        </section>

        <section className="bg-surface border border-card rounded-xl p-4">
          <h3 className="font-semibold mb-2">Previous Support Context</h3>
          <pre className="max-h-56 overflow-auto rounded-lg bg-card p-3 text-xs text-text-secondary whitespace-pre-wrap">
            {supportContext || 'No previous support context was included.'}
          </pre>
        </section>

        <section className="bg-surface border border-card rounded-xl p-4">
          <h3 className="font-semibold mb-2">Diagnostics</h3>
          <pre className="max-h-56 overflow-auto rounded-lg bg-card p-3 text-xs text-text-secondary whitespace-pre-wrap">
            {diagnostics || 'No diagnostics were included.'}
          </pre>
        </section>
      </aside>
    </div>
  );
}

function LabeledInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label>
      <span className="block text-xs text-text-muted mb-1">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-card rounded-lg px-3 py-2 text-sm outline-none"
      />
    </label>
  );
}

function DetailTabButton({
  active,
  onClick,
  label,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`cursor-pointer whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        active ? 'bg-primary/20 text-primary border border-primary/30' : 'bg-surface border border-card text-text-secondary hover:text-text'
      }`}
    >
      {label}
    </button>
  );
}

function ReviewWorkflowGuide({
  escalationRequired,
  deflectionEligible,
  resolutionMode,
  routeChangedByReview,
  markedForInvestigation,
}: {
  escalationRequired: boolean;
  deflectionEligible: boolean;
  resolutionMode: string;
  routeChangedByReview: boolean;
  markedForInvestigation: boolean;
}) {
  const steps = [
    {
      number: '1',
      title: 'Understand',
      body: 'Read customer and technical summary.',
      status: 'Start here',
      tone: 'primary' as const,
    },
    {
      number: '2',
      title: 'Verify',
      body: 'Check resolution path, label, severity, route, and risk.',
      status: deflectionEligible ? 'AI can handle' : formatMachineLabel(resolutionMode),
      tone: deflectionEligible ? 'success' as const : 'warning' as const,
    },
    {
      number: '3',
      title: 'Correct',
      body: 'Change fields only when the AI is wrong.',
      status: routeChangedByReview ? 'Route changed' : 'No route change',
      tone: routeChangedByReview ? 'warning' as const : 'default' as const,
    },
    {
      number: '4',
      title: 'Finish',
      body: 'Save review or send to investigation.',
      status: markedForInvestigation ? 'Investigation selected' : 'Ready to save',
      tone: markedForInvestigation ? 'warning' as const : 'default' as const,
    },
  ];

  return (
    <section className="bg-surface border border-card rounded-xl p-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
        <div>
          <h3 className="font-semibold">Review Flow</h3>
          <p className="text-xs text-text-muted mt-1">Move left to right. Supporting tabs are there when you need more evidence.</p>
        </div>
        <Badge label={deflectionEligible ? 'Deflection path' : escalationRequired || markedForInvestigation ? 'Human follow-up likely' : 'Standard review'} tone={deflectionEligible ? 'success' : escalationRequired || markedForInvestigation ? 'warning' : 'success'} />
      </div>
      <div className="grid gap-2 md:grid-cols-4">
        {steps.map((step) => (
          <div key={step.number} className="rounded-xl bg-card p-3">
            <div className="flex items-start gap-3">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                {step.number}
              </div>
              <div className="min-w-0">
                <div className="font-medium text-sm">{step.title}</div>
                <p className="mt-1 text-xs leading-5 text-text-muted">{step.body}</p>
                <div className="mt-2">
                  <Badge label={step.status} tone={step.tone} />
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ReviewSignalTile({
  label,
  value,
  detail,
  tone = 'default',
}: {
  label: string;
  value: string;
  detail: string;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'error';
}) {
  const toneClass = {
    default: 'border-card bg-surface text-text-secondary',
    primary: 'border-primary/20 bg-primary/10 text-primary',
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    error: 'border-error/30 bg-error/10 text-error',
  }[tone];

  return (
    <div className="rounded-xl border border-card bg-surface p-3">
      <div className={`mb-2 inline-flex rounded-lg border px-2 py-1 text-[11px] font-medium ${toneClass}`}>
        {label}
      </div>
      <div className="text-sm font-semibold text-text">{value}</div>
      <div className="mt-1 text-xs leading-5 text-text-muted">{detail || 'No extra attention needed'}</div>
    </div>
  );
}

function TicketRiskCenter({
  item,
  agentOpsState,
}: {
  item: TriageReportListItem;
  agentOpsState: AgentOpsState | null;
}) {
  const report = item.report;
  const risks = [
    {
      label: 'Low confidence',
      active: report.confidence === 'low',
      detail: `${report.confidence} model confidence`,
    },
    {
      label: 'Escalation',
      active: report.escalation_required,
      detail: report.escalation_required ? report.escalation_reason || report.escalation_target : 'No escalation required',
    },
    {
      label: 'Privacy/data',
      active: report.privacy_or_data_risk,
      detail: report.privacy_or_data_risk ? 'Privacy or data handling risk flagged' : 'No privacy risk flagged',
    },
    {
      label: 'Trust/safety',
      active: report.trust_or_safety_risk,
      detail: report.trust_or_safety_risk ? 'Trust or safety concern flagged' : 'No trust/safety risk flagged',
    },
    {
      label: 'Evidence gap',
      active: !item.retrieval_quality?.evidence_backed,
      detail: item.retrieval_quality?.evidence_backed ? 'Configured evidence matched' : 'No configured evidence matched',
    },
    {
      label: 'Reply blocked',
      active: Boolean(agentOpsState?.kill_switch_enabled || !agentOpsState?.customer_replies_enabled || agentOpsState?.mode === 'shadow'),
      detail: agentOpsState
        ? `${agentOpsState.mode} mode · replies ${agentOpsState.customer_replies_enabled ? 'enabled' : 'blocked'}`
        : 'Agent Ops not loaded',
    },
  ];
  const activeCount = risks.filter((risk) => risk.active).length;

  return (
    <section className="bg-surface border border-card rounded-xl p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">Risk Center</h3>
          <p className="mt-1 text-xs text-text-muted">Approval should consider these production guardrails.</p>
        </div>
        <Badge label={`${activeCount} active`} tone={activeCount > 0 ? 'warning' : 'success'} />
      </div>
      <div className="mt-3 space-y-2">
        {risks.map((risk) => (
          <div key={risk.label} className={`rounded-lg border p-3 ${risk.active ? 'border-primary/25 bg-card' : 'border-card bg-surface'}`}>
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium">{risk.label}</div>
              <Badge label={risk.active ? 'watch' : 'clear'} tone={risk.active ? 'warning' : 'success'} />
            </div>
            <p className="mt-1 text-xs leading-5 text-text-muted">{risk.detail}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

function TicketTimeline({ item }: { item: TriageReportListItem }) {
  if (item.ticket) {
    return (
      <section className="bg-surface border border-card rounded-xl p-4">
        <h3 className="font-semibold">Ticket Production Line</h3>
        <div className="mt-3 space-y-3">
          {item.ticket.timeline.map((event) => (
            <div key={event.event_id} className="flex gap-3">
              <div className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${ticketTimelineToneClass(event.status)}`} />
              <div className="min-w-0">
                <div className="text-sm font-medium">{event.label}</div>
                <div className="text-xs leading-5 text-text-muted">{event.detail}</div>
                <div className="text-[11px] text-text-muted">
                  {formatMachineLabel(event.actor)}{event.occurred_at ? ` / ${formatTimeAgo(event.occurred_at)}` : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>
    );
  }

  const report = item.report;
  const autoRun = item.latest_engineering_autorun;
  const investigation = item.latest_investigation;
  const worker = investigation?.worker_report;
  const codeRun = investigation?.code_run_report;
  const fixRun = investigation?.fix_run_report;
  const events = [
    {
      label: 'Customer input captured',
      time: item.created_at,
      detail: report.input_source,
      tone: 'default' as const,
      complete: true,
    },
    {
      label: 'AI triage report created',
      time: item.created_at,
      detail: `${report.issue_type} · ${report.affected_area} · ${report.severity}`,
      tone: report.confidence === 'low' ? 'warning' as const : 'primary' as const,
      complete: true,
    },
    {
      label: 'Evidence attached',
      time: item.created_at,
      detail: item.retrieval_quality?.evidence_backed
        ? `${item.retrieval_quality.retrieved_sources} source(s) matched`
        : 'No configured source matched',
      tone: item.retrieval_quality?.evidence_backed ? 'success' as const : 'warning' as const,
      complete: true,
    },
    {
      label: 'Route assigned',
      time: item.created_at,
      detail: report.support_route
        ? `${report.support_route.queue.name} · ${report.support_route.sla_policy.name}`
        : 'No stored route',
      tone: report.support_route ? 'primary' as const : 'warning' as const,
      complete: true,
    },
    {
      label: 'Engineering auto-run',
      time: autoRun?.created_at || '',
      detail: autoRun ? formatMachineLabel(autoRun.status) : 'Not run',
      tone: autoRun
        ? autoRun.status === 'failed' || autoRun.status === 'blocked'
          ? 'warning' as const
          : 'primary' as const
        : 'default' as const,
      complete: Boolean(autoRun),
    },
    {
      label: 'Investigation handoff',
      time: investigation?.created_at || '',
      detail: investigation ? formatMachineLabel(investigation.status) : 'Not sent',
      tone: investigation ? 'warning' as const : 'default' as const,
      complete: Boolean(investigation),
    },
    {
      label: 'Worktree prepared',
      time: worker?.created_at || '',
      detail: worker ? formatMachineLabel(worker.status) : 'Not prepared',
      tone: worker?.status === 'worker_ready' ? 'success' as const : worker ? 'warning' as const : 'default' as const,
      complete: Boolean(worker),
    },
    {
      label: 'Code investigation',
      time: codeRun?.created_at || '',
      detail: codeRun ? formatMachineLabel(codeRun.status) : 'Not approved',
      tone: codeRun?.status === 'code_investigation_ready' ? 'success' as const : codeRun ? 'warning' as const : 'default' as const,
      complete: Boolean(codeRun),
    },
    {
      label: 'Engineer agent',
      time: fixRun?.created_at || '',
      detail: fixRun ? formatMachineLabel(fixRun.status) : 'Not run',
      tone: fixRun?.status === 'patch_ready_for_review' || fixRun?.status === 'no_code_changes'
        ? 'success' as const
        : fixRun
          ? 'warning' as const
          : 'default' as const,
      complete: Boolean(fixRun),
    },
    {
      label: 'Human reviewed',
      time: item.latest_review?.reviewed_at || '',
      detail: item.latest_review ? item.latest_review.human_review_status : 'Waiting for review',
      tone: item.latest_review ? 'success' as const : 'warning' as const,
      complete: Boolean(item.latest_review),
    },
  ];

  return (
    <section className="bg-surface border border-card rounded-xl p-4">
      <h3 className="font-semibold">Ticket Timeline</h3>
      <div className="mt-3 space-y-3">
        {events.map((event) => (
          <div key={event.label} className="flex gap-3">
            <div className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${event.complete ? timelineToneClass(event.tone) : 'bg-card'}`} />
            <div className="min-w-0">
              <div className="text-sm font-medium">{event.label}</div>
              <div className="text-xs leading-5 text-text-muted">{event.detail}</div>
              {event.time && <div className="text-[11px] text-text-muted">{formatTimeAgo(event.time)}</div>}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function autoRunTone(status: string | undefined): 'default' | 'primary' | 'success' | 'warning' | 'error' {
  if (status === 'code_investigation_ready') return 'success';
  if (status === 'patch_ready_for_review' || status === 'no_code_changes') return 'success';
  if (status === 'fix_needs_customer_clarification' || status === 'fix_cannot_reproduce' || status === 'fix_unsafe_to_change') return 'warning';
  if (status === 'worktree_ready' || status === 'investigation_created') return 'primary';
  if (status === 'needs_customer_clarification' || status === 'not_engineering_candidate') return 'warning';
  if (status === 'blocked' || status === 'failed') return 'error';
  return 'default';
}

function autoRunDisabledReason(agentOpsState: AgentOpsState | null): string {
  if (agentOpsState?.kill_switch_enabled) return 'Engineering pipeline is disabled by the Agent Ops kill switch.';
  if (!agentOpsState?.engineering_autorun_enabled) return 'Enable Auto engineering in Agent Ops to run this pipeline.';
  if (!agentOpsState?.tool_actions_enabled) return 'Tool actions are disabled, so the pipeline will stop after creating the investigation artifact.';
  return '';
}

function EngineeringAutoRunPanel({
  item,
  agentOpsState,
  starting,
  message,
  error,
  disabled,
  onStart,
}: {
  item: TriageReportListItem;
  agentOpsState: AgentOpsState | null;
  starting: boolean;
  message: string | null;
  error: string | null;
  disabled: boolean;
  onStart: () => void;
}) {
  const autoRun = item.latest_engineering_autorun;
  const disabledReason = autoRunDisabledReason(agentOpsState);
  const terminalReady = autoRun?.status === 'code_investigation_ready';
  const buttonDisabled = disabled || terminalReady;

  return (
    <section className="bg-surface border border-card rounded-xl p-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h3 className="font-semibold">Auto Engineering Pipeline</h3>
          <p className="mt-1 text-xs text-text-muted">
            Runs the same-ticket engineering lane for eligible app bugs: investigation, worktree gate, and code-investigation readiness.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {autoRun && <Badge label={formatMachineLabel(autoRun.status)} tone={autoRunTone(autoRun.status)} />}
          <button
            type="button"
            onClick={onStart}
            disabled={buttonDisabled}
            title={terminalReady ? 'Code investigation is already ready' : disabledReason || 'Run same-ticket engineering pipeline'}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
          >
            {starting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <GitBranch className="w-4 h-4" />}
            {autoRun ? 'Retry Pipeline' : 'Run Pipeline'}
          </button>
        </div>
      </div>

      {disabledReason && (
        <p className="mt-3 rounded-lg bg-card p-3 text-xs leading-5 text-text-muted">{disabledReason}</p>
      )}
      {message && <p className="mt-3 text-sm text-success">{message}</p>}
      {error && <p className="mt-3 text-sm text-error">{error}</p>}

      {autoRun ? (
        <>
          <div className="mt-4 grid lg:grid-cols-2 gap-4">
            <FieldList
              rows={[
                ['Auto run', autoRun.auto_run_id],
                ['Status', formatMachineLabel(autoRun.status)],
                ['Created', formatTimeAgo(autoRun.created_at)],
                ['Tool actions requested', autoRun.tool_actions_requested ? 'yes' : 'no'],
                ['Tool actions performed', autoRun.tool_actions_performed ? 'yes' : 'no'],
                ['Final review', autoRun.final_review_required ? 'Operator required' : 'not required'],
              ]}
            />
            <FieldList
              rows={[
                ['Investigation', autoRun.investigation ? `${formatMachineLabel(autoRun.investigation.status)} · ${autoRun.investigation.investigation_id}` : 'none'],
                ['Worker', autoRun.worker ? `${formatMachineLabel(autoRun.worker.status)} · ${autoRun.worker.worker_run_id}` : 'none'],
                ['Code run', autoRun.code_run ? `${formatMachineLabel(autoRun.code_run.status)} · ${autoRun.code_run.code_run_id}` : 'none'],
                ['Fix run', autoRun.fix_run ? `${formatMachineLabel(autoRun.fix_run.status)} · ${autoRun.fix_run.fix_run_id}` : 'none'],
                ['Outcome', autoRun.outcome_summary || 'No summary'],
              ]}
            />
          </div>
          <div className="mt-4 grid lg:grid-cols-2 gap-4">
            <ListPanel title="Pipeline Next Actions" items={autoRun.next_actions} />
            <ListPanel title="Pipeline Errors" items={autoRun.errors} />
          </div>
        </>
      ) : (
        <div className="mt-4 grid lg:grid-cols-2 gap-4">
          <FieldList
            rows={[
              ['Ticket type', formatMachineLabel(item.report.issue_type)],
              ['Affected area', formatMachineLabel(item.report.affected_area)],
              ['Escalation target', formatMachineLabel(item.report.escalation_target)],
              ['Agent Ops', agentOpsState?.engineering_autorun_enabled ? 'Auto engineering enabled' : 'Auto engineering disabled'],
            ]}
          />
          <ListPanel
            title="Pipeline Boundaries"
            items={[
              'Only eligible bug, crash, or performance tickets enter engineering.',
              'Billing, account, privacy, trust/safety, and feature requests stay out of autonomous code work.',
              'PR creation, commit, push, merge, deploy, production data, and customer messaging stay blocked.',
            ]}
          />
        </div>
      )}
    </section>
  );
}

function ticketTimelineToneClass(status: TicketTimelineStatus): string {
  return {
    complete: 'bg-success',
    active: 'bg-primary',
    pending: 'bg-card',
    blocked: 'bg-error',
  }[status];
}

function timelineToneClass(tone: 'default' | 'primary' | 'success' | 'warning'): string {
  return {
    default: 'bg-text-muted',
    primary: 'bg-primary',
    success: 'bg-success',
    warning: 'bg-warning',
  }[tone];
}

function engineeringStatusTone(status: string): 'default' | 'primary' | 'success' | 'warning' | 'error' {
  if (status === 'queued_for_investigation' || status === 'ready_to_investigate') return 'success';
  if (status === 'needs_customer_clarification') return 'warning';
  if (status === 'needs_human_engineer' || status === 'forbidden_for_engineering_agent') return 'error';
  return 'default';
}

function EngineeringInvestigationPanel({
  investigation,
  activeProfile,
  agentOpsState,
  onWorkerStarted,
}: {
  investigation: TriageInvestigationHandoff;
  activeProfile: ActiveCompanyProfile | null;
  agentOpsState: AgentOpsState | null;
  onWorkerStarted: () => Promise<void>;
}) {
  const engineering = investigation.engineering_report;
  const preview = investigation.execution_preview;
  const workerReport = investigation.worker_report;
  const codeRunReport = investigation.code_run_report;
  const fixRunReport = investigation.fix_run_report;
  const [startingWorker, setStartingWorker] = useState(false);
  const [workerMessage, setWorkerMessage] = useState<string | null>(null);
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [startingCodeRun, setStartingCodeRun] = useState(false);
  const [codeRunMessage, setCodeRunMessage] = useState<string | null>(null);
  const [codeRunError, setCodeRunError] = useState<string | null>(null);
  const [startingFixRun, setStartingFixRun] = useState(false);
  const [fixRunMessage, setFixRunMessage] = useState<string | null>(null);
  const [fixRunError, setFixRunError] = useState<string | null>(null);
  const suspectedPaths = preview?.suspected_paths ||
    engineering?.suspected_components.flatMap((component) => component.paths) ||
    [];
  const codeFindingRows = engineering?.code_findings.map((finding) => {
    const matchText = finding.matched_terms.length ? ` · matched ${finding.matched_terms.join(', ')}` : '';
    return `${finding.exists ? 'Found' : 'Missing'} ${finding.path}${matchText}`;
  }) || [];
  const canStartWorker = investigation.status === 'queued_for_investigation' &&
    Boolean(engineering?.engineering_ready) &&
    !agentOpsState?.kill_switch_enabled &&
    Boolean(agentOpsState?.tool_actions_enabled);
  const codeRunAlreadyApproved = codeRunReport?.status === 'code_investigation_ready';
  const canStartCodeRun = Boolean(workerReport?.status === 'worker_ready') &&
    Boolean(workerReport?.approval.branch_creation_approved) &&
    !codeRunAlreadyApproved &&
    !agentOpsState?.kill_switch_enabled &&
    Boolean(agentOpsState?.tool_actions_enabled);
  const fixRunTerminal = fixRunReport?.status === 'patch_ready_for_review' || fixRunReport?.status === 'no_code_changes';
  const canStartFixRun = Boolean(codeRunReport?.status === 'code_investigation_ready') &&
    !fixRunTerminal &&
    !agentOpsState?.kill_switch_enabled &&
    Boolean(agentOpsState?.tool_actions_enabled);
  const workerDisabledReason = agentOpsState?.kill_switch_enabled
    ? 'Engineering worker is disabled by the Agent Ops kill switch'
    : !agentOpsState?.tool_actions_enabled
      ? 'Enable Tool actions in Agent Ops to prepare the worktree'
      : investigation.status !== 'queued_for_investigation'
        ? 'Only ready engineering investigations can prepare a worktree'
        : !engineering?.engineering_ready
          ? 'Engineering readiness did not approve this investigation'
          : '';
  const codeRunDisabledReason = agentOpsState?.kill_switch_enabled
    ? 'Engineering code runs are disabled by the Agent Ops kill switch'
    : !agentOpsState?.tool_actions_enabled
      ? 'Enable Tool actions in Agent Ops to approve code investigation'
      : codeRunAlreadyApproved
        ? 'Code investigation is already approved for this worktree'
        : workerReport?.status !== 'worker_ready'
          ? 'Prepare a ready worktree before approving code investigation'
          : !workerReport?.approval.branch_creation_approved
            ? 'Branch/worktree creation must be approved first'
            : '';
  const fixRunDisabledReason = agentOpsState?.kill_switch_enabled
    ? 'Engineer fix runs are disabled by the Agent Ops kill switch'
    : !agentOpsState?.tool_actions_enabled
      ? 'Enable Tool actions in Agent Ops to run the engineer agent'
      : fixRunTerminal
        ? 'Engineer fix run already reached a reviewable terminal state'
        : codeRunReport?.status !== 'code_investigation_ready'
          ? 'Approve code investigation before running the engineer agent'
          : '';

  async function handleStartWorker() {
    if (!window.confirm(`Prepare an engineering worktree for investigation ${investigation.investigation_id}?`)) return;

    setStartingWorker(true);
    setWorkerMessage(null);
    setWorkerError(null);
    try {
      const result = await startEngineeringWorker({
        profilePath: activeProfile?.profile_path,
        investigation_id: investigation.investigation_id,
        run_id: investigation.run_id,
        trace_id: investigation.trace_id,
        approve_branch: true,
        actor: 'operator',
        reason: 'Human-approved engineering worker worktree preparation',
      });
      setWorkerMessage(`${result.idempotent ? 'Existing worker' : 'Worker'} ${formatMachineLabel(result.worker_report.status)} · ${result.worker_report.worker_run_id}`);
      await onWorkerStarted();
    } catch (error) {
      setWorkerError(error instanceof Error ? error.message : 'Failed to start engineering worker');
    } finally {
      setStartingWorker(false);
    }
  }

  async function handleStartCodeRun() {
    if (!workerReport) return;
    if (!window.confirm(`Approve code investigation for worker run ${workerReport.worker_run_id}?`)) return;

    setStartingCodeRun(true);
    setCodeRunMessage(null);
    setCodeRunError(null);
    try {
      const result = await startEngineeringCodeRun({
        profilePath: activeProfile?.profile_path,
        investigation_id: investigation.investigation_id,
        worker_run_id: workerReport.worker_run_id,
        run_id: investigation.run_id,
        trace_id: investigation.trace_id,
        approve_code_edits: true,
        actor: 'operator',
        reason: 'Human-approved code investigation inside prepared worktree',
      });
      setCodeRunMessage(`${result.idempotent ? 'Existing code run' : 'Code run'} ${formatMachineLabel(result.code_run_report.status)} · ${result.code_run_report.code_run_id}`);
      await onWorkerStarted();
    } catch (error) {
      setCodeRunError(error instanceof Error ? error.message : 'Failed to start engineering code run');
    } finally {
      setStartingCodeRun(false);
    }
  }

  async function handleStartFixRun() {
    if (!workerReport || !codeRunReport) return;
    if (!window.confirm(`Run the engineer agent inside the prepared worktree for code run ${codeRunReport.code_run_id}? This can edit local files in the isolated worktree, but it will not create a PR, commit, push, deploy, or message customers.`)) return;

    setStartingFixRun(true);
    setFixRunMessage(null);
    setFixRunError(null);
    try {
      const result = await startEngineeringFixRun({
        profilePath: activeProfile?.profile_path,
        investigation_id: investigation.investigation_id,
        worker_run_id: workerReport.worker_run_id,
        code_run_id: codeRunReport.code_run_id,
        run_id: investigation.run_id,
        trace_id: investigation.trace_id,
        approve_fix_execution: true,
        execute_agent: true,
        actor: 'operator',
        reason: 'Operator-approved engineer-fix execution inside prepared worktree',
      });
      setFixRunMessage(`${result.idempotent ? 'Existing fix run' : 'Fix run'} ${formatMachineLabel(result.fix_run_report.status)} · ${result.fix_run_report.fix_run_id}`);
      await onWorkerStarted();
    } catch (error) {
      setFixRunError(error instanceof Error ? error.message : 'Failed to start engineering fix run');
    } finally {
      setStartingFixRun(false);
    }
  }

  return (
    <div className="space-y-4">
      <section className="bg-surface border border-card rounded-xl p-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold">Engineering Investigation</h3>
            <p className="mt-1 text-xs text-text-muted">
              Repo-aware internal artifact. It can prepare an investigation path, but code edits still require a separate approval gate.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge label={formatMachineLabel(investigation.status)} tone={engineeringStatusTone(investigation.status)} />
            {engineering && <Badge label={formatMachineLabel(engineering.recommended_action)} tone="primary" />}
            {preview && <Badge label={`Execution ${formatMachineLabel(preview.status)}`} tone={preview.status === 'blocked' ? 'warning' : 'primary'} />}
            {workerReport && <Badge label={`Worker ${formatMachineLabel(workerReport.status)}`} tone={workerReport.status === 'worker_ready' ? 'success' : workerReport.status === 'failed' || workerReport.status === 'preflight_failed' ? 'error' : 'warning'} />}
            {codeRunReport && <Badge label={`Code ${formatMachineLabel(codeRunReport.status)}`} tone={codeRunReport.status === 'code_investigation_ready' ? 'success' : codeRunReport.status === 'failed' || codeRunReport.status === 'preflight_failed' ? 'error' : 'warning'} />}
            {fixRunReport && <Badge label={`Fix ${formatMachineLabel(fixRunReport.status)}`} tone={fixRunReport.status === 'patch_ready_for_review' ? 'success' : fixRunReport.status === 'failed' || fixRunReport.status === 'blocked' ? 'error' : 'warning'} />}
          </div>
        </div>

        <div className="mt-4 grid lg:grid-cols-2 gap-4">
          <FieldList
            rows={[
              ['Investigation ID', investigation.investigation_id],
              ['Engineering run', engineering?.engineering_run_id || 'not generated'],
              ['Created', formatTimeAgo(investigation.created_at)],
              ['Repo target', engineering?.repo_target || 'unknown'],
              ['Engineering ready', engineering?.engineering_ready ? 'yes' : 'no'],
              ['PR candidate', engineering?.pr_candidate ? 'yes' : 'no'],
              ['Final review', engineering?.human_approval_required ? 'Operator required' : 'not required'],
            ]}
          />
          <FieldList
            rows={[
              ['Severity', investigation.investigation_summary.severity],
              ['Affected area', investigation.investigation_summary.affected_area],
              ['Reproduction quality', engineering?.reproduction_quality || 'unknown'],
              ['Risk level', engineering?.risk_level || 'unknown'],
              ['Safe to branch', engineering?.safe_to_create_branch ? 'yes' : 'no'],
              ['Safe to edit code', engineering?.safe_to_edit_code ? 'yes' : 'no'],
              ['Allowed action', investigation.safety_boundary.allowed_action_class],
            ]}
          />
        </div>

        {engineering?.reason && (
          <p className="mt-4 rounded-lg bg-card p-3 text-sm leading-6 text-text-secondary">
            {engineering.reason}
          </p>
        )}
      </section>

      <div className="grid lg:grid-cols-2 gap-4">
        <ListPanel title="Investigation Plan" items={engineering?.investigation_plan || []} />
        <ListPanel title="Required Gates" items={preview?.required_gates || []} />
        <ListPanel title="Suspected Paths" items={suspectedPaths} />
        <ListPanel title="Code Findings" items={codeFindingRows} />
      </div>

      {preview && (
        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold">Approved Worker</h3>
              <p className="mt-1 text-xs text-text-muted">
                Prepares the branch/worktree after human approval. Code edits and PR creation stay blocked.
              </p>
            </div>
            <button
              type="button"
              onClick={handleStartWorker}
              disabled={startingWorker || !canStartWorker}
              title={canStartWorker ? 'Prepare approved worktree' : workerDisabledReason}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {startingWorker ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Prepare Worktree
            </button>
          </div>

          {workerDisabledReason && !canStartWorker && (
            <p className="mt-3 rounded-lg bg-card p-3 text-xs leading-5 text-text-muted">{workerDisabledReason}</p>
          )}
          {workerMessage && <p className="mt-3 text-sm text-success">{workerMessage}</p>}
          {workerError && <p className="mt-3 text-sm text-error">{workerError}</p>}

          <div className="mt-3 grid lg:grid-cols-2 gap-4">
            <FieldList
              rows={[
                ['Branch', preview.branch_name || 'not allowed'],
                ['Worktree', preview.worktree_path || 'not planned'],
                ['Base ref', preview.base_ref],
                ['Blocked reason', preview.blocked_reason || 'not blocked'],
              ]}
            />
            <ListPanel title="Recommended Commands" items={preview.recommended_commands} />
          </div>
        </section>
      )}

      {workerReport && (
        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold">Latest Worker Report</h3>
              <p className="mt-1 text-xs text-text-muted">{workerReport.outcome_summary}</p>
            </div>
            <Badge label={formatMachineLabel(workerReport.status)} tone={workerReport.status === 'worker_ready' ? 'success' : workerReport.status === 'failed' || workerReport.status === 'preflight_failed' ? 'error' : 'warning'} />
          </div>
          <div className="mt-4 grid lg:grid-cols-2 gap-4">
            <FieldList
              rows={[
                ['Worker run', workerReport.worker_run_id],
                ['Created', formatTimeAgo(workerReport.created_at)],
                ['Branch approved', workerReport.approval.branch_creation_approved ? 'yes' : 'no'],
                ['Code edits approved', workerReport.approval.code_edits_approved ? 'yes' : 'no'],
                ['PR approved', workerReport.approval.pr_creation_approved ? 'yes' : 'no'],
                ['Next approval', formatMachineLabel(workerReport.gates.next_required_approval)],
              ]}
            />
            <FieldList
              rows={[
                ['Worktree', workerReport.worktree.path || 'not prepared'],
                ['Branch', workerReport.worktree.branch_name || 'not prepared'],
                ['Base ref', workerReport.worktree.base_ref || 'unknown'],
                ['Missing paths', String(workerReport.worktree.missing_paths.length)],
                ['GitNexus impact', workerReport.gates.gitnexus_impact_required ? 'required before edits' : 'not required'],
                ['Git status', workerReport.worktree.git_status_short || 'clean/not checked'],
              ]}
            />
          </div>
          <div className="mt-4 grid lg:grid-cols-2 gap-4">
            <ListPanel title="Worker Path Checks" items={workerReport.worktree.path_checks.map((check) => `${check.exists ? 'Found' : 'Missing'} ${check.path} · ${check.note}`)} />
            <ListPanel title="Worker Next Actions" items={workerReport.next_actions} />
          </div>
        </section>
      )}

      {workerReport && (
        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold">Code Investigation Gate</h3>
              <p className="mt-1 text-xs text-text-muted">
                Approves code investigation inside the prepared worktree only. PR creation, merge, deploy, and production actions stay blocked.
              </p>
            </div>
            <button
              type="button"
              onClick={handleStartCodeRun}
              disabled={startingCodeRun || !canStartCodeRun}
              title={canStartCodeRun ? 'Approve code investigation for this worktree' : codeRunDisabledReason}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {startingCodeRun ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ClipboardCheck className="w-4 h-4" />}
              Approve Code Investigation
            </button>
          </div>

          {codeRunDisabledReason && !canStartCodeRun && (
            <p className="mt-3 rounded-lg bg-card p-3 text-xs leading-5 text-text-muted">{codeRunDisabledReason}</p>
          )}
          {codeRunMessage && <p className="mt-3 text-sm text-success">{codeRunMessage}</p>}
          {codeRunError && <p className="mt-3 text-sm text-error">{codeRunError}</p>}

          {codeRunReport ? (
            <>
              <div className="mt-4 grid lg:grid-cols-2 gap-4">
                <FieldList
                  rows={[
                    ['Code run', codeRunReport.code_run_id],
                    ['Status', formatMachineLabel(codeRunReport.status)],
                    ['Outcome', formatMachineLabel(codeRunReport.outcome)],
                    ['Code edits approved', codeRunReport.approval.code_edits_approved ? 'yes' : 'no'],
                    ['PR approved', codeRunReport.approval.pr_creation_approved ? 'yes' : 'no'],
                    ['Next approval', formatMachineLabel(codeRunReport.next_required_approval)],
                  ]}
                />
                <FieldList
                  rows={[
                    ['Allowed action', codeRunReport.permissions.allowed_action_class],
                    ['Worktree', codeRunReport.worktree.path || 'not prepared'],
                    ['Branch', codeRunReport.worktree.current_branch || codeRunReport.worktree.branch_name || 'unknown'],
                    ['Git status', codeRunReport.worktree.git_status_short || 'clean'],
                    ['Missing paths', String(codeRunReport.worktree.missing_paths.length)],
                    ['GitNexus impact', codeRunReport.impact_requirements.gitnexus_required ? 'required before edits' : 'not required'],
                  ]}
                />
              </div>
              <div className="mt-4 grid lg:grid-cols-2 gap-4">
                <ListPanel title="Allowed Operations" items={codeRunReport.permissions.allowed_operations} />
                <ListPanel title="Forbidden Operations" items={codeRunReport.permissions.forbidden_operations} />
                <ListPanel title="Stop Conditions" items={codeRunReport.decision_contract.must_stop_when} />
                <ListPanel
                  title="Impact Targets"
                  items={codeRunReport.impact_requirements.targets.map((target) => `${target.path} · ${target.reason}`)}
                />
              </div>
              <div className="mt-4">
                <ListPanel title="Code Run Next Actions" items={codeRunReport.next_actions} />
              </div>
            </>
          ) : (
            <div className="mt-4 grid lg:grid-cols-2 gap-4">
              <FieldList
                rows={[
                  ['Worker run', workerReport.worker_run_id],
                  ['Worker status', formatMachineLabel(workerReport.status)],
                  ['Worktree', workerReport.worktree.path || 'not prepared'],
                  ['Next approval', formatMachineLabel(workerReport.gates.next_required_approval)],
                ]}
              />
              <ListPanel
                title="Before Code Edits"
                items={[
                  'Confirm the worker report is ready.',
                  'Approve this code investigation step explicitly.',
                  'Run GitNexus impact before editing any symbol.',
                  'Stop if the issue cannot be confirmed in code.',
                ]}
              />
            </div>
          )}
        </section>
      )}

      {codeRunReport && (
        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold">Engineer Fix Run</h3>
              <p className="mt-1 text-xs text-text-muted">
                Runs the engineer agent inside the prepared worktree and saves the local patch artifact for Operator review. PR creation stays blocked.
              </p>
            </div>
            <button
              type="button"
              onClick={handleStartFixRun}
              disabled={startingFixRun || !canStartFixRun}
              title={canStartFixRun ? 'Run engineer agent in the prepared worktree' : fixRunDisabledReason}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              {startingFixRun ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Wrench className="w-4 h-4" />}
              Run Engineer Agent
            </button>
          </div>

          {fixRunDisabledReason && !canStartFixRun && (
            <p className="mt-3 rounded-lg bg-card p-3 text-xs leading-5 text-text-muted">{fixRunDisabledReason}</p>
          )}
          {fixRunMessage && <p className="mt-3 text-sm text-success">{fixRunMessage}</p>}
          {fixRunError && <p className="mt-3 text-sm text-error">{fixRunError}</p>}

          {fixRunReport ? (
            <>
              <div className="mt-4 grid lg:grid-cols-2 gap-4">
                <FieldList
                  rows={[
                    ['Fix run', fixRunReport.fix_run_id],
                    ['Status', formatMachineLabel(fixRunReport.status)],
                    ['Outcome', formatMachineLabel(fixRunReport.outcome)],
                    ['Agent executed', fixRunReport.agent_execution.executed ? 'yes' : 'no'],
                    [
                      'Agent model',
                      `${fixRunReport.agent_execution.model_provider || fixRunReport.agent_execution.provider} · ${fixRunReport.agent_execution.model || 'unknown'}`,
                    ],
                    ['Exit code', fixRunReport.agent_execution.exit_code === null ? 'not run' : String(fixRunReport.agent_execution.exit_code)],
                    ['Next approval', formatMachineLabel(fixRunReport.next_required_approval)],
                  ]}
                />
                <FieldList
                  rows={[
                    ['Worktree', fixRunReport.worktree.path || codeRunReport.worktree.path || 'not prepared'],
                    ['Branch', fixRunReport.worktree.current_branch || fixRunReport.worktree.branch_name || 'unknown'],
                    ['Git before', fixRunReport.worktree.git_status_before || 'clean'],
                    ['Git after', fixRunReport.worktree.git_status_after || 'clean'],
                    ['Changed files', String(fixRunReport.patch.changed_files.length)],
                    ['PR approved', fixRunReport.approval.pr_creation_approved ? 'yes' : 'no'],
                  ]}
                />
              </div>

              <div className="mt-4 grid lg:grid-cols-2 gap-4">
                <ListPanel title="Changed Files" items={fixRunReport.patch.changed_files} />
                <ListPanel title="Fix Run Next Actions" items={fixRunReport.next_actions} />
                <ListPanel title="Fix Stop Conditions" items={fixRunReport.decision_contract.must_stop_when} />
                <ListPanel title="Fix Forbidden Operations" items={fixRunReport.permissions.forbidden_operations} />
              </div>

              {(fixRunReport.patch.diff_stat || fixRunReport.agent_execution.stdout_tail || fixRunReport.agent_execution.stderr_tail) && (
                <div className="mt-4 grid lg:grid-cols-2 gap-4">
                  {fixRunReport.patch.diff_stat && (
                    <div className="rounded-lg bg-card p-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Diff Stat</h4>
                      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-xs leading-5 text-text-secondary">
                        {fixRunReport.patch.diff_stat}
                      </pre>
                    </div>
                  )}
                  {(fixRunReport.agent_execution.stdout_tail || fixRunReport.agent_execution.stderr_tail) && (
                    <div className="rounded-lg bg-card p-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Agent Output</h4>
                      <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap text-xs leading-5 text-text-secondary">
                        {fixRunReport.agent_execution.stdout_tail || fixRunReport.agent_execution.stderr_tail}
                      </pre>
                    </div>
                  )}
                </div>
              )}

              {fixRunReport.errors.length > 0 && (
                <div className="mt-4">
                  <ListPanel title="Fix Run Errors" items={fixRunReport.errors} />
                </div>
              )}
            </>
          ) : (
            <div className="mt-4 grid lg:grid-cols-2 gap-4">
              <FieldList
                rows={[
                  ['Code run', codeRunReport.code_run_id],
                  ['Code status', formatMachineLabel(codeRunReport.status)],
                  ['Worktree', codeRunReport.worktree.path || 'not prepared'],
                  ['Allowed action', codeRunReport.permissions.allowed_action_class],
                ]}
              />
              <ListPanel
                title="Before Running"
                items={[
                  'Use only the prepared worktree.',
                  'Run GitNexus impact before editing symbols.',
                  'Stop if the issue cannot be confirmed from code and evidence.',
                  'Operator reviews local changes before any PR.',
                ]}
              />
            </div>
          )}
        </section>
      )}

      {engineering?.customer_follow_up_draft && (
        <section className="bg-surface border border-card rounded-xl p-4">
          <h3 className="font-semibold">Customer Follow-Up Draft</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-text-secondary">
            {engineering.customer_follow_up_draft}
          </p>
        </section>
      )}
    </div>
  );
}

function EmptyDetailPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className="bg-surface border border-card rounded-xl p-8 text-center">
      <Database className="w-8 h-8 mx-auto mb-3 text-text-muted" />
      <h3 className="font-semibold">{title}</h3>
      <p className="text-sm text-text-muted mt-1">{body}</p>
    </div>
  );
}

function OpsToggle({
  label,
  checked,
  onChange,
  disabled = false,
  tone = 'default',
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  tone?: 'default' | 'error';
}) {
  return (
    <button
      type="button"
      onClick={() => !disabled && onChange(!checked)}
      disabled={disabled}
      className="flex items-center justify-between gap-3 rounded-lg border border-card bg-surface px-3 py-2 text-sm text-text-secondary transition-colors hover:border-primary/30 disabled:opacity-50"
    >
      <span>{label}</span>
      <span className={`h-5 w-9 rounded-full p-0.5 transition-colors ${checked ? tone === 'error' ? 'bg-primary' : 'bg-primary' : 'bg-card'}`}>
        <span className={`block h-4 w-4 rounded-full transition-transform ${checked ? 'translate-x-4 bg-white' : 'bg-white border border-card'}`} />
      </span>
    </button>
  );
}

function RetrievalQualityPanel({ quality }: { quality: NonNullable<TriageReportListItem['retrieval_quality']> }) {
  const tone = !quality.retrieval_enabled
    ? 'default'
    : quality.warnings.length > 0
      ? 'warning'
      : quality.evidence_backed
        ? 'success'
        : 'error';
  const statusLabel = !quality.retrieval_enabled
    ? 'Retrieval off'
    : quality.evidence_backed
      ? 'Evidence backed'
      : 'No evidence match';

  return (
    <div className="bg-surface border border-card rounded-xl p-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <Database className="w-4 h-4 text-primary" />
            <h3 className="font-semibold">Retrieval Quality</h3>
          </div>
          <p className="text-xs text-text-muted mt-1">
            {quality.retrieved_sources} matched evidence source(s) from {quality.configured_sources} configured source(s)
          </p>
        </div>
        <Badge label={statusLabel} tone={tone} />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
        <RetrievalMetric label="Matched" value={quality.retrieved_sources} />
        <RetrievalMetric label="Freshness Known" value={quality.freshness_known_count} />
        <RetrievalMetric label="Stale" value={quality.stale_sources} />
        <RetrievalMetric label="Unknown Freshness" value={quality.unknown_freshness_sources} />
      </div>

      {quality.warnings.length > 0 && (
        <div className="mb-3 rounded-lg bg-warning/10 border border-warning/20 p-3">
          <div className="text-xs font-medium text-warning mb-1">Warnings</div>
          <ul className="space-y-1">
            {quality.warnings.map((warning) => (
              <li key={warning} className="text-sm text-text-secondary">{warning}</li>
            ))}
          </ul>
        </div>
      )}

      {quality.matched_sources.length === 0 ? (
        <p className="text-sm text-text-muted">No configured retrieval source was attached to this report.</p>
      ) : (
        <div className="space-y-2">
          {quality.matched_sources.map((source) => (
            <div key={`${source.source_id}-${source.reference}`} className="bg-card rounded-lg p-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{source.source_id}</span>
                    <Badge label={source.evidence_type} />
                    <Badge
                      label={source.freshness_status}
                      tone={source.freshness_status === 'fresh' ? 'success' : source.freshness_status === 'stale' ? 'warning' : 'default'}
                    />
                  </div>
                  <p className="text-xs text-text-muted mt-1 break-all">{source.reference}</p>
                </div>
                <div className="text-xs text-text-muted sm:text-right">
                  <div>v {source.version}</div>
                  <div>{source.last_updated}</div>
                </div>
              </div>
              <p className="text-sm text-text-secondary mt-2">{source.summary}</p>
              {source.freshness_policy && (
                <p className="text-xs text-text-muted mt-2">{source.freshness_policy}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {quality.missing_configured_source_ids.length > 0 && (
        <p className="text-xs text-text-muted mt-3">
          Not used in this report: {quality.missing_configured_source_ids.join(', ')}
        </p>
      )}
    </div>
  );
}

function RoutePreviewNotice({
  originalRoute,
  reviewRoute,
  loading,
  error,
  changed,
}: {
  originalRoute: NonNullable<TriageReportListItem['report']['support_route']> | null;
  reviewRoute: RouteResolutionResponse | null;
  loading: boolean;
  error: string | null;
  changed: boolean;
}) {
  if (loading && !reviewRoute) {
    return (
      <div className="mt-3 rounded-lg bg-card p-3 text-sm text-text-muted">
        Checking corrected route...
      </div>
    );
  }

  if (error) {
    return (
      <div className="mt-3 rounded-lg bg-error/10 border border-error/20 p-3 text-sm text-error">
        Route preview failed: {error}
      </div>
    );
  }

  if (!reviewRoute) return null;

  if (!originalRoute) {
    return (
      <div className="mt-3 rounded-lg bg-warning/10 border border-warning/20 p-3">
        <div className="text-xs font-medium text-warning mb-1">No stored route on this older report</div>
        <p className="text-sm text-text-secondary">
          Current review fields resolve to {reviewRoute.queue.name} · {reviewRoute.department.name} · {reviewRoute.sla_policy.name}.
        </p>
      </div>
    );
  }

  if (!changed) {
    return (
      <div className="mt-3 rounded-lg bg-success/10 border border-success/20 p-3">
        <div className="text-xs font-medium text-success mb-1">Route still matches review fields</div>
        <p className="text-sm text-text-secondary">
          {reviewRoute.queue.name} · {reviewRoute.department.name} · {reviewRoute.sla_policy.name}
        </p>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-lg bg-warning/10 border border-warning/20 p-3">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <AlertTriangle className="w-4 h-4 text-warning" />
        <div className="text-xs font-medium text-warning">Route would change after these corrections</div>
      </div>
      <div className="grid sm:grid-cols-2 gap-2 text-sm">
        <div className="bg-card rounded-lg p-2">
          <div className="text-xs text-text-muted mb-1">Stored route</div>
          <div className="text-text-secondary">{originalRoute.queue.name}</div>
          <div className="text-xs text-text-muted">{originalRoute.department.name} · {originalRoute.sla_policy.name}</div>
        </div>
        <div className="bg-card rounded-lg p-2">
          <div className="text-xs text-text-muted mb-1">Corrected route preview</div>
          <div className="text-text-secondary">{reviewRoute.queue.name}</div>
          <div className="text-xs text-text-muted">{reviewRoute.department.name} · {reviewRoute.sla_policy.name}</div>
        </div>
      </div>
      <p className="text-xs text-text-muted mt-2">
        Saving review corrections does not rewrite the stored route yet. Re-run/replay or send to investigation after confirming the corrected routing.
      </p>
    </div>
  );
}

function SupportRoutePanel({ route }: { route: NonNullable<TriageReportListItem['report']['support_route']> }) {
  return (
    <div className="bg-surface border border-card rounded-xl p-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <ClipboardCheck className="w-4 h-4 text-primary" />
            <h3 className="font-semibold">Routing Decision</h3>
          </div>
          <p className="text-xs text-text-muted mt-1">
            {route.config_version} · {route.matched_rule_id}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge label={route.route_to.priority} tone={route.route_to.priority === 'p0' || route.route_to.priority === 'p1' ? 'warning' : 'default'} />
          <Badge label={route.route_to.allowed_action_class} tone="primary" />
          {route.fallback_used && <Badge label="fallback" tone="warning" />}
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-3">
        <div className="bg-card rounded-lg p-3">
          <div className="text-xs text-text-muted mb-1">Queue</div>
          <div className="text-sm font-medium">{route.queue.name}</div>
          <div className="text-xs text-text-muted mt-1">{route.queue.description}</div>
        </div>
        <div className="bg-card rounded-lg p-3">
          <div className="text-xs text-text-muted mb-1">Department</div>
          <div className="text-sm font-medium">{route.department.name}</div>
          <div className="text-xs text-text-muted mt-1">
            {route.department.owner || 'No owner configured'} · {route.department.escalation_target}
          </div>
        </div>
        <div className="bg-card rounded-lg p-3">
          <div className="text-xs text-text-muted mb-1">SLA</div>
          <div className="text-sm font-medium">{route.sla_policy.name}</div>
          <div className="text-xs text-text-muted mt-1">
            Response {route.sla_policy.first_response_minutes}m · Review {route.sla_policy.human_review_minutes}m · Escalate {route.sla_policy.escalation_after_minutes}m
          </div>
        </div>
      </div>

      <div className="mt-3 rounded-lg bg-card p-3">
        <div className="text-xs text-text-muted mb-1">Matched rule</div>
        <p className="text-sm text-text-secondary">{route.matched_rule_description}</p>
      </div>
    </div>
  );
}

function RetrievalMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-card rounded-lg px-3 py-2">
      <div className="text-sm font-semibold">{value}</div>
      <div className="text-[11px] text-text-muted">{label}</div>
    </div>
  );
}

function ReplayComparePanel({ result }: { result: TriageReplayResponse }) {
  const changedFields = result.comparison.fields.filter((field) => field.changed);
  const unchangedFields = result.comparison.fields.length - changedFields.length;
  const evidenceAdded = result.comparison.evidence.added_refs;
  const evidenceRemoved = result.comparison.evidence.removed_refs;

  return (
    <div className="bg-surface border border-card rounded-xl p-4">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-3">
        <div>
          <div className="flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-primary" />
            <h3 className="font-semibold">Replay Compare</h3>
          </div>
          <p className="text-xs text-text-muted mt-1">
            {result.source_run_id} {'->'} {result.replay_run_id} · {result.latency_ms}ms
          </p>
        </div>
        <Badge label={result.exact_replay ? 'Exact input' : 'Best effort'} tone={result.exact_replay ? 'success' : 'warning'} />
      </div>

      {result.replay_warnings.length > 0 && (
        <div className="mb-3 rounded-lg bg-warning/10 border border-warning/20 p-3">
          <div className="text-xs font-medium text-warning mb-1">Replay Warnings</div>
          <ul className="space-y-1">
            {result.replay_warnings.map((warning) => (
              <li key={warning} className="text-sm text-text-secondary">{warning}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3">
        <RetrievalMetric label="Changed Fields" value={changedFields.length} />
        <RetrievalMetric label="Unchanged" value={unchangedFields} />
        <RetrievalMetric label="Evidence Added" value={evidenceAdded.length} />
        <RetrievalMetric label="Evidence Removed" value={evidenceRemoved.length} />
      </div>

      <div className="grid lg:grid-cols-2 gap-3">
        <div className="bg-card rounded-lg p-3">
          <div className="text-sm font-medium mb-2">Label Changes</div>
          {changedFields.length === 0 ? (
            <p className="text-sm text-text-muted">No compared labels changed.</p>
          ) : (
            <div className="space-y-2">
              {changedFields.map((field) => (
                <div key={field.field} className="text-sm">
                  <div className="text-xs text-text-muted">{field.field}</div>
                  <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-center">
                    <span className="truncate text-text-secondary">{String(field.before)}</span>
                    <span className="text-text-muted">{'->'}</span>
                    <span className="truncate text-text-secondary">{String(field.after)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-card rounded-lg p-3">
          <div className="text-sm font-medium mb-2">Evidence Changes</div>
          {evidenceAdded.length === 0 && evidenceRemoved.length === 0 ? (
            <p className="text-sm text-text-muted">No evidence references changed.</p>
          ) : (
            <div className="space-y-2">
              {evidenceAdded.length > 0 && (
                <div>
                  <div className="text-xs text-success mb-1">Added</div>
                  <ul className="space-y-1">
                    {evidenceAdded.map((ref) => (
                      <li key={`added-${ref}`} className="text-xs text-text-secondary break-all">{ref}</li>
                    ))}
                  </ul>
                </div>
              )}
              {evidenceRemoved.length > 0 && (
                <div>
                  <div className="text-xs text-warning mb-1">Removed</div>
                  <ul className="space-y-1">
                    {evidenceRemoved.map((ref) => (
                      <li key={`removed-${ref}`} className="text-xs text-text-secondary break-all">{ref}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-3 mt-3">
        <SummaryBlock title="Old Customer Response" body={result.old_report.customer_response_draft} />
        <SummaryBlock title="New Customer Response" body={result.new_report.customer_response_draft} />
      </div>

      <p className="text-xs text-text-muted mt-3 break-all">
        Saved replay report: {result.saved_path}
      </p>
    </div>
  );
}

function SeverityDot({ severity }: { severity: string }) {
  const color = severity === 'critical' || severity === 'high'
    ? 'bg-error'
    : severity === 'medium'
      ? 'bg-warning'
      : 'bg-text-muted';
  return <span className={`mt-1.5 w-2.5 h-2.5 rounded-full flex-shrink-0 ${color}`} />;
}

function Badge({ label, tone = 'default' }: { label: string; tone?: 'default' | 'primary' | 'success' | 'warning' | 'error' }) {
  const toneClass = {
    default: 'border-card bg-surface text-text-muted',
    primary: 'border-primary/20 bg-primary/10 text-primary',
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    error: 'border-error/30 bg-error/10 text-error',
  }[tone];

  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${toneClass}`}>
      {label}
    </span>
  );
}

function SummaryBlock({ title, body }: { title: string; body: string }) {
  return (
    <div className="bg-card rounded-lg p-3">
      <p className="text-xs text-text-muted mb-1">{title}</p>
      <p className="text-sm text-text-secondary">{body || 'No summary provided.'}</p>
    </div>
  );
}

function FieldList({ rows }: { rows: Array<[string, string]> }) {
  return (
    <div className="space-y-2">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-3 text-sm">
          <span className="text-text-muted">{label}</span>
          <span className="text-text-secondary text-right">{value}</span>
        </div>
      ))}
    </div>
  );
}

function withCurrentOption(options: string[] | undefined, currentValue: string): string[] {
  const uniqueOptions = Array.from(new Set([...(options || []), currentValue].filter(Boolean)));
  return uniqueOptions.length > 0 ? uniqueOptions : ['unknown'];
}

function LabeledSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
}) {
  return (
    <label>
      <span className="block text-xs text-text-muted mb-1">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-card rounded-lg px-3 py-2 text-sm outline-none"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

function ListPanel({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="bg-surface border border-card rounded-xl p-4">
      <h3 className="font-semibold mb-3">{title}</h3>
      {items.length === 0 ? (
        <p className="text-sm text-text-muted">None</p>
      ) : (
        <ul className="space-y-2">
          {items.map((item, index) => (
            <li key={`${item}-${index}`} className="text-sm text-text-secondary flex gap-2">
              <span className="text-text-muted">{index + 1}.</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
