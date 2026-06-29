'use client';

import { Suspense, useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  BarChart3,
  BookOpen,
  Bot,
  MessageCircle,
  CheckCircle,
  Clock,
  AlertCircle,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Minus,
  RefreshCw,
  Search,
  X,
  Bell,
  BellOff,
  Bug,
  Sparkles,
  ShieldAlert,
  TestTube2,
} from 'lucide-react';
import {
  SupportConversation,
  getStatusLabel,
  isFixed,
  formatTimeAgo,
} from '@/lib/supabase';
import { subscribeToConversations } from '@/lib/api';
import {
  evalViolationCount,
  fetchLiveSupportIntake,
  fetchTriageQueue,
  runConversationTriage,
  type LiveSupportIntakeItem,
  type LiveSupportIntakeResponse,
  type TriageQueueResponse,
  type TriageReportListItem,
} from '@/lib/triage';

type StatusFilter = 'all' | 'needs_response' | 'waiting' | 'fixed';
type PriorityFilter = 'all' | 'high' | 'normal' | 'low';
type TaxonomyFilter = 'all' | 'untriaged' | string;

function extractContextValue(context: string | undefined, label: string): string {
  if (!context) return '';
  const escapedLabel = label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = context.match(new RegExp(`${escapedLabel}:\\s*([^\\n]+)`, 'i'));
  return match?.[1]?.trim() || '';
}

function formatTaxonomyLabel(value: string): string {
  return value
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function reportResolutionMode(item: TriageReportListItem | undefined): string {
  if (!item) return 'untriaged';
  if (item.report.resolution_mode) return item.report.resolution_mode;
  if (item.report.escalation_required) return item.report.status === 'ready_for_investigation' ? 'needs_investigation' : 'needs_human';
  if (item.report.follow_up_questions.length > 0 || item.report.missing_information.length > 0) return 'ask_follow_up';
  return 'answer_now';
}

function isDeflectionEligible(item: TriageReportListItem): boolean {
  if (typeof item.report.deflection_eligible === 'boolean') return item.report.deflection_eligible;
  return !item.report.escalation_required && reportResolutionMode(item) !== 'needs_human' && reportResolutionMode(item) !== 'needs_investigation';
}

function replyGateDecision(item: TriageReportListItem | undefined): string {
  return item?.report.reply_gate?.decision || item?.report.reply_delivery_mode || 'draft_for_human';
}

function replyGateLabel(item: TriageReportListItem | undefined): string {
  if (item?.latest_reply_delivery_preview) {
    return item.latest_reply_delivery_preview.send_enabled ? 'Ready to send' : 'Delivery preview';
  }
  if (item?.latest_reply_approval) {
    if (item.latest_reply_approval.decision === 'approved_to_send') return 'Reply approved';
    if (item.latest_reply_approval.decision === 'needs_revision') return 'Reply needs revision';
    return 'Reply held';
  }
  const decision = replyGateDecision(item);
  if (decision === 'auto_send_eligible') return 'Reply ready';
  if (decision === 'blocked') return 'Reply blocked';
  if (decision === 'shadow_only') return 'Shadow only';
  return 'Draft review';
}

function replyGateTone(item: TriageReportListItem | undefined): 'text-success' | 'text-warning' | 'text-error' | 'text-text-secondary' {
  if (item?.latest_reply_delivery_preview) {
    return item.latest_reply_delivery_preview.send_enabled ? 'text-success' : 'text-warning';
  }
  if (item?.latest_reply_approval) {
    if (item.latest_reply_approval.decision === 'approved_to_send') return 'text-success';
    if (item.latest_reply_approval.decision === 'needs_revision') return 'text-warning';
    return 'text-text-secondary';
  }
  const decision = replyGateDecision(item);
  if (decision === 'auto_send_eligible') return 'text-success';
  if (decision === 'blocked') return 'text-error';
  if (decision === 'shadow_only') return 'text-text-secondary';
  return 'text-warning';
}

function knownIssueRelated(item: TriageReportListItem | undefined): boolean {
  if (!item) return false;
  return Boolean(item.ticket?.flags.known_issue_related) ||
    item.report.evidence_sources.some((source) => {
      const haystack = `${source.type} ${source.reference} ${source.summary}`.toLowerCase();
      return haystack.includes('known_bug') ||
        haystack.includes('known bug') ||
        haystack.includes('known-bugs') ||
        haystack.includes('known issue');
    }) ||
    item.latest_investigation?.status === 'duplicate_known_issue';
}

function duplicatePossible(item: TriageReportListItem | undefined): boolean {
  if (!item) return false;
  return Boolean(item.ticket?.flags.duplicate_possible) ||
    item.report.status === 'duplicate_possible' ||
    item.latest_investigation?.status === 'duplicate_known_issue';
}

function triageReviewPath(item: TriageReportListItem, profilePath?: string): string {
  const params = new URLSearchParams({
    run_id: item.report.run_id,
    trace_id: item.report.trace_id,
  });
  const resolvedProfilePath = profilePath || item.ticket?.profile_path;
  if (resolvedProfilePath) params.set('profile', resolvedProfilePath);
  return `/triage?${params.toString()}`;
}

export default function ConversationsPage() {
  return (
    <Suspense fallback={<ConversationsLoadingState />}>
      <ConversationsContent />
    </Suspense>
  );
}

function ConversationsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedProfilePath = searchParams.get('profile') || '';
  const [conversations, setConversations] = useState<SupportConversation[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [taxonomyFilter, setTaxonomyFilter] = useState<TaxonomyFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notificationsEnabled, setNotificationsEnabled] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission>('default');
  const [triageQueue, setTriageQueue] = useState<TriageQueueResponse | null>(null);
  const [liveIntake, setLiveIntake] = useState<LiveSupportIntakeResponse | null>(null);
  const [triageLoading, setTriageLoading] = useState(true);
  const [runningTriageConversationId, setRunningTriageConversationId] = useState<string | null>(null);
  const [triageActionError, setTriageActionError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const previousConversationsRef = useRef<SupportConversation[]>([]);

  const scopedPath = useCallback((path: string) => {
    return selectedProfilePath ? `${path}?profile=${encodeURIComponent(selectedProfilePath)}` : path;
  }, [selectedProfilePath]);

  // Request notification permission
  const requestNotificationPermission = useCallback(async () => {
    if (!('Notification' in window)) {
      console.log('Notifications not supported');
      return;
    }

    const permission = await Notification.requestPermission();
    setNotificationPermission(permission);
    if (permission === 'granted') {
      setNotificationsEnabled(true);
      localStorage.setItem('notificationsEnabled', 'true');
    }
  }, []);

  // Show notification for new message
  const showNotification = useCallback((conversation: SupportConversation) => {
    if (!notificationsEnabled || notificationPermission !== 'granted') return;

    const notification = new Notification('New Customer Message', {
      body: `${conversation.feedback_title || 'New message'}: ${conversation.last_message_preview || 'New message received'}`,
      icon: '/icon-192x192.png',
      tag: conversation.id,
      requireInteraction: true,
    });

    notification.onclick = () => {
      window.focus();
      router.push(scopedPath(`/chat/${conversation.id}`));
      notification.close();
    };

    // Play sound
    const audio = new Audio('/notification.mp3');
    audio.volume = 0.5;
    audio.play().catch(() => {});
  }, [notificationsEnabled, notificationPermission, router, scopedPath]);

  // Update tab title with unread count
  const updateTabTitle = useCallback((unreadCount: number) => {
    const baseTitle = 'Agent Platform';
    if (unreadCount > 0) {
      document.title = `(${unreadCount}) ${baseTitle}`;
    } else {
      document.title = baseTitle;
    }
  }, []);

  const loadConversations = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const intake = await fetchLiveSupportIntake(selectedProfilePath || undefined);
      setLiveIntake(intake);
      setConversations(intake.conversations);
      previousConversationsRef.current = intake.conversations;

      // Update tab title
      const needsResponse = intake.conversations.filter((c) => c.status === 'waiting_admin').length;
      updateTabTitle(needsResponse);
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'Failed to load conversations');
    } finally {
      setLoading(false);
    }
  }, [selectedProfilePath, updateTabTitle]);

  const loadTriageOverview = useCallback(async () => {
    setTriageLoading(true);
    try {
      setTriageQueue(await fetchTriageQueue(selectedProfilePath || undefined));
    } catch {
      setTriageQueue(null);
    } finally {
      setTriageLoading(false);
    }
  }, [selectedProfilePath]);

  useEffect(() => {
    // Check saved notification preference
    const saved = localStorage.getItem('notificationsEnabled');
    if (saved === 'true' && 'Notification' in window) {
      setNotificationPermission(Notification.permission);
      setNotificationsEnabled(Notification.permission === 'granted');
    }

    loadConversations();
    loadTriageOverview();

    const unsubscribe = subscribeToConversations((updated) => {
      // Check for new messages
      const previous = previousConversationsRef.current;

      updated.forEach((conv) => {
        const prevConv = previous.find((p) => p.id === conv.id);
        if (prevConv) {
          // Check if there's a new message from user
          if (
            conv.status === 'waiting_admin' &&
            prevConv.status !== 'waiting_admin' &&
            conv.last_message_at !== prevConv.last_message_at
          ) {
            showNotification(conv);
          }
        }
      });

      const needsResponse = updated.filter((c) => c.status === 'waiting_admin').length;
      updateTabTitle(needsResponse);
      void loadConversations();
    });

    return () => {
      unsubscribe();
    };
  }, [loadConversations, loadTriageOverview, showNotification, updateTabTitle]);

  useEffect(() => {
    if (showSearch && searchInputRef.current) {
      searchInputRef.current.focus();
    }
  }, [showSearch]);

  const triageByConversationId = useMemo(() => {
    const map = new Map<string, TriageReportListItem>();
    for (const item of triageQueue?.reports || []) {
      const conversationId = extractContextValue(item.report.replay_input?.conversation_history, 'Conversation id');
      if (conversationId && !map.has(conversationId)) {
        map.set(conversationId, item);
      }
    }
    return map;
  }, [triageQueue]);

  const intakeByConversationId = useMemo(() => {
    const map = new Map<string, LiveSupportIntakeItem>();
    for (const item of liveIntake?.tickets || []) {
      map.set(item.conversation.id, item);
    }
    return map;
  }, [liveIntake]);

  const taxonomyCounts = useMemo(() => {
    const counts = new Map<string, number>();
    let untriaged = 0;
    for (const conversation of conversations) {
      const triage = triageByConversationId.get(conversation.id);
      if (!triage) {
        untriaged += 1;
        continue;
      }
      const issueType = triage.report.issue_type || 'unknown';
      counts.set(issueType, (counts.get(issueType) || 0) + 1);
    }
    return { counts, untriaged };
  }, [conversations, triageByConversationId]);

  const issueTypeOptions = useMemo(() => {
    const profileIssueTypes = triageQueue?.active_profile.issue_types || [];
    const seenIssueTypes = Array.from(taxonomyCounts.counts.keys());
    return Array.from(new Set([...profileIssueTypes, ...seenIssueTypes])).filter(Boolean);
  }, [taxonomyCounts, triageQueue?.active_profile.issue_types]);

  // Filter conversations
  const filteredConversations = conversations.filter((conv) => {
    // Status filter
    const statusMatch = (() => {
      switch (statusFilter) {
        case 'needs_response':
          return conv.status === 'waiting_admin';
        case 'waiting':
          return conv.status === 'waiting_user' || conv.status === 'open';
        case 'fixed':
          return isFixed(conv);
        default:
          return true;
      }
    })();

    // Priority filter
    const priorityMatch =
      priorityFilter === 'all' || conv.admin_priority === priorityFilter;

    const triage = triageByConversationId.get(conv.id);
    const issueType = triage?.report.issue_type || 'untriaged';
    const taxonomyMatch =
      taxonomyFilter === 'all' ||
      (taxonomyFilter === 'untriaged' && !triage) ||
      issueType === taxonomyFilter;

    // Search filter
    const searchMatch =
      searchQuery === '' ||
      (conv.feedback_title?.toLowerCase().includes(searchQuery.toLowerCase()) ?? false) ||
      (conv.feedback_description?.toLowerCase().includes(searchQuery.toLowerCase()) ?? false) ||
      (conv.user_email?.toLowerCase().includes(searchQuery.toLowerCase()) ?? false) ||
      (conv.user_hash?.toLowerCase().includes(searchQuery.toLowerCase()) ?? false) ||
      (issueType.toLowerCase().includes(searchQuery.toLowerCase())) ||
      (triage?.report.affected_area.toLowerCase().includes(searchQuery.toLowerCase()) ?? false);

    return statusMatch && priorityMatch && taxonomyMatch && searchMatch;
  });

  // Sort by priority then by date
  const sortedConversations = [...filteredConversations].sort((a, b) => {
    // Priority order: high (0), normal (1), low (2)
    const priorityOrder = { high: 0, normal: 1, low: 2 };
    const priorityDiff = priorityOrder[a.admin_priority] - priorityOrder[b.admin_priority];
    if (priorityDiff !== 0) return priorityDiff;

    // Then by last message time
    const aTime = a.last_message_at || a.created_at;
    const bTime = b.last_message_at || b.created_at;
    return new Date(bTime).getTime() - new Date(aTime).getTime();
  });

  const needsResponseCount = conversations.filter(
    (c) => c.status === 'waiting_admin'
  ).length;
  const commandCenter = buildCommandCenterSummary(triageQueue, conversations, liveIntake);
  const activeProfilePath = selectedProfilePath || liveIntake?.profile_path || triageQueue?.active_profile.profile_path || '';

  const toggleNotifications = () => {
    if (notificationsEnabled) {
      setNotificationsEnabled(false);
      localStorage.setItem('notificationsEnabled', 'false');
    } else {
      requestNotificationPermission();
    }
  };

  async function handleRunLiveTriage(intake: LiveSupportIntakeItem) {
    if (runningTriageConversationId) return;
    setRunningTriageConversationId(intake.conversation.id);
    setTriageActionError(null);
    try {
      const result = await runConversationTriage(intake.triage_input);
      await Promise.all([
        loadConversations(),
        loadTriageOverview(),
      ]);
      const params = new URLSearchParams({
        run_id: result.report.run_id,
        trace_id: result.report.trace_id,
      });
      const profilePath = selectedProfilePath || intake.triage_input.profilePath;
      if (profilePath) params.set('profile', profilePath);
      router.push(`/triage?${params.toString()}`);
    } catch (error) {
      setTriageActionError(error instanceof Error ? error.message : 'Failed to run AI triage for live ticket');
    } finally {
      setRunningTriageConversationId(null);
    }
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-surface border-b border-card safe-area-top">
        <div className="max-w-2xl mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <h1 className="text-xl font-bold">Agent Platform</h1>
              <p className="text-xs text-text-muted">Universal console for support, engineering, evals, knowledge, and ops.</p>
            </div>
            <div className="flex items-center gap-1">
              {/* Notification toggle */}
              <button
                onClick={toggleNotifications}
                className={`p-2 rounded-lg transition-colors ${
                  notificationsEnabled
                    ? 'text-primary bg-primary/10'
                    : 'text-text-muted hover:bg-card'
                }`}
                title={notificationsEnabled ? 'Notifications enabled' : 'Enable notifications'}
              >
                {notificationsEnabled ? (
                  <Bell className="w-5 h-5" />
                ) : (
                  <BellOff className="w-5 h-5" />
                )}
              </button>
              {/* Local conversation lab */}
              <button
                onClick={() => router.push(scopedPath('/conversation-lab'))}
                className="p-2 rounded-lg text-text-secondary hover:bg-card transition-colors"
                title="Open local conversation lab"
              >
                <TestTube2 className="w-5 h-5" />
              </button>
              {/* AI review queue */}
              <button
                onClick={() => router.push(scopedPath('/triage'))}
                className="p-2 rounded-lg text-primary hover:bg-card transition-colors"
                title="AI Review"
              >
                <Sparkles className="w-5 h-5" />
              </button>
              {/* Search toggle */}
              <button
                onClick={() => setShowSearch(!showSearch)}
                className={`p-2 rounded-lg transition-colors ${
                  showSearch ? 'text-primary bg-primary/10' : 'hover:bg-card'
                }`}
              >
                <Search className="w-5 h-5" />
              </button>
              {/* Refresh */}
              <button
                onClick={loadConversations}
                className="p-2 rounded-lg hover:bg-card active:bg-card/50 transition-colors"
              >
                <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
          </div>

          {/* Search bar */}
          {showSearch && (
            <div className="mt-3 relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by title, description, or email..."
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
          )}

          {/* Status filter tabs */}
          <div className="flex gap-2 mt-4 overflow-x-auto hide-scrollbar pb-1">
            <FilterTab
              active={statusFilter === 'all'}
              onClick={() => setStatusFilter('all')}
              label="All"
              count={conversations.length}
            />
            <FilterTab
              active={statusFilter === 'needs_response'}
              onClick={() => setStatusFilter('needs_response')}
              label="Needs Response"
              count={needsResponseCount}
              highlight={needsResponseCount > 0}
            />
            <FilterTab
              active={statusFilter === 'waiting'}
              onClick={() => setStatusFilter('waiting')}
              label="Waiting"
            />
            <FilterTab
              active={statusFilter === 'fixed'}
              onClick={() => setStatusFilter('fixed')}
              label="Fixed"
            />
          </div>

          {/* Priority filter */}
          <div className="flex gap-2 mt-3 overflow-x-auto hide-scrollbar pb-1">
            <PriorityChip
              active={priorityFilter === 'all'}
              onClick={() => setPriorityFilter('all')}
              priority="all"
            />
            <PriorityChip
              active={priorityFilter === 'high'}
              onClick={() => setPriorityFilter('high')}
              priority="high"
            />
            <PriorityChip
              active={priorityFilter === 'normal'}
              onClick={() => setPriorityFilter('normal')}
              priority="normal"
            />
            <PriorityChip
              active={priorityFilter === 'low'}
              onClick={() => setPriorityFilter('low')}
              priority="low"
            />
          </div>

          {/* Internal taxonomy filter */}
          <div className="flex gap-2 mt-3 overflow-x-auto hide-scrollbar pb-1">
            <TaxonomyChip
              active={taxonomyFilter === 'all'}
              onClick={() => setTaxonomyFilter('all')}
              label="All Issues"
              count={conversations.length}
            />
            <TaxonomyChip
              active={taxonomyFilter === 'untriaged'}
              onClick={() => setTaxonomyFilter('untriaged')}
              label="Untriaged"
              count={taxonomyCounts.untriaged}
              tone={taxonomyCounts.untriaged > 0 ? 'warning' : 'default'}
            />
            {issueTypeOptions.map((issueType) => (
              <TaxonomyChip
                key={issueType}
                active={taxonomyFilter === issueType}
                onClick={() => setTaxonomyFilter(issueType)}
                label={formatTaxonomyLabel(issueType)}
                count={taxonomyCounts.counts.get(issueType) || 0}
              />
            ))}
          </div>
        </div>
      </header>

      {/* Conversations List */}
      <main className="max-w-6xl mx-auto px-4 py-4 space-y-4">
        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Bot className="w-5 h-5 text-primary" />
                <h2 className="font-semibold">Support Command Center</h2>
              </div>
              <p className="mt-1 text-xs text-text-muted">
                One operating view for live conversations, AI review, escalations, agent safety, knowledge, and performance.
              </p>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 lg:min-w-[760px]">
              <CommandMetric label="Untriaged" value={commandCenter.untriaged} tone={commandCenter.untriaged > 0 ? 'warning' : 'success'} />
              <CommandMetric label="AI Can Handle" value={commandCenter.deflectionEligible} tone={commandCenter.deflectionEligible > 0 ? 'success' : 'default'} />
              <CommandMetric label="Needs Human" value={commandCenter.needsHuman} tone={commandCenter.needsHuman > 0 ? 'warning' : 'success'} />
              <CommandMetric label="Escalated" value={commandCenter.escalated} tone={commandCenter.escalated > 0 ? 'error' : 'success'} />
              <CommandMetric label="Waiting Customer" value={commandCenter.waitingCustomer} tone={commandCenter.waitingCustomer > 0 ? 'primary' : 'default'} />
              <CommandMetric label="Risk Flags" value={commandCenter.riskFlags} tone={commandCenter.riskFlags > 0 ? 'error' : 'success'} />
            </div>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <CommandAction
              title="Resolution Queue"
              detail={`${commandCenter.deflectionRate}% AI-can-handle candidates · ${commandCenter.needsHuman} need human`}
              icon={CheckCircle}
              onClick={() => router.push(scopedPath('/triage'))}
              tone="success"
            />
            <CommandAction
              title="Live Conversations"
              detail={`${conversations.length} conversations · ${commandCenter.untriaged} untriaged`}
              icon={MessageCircle}
              onClick={() => window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' })}
              tone="default"
            />
            <CommandAction
              title="Knowledge Coverage"
              detail={`${commandCenter.evidenceBackedRate}% evidence backed`}
              icon={BookOpen}
              onClick={() => router.push(scopedPath('/knowledge'))}
              tone="success"
            />
            <CommandAction
              title="Agent Health"
              detail={triageLoading ? 'Loading stats' : `${commandCenter.validOutputRate}% valid eval output`}
              icon={BarChart3}
              onClick={() => router.push(scopedPath('/stats'))}
              tone="warning"
            />
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-2 xl:grid-cols-6">
            <SignalStrip
              title="Safety Mode"
              value={triageQueue?.agent_ops.state.kill_switch_enabled ? 'Kill switch active' : triageQueue?.agent_ops.state.mode || 'unknown'}
              detail={triageQueue?.agent_ops.state.customer_replies_enabled ? 'Customer replies enabled' : 'Customer replies blocked or shadowed'}
              tone={triageQueue?.agent_ops.state.kill_switch_enabled ? 'error' : 'default'}
              onClick={() => router.push(scopedPath('/agent-ops'))}
            />
            <SignalStrip
              title="Reply Gate"
              value={`${commandCenter.replyApproved} approved · ${commandCenter.replyHeld} held`}
              detail={`${commandCenter.autoSendEligible} gate-ready, ${commandCenter.draftForHuman} drafts, ${commandCenter.blockedReplies} blocked`}
              tone={commandCenter.blockedReplies > 0 ? 'error' : commandCenter.replyHeld > 0 ? 'primary' : 'success'}
              onClick={() => router.push(scopedPath('/triage'))}
            />
            <SignalStrip
              title="Review SLA"
              value={`${commandCenter.slaBreached} breached · ${commandCenter.dueSoon} due soon`}
              detail={`${commandCenter.routeGaps} route gaps · ${commandCenter.needsReview} pending review`}
              tone={commandCenter.slaBreached > 0 ? 'error' : commandCenter.dueSoon > 0 || commandCenter.routeGaps > 0 ? 'warning' : 'success'}
              onClick={() => router.push(scopedPath('/triage'))}
            />
            <SignalStrip
              title="Known / Duplicate"
              value={`${commandCenter.knownIssues} known · ${commandCenter.duplicatePossible} duplicate`}
              detail="Signals from known-bug evidence and duplicate status"
              tone={commandCenter.duplicatePossible > 0 ? 'error' : commandCenter.knownIssues > 0 ? 'primary' : 'default'}
              onClick={() => router.push(scopedPath('/triage'))}
            />
            <SignalStrip
              title="Latest Eval"
              value={triageQueue?.eval_summaries[0] ? `${triageQueue.eval_summaries[0].summary.total_cases} cases` : 'No eval'}
              detail={triageQueue?.eval_summaries[0] ? `${evalViolationCount(triageQueue.eval_summaries[0].summary)} forbidden response violations` : 'Run evals before promotion'}
              tone={evalViolationCount(triageQueue?.eval_summaries[0]?.summary) > 0 ? 'error' : 'success'}
              onClick={() => router.push(scopedPath('/evals'))}
            />
            <SignalStrip
              title="Profile"
              value={triageQueue?.active_profile.company.name || 'No profile loaded'}
              detail={triageQueue?.active_profile.profile_path || 'Portable profile controls'}
              tone="primary"
              onClick={() => router.push(scopedPath('/profiles'))}
            />
          </div>
        </section>

        <section className="max-w-2xl mx-auto w-full">
        {loadError && (
          <div className="mb-3 rounded-xl border border-error/20 bg-error/10 p-3 text-sm text-error">
            {loadError}
          </div>
        )}
        {triageActionError && (
          <div className="mb-3 rounded-xl border border-error/20 bg-error/10 p-3 text-sm text-error">
            {triageActionError}
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <RefreshCw className="w-6 h-6 animate-spin text-text-muted" />
          </div>
        ) : sortedConversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-text-muted">
            <MessageCircle className="w-12 h-12 mb-4" />
            <p>
              {searchQuery
                ? 'No conversations match your search'
                : 'No conversations found'}
            </p>
            {(searchQuery || priorityFilter !== 'all' || taxonomyFilter !== 'all') && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setPriorityFilter('all');
                  setTaxonomyFilter('all');
                }}
                className="mt-2 text-primary text-sm"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-card">
            {sortedConversations.map((conversation) => (
              <ConversationCard
                key={conversation.id}
                conversation={conversation}
                triage={triageByConversationId.get(conversation.id)}
                intake={intakeByConversationId.get(conversation.id)}
                runningTriage={runningTriageConversationId === conversation.id}
                onRunTriage={handleRunLiveTriage}
                onOpenTriage={(item) => router.push(triageReviewPath(item, activeProfilePath))}
                onClick={() => router.push(scopedPath(`/chat/${conversation.id}`))}
              />
            ))}
          </div>
        )}
        </section>
      </main>
    </div>
  );
}

function ConversationsLoadingState() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <RefreshCw className="w-6 h-6 animate-spin text-text-muted" />
    </div>
  );
}

function buildCommandCenterSummary(
  queue: TriageQueueResponse | null,
  conversations: SupportConversation[],
  liveIntake: LiveSupportIntakeResponse | null
) {
  const reports = queue?.reports || [];
  const totalReports = reports.length;
  const untriaged = liveIntake?.summary.untriaged ?? conversations.length;
  const needsReview = reports.filter((item) => item.report.human_review_status === 'pending' && !item.latest_review).length;
  const escalated = reports.filter((item) => item.report.escalation_required).length;
  const deflectionEligible = reports.filter((item) => isDeflectionEligible(item)).length;
  const waitingCustomer = reports.filter((item) => reportResolutionMode(item) === 'ask_follow_up' || item.report.resolution_status === 'waiting_customer').length;
  const needsHuman = reports.filter((item) =>
    item.report.escalation_required ||
    reportResolutionMode(item) === 'needs_human' ||
    reportResolutionMode(item) === 'needs_investigation' ||
    reportResolutionMode(item) === 'blocked'
  ).length;
  const riskFlags = reports.filter((item) =>
    item.report.privacy_or_data_risk ||
    item.report.trust_or_safety_risk ||
    item.report.confidence === 'low' ||
    item.report.severity === 'critical'
  ).length;
  const slaBreached = reports.filter((item) => item.ticket?.review_control.deadline_status === 'breached').length;
  const dueSoon = reports.filter((item) => item.ticket?.review_control.deadline_status === 'due_soon').length;
  const routeGaps = reports.filter((item) => item.ticket?.review_control.route_correction_required).length;
  const autoSendEligible = reports.filter((item) => replyGateDecision(item) === 'auto_send_eligible').length;
  const draftForHuman = reports.filter((item) => replyGateDecision(item) === 'draft_for_human').length;
  const blockedReplies = reports.filter((item) => replyGateDecision(item) === 'blocked').length;
  const shadowOnly = reports.filter((item) => replyGateDecision(item) === 'shadow_only').length;
  const knownIssues = reports.filter(knownIssueRelated).length;
  const duplicatePossibleCount = reports.filter(duplicatePossible).length;
  const replyApproved = reports.filter((item) => item.latest_reply_approval?.decision === 'approved_to_send').length;
  const replyHeldByApproval = reports.filter((item) =>
    item.latest_reply_approval?.decision === 'held' ||
    item.latest_reply_approval?.decision === 'needs_revision'
  ).length;
  const evidenceBacked = reports.filter((item) => item.retrieval_quality?.evidence_backed).length;
  const needsResponse = conversations.filter((conversation) => conversation.status === 'waiting_admin').length;
  return {
    totalReports,
    untriaged,
    needsReview,
    escalated,
    deflectionEligible,
    deflectionRate: totalReports ? Math.round((deflectionEligible / totalReports) * 100) : 0,
    waitingCustomer,
    needsHuman,
    riskFlags,
    slaBreached,
    dueSoon,
    routeGaps,
    autoSendEligible,
    draftForHuman,
    blockedReplies,
    shadowOnly,
    replyHeld: draftForHuman + blockedReplies + shadowOnly,
    replyApproved,
    replyHeldByApproval,
    knownIssues,
    duplicatePossible: duplicatePossibleCount,
    needsResponse,
    evidenceBackedRate: totalReports ? Math.round((evidenceBacked / totalReports) * 100) : 0,
    validOutputRate: queue?.eval_summaries[0]?.summary.valid_structured_output_rate || 0,
  };
}

function CommandMetric({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'default' | 'primary' | 'success' | 'warning' | 'error';
}) {
  const toneClass = {
    default: 'border-card bg-surface text-text-secondary',
    primary: 'border-primary/20 bg-primary/10 text-primary',
    success: 'border-success/30 bg-success/10 text-success',
    warning: 'border-warning/30 bg-warning/10 text-warning',
    error: 'border-error/30 bg-error/10 text-error',
  }[tone];

  return (
    <div className={`rounded-lg border px-3 py-2 ${toneClass}`}>
      <div className="text-sm font-semibold">{value}</div>
      <div className="text-[11px] leading-tight text-current/75">{label}</div>
    </div>
  );
}

function CommandAction({
  title,
  detail,
  icon: Icon,
  onClick,
  tone,
}: {
  title: string;
  detail: string;
  icon: typeof ShieldAlert;
  onClick: () => void;
  tone: 'default' | 'primary' | 'success' | 'warning';
}) {
  const toneClass = {
    default: 'text-text-secondary bg-card',
    primary: 'text-primary bg-primary/10',
    success: 'text-success bg-success/10',
    warning: 'text-warning bg-warning/10',
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rounded-xl border border-card bg-surface p-3 text-left transition-colors hover:border-primary/30 focus:outline-none focus:ring-2 focus:ring-primary"
    >
      <div className={`mb-3 flex h-9 w-9 items-center justify-center rounded-lg ${toneClass}`}>
        <Icon className="h-4 w-4" />
      </div>
      <div className="text-sm font-semibold">{title}</div>
      <div className="mt-1 text-xs leading-5 text-text-muted">{detail}</div>
    </button>
  );
}

function SignalStrip({
  title,
  value,
  detail,
  tone,
  onClick,
}: {
  title: string;
  value: string;
  detail: string;
  tone: 'default' | 'primary' | 'success' | 'warning' | 'error';
  onClick: () => void;
}) {
  const toneClass = {
    default: 'border-card',
    primary: 'border-primary/30',
    success: 'border-primary/20',
    warning: 'border-primary/30',
    error: 'border-primary/30',
  }[tone];

  return (
    <button
      type="button"
      onClick={onClick}
      className={`cursor-pointer rounded-xl border bg-surface p-3 text-left transition-colors hover:border-primary/30 focus:outline-none focus:ring-2 focus:ring-primary ${toneClass}`}
    >
      <div className="text-xs text-text-muted">{title}</div>
      <div className="mt-1 text-sm font-semibold">{value}</div>
      <div className="mt-1 truncate text-xs text-text-muted">{detail}</div>
    </button>
  );
}

function FilterTab({
  active,
  onClick,
  label,
  count,
  highlight,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count?: number;
  highlight?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`
        rounded-lg px-4 py-2 text-sm font-medium whitespace-nowrap transition-colors
        ${active ? 'border border-primary bg-primary text-white' : 'border border-card bg-surface text-text-secondary hover:border-primary/30'}
      `}
    >
      {label}
      {count !== undefined && (
        <span
          className={`
            ml-2 px-2 py-0.5 rounded-full text-xs
            ${active ? 'bg-white/20' : highlight ? 'bg-card text-text-primary' : 'bg-card'}
          `}
        >
          {count}
        </span>
      )}
    </button>
  );
}

function PriorityChip({
  active,
  onClick,
  priority,
}: {
  active: boolean;
  onClick: () => void;
  priority: PriorityFilter;
}) {
  const config = {
    all: { icon: null, label: 'All Priority', color: '' },
    high: { icon: ChevronUp, label: 'High', color: 'text-error' },
    normal: { icon: Minus, label: 'Normal', color: 'text-warning' },
    low: { icon: ChevronDown, label: 'Low', color: 'text-text-muted' },
  };
  const { icon: Icon, label, color } = config[priority];

  return (
    <button
      onClick={onClick}
      className={`
        inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors
        ${active ? 'border border-primary bg-primary text-white' : 'border border-card bg-surface text-text-secondary hover:border-primary/30'}
      `}
    >
      {Icon && <Icon className={`w-3 h-3 ${active ? 'text-white' : color}`} />}
      {label}
    </button>
  );
}

function TaxonomyChip({
  active,
  onClick,
  label,
  count,
  tone = 'default',
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  count: number;
  tone?: 'default' | 'warning';
}) {
  const inactiveTone = tone === 'warning' ? 'border-card bg-surface text-text-secondary' : 'border-card bg-surface text-text-secondary';

  return (
    <button
      onClick={onClick}
      className={`
        inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors
        ${active ? 'border border-primary bg-primary text-white' : `border ${inactiveTone} hover:border-primary/30`}
      `}
    >
      {label}
      <span className={active ? 'text-white/80' : 'text-current/70'}>{count}</span>
    </button>
  );
}

function ConversationCard({
  conversation,
  triage,
  intake,
  runningTriage,
  onRunTriage,
  onOpenTriage,
  onClick,
}: {
  conversation: SupportConversation;
  triage?: TriageReportListItem;
  intake?: LiveSupportIntakeItem;
  runningTriage: boolean;
  onRunTriage: (intake: LiveSupportIntakeItem) => void;
  onOpenTriage: (triage: TriageReportListItem) => void;
  onClick: () => void;
}) {
  const fixed = isFixed(conversation);
  const needsResponse = conversation.status === 'waiting_admin';
  const isHighPriority = conversation.admin_priority === 'high';
  const isLowPriority = conversation.admin_priority === 'low';
  const hasDiagnostics = !!conversation.feedback_metadata?.diagnostic_report;
  const isFromTaskAssistant = conversation.feedback_metadata?.source === 'task_assistant';
  const issueType = triage?.report.issue_type || 'untriaged';
  const affectedArea = triage?.report.affected_area || 'unknown';
  const ticketState = triage?.ticket?.state || intake?.ticket.state || 'untriaged';
  const ticketOwner = triage?.ticket?.current_owner || intake?.ticket.current_owner || 'support';
  const resolutionMode = reportResolutionMode(triage);
  const deflectionEligible = triage ? isDeflectionEligible(triage) : false;
  const canRunTriage = Boolean(intake && !triage && ticketState === 'untriaged');
  const hasKnownIssueSignal = knownIssueRelated(triage);
  const hasDuplicateSignal = duplicatePossible(triage);
  const replyTone = replyGateTone(triage);
  const taxonomyTone = triage
    ? triage.report.severity === 'critical' || triage.report.severity === 'high'
      ? 'text-error'
      : 'text-primary'
    : 'text-text-muted';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onClick();
        }
      }}
      className={`
        w-full cursor-pointer px-4 py-3 flex items-start gap-3 hover:bg-card/50 active:bg-card transition-colors text-left
        ${isHighPriority ? 'border-l-4 border-l-error' : ''}
        ${isLowPriority ? 'border-l-4 border-l-text-muted' : ''}
      `}
    >
      {/* Internal taxonomy marker */}
      <div className={`flex-shrink-0 w-10 h-10 rounded-xl bg-card flex items-center justify-center ${taxonomyTone}`}>
        {triage ? <Bot className="w-5 h-5" /> : <MessageCircle className="w-5 h-5" />}
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium truncate">
            {conversation.feedback_title || 'No title'}
          </span>
          {conversation.unread_count > 0 && (
            <span className="flex-shrink-0 w-5 h-5 rounded-full bg-primary text-white text-xs flex items-center justify-center">
              {conversation.unread_count}
            </span>
          )}
          {/* Diagnostic indicator */}
          {hasDiagnostics && (
            <Bug className="flex-shrink-0 w-4 h-4 text-warning" />
          )}
          {/* Task Assistant indicator */}
          {isFromTaskAssistant && (
            <MessageCircle className="flex-shrink-0 w-4 h-4 text-primary" />
          )}
          {/* Priority indicator */}
          {isHighPriority && (
            <ChevronUp className="flex-shrink-0 w-4 h-4 text-error" />
          )}
          {isLowPriority && (
            <ChevronDown className="flex-shrink-0 w-4 h-4 text-text-muted" />
          )}
        </div>

        <p className="text-sm text-text-secondary truncate mt-0.5">
          {conversation.last_message_preview || conversation.feedback_description || 'No messages'}
        </p>

        <div className="flex flex-wrap items-center gap-2 mt-1.5">
          {/* Status badge */}
          {fixed ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-card bg-surface px-2 py-0.5 text-xs text-text-secondary">
              <CheckCircle className="w-3 h-3" />
              Fixed
            </span>
          ) : needsResponse ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-card bg-surface px-2 py-0.5 text-xs text-text-secondary">
              <AlertCircle className="w-3 h-3" />
              Needs Response
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-md border border-card bg-surface px-2 py-0.5 text-xs text-text-muted">
              <Clock className="w-3 h-3" />
              {getStatusLabel(conversation.status)}
            </span>
          )}

          {/* Internal taxonomy badge */}
          <span className={`rounded-md border border-card bg-surface px-2 py-0.5 text-xs ${ticketState === 'untriaged' ? 'text-warning' : 'text-text-secondary'}`}>
            {formatTaxonomyLabel(ticketState)}
          </span>
          <span className="rounded-md border border-card bg-surface px-2 py-0.5 text-xs text-text-muted">
            Owner {formatTaxonomyLabel(ticketOwner)}
          </span>
          <span className={`rounded-md border border-card bg-surface px-2 py-0.5 text-xs ${taxonomyTone}`}>
            {formatTaxonomyLabel(issueType)}
          </span>
          <span className="rounded-md border border-card bg-surface px-2 py-0.5 text-xs text-text-muted">
            {formatTaxonomyLabel(affectedArea)}
          </span>
          {triage && (
            <span className="rounded-md border border-card bg-surface px-2 py-0.5 text-xs text-text-secondary">
              {deflectionEligible ? 'AI can handle' : formatTaxonomyLabel(resolutionMode)}
            </span>
          )}
          {triage && (
            <span className={`rounded-md border border-card bg-surface px-2 py-0.5 text-xs ${replyTone}`}>
              {replyGateLabel(triage)}
            </span>
          )}
          {hasKnownIssueSignal && (
            <span className="rounded-md border border-card bg-surface px-2 py-0.5 text-xs text-primary">
              Known issue
            </span>
          )}
          {hasDuplicateSignal && (
            <span className="rounded-md border border-card bg-surface px-2 py-0.5 text-xs text-warning">
              Duplicate possible
            </span>
          )}
          {canRunTriage && intake && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onRunTriage(intake);
              }}
              disabled={runningTriage}
              className="inline-flex items-center gap-1 rounded-md border border-primary/20 bg-primary px-2 py-0.5 text-xs font-medium text-white disabled:opacity-60"
            >
              {runningTriage ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
              {runningTriage ? 'Running' : 'Run AI triage'}
            </button>
          )}
          {triage && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onOpenTriage(triage);
              }}
              className="inline-flex items-center gap-1 rounded-md border border-primary/20 bg-surface px-2 py-0.5 text-xs font-medium text-primary hover:border-primary/40"
            >
              <Sparkles className="h-3 w-3" />
              Open AI review
            </button>
          )}

          {/* Time */}
          <span className="text-xs text-text-muted">
            {formatTimeAgo(conversation.last_message_at || conversation.created_at)}
          </span>
        </div>
      </div>

      {/* Arrow */}
      <ChevronRight className="flex-shrink-0 w-5 h-5 text-text-muted" />
    </div>
  );
}
