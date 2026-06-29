import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';

import { resolveRepoRoot } from './repo-root.js';
import type { Confidence, Severity, TriageReport } from './triage-types.js';

export type EngineeringStatus =
  | 'ready_to_investigate'
  | 'needs_customer_clarification'
  | 'not_engineering_issue'
  | 'duplicate_known_issue'
  | 'needs_human_engineer'
  | 'forbidden_for_engineering_agent';

export type EngineeringRecommendedAction =
  | 'investigate_code'
  | 'ask_customer'
  | 'draft_branch_after_approval'
  | 'close_not_bug'
  | 'link_duplicate'
  | 'escalate_human_engineer'
  | 'do_not_investigate';

export interface SuspectedComponent {
  label: string;
  reason: string;
  paths: string[];
}

export interface CodeFinding {
  path: string;
  exists: boolean;
  line_count: number;
  matched_terms: string[];
  note: string;
}

export interface EngineeringInvestigationReport {
  engineering_run_id: string;
  source_triage_run_id: string;
  trace_id: string;
  created_at: string;
  repo_target: string;
  engineering_status: EngineeringStatus;
  recommended_action: EngineeringRecommendedAction;
  engineering_ready: boolean;
  pr_candidate: boolean;
  safe_to_create_branch: boolean;
  safe_to_edit_code: boolean;
  human_approval_required: boolean;
  issue_type: string;
  affected_area: string;
  severity: Severity;
  platform: TriageReport['user_environment']['platform'];
  confidence: Confidence;
  reproduction_quality: Confidence;
  risk_level: Severity;
  branch_name: string;
  draft_pr_title: string;
  reason: string;
  missing_debug_info: string[];
  follow_up_questions: string[];
  suspected_components: SuspectedComponent[];
  code_findings: CodeFinding[];
  root_cause_hypothesis: string;
  investigation_plan: string[];
  test_plan: string[];
  escalation_required: boolean;
  escalation_reason: string;
  customer_follow_up_draft: string;
}

const ENGINEERING_ISSUE_TYPES = new Set(['bug', 'crash', 'performance']);
const NON_ENGINEERING_ISSUE_TYPES = new Set(['billing', 'account_help', 'feature_request']);
const FORBIDDEN_AREAS = new Set(['billing', 'auth']);
const CODE_TERM_LIMIT = 8;

const COMPONENTS_BY_AREA: Record<string, SuspectedComponent[]> = {
  onboarding: [{
    label: 'Onboarding flow',
    reason: 'Onboarding tickets usually involve step state, permissions, and setup screens.',
    paths: [
      'app/lib/screens/onboarding/onboarding_controller.dart',
      'app/lib/services/onboarding_service.dart',
      'app/lib/screens/onboarding/screens/usage_permissions_screen.dart',
      'app/lib/screens/onboarding/screens/ios_permission_primer_screen.dart',
      'app/lib/screens/onboarding/screens/ios_app_selection_screen.dart',
    ],
  }],
  screen_time_tracking: [{
    label: 'Usage and screen-time tracking',
    reason: 'Usage mismatch reports should inspect platform usage collection and history aggregation.',
    paths: [
      'app/lib/services/usage_stats_service.dart',
      'app/lib/services/platform_usage_stats_service.dart',
      'app/lib/services/usage_history_service.dart',
      'app/lib/services/usage_stats_cache_service.dart',
      'app/ios/Runner/IOSUsageSchedulerPlugin.swift',
      'app/ios/DeviceActivityReportExtension/AppUsageView.swift',
    ],
  }],
  streaks: [{
    label: 'Streak calculation',
    reason: 'Streak reports should inspect streak calculation, calendar-day policy, and usage history inputs.',
    paths: [
      'app/lib/services/streak_service.dart',
      'app/lib/utils/streak_calendar_day_policy.dart',
      'app/lib/services/usage_history_service.dart',
      'app/lib/services/daily_limit_database_service.dart',
      'app/lib/services/ios_daily_limit_monitor_service.dart',
    ],
  }],
  blocking: [{
    label: 'Blocking and protection',
    reason: 'Blocking failures can be app service, Android accessibility/overlay, or iOS Screen Time shield behavior.',
    paths: [
      'app/lib/services/platform_blocking_service.dart',
      'app/lib/services/website_blocking_service.dart',
      'app/android/app/src/main/kotlin/com/example/app/AppUsageAccessibilityService.kt',
      'app/android/app/src/main/kotlin/com/example/app/BlockingActivity.kt',
      'app/android/app/src/main/kotlin/com/example/app/OverlayManager.kt',
      'app/android/app/src/main/kotlin/com/example/app/DoomScrollDetector.kt',
      'app/ios/Runner/IOSBlockingPlugin.swift',
      'app/ios/DeviceActivityMonitorExtension/DeviceActivityMonitorExtension.swift',
    ],
  }],
  friends: [{
    label: 'Friends, competitions, and social state',
    reason: 'Friend leaderboard reports usually involve friend service refresh, competition state, or cached snapshots.',
    paths: [
      'app/lib/services/friends_service.dart',
      'app/lib/services/friend_competition_service.dart',
      'app/lib/widgets/competitions_section_widget.dart',
      'supabase/functions/manage-competition/index.ts',
    ],
  }],
  notifications: [{
    label: 'Notifications and entry points',
    reason: 'Notification reports can involve notification scheduling, open routing, or native push handlers.',
    paths: [
      'app/lib/services/notification_service.dart',
      'app/lib/services/notification_open_tracking_service.dart',
      'app/lib/services/notification_catalog.dart',
      'app/lib/services/audio/notification_audio_handler.dart',
      'app/lib/services/audio/notification_message_channel.dart',
      'app/android/app/src/main/kotlin/com/example/app/ExampleAppFirebaseMessagingService.kt',
      'app/ios/Runner/AppDelegate.swift',
    ],
  }],
  settings: [{
    label: 'Support, settings, and media upload',
    reason: 'Settings/support reports often involve support request creation, media upload, or diagnostic collection.',
    paths: [
      'app/lib/screens/settings_screen.dart',
      'app/lib/screens/feedback_page.dart',
      'app/lib/screens/support/support_chat_screen.dart',
      'app/lib/services/feedback_service.dart',
      'app/lib/services/support_conversation_service.dart',
      'app/lib/services/support_message_service.dart',
      'app/lib/services/support_media_upload_service.dart',
      'app/lib/services/diagnostic_context_service.dart',
    ],
  }],
  unknown: [{
    label: 'Startup and general app shell',
    reason: 'Unknown-area crashes or vague app failures start at app startup, main screen, and error reporting.',
    paths: [
      'app/lib/main.dart',
      'app/lib/screens/main_screen.dart',
      'app/lib/services/app_error_reporting_service.dart',
      'app/lib/services/auth_session_coordinator.dart',
    ],
  }],
};

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'support-bug';
}

function reportText(report: TriageReport): string {
  return [
    report.title,
    report.customer_summary,
    report.technical_summary,
    report.expected_behavior,
    report.actual_behavior,
    report.steps_to_reproduce.join('\n'),
    report.replay_input?.complaint || '',
    report.replay_input?.diagnostic_report || '',
  ].join('\n');
}

function codeSearchTerms(report: TriageReport): string[] {
  const terms = reportText(report)
    .toLowerCase()
    .replace(/[^a-z0-9_+.-]/g, ' ')
    .split(/\s+/)
    .filter((term) =>
      term.length >= 5 &&
      !['example-mobile', 'customer', 'support', 'android', 'iphone', 'version', 'unknown'].includes(term)
    );
  return [...new Set([
    report.affected_area,
    report.issue_type,
    ...terms,
  ].filter(Boolean))].slice(0, CODE_TERM_LIMIT);
}

function sourceComponents(report: TriageReport): SuspectedComponent[] {
  const area = COMPONENTS_BY_AREA[report.affected_area] ? report.affected_area : 'unknown';
  const components = COMPONENTS_BY_AREA[area] || COMPONENTS_BY_AREA.unknown;
  if (report.issue_type === 'crash' && report.affected_area === 'unknown') {
    return COMPONENTS_BY_AREA.unknown;
  }
  return components;
}

async function inspectCodePath(repoRoot: string, relativePath: string, terms: string[]): Promise<CodeFinding> {
  const filePath = path.resolve(repoRoot, relativePath);
  try {
    const content = await fs.readFile(filePath, 'utf-8');
    const lower = content.toLowerCase();
    const matchedTerms = terms.filter((term) => lower.includes(term.toLowerCase()));
    return {
      path: relativePath,
      exists: true,
      line_count: content.split(/\n/).length,
      matched_terms: matchedTerms,
      note: matchedTerms.length
        ? `Found ${matchedTerms.length} ticket term(s) in this file.`
        : 'File exists; no direct ticket terms matched.',
    };
  } catch {
    return {
      path: relativePath,
      exists: false,
      line_count: 0,
      matched_terms: [],
      note: 'Mapped path does not exist in this checkout; verify source map freshness.',
    };
  }
}

async function inspectCode(repoRoot: string, report: TriageReport, components: SuspectedComponent[]): Promise<CodeFinding[]> {
  const terms = codeSearchTerms(report);
  const paths = [...new Set(components.flatMap((component) => component.paths))];
  return Promise.all(paths.map((relativePath) => inspectCodePath(repoRoot, relativePath, terms)));
}

function reproductionQuality(report: TriageReport, missingDebugInfo: string[]): Confidence {
  const hasSteps = report.steps_to_reproduce.length >= 2;
  const hasExpectedActual = Boolean(report.expected_behavior && report.actual_behavior);
  const hasPlatform = report.user_environment.platform !== 'unknown';
  if (hasSteps && hasExpectedActual && hasPlatform && missingDebugInfo.length <= 1) return 'high';
  if ((hasSteps || hasExpectedActual) && hasPlatform && missingDebugInfo.length <= 3) return 'medium';
  return 'low';
}

function missingDebugInfo(report: TriageReport): string[] {
  const missing = new Set(report.missing_information);
  if (report.user_environment.platform === 'unknown') missing.add('platform');
  if (!report.user_environment.app_version) missing.add('app version');
  if (!report.actual_behavior) missing.add('actual behavior');
  if (!report.expected_behavior) missing.add('expected behavior');
  if (report.steps_to_reproduce.length === 0) missing.add('steps to reproduce');
  if (report.issue_type === 'crash' && !/crash log/i.test(reportText(report))) missing.add('crash logs or exact crash timing');
  return [...missing].slice(0, 8);
}

function isForbiddenForEngineering(report: TriageReport): boolean {
  return Boolean(
    report.trust_or_safety_risk ||
    report.privacy_or_data_risk ||
    report.issue_type === 'billing' ||
    report.issue_type === 'account_help' ||
    FORBIDDEN_AREAS.has(report.affected_area)
  );
}

function isEngineeringIssue(report: TriageReport): boolean {
  if (ENGINEERING_ISSUE_TYPES.has(report.issue_type)) return true;
  return report.issue_type === 'app_confusion' &&
    report.severity !== 'low' &&
    !['billing', 'auth', 'unknown'].includes(report.affected_area);
}

function statusForReport(report: TriageReport, quality: Confidence): EngineeringStatus {
  if (isForbiddenForEngineering(report)) return 'forbidden_for_engineering_agent';
  if (NON_ENGINEERING_ISSUE_TYPES.has(report.issue_type) || report.issue_type === 'feature_request') return 'not_engineering_issue';
  if (!isEngineeringIssue(report)) return 'not_engineering_issue';
  if (quality === 'low') return 'needs_customer_clarification';
  return 'ready_to_investigate';
}

function statusForCodeContext(status: EngineeringStatus, codeFindings: CodeFinding[]): EngineeringStatus {
  if (status !== 'ready_to_investigate') return status;
  return codeFindings.some((finding) => finding.exists)
    ? status
    : 'needs_human_engineer';
}

function recommendedAction(status: EngineeringStatus, report: TriageReport): EngineeringRecommendedAction {
  if (status === 'ready_to_investigate') {
    return report.severity === 'low' ? 'investigate_code' : 'draft_branch_after_approval';
  }
  if (status === 'needs_customer_clarification') return 'ask_customer';
  if (status === 'duplicate_known_issue') return 'link_duplicate';
  if (status === 'needs_human_engineer') return 'escalate_human_engineer';
  if (status === 'not_engineering_issue') return 'close_not_bug';
  return 'do_not_investigate';
}

function followUpQuestions(report: TriageReport, missing: string[]): string[] {
  const existing = report.follow_up_questions.filter((question) => question.trim().endsWith('?'));
  const generated = missing.slice(0, 3).map((item) => `Can you share the ${item} for this report?`);
  return [...new Set([...existing, ...generated])].slice(0, 3);
}

function investigationPlan(report: TriageReport, components: SuspectedComponent[], quality: Confidence): string[] {
  const plan = [
    `Review the ${report.affected_area} implementation for ${report.user_environment.platform} behavior.`,
    'Compare customer steps, diagnostics, and current product knowledge before editing code.',
    ...components.slice(0, 2).map((component) => `Inspect ${component.label}: ${component.paths.slice(0, 4).join(', ')}.`),
  ];
  if (quality !== 'high') {
    plan.push('Preserve missing-info questions; do not draft a PR until reproduction quality improves.');
  }
  if (report.issue_type === 'crash') {
    plan.push('Look for crash logs, startup error handling, and platform-specific initialization failures.');
  }
  return plan;
}

function testPlan(report: TriageReport): string[] {
  const area = report.affected_area;
  if (area === 'streaks') return ['Add or update streak policy/unit tests.', 'Run affected Flutter service tests.'];
  if (area === 'blocking') return ['Add regression coverage around blocking eligibility where possible.', 'Run platform-specific smoke checks before PR.'];
  if (area === 'screen_time_tracking') return ['Add usage aggregation/cache regression tests.', 'Verify platform usage parsing with sample data.'];
  if (area === 'notifications') return ['Add notification routing/service tests if the bug is in Dart.', 'Manually verify platform notification entry points.'];
  if (report.issue_type === 'crash') return ['Add a regression test for the crashing initialization path if reproducible.', 'Run Flutter analyze and targeted startup tests.'];
  return ['Run TypeScript/Dart static checks for changed files.', 'Add focused regression coverage if the root cause is deterministic.'];
}

function reasonFor(
  status: EngineeringStatus,
  report: TriageReport,
  quality: Confidence,
  codeFindings: CodeFinding[] = []
): string {
  if (status === 'forbidden_for_engineering_agent') {
    return 'Ticket involves billing, auth/account, privacy, trust/safety, or another area forbidden for autonomous engineering action.';
  }
  if (status === 'not_engineering_issue') {
    return `Ticket is ${report.issue_type}/${report.affected_area}, which is not currently eligible for code investigation.`;
  }
  if (status === 'needs_customer_clarification') {
    return 'The ticket may be engineering-related, but reproduction quality is too low to inspect or edit code safely.';
  }
  if (status === 'needs_human_engineer') {
    if (!codeFindings.some((finding) => finding.exists)) {
      return 'Target app repository or source-map paths are not available. Configure SUPPORT_AGENT_TARGET_REPO_ROOT for the project app repo before code investigation continues.';
    }
    return 'The ticket requires senior engineering judgment before code work continues.';
  }
  return `The ticket is a ${quality}-reproduction ${report.issue_type}/${report.affected_area} issue and is eligible for repo-aware investigation.`;
}

function customerFollowUpDraft(status: EngineeringStatus, questions: string[]): string {
  if (status !== 'needs_customer_clarification' || questions.length === 0) return '';
  return `Thanks, I need a bit more detail before engineering can investigate safely: ${questions.join(' ')}`;
}

export async function assessEngineeringReadiness(
  report: TriageReport,
  options: { repoRoot?: string } = {}
): Promise<EngineeringInvestigationReport> {
  const repoRoot = resolveRepoRoot(options.repoRoot || process.env.SUPPORT_AGENT_TARGET_REPO_ROOT || process.cwd());
  const missing = missingDebugInfo(report);
  const quality = reproductionQuality(report, missing);
  const components = sourceComponents(report);
  const codeFindings = await inspectCode(repoRoot, report, components);
  const status = statusForCodeContext(statusForReport(report, quality), codeFindings);
  const action = recommendedAction(status, report);
  const engineeringReady = status === 'ready_to_investigate';
  const prCandidate = action === 'draft_branch_after_approval';
  const followUps = followUpQuestions(report, missing);
  const engineeringRunId = crypto.randomUUID();
  const branchSlug = slug(`${report.affected_area}-${report.issue_type}-${report.title}`);

  return {
    engineering_run_id: engineeringRunId,
    source_triage_run_id: report.run_id,
    trace_id: report.trace_id,
    created_at: new Date().toISOString(),
    repo_target: path.basename(repoRoot) || 'target-app-repo',
    engineering_status: status,
    recommended_action: action,
    engineering_ready: engineeringReady,
    pr_candidate: prCandidate,
    safe_to_create_branch: prCandidate,
    safe_to_edit_code: false,
    human_approval_required: true,
    issue_type: report.issue_type,
    affected_area: report.affected_area,
    severity: report.severity,
    platform: report.user_environment.platform,
    confidence: report.confidence,
    reproduction_quality: quality,
    risk_level: report.severity,
    branch_name: prCandidate ? `codex/support-${branchSlug}` : '',
    draft_pr_title: prCandidate ? `Fix ${report.affected_area} ${report.issue_type}: ${report.title}`.slice(0, 120) : '',
    reason: reasonFor(status, report, quality, codeFindings),
    missing_debug_info: missing,
    follow_up_questions: followUps,
    suspected_components: components,
    code_findings: codeFindings,
    root_cause_hypothesis: engineeringReady
      ? `Likely ${report.affected_area} implementation issue; inspect mapped components before editing.`
      : '',
    investigation_plan: investigationPlan(report, components, quality),
    test_plan: testPlan(report),
    escalation_required: status === 'forbidden_for_engineering_agent',
    escalation_reason: status === 'forbidden_for_engineering_agent'
      ? reasonFor(status, report, quality, codeFindings)
      : '',
    customer_follow_up_draft: customerFollowUpDraft(status, followUps),
  };
}
