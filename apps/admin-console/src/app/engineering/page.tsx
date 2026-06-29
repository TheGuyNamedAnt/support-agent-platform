'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  CheckCircle,
  Clock,
  GitBranch,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import {
  fetchCompanyProfiles,
  fetchTriageQueue,
  type AvailableCompanyProfile,
  type TriageQueueResponse,
  type TriageReportListItem,
} from '@/lib/triage';
import { formatTimeAgo } from '@/lib/supabase';

type Tone = 'default' | 'success' | 'warning' | 'error' | 'primary';

interface EngineeringSummary {
  total: number;
  autoRuns: number;
  queued: number;
  worktreeReady: number;
  codeReady: number;
  blocked: number;
  needsClarification: number;
  finalReview: number;
}

export default function EngineeringPage() {
  return (
    <Suspense fallback={<EngineeringLoadingState />}>
      <EngineeringContent />
    </Suspense>
  );
}

function EngineeringContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [queue, setQueue] = useState<TriageQueueResponse | null>(null);
  const [profiles, setProfiles] = useState<AvailableCompanyProfile[]>([]);
  const [selectedProfilePath, setSelectedProfilePath] = useState(searchParams.get('profile') || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadEngineering = useCallback(async (profilePathOverride?: string) => {
    setLoading(true);
    setError(null);
    try {
      const requestedProfilePath = profilePathOverride || selectedProfilePath || searchParams.get('profile') || undefined;
      const [profileResult, nextQueue] = await Promise.all([
        fetchCompanyProfiles(),
        fetchTriageQueue(requestedProfilePath),
      ]);
      setProfiles(profileResult.profiles);
      setSelectedProfilePath(requestedProfilePath || nextQueue.active_profile.profile_path);
      setQueue(nextQueue);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load engineering lane');
    } finally {
      setLoading(false);
    }
  }, [searchParams, selectedProfilePath]);

  useEffect(() => {
    void loadEngineering();
  }, [loadEngineering]);

  function handleProfileChange(profilePath: string) {
    setSelectedProfilePath(profilePath);
    router.push(`/engineering?profile=${encodeURIComponent(profilePath)}`);
    void loadEngineering(profilePath);
  }

  const engineeringItems = useMemo(() => {
    return (queue?.reports || [])
      .filter((item) => item.ticket?.stage === 'engineering' || item.latest_engineering_autorun || item.latest_investigation || item.report.status === 'ready_for_investigation')
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  }, [queue]);

  const summary = useMemo(() => buildEngineeringSummary(engineeringItems), [engineeringItems]);

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-surface border-b border-card">
        <div className="max-w-6xl mx-auto px-4 py-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <GitBranch className="w-5 h-5 text-text-primary" />
                <h1 className="text-xl font-bold">Engineering Lane</h1>
              </div>
              <p className="mt-1 max-w-2xl text-xs text-text-muted">
                Same-ticket automation for app bugs: investigation, worktree gates, code-run readiness, and final Operator review.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {profiles.length > 0 && (
                <select
                  value={selectedProfilePath}
                  onChange={(event) => handleProfileChange(event.target.value)}
                  className="h-11 max-w-[260px] rounded-lg border border-card bg-surface px-3 text-sm"
                  aria-label="Engineering profile"
                >
                  {profiles.map((profile) => (
                    <option key={profile.profile_path} value={profile.profile_path}>
                      {profile.company.name} · {profile.project.slug}
                    </option>
                  ))}
                </select>
              )}
              <button
                onClick={() => loadEngineering(selectedProfilePath)}
                className="h-11 rounded-lg border border-card bg-surface px-3 text-sm hover:bg-card transition-colors"
              >
                <RefreshCw className={`inline h-4 w-4 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span className="ml-2 hidden sm:inline">Refresh</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 py-4 space-y-4">
        {error && (
          <div className="rounded-lg border border-error/20 bg-error/10 p-3 text-sm text-error">
            {error}
          </div>
        )}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-7">
          <Metric label="Engineering Tickets" value={summary.total} />
          <Metric label="Auto Runs" value={summary.autoRuns} tone="primary" />
          <Metric label="Queued" value={summary.queued} tone="success" />
          <Metric label="Worktree Ready" value={summary.worktreeReady} tone="primary" />
          <Metric label="Code Ready" value={summary.codeReady} tone="success" />
          <Metric label="Final Review" value={summary.finalReview} tone={summary.finalReview > 0 ? 'warning' : 'default'} />
          <Metric label="Needs Attention" value={summary.blocked + summary.needsClarification} tone={summary.blocked + summary.needsClarification > 0 ? 'warning' : 'default'} />
        </section>

        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 rounded-lg border border-card bg-surface">
            <div className="border-b border-card px-4 py-3">
              <h2 className="font-semibold">Same-Ticket Engineering Queue</h2>
              <p className="mt-1 text-xs text-text-muted">
                These are support reports that already have engineering evidence or are ready to enter the lane.
              </p>
            </div>
            <div className="divide-y divide-card">
              {loading && engineeringItems.length === 0 ? (
                <div className="flex items-center justify-center py-16 text-text-muted">
                  <RefreshCw className="h-5 w-5 animate-spin" aria-hidden="true" />
                </div>
              ) : engineeringItems.length === 0 ? (
                <div className="px-4 py-16 text-center text-sm text-text-muted">
                  No engineering tickets for this profile yet.
                </div>
              ) : engineeringItems.map((item) => (
                <EngineeringRow key={`${item.file_path}-${item.report.run_id}`} item={item} selectedProfilePath={selectedProfilePath} />
              ))}
            </div>
          </div>

          <aside className="space-y-4">
            <section className="rounded-lg border border-card bg-surface p-4">
              <div className="flex items-center gap-2">
                <CheckCircle className="h-4 w-4 text-success" aria-hidden="true" />
                <h2 className="font-semibold">Current Boundary</h2>
              </div>
              <div className="mt-3 space-y-2 text-sm text-text-secondary">
                <p>Support triage decides whether a ticket is engineering-related.</p>
                <p>Engineering automation creates investigation artifacts and can prepare guarded worktrees when tool actions are enabled.</p>
                <p>PR creation, merge, deploy, production data changes, refunds, and customer promises remain blocked until Operator reviews.</p>
              </div>
            </section>

            <section className="rounded-lg border border-card bg-surface p-4">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-warning" aria-hidden="true" />
                <h2 className="font-semibold">Review Boundary</h2>
              </div>
              <p className="mt-3 text-sm text-text-secondary">
                The engineer agent can create a local patch artifact inside the guarded worktree, but commits, PRs, merges, deploys, and customer messages still wait for Operator review.
              </p>
            </section>
          </aside>
        </section>
      </main>
    </div>
  );
}

function buildEngineeringSummary(items: TriageReportListItem[]): EngineeringSummary {
  const autoRuns = items.filter((item) => item.latest_engineering_autorun);
  return {
    total: items.length,
    autoRuns: autoRuns.length,
    queued: items.filter((item) =>
      item.latest_engineering_autorun?.status === 'investigation_created' ||
      item.latest_investigation?.status === 'queued_for_investigation'
    ).length,
    worktreeReady: items.filter((item) => item.latest_engineering_autorun?.status === 'worktree_ready').length,
    codeReady: items.filter((item) =>
      item.latest_engineering_autorun?.status === 'code_investigation_ready' ||
      item.latest_engineering_autorun?.status === 'patch_ready_for_review' ||
      item.latest_engineering_autorun?.status === 'no_code_changes'
    ).length,
    blocked: items.filter((item) =>
      item.latest_engineering_autorun?.status === 'blocked' ||
      item.latest_engineering_autorun?.status === 'failed' ||
      item.latest_engineering_autorun?.status === 'fix_unsafe_to_change' ||
      item.latest_investigation?.status === 'forbidden_for_engineering_agent'
    ).length,
    needsClarification: items.filter((item) =>
      item.latest_engineering_autorun?.status === 'needs_customer_clarification' ||
      item.latest_engineering_autorun?.status === 'fix_needs_customer_clarification' ||
      item.latest_engineering_autorun?.status === 'fix_cannot_reproduce' ||
      item.latest_investigation?.status === 'needs_customer_clarification'
    ).length,
    finalReview: items.filter((item) => item.latest_engineering_autorun?.final_review_required).length,
  };
}

function EngineeringRow({ item, selectedProfilePath }: { item: TriageReportListItem; selectedProfilePath: string }) {
  const autoRun = item.latest_engineering_autorun;
  const investigation = item.latest_investigation;
  const status = item.ticket?.state || autoRun?.status || investigation?.status || item.report.status;
  const triageHref = `/triage?${new URLSearchParams({
    ...(selectedProfilePath ? { profile: selectedProfilePath } : {}),
    run_id: item.report.run_id,
    trace_id: item.report.trace_id,
  }).toString()}`;
  const tone = engineeringTone(status);

  return (
    <Link href={triageHref} className="block px-4 py-3 transition-colors hover:bg-card">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-md border px-2 py-1 text-[11px] font-medium ${toneClass(tone)}`}>
              {formatMachineLabel(status)}
            </span>
            <span className="rounded-md border border-card bg-background px-2 py-1 text-[11px] text-text-muted">
              {formatMachineLabel(item.report.issue_type)} · {formatMachineLabel(item.report.affected_area)}
            </span>
            {item.ticket && (
              <span className="rounded-md border border-card bg-background px-2 py-1 text-[11px] text-text-muted">
                {formatMachineLabel(item.ticket.stage)} · owner {formatMachineLabel(item.ticket.current_owner)}
              </span>
            )}
            {autoRun?.final_review_required && (
              <span className="rounded-md border border-warning/20 bg-warning/10 px-2 py-1 text-[11px] font-medium text-warning">
                Operator review
              </span>
            )}
          </div>
          <h3 className="mt-2 truncate text-sm font-semibold">{item.report.title || 'Untitled engineering ticket'}</h3>
          <p className="mt-1 line-clamp-2 text-xs text-text-muted">
            {autoRun?.outcome_summary || investigation?.engineering_report?.reason || item.report.technical_summary || item.report.customer_summary}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-text-muted">
            <span>{formatTimeAgo(item.created_at)}</span>
            <span>Run {item.report.run_id.slice(0, 8)}</span>
            <span>{item.report.user_environment.platform}</span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-xs font-medium text-text-secondary">
          Open ticket
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </div>
      </div>
    </Link>
  );
}

function Metric({ label, value, tone = 'default' }: { label: string; value: number; tone?: Tone }) {
  return (
    <div className="rounded-lg border border-card bg-surface p-3">
      <div className={`text-lg font-semibold ${metricTextClass(tone)}`}>{value}</div>
      <div className="mt-1 text-[11px] text-text-muted">{label}</div>
    </div>
  );
}

function EngineeringLoadingState() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <Clock className="h-5 w-5 animate-pulse text-text-muted" aria-hidden="true" />
    </div>
  );
}

function formatMachineLabel(value: string | undefined): string {
  return (value || 'unknown')
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function engineeringTone(status: string): Tone {
  if (status === 'fix_ready_for_review') return 'success';
  if (status === 'engineering_investigation') return 'primary';
  if (status === 'patch_ready_for_review' || status === 'no_code_changes' || status === 'code_investigation_ready' || status === 'queued_for_investigation' || status === 'investigation_created') return 'success';
  if (status === 'fix_needs_customer_clarification' || status === 'fix_cannot_reproduce' || status === 'fix_unsafe_to_change') return 'warning';
  if (status === 'worktree_ready' || status === 'ready_for_investigation') return 'primary';
  if (status === 'needs_customer_clarification') return 'warning';
  if (status === 'blocked' || status === 'failed' || status === 'forbidden_for_engineering_agent') return 'error';
  return 'default';
}

function toneClass(tone: Tone): string {
  if (tone === 'success') return 'border-success/20 bg-success/10 text-success';
  if (tone === 'warning') return 'border-warning/20 bg-warning/10 text-warning';
  if (tone === 'error') return 'border-error/20 bg-error/10 text-error';
  if (tone === 'primary') return 'border-text-primary/20 bg-card text-text-primary';
  return 'border-card bg-background text-text-secondary';
}

function metricTextClass(tone: Tone): string {
  if (tone === 'success') return 'text-success';
  if (tone === 'warning') return 'text-warning';
  if (tone === 'error') return 'text-error';
  return 'text-text-primary';
}
