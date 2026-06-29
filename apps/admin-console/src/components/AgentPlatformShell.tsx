'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bot,
  BrainCircuit,
  Building2,
  FlaskConical,
  GitBranch,
  Inbox,
  MessageSquareText,
  RadioTower,
  ScrollText,
  Settings2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AgentOpsState, AvailableCompanyProfile } from '@/lib/triage';

interface CompanyProfilesResponse {
  support_engine_dir: string;
  active_profile_path: string;
  profiles: AvailableCompanyProfile[];
}

interface AgentOpsResponse {
  state: AgentOpsState;
}

interface PlatformNavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
  match: string[];
}

interface PlatformNavGroup {
  title: string;
  items: PlatformNavItem[];
}

const NAV_GROUPS: PlatformNavGroup[] = [
  {
    title: 'Support',
    items: [
      {
        label: 'Overview',
        href: '/',
        icon: Inbox,
        description: 'Live support and platform command center',
        match: ['/'],
      },
      {
        label: 'Triage',
        href: '/triage',
        icon: Bot,
        description: 'AI review queue and same-ticket engineering lane',
        match: ['/triage'],
      },
      {
        label: 'Conversation Lab',
        href: '/conversation-lab',
        icon: MessageSquareText,
        description: 'Test customer conversations against the agent',
        match: ['/conversation-lab'],
      },
    ],
  },
  {
    title: 'Platform',
    items: [
      {
        label: 'Engineering',
        href: '/engineering',
        icon: GitBranch,
        description: 'Investigation, worktree, and code-run gates',
        match: ['/engineering'],
      },
      {
        label: 'Knowledge',
        href: '/knowledge',
        icon: BrainCircuit,
        description: 'Project knowledge coverage and source freshness',
        match: ['/knowledge'],
      },
      {
        label: 'Evals',
        href: '/evals',
        icon: FlaskConical,
        description: 'Behavior, safety, and regression checks',
        match: ['/evals'],
      },
      {
        label: 'Stats',
        href: '/stats',
        icon: BarChart3,
        description: 'Live metrics and quality signals',
        match: ['/stats'],
      },
    ],
  },
  {
    title: 'Configuration',
    items: [
      {
        label: 'Profiles',
        href: '/profiles',
        icon: Building2,
        description: 'Company profile, taxonomy, queues, and SLAs',
        match: ['/profiles'],
      },
      {
        label: 'Agent Ops',
        href: '/agent-ops',
        icon: Settings2,
        description: 'Mode, kill switch, replies, and tool actions',
        match: ['/agent-ops'],
      },
    ],
  },
];

function activeFor(pathname: string, item: PlatformNavItem): boolean {
  return item.match.some((match) => pathname === match || (match !== '/' && pathname.startsWith(`${match}/`)));
}

function profileAwareHref(href: string, profilePath: string): string {
  if (!profilePath) return href;
  if (!['/', '/triage', '/conversation-lab', '/engineering', '/knowledge', '/evals', '/stats', '/profiles', '/agent-ops'].includes(href)) {
    return href;
  }
  return `${href}?profile=${encodeURIComponent(profilePath)}`;
}

function formatPath(path: string): string {
  if (!path) return 'No backend path loaded';
  const marker = '/Documents/Repos/';
  const index = path.indexOf(marker);
  return index >= 0 ? path.slice(index + marker.length) : path;
}

function modeTone(state: AgentOpsState | null): string {
  if (!state) return 'bg-card text-text-muted border-card';
  if (state.kill_switch_enabled) return 'bg-error/10 text-error border-error/20';
  if (state.tool_actions_enabled) return 'bg-warning/10 text-warning border-warning/20';
  if (state.engineering_autorun_enabled) return 'bg-success/10 text-success border-success/20';
  return 'bg-card text-text-secondary border-card';
}

function modeLabel(state: AgentOpsState | null): string {
  if (!state) return 'Loading ops';
  if (state.kill_switch_enabled) return 'Kill switch';
  if (state.tool_actions_enabled) return 'Tool actions on';
  if (state.engineering_autorun_enabled) return 'Auto engineering';
  return state.mode || 'Shadow';
}

export function AgentPlatformShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const selectedProfileFromUrl = searchParams.get('profile') || '';
  const [profilesResponse, setProfilesResponse] = useState<CompanyProfilesResponse | null>(null);
  const [opsState, setOpsState] = useState<AgentOpsState | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadPlatformContext() {
      try {
        const profileResponse = await fetch('/api/company-profiles', { cache: 'no-store' });
        if (profileResponse.ok) {
          const nextProfiles = (await profileResponse.json()) as CompanyProfilesResponse;
          if (!cancelled) setProfilesResponse(nextProfiles);
        }
      } catch {
        if (!cancelled) setProfilesResponse(null);
      }

      try {
        const opsUrl = selectedProfileFromUrl
          ? `/api/agent-ops?profile=${encodeURIComponent(selectedProfileFromUrl)}`
          : '/api/agent-ops';
        const opsResponse = await fetch(opsUrl, { cache: 'no-store' });
        if (opsResponse.ok) {
          const nextOps = (await opsResponse.json()) as AgentOpsResponse;
          if (!cancelled) setOpsState(nextOps.state);
        }
      } catch {
        if (!cancelled) setOpsState(null);
      }
    }

    void loadPlatformContext();
    const interval = window.setInterval(loadPlatformContext, 10000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [selectedProfileFromUrl]);

  const activeProfilePath = selectedProfileFromUrl || profilesResponse?.active_profile_path || '';
  const activeProfile = useMemo(() => {
    return profilesResponse?.profiles.find((profile) => profile.profile_path === activeProfilePath) ||
      profilesResponse?.profiles.find((profile) => profile.active) ||
      profilesResponse?.profiles[0];
  }, [activeProfilePath, profilesResponse]);

  const mobileItems = NAV_GROUPS.flatMap((group) => group.items).filter((item) =>
    ['Overview', 'Triage', 'Conversation Lab', 'Engineering', 'Stats', 'Agent Ops'].includes(item.label)
  );

  return (
    <div className="min-h-screen bg-background text-text-primary">
      <aside className="hidden lg:flex fixed inset-y-0 left-0 z-30 w-72 flex-col border-r border-card bg-surface">
        <div className="border-b border-card px-5 py-5">
          <Link href={profileAwareHref('/', activeProfilePath)} className="group flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-text-primary text-white">
              <ScrollText className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-semibold leading-5">Agent Platform</span>
              <span className="block truncate text-xs text-text-muted">Reusable support + engineering console</span>
            </span>
          </Link>
        </div>

        <div className="border-b border-card px-5 py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-text-muted">Active project</p>
              <p className="mt-1 truncate text-sm font-semibold">{activeProfile?.company.name || 'Loading profile'}</p>
              <p className="truncate text-xs text-text-muted">{activeProfile?.project.slug || activeProfilePath || 'No profile'}</p>
            </div>
            <span className={`shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium ${modeTone(opsState)}`}>
              {modeLabel(opsState)}
            </span>
          </div>
          <p className="mt-3 truncate text-[11px] text-text-muted">
            Engine: {formatPath(profilesResponse?.support_engine_dir || '')}
          </p>
        </div>

        <nav className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="mb-5">
              <p className="px-2 text-[11px] font-medium uppercase tracking-[0.12em] text-text-muted">
                {group.title}
              </p>
              <div className="mt-2 space-y-1">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeFor(pathname, item);
                  const href = profileAwareHref(item.href, activeProfilePath);
                  return (
                    <Link
                      key={`${group.title}-${item.label}`}
                      href={href}
                      className={`group flex items-start gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
                        isActive
                          ? 'border-text-primary bg-text-primary text-white'
                          : 'border-transparent text-text-secondary hover:border-card hover:bg-card hover:text-text-primary'
                      }`}
                    >
                      <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-text-muted group-hover:text-text-primary'}`} aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="block font-medium leading-5">{item.label}</span>
                        <span className={`block text-xs leading-4 ${isActive ? 'text-white/70' : 'text-text-muted'}`}>
                          {item.description}
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div className="border-t border-card px-5 py-4">
          <div className="flex items-center gap-2 text-xs text-text-muted">
            <RadioTower className="h-4 w-4" aria-hidden="true" />
            <span className="truncate">
              {opsState?.customer_replies_enabled ? 'Customer replies enabled' : 'Customer replies guarded'}
            </span>
          </div>
        </div>
      </aside>

      <div className="lg:pl-72">
        <div className="border-b border-card bg-surface px-4 py-3 lg:hidden">
          <div className="flex items-center justify-between gap-3">
            <Link href="/" className="flex min-h-11 min-w-0 items-center gap-2">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-text-primary text-white">
                <ScrollText className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold">Agent Platform</span>
                <span className="block truncate text-xs text-text-muted">{activeProfile?.company.name || 'Loading profile'}</span>
              </span>
            </Link>
            <span className={`shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium ${modeTone(opsState)}`}>
              {modeLabel(opsState)}
            </span>
          </div>
          <nav className="mt-3 flex gap-2 overflow-x-auto pb-1 hide-scrollbar" aria-label="Agent platform">
            {mobileItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeFor(pathname, item);
              return (
                <Link
                  key={item.label}
                  href={profileAwareHref(item.href, activeProfilePath)}
                  className={`flex min-h-11 shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                    isActive
                      ? 'border-text-primary bg-text-primary text-white'
                      : 'border-card bg-background text-text-secondary'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <main className="min-w-0">
          {children}
        </main>
      </div>
    </div>
  );
}
