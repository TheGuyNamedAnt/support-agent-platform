'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, BookOpen, CheckCircle, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  fetchCompanyProfiles,
  fetchTriageQueue,
  type AvailableCompanyProfile,
  type RetrievalQualitySource,
  type TriageQueueResponse,
  type TriageReportListItem,
} from '@/lib/triage';

type Tone = 'default' | 'primary' | 'success' | 'warning' | 'error';

interface KnowledgeSourceRow {
  id: string;
  type: string;
  path: string;
  enabled: boolean;
  freshnessPolicy: string;
  audience: string;
  matchedReports: number;
  references: string[];
  freshness: 'fresh' | 'stale' | 'unknown' | 'unused';
}

export default function KnowledgeCoveragePage() {
  return (
    <Suspense fallback={<KnowledgeLoadingState />}>
      <KnowledgeCoverageContent />
    </Suspense>
  );
}

function KnowledgeCoverageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [queue, setQueue] = useState<TriageQueueResponse | null>(null);
  const [profiles, setProfiles] = useState<AvailableCompanyProfile[]>([]);
  const [selectedProfilePath, setSelectedProfilePath] = useState(searchParams.get('profile') || '');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadKnowledge = useCallback(async (profilePathOverride?: string) => {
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
      setError(e instanceof Error ? e.message : 'Failed to load knowledge coverage');
    } finally {
      setLoading(false);
    }
  }, [searchParams, selectedProfilePath]);

  useEffect(() => {
    void loadKnowledge();
  }, [loadKnowledge]);

  function handleProfileChange(profilePath: string) {
    setSelectedProfilePath(profilePath);
    router.push(`/knowledge?profile=${encodeURIComponent(profilePath)}`);
    void loadKnowledge(profilePath);
  }

  const reports = useMemo(() => queue?.reports || [], [queue]);
  const sourceRows = useMemo(() => buildKnowledgeRows(queue, reports), [queue, reports]);
  const coverage = useMemo(() => buildCoverageSummary(reports, sourceRows), [reports, sourceRows]);
  const weakAreas = useMemo(() => buildWeakAreas(reports), [reports]);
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
                <BookOpen className="w-5 h-5 text-primary" />
                <h1 className="text-xl font-bold">Knowledge Coverage</h1>
              </div>
              <p className="text-xs text-text-muted truncate">
                Retrieval sources, stale docs, evidence gaps, and under-documented support areas.
              </p>
            </div>
            <button
              onClick={() => loadKnowledge()}
              className="p-2 rounded-lg hover:bg-card transition-colors"
              title="Refresh knowledge coverage"
            >
              <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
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

        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-semibold">{queue?.active_profile.company.name || 'Active Profile'}</h2>
              <p className="mt-1 text-xs text-text-muted">
                {queue?.active_profile.profile_path || 'Loading profile'} · {queue?.support_engine_dir || 'local support-engine'}
              </p>
              {profiles.length > 0 && (
                <select
                  value={selectedProfilePath}
                  onChange={(event) => handleProfileChange(event.target.value)}
                  className="mt-3 w-full rounded-lg bg-card px-3 py-2 text-sm text-text"
                  aria-label="Knowledge profile"
                >
                  {profiles.map((profile) => (
                    <option key={profile.profile_path} value={profile.profile_path}>
                      {profile.company.name} · {profile.project.slug}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 lg:min-w-[640px]">
              <Metric label="Configured Sources" value={coverage.configuredSources} suffix="" />
              <Metric label="Evidence Backed" value={coverage.evidenceBackedRate} tone="success" />
              <Metric label="Customer Safe" value={coverage.customerSafeSources} suffix="" tone="success" />
              <Metric label="Internal Only" value={coverage.internalSources} suffix="" tone={coverage.internalSources > 0 ? 'warning' : 'default'} />
              <Metric label="Unknown Freshness" value={coverage.unknownFreshness} suffix="" tone="warning" />
            </div>
          </div>
        </section>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-4">
            <section className="min-w-0 bg-surface border border-card rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <CheckCircle className="w-4 h-4 text-success" />
                <h2 className="font-semibold">Retrieval Sources</h2>
              </div>
              <div className="space-y-2">
                {sourceRows.length === 0 ? (
                  <p className="text-sm text-text-muted">No retrieval sources are configured.</p>
                ) : sourceRows.map((source) => (
                  <SourceCard key={source.id} source={source} />
                ))}
              </div>
            </section>

            <section className="min-w-0 bg-surface border border-card rounded-xl p-4">
              <div className="flex items-center gap-2 mb-3">
                <ShieldAlert className="w-4 h-4 text-warning" />
                <h2 className="font-semibold">Evidence Gaps</h2>
              </div>
              <div className="grid md:grid-cols-2 gap-3">
                <GapCard
                  title="Reports without configured evidence"
                  value={coverage.reportsWithoutEvidence}
                  detail={`${coverage.totalReports} total reports`}
                  tone={coverage.reportsWithoutEvidence > 0 ? 'warning' : 'success'}
                />
                <GapCard
                  title="Reports with retrieval warnings"
                  value={coverage.reportsWithWarnings}
                  detail="Warnings include stale, unknown, or missing configured sources."
                  tone={coverage.reportsWithWarnings > 0 ? 'warning' : 'success'}
                />
              </div>
            </section>
          </div>

          <aside className="min-w-0 space-y-4">
            <section className="bg-surface border border-card rounded-xl p-4">
              <h2 className="font-semibold">Weak Areas</h2>
              <p className="mt-1 text-xs text-text-muted">
                Areas with reports that lacked configured evidence.
              </p>
              <div className="mt-3 space-y-2">
                {weakAreas.length === 0 ? (
                  <p className="text-sm text-text-muted">No weak areas detected.</p>
                ) : weakAreas.map((area) => (
                  <div key={area.label} className="rounded-lg bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-sm font-medium">{area.label}</div>
                      <Badge label={`${area.value}`} tone={area.value > 2 ? 'warning' : 'default'} />
                    </div>
                    <div className="mt-2 h-1.5 rounded-full bg-surface overflow-hidden">
                      <div className="h-full rounded-full bg-warning" style={{ width: `${Math.min(area.value * 20, 100)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-surface border border-card rounded-xl p-4">
              <h2 className="font-semibold">Product Coverage</h2>
              <div className="mt-3 space-y-2">
                {(queue?.active_profile.products || []).map((product) => (
                  <div key={product.slug} className="rounded-lg bg-card p-3">
                    <div className="text-sm font-medium">{product.name}</div>
                    <div className="mt-1 text-xs text-text-muted">{product.platforms.join(', ') || 'No platforms configured'}</div>
                  </div>
                ))}
              </div>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
}

function KnowledgeLoadingState() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <RefreshCw className="w-6 h-6 animate-spin text-text-muted" />
    </div>
  );
}

function buildKnowledgeRows(queue: TriageQueueResponse | null, reports: TriageReportListItem[]): KnowledgeSourceRow[] {
  const configured = queue?.active_profile.retrieval_sources || [];
  return configured.map((source) => {
    const matched: RetrievalQualitySource[] = reports.flatMap((report) =>
      report.retrieval_quality?.matched_sources.filter((candidate) => candidate.source_id === source.id) || []
    );
    const freshnessValues = matched.map((item) => item.freshness_status);
    const freshness = matched.length === 0
      ? 'unused'
      : freshnessValues.includes('stale')
        ? 'stale'
        : freshnessValues.every((value) => value === 'fresh')
          ? 'fresh'
          : 'unknown';

    return {
      id: source.id,
      type: source.type,
      path: source.path || '',
      enabled: source.enabled !== false,
      freshnessPolicy: source.freshness_policy,
      audience: source.audience || 'customer_safe',
      matchedReports: new Set(matched.map((item) => item.reference)).size,
      references: Array.from(new Set(matched.map((item) => item.reference))).slice(0, 5),
      freshness,
    };
  });
}

function buildCoverageSummary(reports: TriageReportListItem[], sources: KnowledgeSourceRow[]) {
  const totalReports = reports.length;
  const evidenceBacked = reports.filter((report) => report.retrieval_quality?.evidence_backed).length;
  const reportsWithWarnings = reports.filter((report) => (report.retrieval_quality?.warnings.length || 0) > 0).length;
  return {
    totalReports,
    configuredSources: sources.length,
    evidenceBackedRate: totalReports ? Math.round((evidenceBacked / totalReports) * 100) : 0,
    reportsWithoutEvidence: totalReports - evidenceBacked,
    reportsWithWarnings,
    staleSources: sources.filter((source) => source.freshness === 'stale').length,
    unknownFreshness: sources.filter((source) => source.freshness === 'unknown' || source.freshness === 'unused').length,
    customerSafeSources: sources.filter((source) => source.audience === 'customer_safe').length,
    internalSources: sources.filter((source) => source.audience !== 'customer_safe').length,
  };
}

function buildWeakAreas(reports: TriageReportListItem[]) {
  const counts = new Map<string, number>();
  for (const report of reports) {
    if (report.retrieval_quality?.evidence_backed) continue;
    const area = report.report.affected_area || 'unknown';
    counts.set(area, (counts.get(area) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
}

function SourceCard({ source }: { source: KnowledgeSourceRow }) {
  const tone = source.freshness === 'fresh'
    ? 'success'
    : source.freshness === 'stale'
      ? 'warning'
      : source.freshness === 'unused'
        ? 'default'
        : 'warning';

  return (
    <div className="min-w-0 overflow-hidden rounded-xl bg-card p-3">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold">{source.id}</span>
            <Badge label={source.type} />
            <Badge label={source.audience} tone={source.audience === 'customer_safe' ? 'success' : 'warning'} />
            <Badge label={source.enabled ? 'enabled' : 'disabled'} tone={source.enabled ? 'success' : 'warning'} />
            <Badge label={source.freshness} tone={tone} />
          </div>
          <p className="mt-1 break-words text-xs text-text-muted">{source.path || 'No path configured'}</p>
        </div>
        <div className="shrink-0 text-xs text-text-muted sm:text-right">{source.matchedReports} refs</div>
      </div>
      {source.freshnessPolicy && <p className="mt-2 break-words text-xs text-text-muted">{source.freshnessPolicy}</p>}
      {source.references.length > 0 && (
        <div className="mt-2 space-y-1">
          {source.references.map((reference) => (
            <div key={reference} className="truncate text-xs text-text-secondary">{reference}</div>
          ))}
        </div>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  suffix = '%',
  tone = 'default',
}: {
  label: string;
  value: number;
  suffix?: string;
  tone?: Tone;
}) {
  return (
    <div className={`rounded-lg border px-3 py-2 ${toneClass(tone)}`}>
      <div className="text-sm font-semibold">{value}{suffix}</div>
      <div className="text-[11px] leading-tight text-current/75">{label}</div>
    </div>
  );
}

function GapCard({ title, value, detail, tone }: { title: string; value: number; detail: string; tone: Tone }) {
  return (
    <div className={`rounded-xl border p-3 ${toneClass(tone)}`}>
      <div className="text-xl font-semibold">{value}</div>
      <div className="text-sm font-medium">{title}</div>
      <div className="mt-1 text-xs text-current/75">{detail}</div>
    </div>
  );
}

function Badge({ label, tone = 'default' }: { label: string; tone?: Tone }) {
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${toneClass(tone)}`}>
      {label}
    </span>
  );
}

function toneClass(tone: Tone): string {
  return {
    default: 'border-card bg-surface text-text-muted',
    primary: 'border-primary/20 bg-primary/10 text-primary',
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    error: 'border-error/30 bg-error/10 text-error',
  }[tone];
}
