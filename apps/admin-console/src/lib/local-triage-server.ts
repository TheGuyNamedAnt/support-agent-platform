import fs from 'fs/promises';
import path from 'path';
import { randomUUID } from 'crypto';
import { NextResponse } from 'next/server';
import {
  DEFAULT_AGENT_OPS_RELEASE_PERFORMANCE_THRESHOLDS,
  DEFAULT_AGENT_OPS_ROUTING_POLICY,
} from '@/lib/triage';
import type {
  ActiveCompanyProfile,
  AgentOpsPolicy,
  AgentOpsReleasePerformanceThresholds,
  AgentOpsRoutingPolicy,
  AvailableCompanyProfile,
  CompanyRoutingRule,
  CompanySupportDepartment,
  CompanySupportQueue,
  CompanySupportStructure,
  CompanySlaPolicy,
  ReplyDeliveryMode,
  RouteResolutionInput,
  RouteResolutionResponse,
  RoutingRuleFixture,
  RoutingRuleFixtureCoverageRequirement,
  RoutingRuleFixtureCoverageResult,
  RoutingRuleFixtureCoverageSummary,
  RoutingRuleFixtureExpectedRoute,
  RoutingRuleFixtureListResponse,
  RoutingRuleFixtureRunInput,
  RoutingRuleFixtureRunResult,
  RoutingRuleFixtureRunResponse,
  RoutingRuleFixtureSaveInput,
  RoutingRuleFixtureSaveResponse,
  RoutingFixtureCoverageRequirementDefinition,
  RoutingFixtureCoverageRequirementMatch,
  RoutingFixtureCoverageRequiredWhen,
  RoutingFixtureTemplateDefinition,
  SupportConfigPolicyValue,
  SupportConfigPolicyChange,
  SupportConfigPolicyAuditRecord,
  SupportConfigPolicyAuditResponse,
  SupportConfigPolicyDraftInput,
  SupportConfigPolicyDraftRecord,
  SupportConfigPolicyDraftResponse,
  SupportConfigPolicyPublishRecord,
  SupportConfigPolicyPublishResponse,
  SupportConfigPolicyRollbackInput,
  SupportConfigPolicyRollbackRecord,
  SupportConfigPolicyRollbackResponse,
  SupportConfigPolicyValidation,
} from '@/lib/triage';

export const DEFAULT_SUPPORT_ENGINE_DIR = process.env.SUPPORT_ENGINE_DIR
  ? path.resolve(process.env.SUPPORT_ENGINE_DIR)
  : path.resolve(process.cwd(), '../../packages/support-engine');
const DEFAULT_PROFILE_PATH = process.env.SUPPORT_ENGINE_DEFAULT_PROFILE || path.join('profiles', 'example-mobile.profile.json');

const ARTIFACT_FALLBACKS: Record<string, string> = {
  triage_reports: 'local-triage-reports',
  observability: 'local-observability/triage-runs.jsonl',
  eval_results: 'local-eval-results',
  eval_failure_action_reviews: 'local-eval-action-reviews/failure-action-reviews.jsonl',
  human_reviews: 'local-review-overrides/triage-reviews.jsonl',
  reply_approvals: 'local-reply-approvals/reply-approvals.jsonl',
  reply_delivery_previews: 'local-reply-delivery-previews/reply-delivery-previews.jsonl',
  investigation_queue: 'local-investigation-queue',
  engineering_worker_runs: 'local-engineering-worker-runs',
  engineering_code_runs: 'local-engineering-code-runs',
  engineering_auto_runs: 'local-engineering-auto-runs',
  engineering_fix_runs: 'local-engineering-fix-runs',
  route_corrections: 'local-route-corrections/triage-route-corrections.jsonl',
  ground_truth_labels: 'local-ground-truth/reviewed-triage-labels.jsonl',
  agent_ops: 'local-agent-ops/agent-ops-state.json',
  agent_ops_audit: 'local-agent-ops/agent-ops-audit.jsonl',
  agent_ops_release_candidates: 'local-agent-ops/release-candidates.jsonl',
  agent_ops_release_candidate_approvals: 'local-agent-ops/release-candidate-approvals.jsonl',
  agent_ops_release_candidate_rollbacks: 'local-agent-ops/release-candidate-rollbacks.jsonl',
  agent_ops_release_performance_snapshots: 'local-agent-ops/release-performance-snapshots.jsonl',
  support_config_drafts: 'local-support-config/support-config-drafts.jsonl',
  support_config_audit: 'local-support-config/support-config-audit.jsonl',
  routing_rule_fixtures: 'local-routing-fixtures/routing-rule-fixtures.jsonl',
};

const PROCESS_ENV_PASSTHROUGH = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'TMPDIR',
  'TEMP',
  'TMP',
  'LANG',
  'LC_ALL',
  'NODE_ENV',
];
const SECRET_ENV_KEYS = [
  'OLLAMA_API_KEY',
  'ENGINEERING_LLM_API_KEY',
  'TRIAGE_LLM_API_KEY',
  'LLM_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_API_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_ANON_KEY',
  'TELEGRAM_BOT_TOKEN',
];

export function localTriageProcessEnv(overrides: Record<string, string | undefined> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV || 'development',
  };
  for (const key of PROCESS_ENV_PASSTHROUGH) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (typeof value === 'string') env[key] = value;
  }
  return env;
}

export function redactLocalSecrets(value: string): string {
  let redacted = value;
  for (const key of SECRET_ENV_KEYS) {
    const secret = process.env[key];
    if (secret && secret.length >= 8) {
      redacted = redacted.split(secret).join('[redacted]');
    }
  }
  return redacted
    .replace(/([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*\s*[:=]\s*["']?)[^\s"']{8,}/gi, '$1[redacted]')
    .replace(/\b[a-f0-9]{32}\.[A-Za-z0-9_-]{16,}\b/g, '[redacted]');
}

export function localSubprocessError(stderr: string, fallback: string): string {
  const message = redactLocalSecrets(stderr.trim() || fallback).trim();
  return message.length > 4000 ? `${message.slice(0, 4000)}\n[error output truncated]` : message;
}

function profileArtifactSlug(requestedProfilePath: string): string {
  return path
    .basename(requestedProfilePath, '.profile.json')
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-+|-+$/g, '') || 'profile';
}

function profileScopedFallback(artifactId: string, requestedProfilePath?: string): string | undefined {
  if (!requestedProfilePath?.trim()) return undefined;
  const slug = profileArtifactSlug(requestedProfilePath);
  if (artifactId === 'agent_ops') return `local-agent-ops/${slug}-agent-ops-state.json`;
  if (artifactId === 'agent_ops_audit') return `local-agent-ops/${slug}-agent-ops-audit.jsonl`;
  if (artifactId === 'agent_ops_release_candidates') return `local-agent-ops/${slug}-release-candidates.jsonl`;
  if (artifactId === 'agent_ops_release_candidate_approvals') return `local-agent-ops/${slug}-release-candidate-approvals.jsonl`;
  if (artifactId === 'agent_ops_release_candidate_rollbacks') return `local-agent-ops/${slug}-release-candidate-rollbacks.jsonl`;
  if (artifactId === 'agent_ops_release_performance_snapshots') return `local-agent-ops/${slug}-release-performance-snapshots.jsonl`;
  if (artifactId === 'support_config_drafts') return `local-support-config/${slug}-support-config-drafts.jsonl`;
  if (artifactId === 'support_config_audit') return `local-support-config/${slug}-support-config-audit.jsonl`;
  if (artifactId === 'routing_rule_fixtures') return `local-routing-fixtures/${slug}-routing-rule-fixtures.jsonl`;
  return undefined;
}

interface RawCompanyProfile {
  schema_version: string;
  profile_kind?: string;
  company?: { name?: string; slug?: string; description?: string };
  products?: Array<{ name?: string; slug?: string; platforms?: string[] }>;
  project: { name: string; slug: string; description: string };
  issue_types: string[];
  affected_areas: string[];
  human_review_destinations: string[];
  retrieval_sources?: Array<{
    id: string;
    type: string;
    path?: string;
    enabled?: boolean;
    freshness_policy: string;
    audience?: 'customer_safe' | 'internal_only' | 'engineering_only';
  }>;
  policy_rules?: Array<unknown>;
  artifact_destinations?: Array<{ id: string; type: string; path?: string; description?: string }>;
  observability_policy?: { required_fields?: string[] };
  safety_policy?: {
    permission_classes?: string[];
    forbidden_without_human_approval?: string[];
  };
  knowledge_manifest_path?: string;
  customer_macros?: Array<unknown>;
  support_structure?: CompanySupportStructure;
  routing_fixture_templates?: RoutingFixtureTemplateDefinition[];
  routing_fixture_coverage_requirements?: RoutingFixtureCoverageRequirementDefinition[];
  config_lifecycle?: ActiveCompanyProfile['config_lifecycle'];
  config_api?: ActiveCompanyProfile['config_api'];
  agent_ops_policy?: ActiveCompanyProfile['agent_ops_policy'];
}

export function supportEngineDir(): string {
  return process.env.SUPPORT_ENGINE_DIR || DEFAULT_SUPPORT_ENGINE_DIR;
}

export function localTriageDisabledResponse(): NextResponse | null {
  const enabled = process.env.NODE_ENV === 'development' || process.env.SUPPORT_AGENT_ENABLE_LOCAL_API === 'true';
  return enabled
    ? null
    : new NextResponse('Local triage API is disabled in this environment', { status: 403 });
}

function isLoopbackHostname(hostname: string): boolean {
  const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized.endsWith('.localhost');
}

function isAllowedLocalOrigin(value: string, requestUrl: URL): boolean {
  try {
    const origin = new URL(value);
    if (origin.origin === requestUrl.origin) return true;
    return isLoopbackHostname(origin.hostname) && isLoopbackHostname(requestUrl.hostname);
  } catch {
    return false;
  }
}

export function localMutationGuard(request: Request): NextResponse | null {
  const disabled = localTriageDisabledResponse();
  if (disabled) return disabled;

  const contentType = request.headers.get('content-type') || '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return new NextResponse('Local mutation requests must use application/json', { status: 415 });
  }

  const requestUrl = new URL(request.url);
  const origin = request.headers.get('origin');
  if (origin && !isAllowedLocalOrigin(origin, requestUrl)) {
    return new NextResponse('Local mutation request origin is not allowed', { status: 403 });
  }

  const referer = request.headers.get('referer');
  if (!origin && referer && !isAllowedLocalOrigin(referer, requestUrl)) {
    return new NextResponse('Local mutation request referer is not allowed', { status: 403 });
  }

  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'same-site' && fetchSite !== 'none') {
    return new NextResponse('Cross-site local mutation requests are not allowed', { status: 403 });
  }

  return null;
}

function requestedLocalProfilePath(dir: string, requestedProfilePath: string): string {
  const profilesDir = path.resolve(dir, 'profiles');
  const candidate = path.resolve(dir, requestedProfilePath);
  if (!candidate.startsWith(`${profilesDir}${path.sep}`) || !candidate.endsWith('.profile.json')) {
    throw new Error('Requested profile must be a local profiles/*.profile.json file');
  }
  return candidate;
}

export function activeProfilePath(dir = supportEngineDir(), requestedProfilePath?: string): string {
  if (requestedProfilePath?.trim()) {
    return requestedLocalProfilePath(dir, requestedProfilePath.trim());
  }

  const configuredProfile = process.env.SUPPORT_ENGINE_PROFILE ||
    process.env.TRIAGE_PROFILE_PATH ||
    DEFAULT_PROFILE_PATH;
  return path.isAbsolute(configuredProfile)
    ? configuredProfile
    : path.join(/* turbopackIgnore: true */ dir, configuredProfile);
}

function relativeProfilePath(dir: string, profilePath: string): string {
  return path.relative(dir, profilePath).split(path.sep).join('/');
}

export async function readRawCompanyProfile(dir = supportEngineDir(), requestedProfilePath?: string): Promise<RawCompanyProfile> {
  const filePath = activeProfilePath(dir, requestedProfilePath);
  try {
    return JSON.parse(await fs.readFile(/* turbopackIgnore: true */ filePath, 'utf-8')) as RawCompanyProfile;
  } catch (error) {
    throw new Error(`Unable to read active company profile at ${filePath}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export async function readActiveCompanyProfile(dir = supportEngineDir(), requestedProfilePath?: string): Promise<ActiveCompanyProfile> {
  const profilePath = activeProfilePath(dir, requestedProfilePath);
  const profile = await readRawCompanyProfile(dir, requestedProfilePath);

  return {
    profile_path: relativeProfilePath(dir, profilePath),
    schema_version: profile.schema_version,
    profile_kind: profile.profile_kind,
    company: {
      name: profile.company?.name || profile.project.name,
      slug: profile.company?.slug || profile.project.slug,
      description: profile.company?.description || profile.project.description,
    },
    products: (profile.products || [{
      name: profile.project.name,
      slug: profile.project.slug,
      platforms: [],
    }]).map((product) => ({
      name: product.name || profile.project.name,
      slug: product.slug || profile.project.slug,
      platforms: product.platforms || [],
    })),
    issue_types: profile.issue_types,
    affected_areas: profile.affected_areas,
    escalation_targets: profile.human_review_destinations,
    policy_rules_count: profile.policy_rules?.length || 0,
    artifact_destinations: profile.artifact_destinations || [],
    retrieval_sources: profile.retrieval_sources || [],
    observability_required_fields: profile.observability_policy?.required_fields || [],
    support_structure: profile.support_structure,
    routing_fixture_templates: normalizedRoutingFixtureTemplates(profile.routing_fixture_templates),
    routing_fixture_coverage_requirements: normalizedRoutingFixtureCoverageRequirements(profile.routing_fixture_coverage_requirements),
    config_lifecycle: profile.config_lifecycle,
    config_api: profile.config_api,
    agent_ops_policy: profile.agent_ops_policy,
  };
}

function cleanRoutingFixtureTemplateInput(input: RouteResolutionInput): RouteResolutionInput {
  return {
    issue_type: cleanConfigString(input.issue_type) || undefined,
    affected_area: cleanConfigString(input.affected_area) || undefined,
    severity: cleanConfigString(input.severity) as RouteResolutionInput['severity'] || undefined,
    escalation_required: typeof input.escalation_required === 'boolean' ? input.escalation_required : undefined,
    escalation_target: cleanConfigString(input.escalation_target) || undefined,
    platform: cleanConfigString(input.platform) || undefined,
    customer_segment: cleanConfigString(input.customer_segment) || undefined,
    trust_or_safety_risk: typeof input.trust_or_safety_risk === 'boolean' ? input.trust_or_safety_risk : undefined,
    privacy_or_data_risk: typeof input.privacy_or_data_risk === 'boolean' ? input.privacy_or_data_risk : undefined,
    text: cleanConfigString(input.text) || undefined,
  };
}

function normalizedRoutingFixtureTemplates(value: unknown): RoutingFixtureTemplateDefinition[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((item) => {
      const input = isRecord(item.input)
        ? cleanRoutingFixtureTemplateInput(item.input as RouteResolutionInput)
        : {};
      return {
        id: cleanConfigString(item.id),
        label: cleanConfigString(item.label),
        description: cleanConfigString(item.description),
        input,
        coverage_requirement_id: cleanConfigString(item.coverage_requirement_id) || undefined,
        notes: cleanConfigString(item.notes) || undefined,
        enabled: typeof item.enabled === 'boolean' ? item.enabled : undefined,
      };
    })
    .filter((item) => item.enabled !== false && item.id && item.label && hasRouteInputSignal(item.input));
}

function cleanCoverageMatch(value: unknown): RoutingFixtureCoverageRequirementMatch {
  const match = isRecord(value) ? value : {};
  return {
    input_terms: cleanStringList(match.input_terms),
    route_terms: cleanStringList(match.route_terms),
    input_issue_types: cleanStringList(match.input_issue_types),
    input_affected_areas: cleanStringList(match.input_affected_areas),
    input_escalation_targets: cleanStringList(match.input_escalation_targets),
    route_matched_rule_ids: cleanStringList(match.route_matched_rule_ids),
    route_queue_ids: cleanStringList(match.route_queue_ids),
    route_department_ids: cleanStringList(match.route_department_ids),
    route_escalation_targets: cleanStringList(match.route_escalation_targets),
    route_allowed_action_classes: cleanStringList(match.route_allowed_action_classes),
    fallback_used: typeof match.fallback_used === 'boolean' ? match.fallback_used : undefined,
  };
}

function hasCoverageMatchSignal(match: RoutingFixtureCoverageRequirementMatch): boolean {
  return Boolean(
    match.input_terms?.length ||
    match.route_terms?.length ||
    match.input_issue_types?.length ||
    match.input_affected_areas?.length ||
    match.input_escalation_targets?.length ||
    match.route_matched_rule_ids?.length ||
    match.route_queue_ids?.length ||
    match.route_department_ids?.length ||
    match.route_escalation_targets?.length ||
    match.route_allowed_action_classes?.length ||
    typeof match.fallback_used === 'boolean'
  );
}

function cleanCoverageRequiredWhen(value: unknown): RoutingFixtureCoverageRequiredWhen {
  const requiredWhen = isRecord(value) ? value : {};
  return {
    changed_rule_terms: cleanStringList(requiredWhen.changed_rule_terms),
    default_route_policy_changed: typeof requiredWhen.default_route_policy_changed === 'boolean'
      ? requiredWhen.default_route_policy_changed
      : undefined,
  };
}

function normalizedRoutingFixtureCoverageRequirements(value: unknown): RoutingFixtureCoverageRequirementDefinition[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(isRecord)
    .map((item) => {
      const match = cleanCoverageMatch(item.match);
      return {
        id: cleanConfigString(item.id),
        label: cleanConfigString(item.label),
        description: cleanConfigString(item.description),
        required: typeof item.required === 'boolean' ? item.required : undefined,
        required_when: cleanCoverageRequiredWhen(item.required_when),
        match,
      };
    })
    .filter((item) => item.id && item.label && item.description && hasCoverageMatchSignal(item.match));
}

function valueMatches(expected: unknown, actual: unknown): boolean {
  if (expected === undefined) return true;
  if (Array.isArray(expected)) return expected.map(String).includes(String(actual));
  return String(expected) === String(actual);
}

function textPatternsMatch(patterns: unknown, text: string | undefined): boolean {
  if (!Array.isArray(patterns) || patterns.length === 0) return true;
  const haystack = text || '';
  return patterns.some((pattern) => {
    if (typeof pattern !== 'string') return false;
    try {
      return new RegExp(pattern, 'i').test(haystack);
    } catch {
      return false;
    }
  });
}

function routingRuleMatches(rule: CompanyRoutingRule, input: RouteResolutionInput): boolean {
  const match = rule.match || {};
  if (!valueMatches(match.issue_type, input.issue_type)) return false;
  if (!valueMatches(match.affected_area, input.affected_area)) return false;
  if (!valueMatches(match.severity, input.severity)) return false;
  if (!valueMatches(match.escalation_required, input.escalation_required)) return false;
  if (!valueMatches(match.escalation_target, input.escalation_target)) return false;
  if (!valueMatches(match.platform, input.platform)) return false;
  if (!valueMatches(match.customer_segment, input.customer_segment)) return false;
  if (!valueMatches(match.trust_or_safety_risk, input.trust_or_safety_risk)) return false;
  if (!valueMatches(match.privacy_or_data_risk, input.privacy_or_data_risk)) return false;
  if (!textPatternsMatch(match.any_text_patterns, input.text)) return false;
  return true;
}

function routeResolution(
  profilePath: string,
  structure: CompanySupportStructure,
  rule: CompanyRoutingRule,
  fallbackUsed: boolean
): RouteResolutionResponse {
  const queue = structure.queues.find((candidate) => candidate.id === rule.route_to.queue_id);
  const department = structure.departments.find((candidate) => candidate.id === rule.route_to.department_id);
  const slaPolicy = structure.sla_policies.find((candidate) => candidate.id === rule.route_to.sla_policy_id);

  if (!queue || !department || !slaPolicy) {
    throw new Error(`Route ${rule.id} references an incomplete queue, department, or SLA policy`);
  }

  return {
    profile_path: profilePath,
    matched_rule_id: rule.id,
    matched_rule_description: rule.description,
    queue,
    department,
    sla_policy: slaPolicy,
    route_to: rule.route_to,
    fallback_used: fallbackUsed,
  };
}

function resolveSupportRouteFromProfile(
  profile: RawCompanyProfile,
  profilePath: string,
  input: RouteResolutionInput,
  routingRules?: CompanyRoutingRule[]
): RouteResolutionResponse {
  const structure = profile.support_structure
    ? {
        ...profile.support_structure,
        routing_rules: routingRules || profile.support_structure.routing_rules,
      }
    : undefined;

  if (!structure) {
    throw new Error('Active company profile does not define support_structure');
  }

  const matchedRule = structure.routing_rules.find((rule) => routingRuleMatches(rule, input));
  if (matchedRule) return routeResolution(profilePath, structure, matchedRule, false);

  return routeResolution(profilePath, structure, fallbackRoutingRule(structure, profile.agent_ops_policy), true);
}

function fallbackRoutingRule(structure: CompanySupportStructure, policy?: AgentOpsPolicy): CompanyRoutingRule {
  const routingPolicy = normalizedRoutingPolicy(policy?.routing_policy, structure);
  const queue =
    structure.queues.find((candidate) => candidate.id === routingPolicy.default_queue_id) ||
    structure.queues.find((candidate) => candidate.id === 'standard_triage') ||
    structure.queues[0];
  const department =
    structure.departments.find((candidate) => candidate.id === queue?.department_id) ||
    structure.departments[0];
  const slaPolicy =
    structure.sla_policies.find((candidate) => candidate.id === routingPolicy.default_sla_policy_id) ||
    structure.sla_policies.find((candidate) => candidate.id === queue?.default_sla_policy_id) ||
    structure.sla_policies[0];

  if (!queue || !department || !slaPolicy) {
    throw new Error('support_structure must define at least one queue, department, and SLA policy');
  }

  return {
    id: 'fallback_standard_triage',
    description: 'Fallback route used when no configured routing rule matched.',
    match: {},
    route_to: {
      queue_id: queue.id,
      department_id: department.id,
      escalation_target: department.escalation_target,
      priority: routingPolicy.default_priority || queue.default_priority,
      sla_policy_id: slaPolicy.id,
      allowed_action_class: routingPolicy.default_allowed_action_class || 'read_only',
    },
  };
}

export async function resolveSupportRoute(
  input: RouteResolutionInput,
  dir = supportEngineDir()
): Promise<RouteResolutionResponse> {
  const profilePath = activeProfilePath(dir, input.profilePath);
  const relativePath = relativeProfilePath(dir, profilePath);
  const profile = await readRawCompanyProfile(dir, input.profilePath);
  return resolveSupportRouteFromProfile(profile, relativePath, input);
}

function cleanRouteResolutionInput(input: RouteResolutionInput, profilePath: string): RouteResolutionInput {
  return {
    profilePath,
    issue_type: cleanConfigString(input.issue_type) || undefined,
    affected_area: cleanConfigString(input.affected_area) || undefined,
    severity: cleanConfigString(input.severity) as RouteResolutionInput['severity'] || undefined,
    escalation_required: typeof input.escalation_required === 'boolean' ? input.escalation_required : undefined,
    escalation_target: cleanConfigString(input.escalation_target) || undefined,
    platform: cleanConfigString(input.platform) || undefined,
    customer_segment: cleanConfigString(input.customer_segment) || undefined,
    trust_or_safety_risk: typeof input.trust_or_safety_risk === 'boolean' ? input.trust_or_safety_risk : undefined,
    privacy_or_data_risk: typeof input.privacy_or_data_risk === 'boolean' ? input.privacy_or_data_risk : undefined,
    text: cleanConfigString(input.text) || undefined,
  };
}

function cleanExpectedRoute(input: RoutingRuleFixtureExpectedRoute): RoutingRuleFixtureExpectedRoute {
  return {
    matched_rule_id: cleanConfigString(input.matched_rule_id) || undefined,
    queue_id: cleanConfigString(input.queue_id) || undefined,
    department_id: cleanConfigString(input.department_id) || undefined,
    sla_policy_id: cleanConfigString(input.sla_policy_id) || undefined,
    priority: cleanConfigString(input.priority) as RoutingRuleFixtureExpectedRoute['priority'] || undefined,
    escalation_target: cleanConfigString(input.escalation_target) || undefined,
    allowed_action_class: cleanConfigString(input.allowed_action_class) || undefined,
    fallback_used: typeof input.fallback_used === 'boolean' ? input.fallback_used : undefined,
  };
}

function hasRouteInputSignal(input: RouteResolutionInput): boolean {
  return Boolean(
    input.issue_type ||
    input.affected_area ||
    input.severity ||
    input.escalation_target ||
    input.platform ||
    input.customer_segment ||
    input.text ||
    typeof input.escalation_required === 'boolean' ||
    typeof input.trust_or_safety_risk === 'boolean' ||
    typeof input.privacy_or_data_risk === 'boolean'
  );
}

function fixtureFromLine(line: string): RoutingRuleFixture | null {
  try {
    const parsed = JSON.parse(line) as RoutingRuleFixture;
    if (!parsed.fixture_id || !parsed.profile_path || !parsed.name || !parsed.input || !parsed.expected_route) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function compareFixtureRoute(
  expected: RoutingRuleFixtureExpectedRoute,
  actual: RouteResolutionResponse
): string[] {
  const failures: string[] = [];
  const comparisons: Array<[keyof RoutingRuleFixtureExpectedRoute, string | boolean | undefined]> = [
    ['matched_rule_id', actual.matched_rule_id],
    ['queue_id', actual.route_to.queue_id],
    ['department_id', actual.route_to.department_id],
    ['sla_policy_id', actual.route_to.sla_policy_id],
    ['priority', actual.route_to.priority],
    ['escalation_target', actual.route_to.escalation_target],
    ['allowed_action_class', actual.route_to.allowed_action_class],
    ['fallback_used', actual.fallback_used],
  ];

  for (const [field, actualValue] of comparisons) {
    const expectedValue = expected[field];
    if (expectedValue !== undefined && expectedValue !== actualValue) {
      failures.push(`${field} expected ${expectedValue}, got ${actualValue}`);
    }
  }

  return failures;
}

const CATEGORY_KEYWORDS = {
  billing: ['billing', 'refund', 'subscription', 'purchase', 'payment', 'invoice', 'app_store', 'store'],
  privacy_security: ['privacy', 'security', 'data', 'trust', 'safety', 'delete', 'deletion', 'gdpr'],
  engineering_bug: ['engineering', 'bug', 'crash', 'performance', 'broken', 'regression', 'investigation'],
};

const DEFAULT_ROUTING_FIXTURE_COVERAGE_REQUIREMENTS: RoutingFixtureCoverageRequirementDefinition[] = [
  {
    id: 'billing',
    label: 'Billing',
    description: 'At least one passing fixture proves billing/refund/subscription tickets route to the intended billing path.',
    required_when: { changed_rule_terms: CATEGORY_KEYWORDS.billing },
    match: {
      input_terms: CATEGORY_KEYWORDS.billing,
      route_terms: CATEGORY_KEYWORDS.billing,
    },
  },
  {
    id: 'privacy_security',
    label: 'Privacy / Security',
    description: 'At least one passing fixture proves privacy, data, trust, or security risk tickets route safely.',
    required_when: { changed_rule_terms: CATEGORY_KEYWORDS.privacy_security },
    match: {
      input_terms: CATEGORY_KEYWORDS.privacy_security,
      route_terms: CATEGORY_KEYWORDS.privacy_security,
    },
  },
  {
    id: 'engineering_bug',
    label: 'Engineering Bug',
    description: 'At least one passing fixture proves bug, crash, or performance tickets route to engineering investigation.',
    required_when: { changed_rule_terms: CATEGORY_KEYWORDS.engineering_bug },
    match: {
      input_terms: CATEGORY_KEYWORDS.engineering_bug,
      route_terms: CATEGORY_KEYWORDS.engineering_bug,
    },
  },
  {
    id: 'fallback_default',
    label: 'Fallback / Default',
    description: 'At least one passing fixture proves unmatched tickets use the configured default route.',
    required_when: { default_route_policy_changed: true },
    match: { fallback_used: true },
  },
];

const DEFAULT_ROUTE_POLICY_FIELDS = new Set([
  'routing_policy.default_queue_id',
  'routing_policy.default_sla_policy_id',
  'routing_policy.default_priority',
  'routing_policy.default_allowed_action_class',
]);

function emptyRoutingFixtureCoverage(): RoutingRuleFixtureCoverageSummary {
  return {
    requirements: [],
    results: [],
    missing_required: [],
    warnings: [],
  };
}

function collectSearchText(value: unknown, output: string[] = []): string[] {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    output.push(String(value));
    return output;
  }
  if (Array.isArray(value)) {
    value.forEach((item) => collectSearchText(item, output));
    return output;
  }
  if (isRecord(value)) {
    for (const [key, nested] of Object.entries(value)) {
      output.push(key);
      collectSearchText(nested, output);
    }
  }
  return output;
}

function searchTextIncludes(value: unknown, keywords: string[]): boolean {
  const haystack = collectSearchText(value).join(' ').toLowerCase();
  return keywords.some((keyword) => haystack.includes(keyword));
}

function listIncludesConfiguredValue(values: string[] | undefined, value: unknown): boolean {
  if (!values?.length) return true;
  const normalized = cleanConfigString(value).toLowerCase();
  return Boolean(normalized && values.map((item) => item.toLowerCase()).includes(normalized));
}

function fixtureResultCoversRequirement(
  result: RoutingRuleFixtureRunResult,
  requirement: RoutingRuleFixtureCoverageRequirement
): boolean {
  if (!result.passed) return false;
  if (result.fixture.coverage_requirement_id === requirement.id) return true;
  const match = requirement.match;
  if (!match) return false;

  const inputSearchable = {
    input: result.fixture.input,
  };
  const routeSearchable = {
    expected_route: result.fixture.expected_route,
    actual_route: {
      matched_rule_id: result.actual_route.matched_rule_id,
      matched_rule_description: result.actual_route.matched_rule_description,
      queue_id: result.actual_route.queue.id,
      queue_name: result.actual_route.queue.name,
      queue_description: result.actual_route.queue.description,
      department_id: result.actual_route.department.id,
      department_name: result.actual_route.department.name,
      department_description: result.actual_route.department.description,
      escalation_target: result.actual_route.route_to.escalation_target,
      allowed_action_class: result.actual_route.route_to.allowed_action_class,
    },
  };

  const inputMatches =
    (!match.input_terms?.length || searchTextIncludes(inputSearchable, match.input_terms)) &&
    listIncludesConfiguredValue(match.input_issue_types, result.fixture.input.issue_type) &&
    listIncludesConfiguredValue(match.input_affected_areas, result.fixture.input.affected_area) &&
    listIncludesConfiguredValue(match.input_escalation_targets, result.fixture.input.escalation_target);
  const routeMatches =
    (!match.route_terms?.length || searchTextIncludes(routeSearchable, match.route_terms)) &&
    listIncludesConfiguredValue(match.route_matched_rule_ids, result.actual_route.matched_rule_id) &&
    listIncludesConfiguredValue(match.route_queue_ids, result.actual_route.route_to.queue_id) &&
    listIncludesConfiguredValue(match.route_department_ids, result.actual_route.route_to.department_id) &&
    listIncludesConfiguredValue(match.route_escalation_targets, result.actual_route.route_to.escalation_target) &&
    listIncludesConfiguredValue(match.route_allowed_action_classes, result.actual_route.route_to.allowed_action_class);
  const fallbackMatches = match.fallback_used === undefined || result.actual_route.fallback_used === match.fallback_used;

  return inputMatches && routeMatches && fallbackMatches;
}

function changedRoutingRuleIds(changes: SupportConfigPolicyChange[] = []): Set<string> {
  const ids = new Set<string>();
  for (const change of changes) {
    const match = /^routing_rules\.([^.]+)\./.exec(change.field);
    if (match?.[1]) ids.add(match[1]);
  }
  return ids;
}

function hasDefaultRoutePolicyChanges(changes: SupportConfigPolicyChange[] = []): boolean {
  return changes.some((change) => DEFAULT_ROUTE_POLICY_FIELDS.has(change.field));
}

function profileRoutingFixtureCoverageRequirements(profile: RawCompanyProfile): RoutingFixtureCoverageRequirementDefinition[] {
  const configured = normalizedRoutingFixtureCoverageRequirements(profile.routing_fixture_coverage_requirements);
  return configured.length > 0 ? configured : DEFAULT_ROUTING_FIXTURE_COVERAGE_REQUIREMENTS;
}

function requirementIsRequiredForChanges(
  requirement: RoutingFixtureCoverageRequirementDefinition,
  changedRules: CompanyRoutingRule[],
  defaultRoutePolicyChanged: boolean
): boolean {
  if (requirement.required === true) return true;
  const requiredWhen = requirement.required_when;
  if (!requiredWhen) return false;
  if (requiredWhen.default_route_policy_changed && defaultRoutePolicyChanged) return true;
  const changedRuleTerms = requiredWhen.changed_rule_terms || [];
  return changedRuleTerms.length > 0 && changedRules.some((rule) => searchTextIncludes(rule, changedRuleTerms));
}

function routingFixtureCoverageRequirements(
  profile: RawCompanyProfile,
  proposedRules: CompanyRoutingRule[],
  changes: SupportConfigPolicyChange[] = []
): RoutingRuleFixtureCoverageRequirement[] {
  const requirements = new Map<string, RoutingRuleFixtureCoverageRequirement>();
  const currentRuleIds = new Set(profile.support_structure?.routing_rules.map((rule) => rule.id) || []);
  const changedRuleIds = changedRoutingRuleIds(changes);
  const changedRules: CompanyRoutingRule[] = [];

  for (const rule of proposedRules) {
    const isNewRule = !currentRuleIds.has(rule.id);
    const changed = changedRuleIds.has(rule.id) || isNewRule;
    if (!changed) continue;
    changedRules.push(rule);

    if (isNewRule) {
      requirements.set(`new_rule:${rule.id}`, {
        id: `new_rule:${rule.id}`,
        label: `New rule: ${rule.id}`,
        description: `At least one passing fixture must match the newly added routing rule ${rule.id}.`,
        required: true,
      });
    }
  }

  const defaultRoutePolicyChanged = hasDefaultRoutePolicyChanges(changes);
  profileRoutingFixtureCoverageRequirements(profile)
    .forEach((definition) => {
      requirements.set(definition.id, {
        id: definition.id,
        label: definition.label,
        description: definition.description,
        required: requirementIsRequiredForChanges(definition, changedRules, defaultRoutePolicyChanged),
        match: definition.match,
        required_when: definition.required_when,
      });
    });

  return Array.from(requirements.values());
}

function evaluateRoutingFixtureCoverage(
  profile: RawCompanyProfile,
  proposedRules: CompanyRoutingRule[],
  results: RoutingRuleFixtureRunResult[],
  changes: SupportConfigPolicyChange[] = []
): RoutingRuleFixtureCoverageSummary {
  const requirements = routingFixtureCoverageRequirements(profile, proposedRules, changes);
  const coverageResults: RoutingRuleFixtureCoverageResult[] = requirements.map((requirement) => {
    const fixtureIds = results
      .filter((result) => {
        if (!result.passed) return false;
        if (requirement.id.startsWith('new_rule:')) {
          return result.actual_route.matched_rule_id === requirement.id.replace('new_rule:', '');
        }
        return fixtureResultCoversRequirement(result, requirement);
      })
      .map((result) => result.fixture.fixture_id);
    const covered = fixtureIds.length > 0;
    return {
      requirement,
      covered,
      fixture_ids: fixtureIds,
      message: covered
        ? `${fixtureIds.length} passing fixture${fixtureIds.length === 1 ? '' : 's'} cover ${requirement.label}.`
        : `${requirement.required ? 'Required' : 'Advisory'} coverage missing for ${requirement.label}.`,
    };
  });

  return {
    requirements,
    results: coverageResults,
    missing_required: coverageResults.filter((result) => result.requirement.required && !result.covered),
    warnings: coverageResults.filter((result) => !result.requirement.required && !result.covered),
  };
}

export async function readRoutingRuleFixtures(
  dir: string,
  requestedProfilePath?: string
): Promise<RoutingRuleFixtureListResponse> {
  const profilePath = activeProfilePath(dir, requestedProfilePath);
  const relativePath = relativeProfilePath(dir, profilePath);
  const fixturePath = await artifactPath(dir, 'routing_rule_fixtures', requestedProfilePath);
  let fixtures: RoutingRuleFixture[] = [];

  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ fixturePath, 'utf-8');
    fixtures = raw
      .split('\n')
      .filter(Boolean)
      .map(fixtureFromLine)
      .filter((fixture): fixture is RoutingRuleFixture => Boolean(fixture))
      .filter((fixture) => fixture.profile_path === relativePath)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  } catch {
    fixtures = [];
  }

  return {
    profile_path: relativePath,
    fixture_path: fixturePath,
    fixtures,
  };
}

export async function saveRoutingRuleFixture(
  dir: string,
  input: RoutingRuleFixtureSaveInput
): Promise<RoutingRuleFixtureSaveResponse> {
  const profilePath = activeProfilePath(dir, input.profilePath);
  const relativePath = relativeProfilePath(dir, profilePath);
  await readRawCompanyProfile(dir, input.profilePath);

  const actor = cleanConfigString(input.actor) || 'operator';
  const name = cleanConfigString(input.name);
  if (!name) throw new Error('fixture name is required');

  const fixtureInput = cleanRouteResolutionInput(input.input || {}, relativePath);
  if (!hasRouteInputSignal(fixtureInput)) {
    throw new Error('fixture input must include at least one ticket field or text sample');
  }

  const expectedRoute = cleanExpectedRoute(input.expected_route || {});
  if (Object.values(expectedRoute).every((value) => value === undefined)) {
    throw new Error('fixture expected_route must include at least one expected route field');
  }

  const current = await readRoutingRuleFixtures(dir, input.profilePath);
  const idempotencyKey = cleanConfigString(input.idempotency_key);
  const existing = idempotencyKey
    ? current.fixtures.find((fixture) => fixture.idempotency_key === idempotencyKey)
    : undefined;
  if (existing) {
    return {
      ...current,
      fixture: existing,
    };
  }

  const fixture: RoutingRuleFixture = {
    fixture_id: randomUUID(),
    created_at: new Date().toISOString(),
    profile_path: relativePath,
    name,
    actor,
    source: cleanConfigString(input.source) || 'profiles_preview',
    input: fixtureInput,
    expected_route: expectedRoute,
    coverage_requirement_id: cleanConfigString(input.coverage_requirement_id) || undefined,
    notes: cleanConfigString(input.notes) || undefined,
    idempotency_key: idempotencyKey || undefined,
  };

  await fs.mkdir(path.dirname(current.fixture_path), { recursive: true });
  await fs.appendFile(/* turbopackIgnore: true */ current.fixture_path, `${JSON.stringify(fixture)}\n`, 'utf-8');
  const next = await readRoutingRuleFixtures(dir, input.profilePath);

  return {
    ...next,
    fixture,
  };
}

export async function runRoutingRuleFixtures(
  dir: string,
  input: RoutingRuleFixtureRunInput
): Promise<RoutingRuleFixtureRunResponse> {
  const profilePath = activeProfilePath(dir, input.profilePath);
  const relativePath = relativeProfilePath(dir, profilePath);
  const profile = await readRawCompanyProfile(dir, input.profilePath);
  const list = await readRoutingRuleFixtures(dir, input.profilePath);
  const validationErrors: string[] = [];
  const validationWarnings: string[] = [];
  const proposedProfile: RawCompanyProfile = isRecord(input.agent_ops_policy)
    ? {
        ...profile,
        agent_ops_policy: input.agent_ops_policy as AgentOpsPolicy,
      }
    : profile;
  const proposedRules = normalizeRoutingRules(
    profile,
    isRecord(input.support_structure) ? input.support_structure.routing_rules : undefined,
    validationErrors,
    validationWarnings
  );

  if (validationErrors.length > 0) {
    return {
      profile_path: relativePath,
      fixture_path: list.fixture_path,
      summary: {
        total: list.fixtures.length,
        passed: 0,
        failed: list.fixtures.length,
      },
      results: [],
      coverage: emptyRoutingFixtureCoverage(),
      validation_errors: validationErrors,
      validation_warnings: validationWarnings,
    };
  }

  const results = list.fixtures.map((fixture) => {
    const actualRoute = resolveSupportRouteFromProfile(
      proposedProfile,
      relativePath,
      {
        ...fixture.input,
        profilePath: relativePath,
      },
      proposedRules
    );
    const failures = compareFixtureRoute(fixture.expected_route, actualRoute);
    return {
      fixture,
      actual_route: actualRoute,
      passed: failures.length === 0,
      failures,
    };
  });
  const coverage = evaluateRoutingFixtureCoverage(
    profile,
    proposedRules,
    results,
    Array.isArray(input.support_config_changes) ? input.support_config_changes : []
  );

  return {
    profile_path: relativePath,
    fixture_path: list.fixture_path,
    summary: {
      total: results.length,
      passed: results.filter((result) => result.passed).length,
      failed: results.filter((result) => !result.passed).length,
    },
    results,
    coverage,
    validation_errors: [],
    validation_warnings: validationWarnings,
  };
}

function hasRoutingBehaviorChanges(validation: SupportConfigPolicyValidation): boolean {
  return validation.changes.some((change) => (
    change.field.startsWith('routing_rules.') ||
    change.field.startsWith('routing_policy.')
  ));
}

function routingFixtureGateFailureMessage(gate: RoutingRuleFixtureRunResponse): string | null {
  if (gate.validation_errors.length > 0) {
    return [
      'Routing fixture gate failed before publish because the proposed routing rules are invalid:',
      ...gate.validation_errors.map((error) => `- ${error}`),
    ].join('\n');
  }

  if (gate.summary.total === 0) {
    return 'Routing fixture gate requires at least one saved routing fixture before publishing routing behavior changes.';
  }

  if (gate.summary.failed > 0) {
    const failures = gate.results
      .filter((result) => !result.passed)
      .slice(0, 5)
      .flatMap((result) => result.failures.map((failure) => `- ${result.fixture.name}: ${failure}`));
    return [
      `Routing fixture gate failed before publish: ${gate.summary.passed}/${gate.summary.total} fixtures passed.`,
      ...failures,
    ].join('\n');
  }

  if (gate.coverage.missing_required.length > 0) {
    return [
      'Routing fixture gate failed before publish because required route coverage is missing:',
      ...gate.coverage.missing_required.map((result) => `- ${result.requirement.label}: ${result.message}`),
    ].join('\n');
  }

  return null;
}

async function requireRoutingFixtureGateForPublish(
  dir: string,
  input: SupportConfigPolicyDraftInput,
  validation: SupportConfigPolicyValidation
): Promise<RoutingRuleFixtureRunResponse | undefined> {
  if (!hasRoutingBehaviorChanges(validation)) return undefined;

  const gate = await runRoutingRuleFixtures(dir, {
    profilePath: input.profilePath,
    agent_ops_policy: validation.normalized_policy,
    support_structure: validation.normalized_support_structure,
    support_config_changes: validation.changes,
  });
  const failureMessage = routingFixtureGateFailureMessage(gate);
  if (failureMessage) throw new Error(failureMessage);
  return gate;
}

export async function listAvailableCompanyProfiles(dir = supportEngineDir()): Promise<AvailableCompanyProfile[]> {
  const profilesDir = path.join(dir, 'profiles');
  const activePath = activeProfilePath(dir);
  let names: string[];
  try {
    names = await fs.readdir(/* turbopackIgnore: true */ profilesDir);
  } catch {
    return [];
  }

  const profiles = await Promise.all(names
    .filter((name) => name.endsWith('.profile.json'))
    .sort()
    .map(async (name): Promise<AvailableCompanyProfile | null> => {
      const profilePath = path.join('profiles', name);
      try {
        const profile = await readRawCompanyProfile(dir, profilePath);
        const absoluteProfilePath = activeProfilePath(dir, profilePath);
        return {
          profile_path: profilePath,
          schema_version: profile.schema_version,
          company: {
            name: profile.company?.name || profile.project.name,
            slug: profile.company?.slug || profile.project.slug,
            description: profile.company?.description || profile.project.description,
          },
          products: (profile.products || [{
            name: profile.project.name,
            slug: profile.project.slug,
            platforms: [],
          }]).map((product) => ({
            name: product.name || profile.project.name,
            slug: product.slug || profile.project.slug,
            platforms: product.platforms || [],
          })),
          project: profile.project,
          issue_types: profile.issue_types,
          affected_areas: profile.affected_areas,
          retrieval_sources_count: profile.retrieval_sources?.length || 0,
          customer_macros_count: profile.customer_macros?.length || 0,
          knowledge_manifest_path: profile.knowledge_manifest_path,
          active: absoluteProfilePath === activePath,
        };
      } catch {
        return null;
      }
    }));

  return profiles.filter((profile): profile is AvailableCompanyProfile => Boolean(profile));
}

export async function artifactPath(dir: string, artifactId: string, requestedProfilePath?: string): Promise<string> {
  const profile = await readRawCompanyProfile(dir, requestedProfilePath);
  const configuredPath = profile.artifact_destinations?.find((destination) => destination.id === artifactId)?.path;
  const relativePath = configuredPath || profileScopedFallback(artifactId, requestedProfilePath) || ARTIFACT_FALLBACKS[artifactId];

  if (!relativePath) {
    throw new Error(`No artifact destination configured for ${artifactId}`);
  }

  if (path.isAbsolute(relativePath) || /^[a-zA-Z]:[\\/]/.test(relativePath) || relativePath.startsWith('\\\\')) {
    throw new Error(`Artifact destination for ${artifactId} must be a relative path`);
  }

  const root = path.resolve(dir);
  const candidate = path.resolve(root, relativePath);
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    throw new Error(`Artifact destination for ${artifactId} must stay inside the support-engine directory`);
  }

  return candidate;
}

const RELEASE_PERFORMANCE_THRESHOLD_KEYS: Array<keyof AgentOpsReleasePerformanceThresholds> = [
  'min_baseline_reports',
  'min_current_reports',
  'min_reviewed_reports',
  'eval_score_pct',
  'latency_ms',
  'deflection_rate_pct',
  'human_acceptance_pct',
  'false_deflection_pct',
  'evidence_backed_pct',
];

const COUNT_THRESHOLD_KEYS = new Set<keyof AgentOpsReleasePerformanceThresholds>([
  'min_baseline_reports',
  'min_current_reports',
  'min_reviewed_reports',
]);

const PERCENT_THRESHOLD_KEYS = new Set<keyof AgentOpsReleasePerformanceThresholds>([
  'eval_score_pct',
  'deflection_rate_pct',
  'human_acceptance_pct',
  'false_deflection_pct',
  'evidence_backed_pct',
]);

const ROUTING_POLICY_KEYS: Array<keyof AgentOpsRoutingPolicy> = [
  'default_queue_id',
  'default_sla_policy_id',
  'default_priority',
  'default_allowed_action_class',
  'engineering_investigation_queue_id',
  'engineering_sla_policy_id',
  'billing_review_queue_id',
  'privacy_security_queue_id',
  'urgent_sla_policy_id',
  'customer_reply_delivery_mode',
  'auto_engineering_handoff_enabled',
];

const SUPPORT_CONFIG_PRIORITIES = new Set(['p3', 'p2', 'p1', 'p0']);
const REPLY_DELIVERY_MODES = new Set<ReplyDeliveryMode>([
  'shadow_only',
  'draft_for_human',
  'auto_send_eligible',
  'blocked',
]);
const ROUTING_RULE_MATCH_KEYS = new Set([
  'issue_type',
  'affected_area',
  'severity',
  'escalation_required',
  'escalation_target',
  'platform',
  'customer_segment',
  'trust_or_safety_risk',
  'privacy_or_data_risk',
  'any_text_patterns',
]);
const TRIAGE_SEVERITIES = new Set(['low', 'medium', 'high', 'critical']);
const ROUTING_RULE_ID_PATTERN = /^[a-z0-9][a-z0-9_]{2,80}$/;
const PROFILE_FIXTURE_FALLBACK_RULE_ID = 'fallback_standard_triage';

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function cleanConfigString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function valueList(value: unknown): unknown[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function cleanStringList(value: unknown): string[] {
  return valueList(value)
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean);
}

function validateKnownProfileValues(errors: string[], pathName: string, values: string[], allowed: Set<string>): void {
  values.forEach((value) => {
    if (!allowed.has(value)) errors.push(`${pathName} contains unknown value ${value}`);
  });
}

function optionalProfileStringArray(errors: string[], value: unknown, pathName: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length === 0 || !value.every((item) => typeof item === 'string' && item.trim())) {
    errors.push(`${pathName} must be a non-empty string array`);
    return [];
  }
  const values = value.map((item) => item.trim());
  if (new Set(values).size !== values.length) errors.push(`${pathName} must not contain duplicates`);
  return values;
}

function validateLocalRelativeProfilePath(errors: string[], value: unknown, pathName: string): void {
  if (value === undefined) return;
  if (typeof value !== 'string' || !value.trim()) {
    errors.push(`${pathName} must be a non-empty string when provided`);
    return;
  }
  if (path.isAbsolute(value) || /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('\\\\')) {
    errors.push(`${pathName} must be a relative path`);
    return;
  }
  if (value.split(/[\\/]+/).includes('..')) {
    errors.push(`${pathName} must not contain parent-directory segments`);
  }
}

function compactJson(value: unknown): string {
  return JSON.stringify(value);
}

function findQueueByTerms(structure: CompanySupportStructure, terms: string[]): CompanySupportQueue | undefined {
  const normalizedTerms = terms.map((term) => term.toLowerCase());
  return structure.queues.find((queue) => {
    const haystack = `${queue.id} ${queue.name} ${queue.department_id}`.toLowerCase();
    return normalizedTerms.some((term) => haystack.includes(term));
  });
}

function findQueueByDepartmentTarget(structure: CompanySupportStructure, escalationTarget: string): CompanySupportQueue | undefined {
  const department = structure.departments.find((candidate) => candidate.escalation_target === escalationTarget);
  return department
    ? structure.queues.find((queue) => queue.department_id === department.id)
    : undefined;
}

function resolveQueue(
  structure: CompanySupportStructure,
  configuredId: unknown,
  fallbackIds: string[],
  fallbackTerms: string[],
  departmentEscalationTarget?: string
): CompanySupportQueue {
  const configured = cleanConfigString(configuredId);
  const configuredQueue = structure.queues.find((queue) => queue.id === configured);
  if (configuredQueue) return configuredQueue;

  for (const fallbackId of fallbackIds) {
    const queue = structure.queues.find((candidate) => candidate.id === fallbackId);
    if (queue) return queue;
  }

  if (departmentEscalationTarget) {
    const departmentQueue = findQueueByDepartmentTarget(structure, departmentEscalationTarget);
    if (departmentQueue) return departmentQueue;
  }

  return findQueueByTerms(structure, fallbackTerms) || structure.queues[0];
}

function resolveSlaPolicy(
  structure: CompanySupportStructure,
  configuredId: unknown,
  fallbackIds: string[]
): CompanySlaPolicy {
  const configured = cleanConfigString(configuredId);
  const configuredPolicy = structure.sla_policies.find((policy) => policy.id === configured);
  if (configuredPolicy) return configuredPolicy;

  for (const fallbackId of fallbackIds) {
    const policy = structure.sla_policies.find((candidate) => candidate.id === fallbackId);
    if (policy) return policy;
  }

  return structure.sla_policies[0];
}

function normalizedReleasePerformanceThresholds(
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

function normalizedRoutingPolicy(
  config?: Partial<AgentOpsRoutingPolicy>,
  structure?: CompanySupportStructure
): AgentOpsRoutingPolicy {
  if (!structure?.queues.length || !structure.sla_policies.length) {
    const configuredPriority = cleanConfigString(config?.default_priority);
    const configuredReplyMode = cleanConfigString(config?.customer_reply_delivery_mode) as ReplyDeliveryMode;
    return {
      default_queue_id: cleanConfigString(config?.default_queue_id) || DEFAULT_AGENT_OPS_ROUTING_POLICY.default_queue_id,
      default_sla_policy_id: cleanConfigString(config?.default_sla_policy_id) || DEFAULT_AGENT_OPS_ROUTING_POLICY.default_sla_policy_id,
      default_priority: SUPPORT_CONFIG_PRIORITIES.has(configuredPriority)
        ? configuredPriority as AgentOpsRoutingPolicy['default_priority']
        : DEFAULT_AGENT_OPS_ROUTING_POLICY.default_priority,
      default_allowed_action_class: cleanConfigString(config?.default_allowed_action_class) || DEFAULT_AGENT_OPS_ROUTING_POLICY.default_allowed_action_class,
      engineering_investigation_queue_id: cleanConfigString(config?.engineering_investigation_queue_id) || DEFAULT_AGENT_OPS_ROUTING_POLICY.engineering_investigation_queue_id,
      engineering_sla_policy_id: cleanConfigString(config?.engineering_sla_policy_id) || DEFAULT_AGENT_OPS_ROUTING_POLICY.engineering_sla_policy_id,
      billing_review_queue_id: cleanConfigString(config?.billing_review_queue_id) || DEFAULT_AGENT_OPS_ROUTING_POLICY.billing_review_queue_id,
      privacy_security_queue_id: cleanConfigString(config?.privacy_security_queue_id) || DEFAULT_AGENT_OPS_ROUTING_POLICY.privacy_security_queue_id,
      urgent_sla_policy_id: cleanConfigString(config?.urgent_sla_policy_id) || DEFAULT_AGENT_OPS_ROUTING_POLICY.urgent_sla_policy_id,
      customer_reply_delivery_mode: REPLY_DELIVERY_MODES.has(configuredReplyMode)
        ? configuredReplyMode
        : DEFAULT_AGENT_OPS_ROUTING_POLICY.customer_reply_delivery_mode,
      auto_engineering_handoff_enabled: typeof config?.auto_engineering_handoff_enabled === 'boolean'
        ? config.auto_engineering_handoff_enabled
        : DEFAULT_AGENT_OPS_ROUTING_POLICY.auto_engineering_handoff_enabled,
    };
  }

  const defaultQueue = resolveQueue(
    structure,
    config?.default_queue_id,
    [DEFAULT_AGENT_OPS_ROUTING_POLICY.default_queue_id],
    ['standard', 'triage', 'support']
  );
  const engineeringQueue = resolveQueue(
    structure,
    config?.engineering_investigation_queue_id,
    [DEFAULT_AGENT_OPS_ROUTING_POLICY.engineering_investigation_queue_id],
    ['engineering', 'investigation', 'bug'],
    'engineering'
  );
  const billingQueue = resolveQueue(
    structure,
    config?.billing_review_queue_id,
    [DEFAULT_AGENT_OPS_ROUTING_POLICY.billing_review_queue_id],
    ['billing', 'payment', 'subscription'],
    'billing'
  );
  const privacyQueue = resolveQueue(
    structure,
    config?.privacy_security_queue_id,
    [DEFAULT_AGENT_OPS_ROUTING_POLICY.privacy_security_queue_id],
    ['privacy', 'security'],
    'privacy_security'
  );

  const defaultSla = resolveSlaPolicy(
    structure,
    config?.default_sla_policy_id,
    [defaultQueue.default_sla_policy_id, DEFAULT_AGENT_OPS_ROUTING_POLICY.default_sla_policy_id]
  );
  const engineeringSla = resolveSlaPolicy(
    structure,
    config?.engineering_sla_policy_id,
    [engineeringQueue.default_sla_policy_id, 'same_day_review', DEFAULT_AGENT_OPS_ROUTING_POLICY.engineering_sla_policy_id]
  );
  const urgentSla = resolveSlaPolicy(
    structure,
    config?.urgent_sla_policy_id,
    [DEFAULT_AGENT_OPS_ROUTING_POLICY.urgent_sla_policy_id, privacyQueue.default_sla_policy_id]
  );

  const configuredPriority = cleanConfigString(config?.default_priority);
  const configuredReplyMode = cleanConfigString(config?.customer_reply_delivery_mode) as ReplyDeliveryMode;

  return {
    default_queue_id: defaultQueue.id,
    default_sla_policy_id: defaultSla.id,
    default_priority: SUPPORT_CONFIG_PRIORITIES.has(configuredPriority)
      ? configuredPriority as AgentOpsRoutingPolicy['default_priority']
      : defaultQueue.default_priority,
    default_allowed_action_class: cleanConfigString(config?.default_allowed_action_class) || 'read_only',
    engineering_investigation_queue_id: engineeringQueue.id,
    engineering_sla_policy_id: engineeringSla.id,
    billing_review_queue_id: billingQueue.id,
    privacy_security_queue_id: privacyQueue.id,
    urgent_sla_policy_id: urgentSla.id,
    customer_reply_delivery_mode: REPLY_DELIVERY_MODES.has(configuredReplyMode)
      ? configuredReplyMode
      : DEFAULT_AGENT_OPS_ROUTING_POLICY.customer_reply_delivery_mode,
    auto_engineering_handoff_enabled: typeof config?.auto_engineering_handoff_enabled === 'boolean'
      ? config.auto_engineering_handoff_enabled
      : DEFAULT_AGENT_OPS_ROUTING_POLICY.auto_engineering_handoff_enabled,
  };
}

function normalizedAgentOpsPolicy(policy?: AgentOpsPolicy, structure?: CompanySupportStructure): AgentOpsPolicy {
  return {
    release_performance_thresholds: normalizedReleasePerformanceThresholds(policy?.release_performance_thresholds),
    routing_policy: normalizedRoutingPolicy(policy?.routing_policy, structure),
  };
}

function policyChanges(beforePolicy: AgentOpsPolicy, afterPolicy: AgentOpsPolicy): SupportConfigPolicyChange[] {
  const beforeThresholds = normalizedReleasePerformanceThresholds(beforePolicy.release_performance_thresholds);
  const afterThresholds = normalizedReleasePerformanceThresholds(afterPolicy.release_performance_thresholds);
  const beforeRouting = normalizedRoutingPolicy(beforePolicy.routing_policy);
  const afterRouting = normalizedRoutingPolicy(afterPolicy.routing_policy);
  const changes: SupportConfigPolicyChange[] = [];

  for (const field of RELEASE_PERFORMANCE_THRESHOLD_KEYS) {
    if (beforeThresholds[field] !== afterThresholds[field]) {
      changes.push({
        field: `release_performance_thresholds.${field}`,
        before: beforeThresholds[field],
        after: afterThresholds[field],
      });
    }
  }

  for (const field of ROUTING_POLICY_KEYS) {
    const before = beforeRouting[field] as SupportConfigPolicyValue;
    const after = afterRouting[field] as SupportConfigPolicyValue;
    if (before !== after) {
      changes.push({
        field: `routing_policy.${field}`,
        before,
        after,
      });
    }
  }

  return changes;
}

function routingRuleById(rules: CompanyRoutingRule[]): Map<string, CompanyRoutingRule> {
  return new Map(rules.map((rule) => [rule.id, rule]));
}

function routingRuleChanges(
  beforeRules: CompanyRoutingRule[],
  afterRules: CompanyRoutingRule[]
): SupportConfigPolicyChange[] {
  const beforeById = routingRuleById(beforeRules);
  const afterById = routingRuleById(afterRules);
  const changes: SupportConfigPolicyChange[] = [];

  for (const beforeRule of beforeRules) {
    const afterRule = afterById.get(beforeRule.id);
    if (!afterRule) continue;

    if (beforeRule.description !== afterRule.description) {
      changes.push({
        field: `routing_rules.${beforeRule.id}.description`,
        before: beforeRule.description,
        after: afterRule.description,
      });
    }

    const beforeMatch = compactJson(beforeRule.match || {});
    const afterMatch = compactJson(afterRule.match || {});
    if (beforeMatch !== afterMatch) {
      changes.push({
        field: `routing_rules.${beforeRule.id}.match`,
        before: beforeMatch,
        after: afterMatch,
      });
    }

    for (const field of [
      'queue_id',
      'department_id',
      'escalation_target',
      'priority',
      'sla_policy_id',
      'allowed_action_class',
    ] satisfies Array<keyof CompanyRoutingRule['route_to']>) {
      if (beforeRule.route_to[field] !== afterRule.route_to[field]) {
        changes.push({
          field: `routing_rules.${beforeRule.id}.route_to.${field}`,
          before: beforeRule.route_to[field],
          after: afterRule.route_to[field],
        });
      }
    }
  }

  for (const afterRule of afterRules) {
    if (beforeById.has(afterRule.id)) continue;
    changes.push({
      field: `routing_rules.${afterRule.id}.added`,
      before: null,
      after: compactJson({
        description: afterRule.description,
        match: afterRule.match || {},
        route_to: afterRule.route_to,
      }),
    });
  }

  for (const beforeRule of beforeRules) {
    if (afterById.has(beforeRule.id)) continue;
    changes.push({
      field: `routing_rules.${beforeRule.id}.removed`,
      before: compactJson({
        description: beforeRule.description,
        match: beforeRule.match || {},
        route_to: beforeRule.route_to,
      }),
      after: null,
    });
  }

  return changes;
}

function supportConfigChanges({
  beforePolicy,
  afterPolicy,
  beforeRoutingRules,
  afterRoutingRules,
}: {
  beforePolicy: AgentOpsPolicy;
  afterPolicy: AgentOpsPolicy;
  beforeRoutingRules?: CompanyRoutingRule[];
  afterRoutingRules?: CompanyRoutingRule[];
}): SupportConfigPolicyChange[] {
  return [
    ...policyChanges(beforePolicy, afterPolicy),
    ...routingRuleChanges(beforeRoutingRules || [], afterRoutingRules || []),
  ];
}

function policyEquals(left: AgentOpsPolicy | undefined, right: AgentOpsPolicy | undefined): boolean {
  return policyChanges(normalizedAgentOpsPolicy(left), normalizedAgentOpsPolicy(right)).length === 0;
}

function routingRulesEqual(left: CompanyRoutingRule[] | undefined, right: CompanyRoutingRule[] | undefined): boolean {
  return routingRuleChanges(left || [], right || []).length === 0;
}

function validateStringOrStringArray(
  errors: string[],
  fieldPath: string,
  value: unknown,
  allowedValues?: Set<string>
): void {
  const values = valueList(value);
  if (values.length === 0) return;
  for (const item of values) {
    if (typeof item !== 'string' || !item.trim()) {
      errors.push(`${fieldPath} must be a string or string array`);
      continue;
    }
    if (allowedValues && !allowedValues.has(item)) {
      errors.push(`${fieldPath} contains unsupported value ${item}`);
    }
  }
}

function validateRoutingRuleMatch(
  errors: string[],
  rule: CompanyRoutingRule,
  profile: RawCompanyProfile
): Record<string, unknown> {
  const match = isRecord(rule.match) ? rule.match : {};
  if (!isRecord(rule.match)) {
    errors.push(`routing_rules.${rule.id}.match must be an object`);
  }

  for (const key of Object.keys(match)) {
    if (!ROUTING_RULE_MATCH_KEYS.has(key)) {
      errors.push(`routing_rules.${rule.id}.match.${key} is not a supported match field`);
    }
  }

  if (match.issue_type !== undefined) validateStringOrStringArray(errors, `routing_rules.${rule.id}.match.issue_type`, match.issue_type, new Set(profile.issue_types));
  if (match.affected_area !== undefined) validateStringOrStringArray(errors, `routing_rules.${rule.id}.match.affected_area`, match.affected_area, new Set(profile.affected_areas));
  if (match.severity !== undefined) validateStringOrStringArray(errors, `routing_rules.${rule.id}.match.severity`, match.severity, TRIAGE_SEVERITIES);
  if (match.escalation_target !== undefined) validateStringOrStringArray(errors, `routing_rules.${rule.id}.match.escalation_target`, match.escalation_target, new Set(profile.human_review_destinations));
  if (match.platform !== undefined) validateStringOrStringArray(errors, `routing_rules.${rule.id}.match.platform`, match.platform);
  if (match.customer_segment !== undefined) validateStringOrStringArray(errors, `routing_rules.${rule.id}.match.customer_segment`, match.customer_segment);

  for (const key of ['escalation_required', 'trust_or_safety_risk', 'privacy_or_data_risk']) {
    if (match[key] !== undefined && typeof match[key] !== 'boolean') {
      errors.push(`routing_rules.${rule.id}.match.${key} must be boolean`);
    }
  }

  if (match.any_text_patterns !== undefined) {
    const patterns = cleanStringList(match.any_text_patterns);
    if (!Array.isArray(match.any_text_patterns) || patterns.length !== match.any_text_patterns.length) {
      errors.push(`routing_rules.${rule.id}.match.any_text_patterns must be a string array`);
    }
    patterns.forEach((pattern, index) => {
      try {
        new RegExp(pattern, 'i');
      } catch {
        errors.push(`routing_rules.${rule.id}.match.any_text_patterns[${index}] must be a valid regex`);
      }
    });
  }

  return match;
}

function normalizeRoutingRules(
  profile: RawCompanyProfile,
  proposedRules: unknown,
  errors: string[],
  warnings: string[]
): CompanyRoutingRule[] {
  const structure = profile.support_structure;
  if (!structure) {
    errors.push('support_structure is required before routing rules can be edited');
    return [];
  }

  if (proposedRules === undefined) return structure.routing_rules;
  if (!Array.isArray(proposedRules)) {
    errors.push('support_structure.routing_rules must be an array');
    return structure.routing_rules;
  }

  const currentIds = structure.routing_rules.map((rule) => rule.id);
  const currentIdSet = new Set(currentIds);
  const proposedIds = proposedRules
    .filter(isRecord)
    .map((rule) => cleanConfigString(rule.id));
  const uniqueProposedIds = new Set(proposedIds);
  if (proposedRules.length < structure.routing_rules.length) {
    errors.push('support_structure.routing_rules cannot delete existing rules in this slice');
  }
  if (uniqueProposedIds.size !== proposedIds.length) {
    errors.push('support_structure.routing_rules contains duplicate rule ids');
  }
  for (const id of currentIds) {
    if (!uniqueProposedIds.has(id)) {
      errors.push(`support_structure.routing_rules is missing existing rule ${id}`);
    }
  }
  const proposedExistingOrder = proposedIds.filter((id) => currentIdSet.has(id));
  if (proposedExistingOrder.join('\n') !== currentIds.join('\n')) {
    errors.push('support_structure.routing_rules must keep existing rules in their current order');
  }
  const firstNewRuleIndex = proposedIds.findIndex((id) => id && !currentIdSet.has(id));
  if (firstNewRuleIndex !== -1 && firstNewRuleIndex < currentIds.length) {
    errors.push('support_structure.routing_rules can only append new rules after existing rules in this slice');
  }

  const proposedById = new Map<string, Record<string, unknown>>();
  proposedRules.forEach((candidate, index) => {
    if (!isRecord(candidate)) {
      errors.push(`support_structure.routing_rules[${index}] must be an object`);
      return;
    }
    const id = cleanConfigString(candidate.id);
    if (!id) {
      errors.push(`support_structure.routing_rules[${index}].id is required`);
      return;
    }
    if (!currentIdSet.has(id) && !ROUTING_RULE_ID_PATTERN.test(id)) {
      errors.push(`support_structure.routing_rules[${index}].id must be lowercase snake_case, 3-81 characters`);
    }
    if (proposedById.has(id)) {
      errors.push(`support_structure.routing_rules contains duplicate rule ${id}`);
    }
    proposedById.set(id, candidate);
  });

  const queueIds = new Set(structure.queues.map((queue) => queue.id));
  const departmentIds = new Set(structure.departments.map((department) => department.id));
  const slaPolicyIds = new Set(structure.sla_policies.map((slaPolicy) => slaPolicy.id));
  const escalationTargets = new Set(profile.human_review_destinations);
  const permissionClasses = new Set(profile.safety_policy?.permission_classes || []);

  const normalizedRules = proposedRules
    .map((candidate, index): CompanyRoutingRule | null => {
      if (!isRecord(candidate)) return null;

      const proposedId = cleanConfigString(candidate.id);
      const currentRule = structure.routing_rules.find((rule) => rule.id === proposedId);
      if (!proposedId) return null;
      const rulePath = `routing_rules.${proposedId}`;

      const routeTo = isRecord(candidate.route_to) ? candidate.route_to : {};
      if (!isRecord(candidate.route_to)) {
        errors.push(`${rulePath}.route_to must be an object`);
      }

      const nextRule: CompanyRoutingRule = {
        id: proposedId,
        description: cleanConfigString(candidate.description) || currentRule?.description || '',
        match: validateRoutingRuleMatch(errors, candidate as unknown as CompanyRoutingRule, profile),
        route_to: {
          queue_id: cleanConfigString(routeTo.queue_id),
          department_id: cleanConfigString(routeTo.department_id),
          escalation_target: cleanConfigString(routeTo.escalation_target),
          priority: cleanConfigString(routeTo.priority) as CompanyRoutingRule['route_to']['priority'],
          sla_policy_id: cleanConfigString(routeTo.sla_policy_id),
          allowed_action_class: cleanConfigString(routeTo.allowed_action_class),
        },
      };

      if (!nextRule.description) errors.push(`${rulePath}.description is required`);
      if (!queueIds.has(nextRule.route_to.queue_id)) errors.push(`${rulePath}.route_to.queue_id must reference support_structure.queues`);
      if (!departmentIds.has(nextRule.route_to.department_id)) errors.push(`${rulePath}.route_to.department_id must reference support_structure.departments`);
      if (!slaPolicyIds.has(nextRule.route_to.sla_policy_id)) errors.push(`${rulePath}.route_to.sla_policy_id must reference support_structure.sla_policies`);
      if (!escalationTargets.has(nextRule.route_to.escalation_target)) errors.push(`${rulePath}.route_to.escalation_target must be in human_review_destinations`);
      if (!SUPPORT_CONFIG_PRIORITIES.has(nextRule.route_to.priority)) errors.push(`${rulePath}.route_to.priority must be one of p3, p2, p1, p0`);
      if (!nextRule.route_to.allowed_action_class) errors.push(`${rulePath}.route_to.allowed_action_class is required`);
      if (permissionClasses.size > 0 && !permissionClasses.has(nextRule.route_to.allowed_action_class)) {
        errors.push(`${rulePath}.route_to.allowed_action_class must be in safety_policy.permission_classes`);
      }
      if (!currentRule && index < currentIds.length) {
        errors.push(`${rulePath} must be appended after existing rules`);
      }

      return nextRule;
    })
    .filter((rule): rule is CompanyRoutingRule => Boolean(rule));

  const seenMatches = new Map<string, string>();
  for (const rule of normalizedRules) {
    const matchJson = compactJson(rule.match || {});
    const previousRuleId = seenMatches.get(matchJson);
    const newRuleIsInvolved = !currentIdSet.has(rule.id) || (previousRuleId ? !currentIdSet.has(previousRuleId) : false);
    if (matchJson === '{}' && !currentIdSet.has(rule.id)) {
      warnings.push(`routing_rules.${rule.id}.match is empty and may catch every ticket if moved earlier later.`);
    }
    if (previousRuleId && newRuleIsInvolved) {
      warnings.push(`routing_rules.${rule.id} has the same match conditions as ${previousRuleId}; check duplicate risk before publishing.`);
    }
    if (!previousRuleId) seenMatches.set(matchJson, rule.id);
  }

  return normalizedRules.length > 0 ? normalizedRules : structure.routing_rules;
}

function validateProfileRouteInput(
  errors: string[],
  profile: RawCompanyProfile,
  pathName: string,
  input: unknown
): void {
  if (!isRecord(input)) {
    errors.push(`${pathName} must be an object`);
    return;
  }

  if (input.issue_type !== undefined && !profile.issue_types.includes(String(input.issue_type))) {
    errors.push(`${pathName}.issue_type must be in issue_types`);
  }
  if (input.affected_area !== undefined && !profile.affected_areas.includes(String(input.affected_area))) {
    errors.push(`${pathName}.affected_area must be in affected_areas`);
  }
  if (input.severity !== undefined && !TRIAGE_SEVERITIES.has(String(input.severity))) {
    errors.push(`${pathName}.severity is invalid`);
  }
  if (input.escalation_required !== undefined && typeof input.escalation_required !== 'boolean') {
    errors.push(`${pathName}.escalation_required must be boolean`);
  }
  if (input.escalation_target !== undefined && !profile.human_review_destinations.includes(String(input.escalation_target))) {
    errors.push(`${pathName}.escalation_target must be in human_review_destinations`);
  }
  for (const key of ['platform', 'customer_segment', 'text']) {
    if (input[key] !== undefined && typeof input[key] !== 'string') {
      errors.push(`${pathName}.${key} must be a string`);
    }
  }
  for (const key of ['trust_or_safety_risk', 'privacy_or_data_risk']) {
    if (input[key] !== undefined && typeof input[key] !== 'boolean') {
      errors.push(`${pathName}.${key} must be boolean`);
    }
  }
  if (!hasRouteInputSignal(input as RouteResolutionInput)) {
    errors.push(`${pathName} must include at least one ticket field or text sample`);
  }
}

function validateProfileCoverageMatch(
  errors: string[],
  profile: RawCompanyProfile,
  pathName: string,
  match: unknown,
  supportStructure: CompanySupportStructure
): void {
  if (!isRecord(match)) {
    errors.push(`${pathName} must be an object`);
    return;
  }

  const routingRuleIds = new Set([
    ...supportStructure.routing_rules.map((rule) => rule.id),
    PROFILE_FIXTURE_FALLBACK_RULE_ID,
  ]);
  const queueIds = new Set(supportStructure.queues.map((queue) => queue.id));
  const departmentIds = new Set(supportStructure.departments.map((department) => department.id));
  const escalationTargets = new Set(profile.human_review_destinations);
  const permissionClasses = new Set(profile.safety_policy?.permission_classes || []);

  const inputTerms = optionalProfileStringArray(errors, match.input_terms, `${pathName}.input_terms`);
  const routeTerms = optionalProfileStringArray(errors, match.route_terms, `${pathName}.route_terms`);
  const inputIssueTypes = optionalProfileStringArray(errors, match.input_issue_types, `${pathName}.input_issue_types`);
  const inputAffectedAreas = optionalProfileStringArray(errors, match.input_affected_areas, `${pathName}.input_affected_areas`);
  const inputEscalationTargets = optionalProfileStringArray(errors, match.input_escalation_targets, `${pathName}.input_escalation_targets`);
  const routeMatchedRuleIds = optionalProfileStringArray(errors, match.route_matched_rule_ids, `${pathName}.route_matched_rule_ids`);
  const routeQueueIds = optionalProfileStringArray(errors, match.route_queue_ids, `${pathName}.route_queue_ids`);
  const routeDepartmentIds = optionalProfileStringArray(errors, match.route_department_ids, `${pathName}.route_department_ids`);
  const routeEscalationTargets = optionalProfileStringArray(errors, match.route_escalation_targets, `${pathName}.route_escalation_targets`);
  const routeAllowedActionClasses = optionalProfileStringArray(errors, match.route_allowed_action_classes, `${pathName}.route_allowed_action_classes`);

  validateKnownProfileValues(errors, `${pathName}.input_issue_types`, inputIssueTypes, new Set(profile.issue_types));
  validateKnownProfileValues(errors, `${pathName}.input_affected_areas`, inputAffectedAreas, new Set(profile.affected_areas));
  validateKnownProfileValues(errors, `${pathName}.input_escalation_targets`, inputEscalationTargets, escalationTargets);
  validateKnownProfileValues(errors, `${pathName}.route_matched_rule_ids`, routeMatchedRuleIds, routingRuleIds);
  validateKnownProfileValues(errors, `${pathName}.route_queue_ids`, routeQueueIds, queueIds);
  validateKnownProfileValues(errors, `${pathName}.route_department_ids`, routeDepartmentIds, departmentIds);
  validateKnownProfileValues(errors, `${pathName}.route_escalation_targets`, routeEscalationTargets, escalationTargets);
  if (permissionClasses.size > 0) {
    validateKnownProfileValues(errors, `${pathName}.route_allowed_action_classes`, routeAllowedActionClasses, permissionClasses);
  }
  if (match.fallback_used !== undefined && typeof match.fallback_used !== 'boolean') {
    errors.push(`${pathName}.fallback_used must be boolean`);
  }
  if (
    inputTerms.length === 0 &&
    routeTerms.length === 0 &&
    inputIssueTypes.length === 0 &&
    inputAffectedAreas.length === 0 &&
    inputEscalationTargets.length === 0 &&
    routeMatchedRuleIds.length === 0 &&
    routeQueueIds.length === 0 &&
    routeDepartmentIds.length === 0 &&
    routeEscalationTargets.length === 0 &&
    routeAllowedActionClasses.length === 0 &&
    typeof match.fallback_used !== 'boolean'
  ) {
    errors.push(`${pathName} must define at least one matching signal`);
  }
}

function validateProfileIntegrity(profile: RawCompanyProfile): string[] {
  const errors: string[] = [];
  const supportStructure = profile.support_structure;

  if (profile.artifact_destinations !== undefined && !Array.isArray(profile.artifact_destinations)) {
    errors.push('artifact_destinations must be an array');
  }
  const artifactDestinationIds = new Set<string>();
  (Array.isArray(profile.artifact_destinations) ? profile.artifact_destinations : []).forEach((destination, index) => {
    const pathName = `artifact_destinations[${index}]`;
    if (!isRecord(destination)) {
      errors.push(`${pathName} must be an object`);
      return;
    }
    const id = cleanConfigString(destination.id);
    if (!id) errors.push(`${pathName}.id must be a non-empty string`);
    if (id && artifactDestinationIds.has(id)) errors.push(`${pathName}.id must be unique`);
    if (id) artifactDestinationIds.add(id);
    if (!cleanConfigString(destination.type)) errors.push(`${pathName}.type must be a non-empty string`);
    if (!cleanConfigString(destination.description)) errors.push(`${pathName}.description must be a non-empty string`);
    validateLocalRelativeProfilePath(errors, destination.path, `${pathName}.path`);
  });

  if (
    !supportStructure &&
    (profile.routing_fixture_coverage_requirements !== undefined || profile.routing_fixture_templates !== undefined)
  ) {
    errors.push('routing fixture config requires support_structure');
  }
  if (!supportStructure) return errors.map((error) => `profile_integrity.${error}`);

  const departmentIds = new Set(supportStructure.departments.map((department) => department.id));
  const queueIds = new Set(supportStructure.queues.map((queue) => queue.id));
  const slaPolicyIds = new Set(supportStructure.sla_policies.map((policy) => policy.id));
  const escalationTargets = new Set(profile.human_review_destinations);
  const permissionClasses = new Set(profile.safety_policy?.permission_classes || []);

  supportStructure.departments.forEach((department, index) => {
    const pathName = `support_structure.departments[${index}]`;
    if (!department.id) errors.push(`${pathName}.id must be a non-empty string`);
    if (!department.name) errors.push(`${pathName}.name must be a non-empty string`);
    if (!department.description) errors.push(`${pathName}.description must be a non-empty string`);
    if (!escalationTargets.has(department.escalation_target)) {
      errors.push(`${pathName}.escalation_target must be in human_review_destinations`);
    }
  });

  supportStructure.queues.forEach((queue, index) => {
    const pathName = `support_structure.queues[${index}]`;
    if (!queue.id) errors.push(`${pathName}.id must be a non-empty string`);
    if (!queue.name) errors.push(`${pathName}.name must be a non-empty string`);
    if (!queue.description) errors.push(`${pathName}.description must be a non-empty string`);
    if (!departmentIds.has(queue.department_id)) errors.push(`${pathName}.department_id must reference support_structure.departments`);
    if (!SUPPORT_CONFIG_PRIORITIES.has(queue.default_priority)) errors.push(`${pathName}.default_priority is invalid`);
    if (!slaPolicyIds.has(queue.default_sla_policy_id)) errors.push(`${pathName}.default_sla_policy_id must reference support_structure.sla_policies`);
  });

  supportStructure.sla_policies.forEach((policy, index) => {
    const pathName = `support_structure.sla_policies[${index}]`;
    if (!policy.id) errors.push(`${pathName}.id must be a non-empty string`);
    if (!policy.name) errors.push(`${pathName}.name must be a non-empty string`);
    if (!policy.description) errors.push(`${pathName}.description must be a non-empty string`);
    for (const field of ['first_response_minutes', 'human_review_minutes', 'escalation_after_minutes'] satisfies Array<keyof CompanySlaPolicy>) {
      if (typeof policy[field] !== 'number' || !Number.isFinite(policy[field]) || policy[field] <= 0) {
        errors.push(`${pathName}.${field} must be a positive number`);
      }
    }
  });

  supportStructure.routing_rules.forEach((rule, index) => {
    const pathName = `support_structure.routing_rules[${index}]`;
    if (!rule.id) errors.push(`${pathName}.id must be a non-empty string`);
    if (!rule.description) errors.push(`${pathName}.description must be a non-empty string`);
    if (!queueIds.has(rule.route_to.queue_id)) errors.push(`${pathName}.route_to.queue_id must reference support_structure.queues`);
    if (!departmentIds.has(rule.route_to.department_id)) errors.push(`${pathName}.route_to.department_id must reference support_structure.departments`);
    if (!slaPolicyIds.has(rule.route_to.sla_policy_id)) errors.push(`${pathName}.route_to.sla_policy_id must reference support_structure.sla_policies`);
    if (!escalationTargets.has(rule.route_to.escalation_target)) errors.push(`${pathName}.route_to.escalation_target must be in human_review_destinations`);
    if (!SUPPORT_CONFIG_PRIORITIES.has(rule.route_to.priority)) errors.push(`${pathName}.route_to.priority is invalid`);
    if (!rule.route_to.allowed_action_class) errors.push(`${pathName}.route_to.allowed_action_class must be a non-empty string`);
    if (permissionClasses.size > 0 && !permissionClasses.has(rule.route_to.allowed_action_class)) {
      errors.push(`${pathName}.route_to.allowed_action_class must be in safety_policy.permission_classes`);
    }
  });

  const coverageRequirementIds = new Set<string>();
  if (profile.routing_fixture_coverage_requirements !== undefined && !Array.isArray(profile.routing_fixture_coverage_requirements)) {
    errors.push('routing_fixture_coverage_requirements must be an array');
  }
  (Array.isArray(profile.routing_fixture_coverage_requirements) ? profile.routing_fixture_coverage_requirements : []).forEach((requirement, index) => {
    const pathName = `routing_fixture_coverage_requirements[${index}]`;
    if (!isRecord(requirement)) {
      errors.push(`${pathName} must be an object`);
      return;
    }
    const id = cleanConfigString(requirement.id);
    if (!id) errors.push(`${pathName}.id must be a non-empty string`);
    if (id && coverageRequirementIds.has(id)) errors.push(`${pathName}.id must be unique`);
    if (id) coverageRequirementIds.add(id);
    if (!cleanConfigString(requirement.label)) errors.push(`${pathName}.label must be a non-empty string`);
    if (!cleanConfigString(requirement.description)) errors.push(`${pathName}.description must be a non-empty string`);
    if (requirement.required !== undefined && typeof requirement.required !== 'boolean') errors.push(`${pathName}.required must be boolean`);
    if (requirement.required_when !== undefined) {
      if (!isRecord(requirement.required_when)) {
        errors.push(`${pathName}.required_when must be an object`);
      } else {
        const changedRuleTerms = optionalProfileStringArray(errors, requirement.required_when.changed_rule_terms, `${pathName}.required_when.changed_rule_terms`);
        if (
          changedRuleTerms.length === 0 &&
          typeof requirement.required_when.default_route_policy_changed !== 'boolean'
        ) {
          errors.push(`${pathName}.required_when must define changed_rule_terms or default_route_policy_changed`);
        }
        if (
          requirement.required_when.default_route_policy_changed !== undefined &&
          typeof requirement.required_when.default_route_policy_changed !== 'boolean'
        ) {
          errors.push(`${pathName}.required_when.default_route_policy_changed must be boolean`);
        }
      }
    }
    validateProfileCoverageMatch(errors, profile, `${pathName}.match`, requirement.match, supportStructure);
  });

  const fixtureTemplateIds = new Set<string>();
  if (profile.routing_fixture_templates !== undefined && !Array.isArray(profile.routing_fixture_templates)) {
    errors.push('routing_fixture_templates must be an array');
  }
  (Array.isArray(profile.routing_fixture_templates) ? profile.routing_fixture_templates : []).forEach((template, index) => {
    const pathName = `routing_fixture_templates[${index}]`;
    if (!isRecord(template)) {
      errors.push(`${pathName} must be an object`);
      return;
    }
    const id = cleanConfigString(template.id);
    if (!id) errors.push(`${pathName}.id must be a non-empty string`);
    if (id && fixtureTemplateIds.has(id)) errors.push(`${pathName}.id must be unique`);
    if (id) fixtureTemplateIds.add(id);
    if (!cleanConfigString(template.label)) errors.push(`${pathName}.label must be a non-empty string`);
    if (!cleanConfigString(template.description)) errors.push(`${pathName}.description must be a non-empty string`);
    const coverageRequirementId = cleanConfigString(template.coverage_requirement_id);
    if (template.coverage_requirement_id !== undefined && !coverageRequirementId) {
      errors.push(`${pathName}.coverage_requirement_id must be a non-empty string`);
    }
    if (coverageRequirementId && !coverageRequirementIds.has(coverageRequirementId)) {
      errors.push(`${pathName}.coverage_requirement_id must reference routing_fixture_coverage_requirements`);
    }
    validateProfileRouteInput(errors, profile, `${pathName}.input`, template.input);
    if (template.notes !== undefined && !cleanConfigString(template.notes)) errors.push(`${pathName}.notes must be a non-empty string`);
    if (template.enabled !== undefined && typeof template.enabled !== 'boolean') errors.push(`${pathName}.enabled must be boolean`);
  });

  return errors.map((error) => `profile_integrity.${error}`);
}

function auditRecordFromLine(line: string): SupportConfigPolicyAuditRecord | null {
  try {
    const parsed = JSON.parse(line) as Partial<SupportConfigPolicyAuditRecord> & {
      publish_id?: string;
      rollback_id?: string;
    };
    if (parsed.rollback_id) return { ...parsed, action: 'rollback' } as SupportConfigPolicyRollbackRecord;
    if (parsed.publish_id) return { ...parsed, action: 'publish' } as SupportConfigPolicyPublishRecord;
    return null;
  } catch {
    return null;
  }
}

async function readSupportConfigPolicyAuditRecords(
  auditPath: string,
  profilePath: string,
  limit = 20
): Promise<SupportConfigPolicyAuditRecord[]> {
  try {
    const raw = await fs.readFile(/* turbopackIgnore: true */ auditPath, 'utf-8');
    const records = raw
      .split('\n')
      .filter(Boolean)
      .map(auditRecordFromLine)
      .filter((record): record is SupportConfigPolicyAuditRecord => Boolean(record))
      .filter((record) => record.profile_path === profilePath)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    return Number.isFinite(limit) ? records.slice(0, limit) : records;
  } catch {
    return [];
  }
}

export async function validateSupportConfigPolicyDraft(
  dir: string,
  input: SupportConfigPolicyDraftInput
): Promise<SupportConfigPolicyValidation> {
  const profilePath = activeProfilePath(dir, input.profilePath);
  const profile = await readRawCompanyProfile(dir, input.profilePath);
  const relativePath = relativeProfilePath(dir, profilePath);
  const currentPolicy = normalizedAgentOpsPolicy(profile.agent_ops_policy, profile.support_structure);
  const currentThresholds = normalizedReleasePerformanceThresholds(currentPolicy.release_performance_thresholds);
  const errors: string[] = [];
  const warnings: string[] = [];

  const policy = isRecord(input.agent_ops_policy) ? input.agent_ops_policy : undefined;
  const thresholds = isRecord(policy?.release_performance_thresholds)
    ? policy.release_performance_thresholds
    : undefined;
  if (!thresholds) {
    errors.push('agent_ops_policy.release_performance_thresholds must be an object');
  }

  const normalized: AgentOpsReleasePerformanceThresholds = { ...currentThresholds };
  for (const key of RELEASE_PERFORMANCE_THRESHOLD_KEYS) {
    const raw = thresholds?.[key];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      errors.push(`${key} must be a finite number`);
      continue;
    }
    if (raw < 0) {
      errors.push(`${key} must be greater than or equal to 0`);
      continue;
    }
    if ((COUNT_THRESHOLD_KEYS.has(key) || key === 'latency_ms') && !Number.isInteger(raw)) {
      errors.push(`${key} must be an integer`);
      continue;
    }
    if (PERCENT_THRESHOLD_KEYS.has(key) && raw > 100) {
      errors.push(`${key} must be between 0 and 100`);
      continue;
    }
    if (key === 'latency_ms' && raw > 600000) {
      errors.push('latency_ms must be 600000 or lower');
      continue;
    }
    normalized[key] = raw;
  }

  const routing = isRecord(policy?.routing_policy)
    ? policy.routing_policy
    : undefined;
  if (!routing) {
    errors.push('agent_ops_policy.routing_policy must be an object');
  }

  if (!profile.support_structure) {
    errors.push('support_structure is required before routing_policy can be validated');
  }

  const normalizedRouting = normalizedRoutingPolicy(routing as Partial<AgentOpsRoutingPolicy> | undefined, profile.support_structure);
  if (profile.support_structure && routing) {
    const queueIds = new Set(profile.support_structure.queues.map((queue) => queue.id));
    const slaPolicyIds = new Set(profile.support_structure.sla_policies.map((slaPolicy) => slaPolicy.id));

    for (const key of [
      'default_queue_id',
      'engineering_investigation_queue_id',
      'billing_review_queue_id',
      'privacy_security_queue_id',
    ] satisfies Array<keyof AgentOpsRoutingPolicy>) {
      const value = cleanConfigString(routing[key]);
      if (!value) {
        errors.push(`routing_policy.${key} must be a non-empty queue id`);
      } else if (!queueIds.has(value)) {
        errors.push(`routing_policy.${key} must reference support_structure.queues`);
      }
    }

    for (const key of [
      'default_sla_policy_id',
      'engineering_sla_policy_id',
      'urgent_sla_policy_id',
    ] satisfies Array<keyof AgentOpsRoutingPolicy>) {
      const value = cleanConfigString(routing[key]);
      if (!value) {
        errors.push(`routing_policy.${key} must be a non-empty SLA policy id`);
      } else if (!slaPolicyIds.has(value)) {
        errors.push(`routing_policy.${key} must reference support_structure.sla_policies`);
      }
    }

    if (!SUPPORT_CONFIG_PRIORITIES.has(cleanConfigString(routing.default_priority))) {
      errors.push('routing_policy.default_priority must be one of p3, p2, p1, p0');
    }
    if (!cleanConfigString(routing.default_allowed_action_class)) {
      errors.push('routing_policy.default_allowed_action_class must be a non-empty action class');
    }
    if (!REPLY_DELIVERY_MODES.has(cleanConfigString(routing.customer_reply_delivery_mode) as ReplyDeliveryMode)) {
      errors.push('routing_policy.customer_reply_delivery_mode must be a supported reply delivery mode');
    }
    if (typeof routing.auto_engineering_handoff_enabled !== 'boolean') {
      errors.push('routing_policy.auto_engineering_handoff_enabled must be boolean');
    }
  }

  if (normalized.min_baseline_reports < 5) warnings.push('min_baseline_reports is very low for release decisions.');
  if (normalized.min_current_reports < 5) warnings.push('min_current_reports is very low for live-window decisions.');
  if (normalized.min_reviewed_reports < 2) warnings.push('min_reviewed_reports is very low for human-review quality metrics.');
  if (normalized.false_deflection_pct > 5) warnings.push('false_deflection_pct above 5% may allow risky customer-facing regressions.');

  const normalizedPolicy: AgentOpsPolicy = {
    release_performance_thresholds: normalized,
    routing_policy: normalizedRouting,
  };
  if (input.support_structure !== undefined && !isRecord(input.support_structure)) {
    errors.push('support_structure must be an object when provided');
  }
  const normalizedRoutingRules = normalizeRoutingRules(
    profile,
    isRecord(input.support_structure) ? input.support_structure.routing_rules : undefined,
    errors,
    warnings
  );
  const proposedProfile: RawCompanyProfile = {
    ...profile,
    agent_ops_policy: {
      ...(profile.agent_ops_policy || {}),
      ...normalizedPolicy,
    },
    support_structure: profile.support_structure
      ? {
          ...profile.support_structure,
          routing_rules: normalizedRoutingRules,
        }
      : profile.support_structure,
  };
  errors.push(...validateProfileIntegrity(proposedProfile));
  const changes = supportConfigChanges({
    beforePolicy: currentPolicy,
    afterPolicy: normalizedPolicy,
    beforeRoutingRules: profile.support_structure?.routing_rules,
    afterRoutingRules: normalizedRoutingRules,
  });
  if (changes.length === 0) warnings.push('No support-config policy changes were detected.');

  return {
    ok: errors.length === 0,
    profile_path: relativePath,
    errors,
    warnings,
    normalized_policy: normalizedPolicy,
    normalized_support_structure: profile.support_structure
      ? { routing_rules: normalizedRoutingRules }
      : undefined,
    changes,
  };
}

export async function saveSupportConfigPolicyDraft(
  dir: string,
  input: SupportConfigPolicyDraftInput
): Promise<SupportConfigPolicyDraftResponse> {
  const actor = cleanConfigString(input.actor);
  const reason = cleanConfigString(input.reason);
  if (!actor) throw new Error('actor is required');
  if (!reason) throw new Error('reason is required');

  const validation = await validateSupportConfigPolicyDraft(dir, input);
  if (!validation.ok) throw new Error(validation.errors.join('\n'));

  const profile = await readRawCompanyProfile(dir, input.profilePath);
  const draftPath = await artifactPath(dir, 'support_config_drafts', input.profilePath);
  const draft: SupportConfigPolicyDraftRecord = {
    action: 'draft',
    draft_id: input.draft_id || randomUUID(),
    created_at: new Date().toISOString(),
    profile_path: validation.profile_path,
    actor,
    reason,
    status: 'drafted',
    validation,
    proposed_agent_ops_policy: validation.normalized_policy,
    current_agent_ops_policy: normalizedAgentOpsPolicy(profile.agent_ops_policy, profile.support_structure),
    proposed_routing_rules: validation.normalized_support_structure?.routing_rules,
    current_routing_rules: profile.support_structure?.routing_rules,
    idempotency_key: cleanConfigString(input.idempotency_key) || undefined,
  };

  await fs.mkdir(path.dirname(draftPath), { recursive: true });
  await fs.appendFile(/* turbopackIgnore: true */ draftPath, `${JSON.stringify(draft)}\n`, 'utf-8');
  return {
    draft,
    validation,
    draft_path: draftPath,
  };
}

export async function publishSupportConfigPolicyDraft(
  dir: string,
  input: SupportConfigPolicyDraftInput
): Promise<SupportConfigPolicyPublishResponse> {
  const actor = cleanConfigString(input.actor);
  const reason = cleanConfigString(input.reason);
  const draftId = cleanConfigString(input.draft_id);
  if (!actor) throw new Error('actor is required');
  if (!reason) throw new Error('reason is required');
  if (!draftId) throw new Error('draft_id is required before publish');

  const profilePath = activeProfilePath(dir, input.profilePath);
  const profile = await readRawCompanyProfile(dir, input.profilePath);
  const previousPolicy = normalizedAgentOpsPolicy(profile.agent_ops_policy, profile.support_structure);
  const previousRoutingRules = profile.support_structure?.routing_rules;
  const validation = await validateSupportConfigPolicyDraft(dir, input);
  if (!validation.ok) throw new Error(validation.errors.join('\n'));
  if (validation.changes.length === 0) throw new Error('No support-config policy changes to publish');
  const routingFixtureGate = await requireRoutingFixtureGateForPublish(dir, input, validation);

  const nextPolicy = validation.normalized_policy;
  const nextRoutingRules = validation.normalized_support_structure?.routing_rules;
  const nextProfile: RawCompanyProfile = {
    ...profile,
    agent_ops_policy: {
      ...(profile.agent_ops_policy || {}),
      ...nextPolicy,
    },
    support_structure: profile.support_structure && nextRoutingRules
      ? {
          ...profile.support_structure,
          routing_rules: nextRoutingRules,
        }
      : profile.support_structure,
  };

  await fs.writeFile(/* turbopackIgnore: true */ profilePath, `${JSON.stringify(nextProfile, null, 2)}\n`, 'utf-8');

  const auditPath = await artifactPath(dir, 'support_config_audit', input.profilePath);
  const publish: SupportConfigPolicyPublishRecord = {
    action: 'publish',
    publish_id: randomUUID(),
    created_at: new Date().toISOString(),
    profile_path: validation.profile_path,
    draft_id: draftId,
    actor,
    reason,
    status: 'published',
    validation,
    previous_agent_ops_policy: previousPolicy,
    next_agent_ops_policy: nextPolicy,
    previous_routing_rules: previousRoutingRules,
    next_routing_rules: nextRoutingRules,
    routing_fixture_gate: routingFixtureGate,
    idempotency_key: cleanConfigString(input.idempotency_key) || undefined,
  };
  await fs.mkdir(path.dirname(auditPath), { recursive: true });
  await fs.appendFile(/* turbopackIgnore: true */ auditPath, `${JSON.stringify(publish)}\n`, 'utf-8');

  return {
    publish,
    validation,
    active_profile: await readActiveCompanyProfile(dir, input.profilePath),
    profile_path: validation.profile_path,
    audit_path: auditPath,
  };
}

export async function readSupportConfigPolicyAudit(
  dir: string,
  requestedProfilePath?: string,
  limit = 20
): Promise<SupportConfigPolicyAuditResponse> {
  const profilePath = activeProfilePath(dir, requestedProfilePath);
  const relativePath = relativeProfilePath(dir, profilePath);
  const auditPath = await artifactPath(dir, 'support_config_audit', requestedProfilePath);
  return {
    profile_path: relativePath,
    audit_path: auditPath,
    records: await readSupportConfigPolicyAuditRecords(auditPath, relativePath, limit),
  };
}

export async function rollbackSupportConfigPolicy(
  dir: string,
  input: SupportConfigPolicyRollbackInput
): Promise<SupportConfigPolicyRollbackResponse> {
  const publishId = cleanConfigString(input.publish_id);
  const actor = cleanConfigString(input.actor);
  const reason = cleanConfigString(input.reason);
  if (!publishId) throw new Error('publish_id is required');
  if (!actor) throw new Error('actor is required');
  if (!reason) throw new Error('reason is required');

  const profilePath = activeProfilePath(dir, input.profilePath);
  const relativePath = relativeProfilePath(dir, profilePath);
  const auditPath = await artifactPath(dir, 'support_config_audit', input.profilePath);
  const records = await readSupportConfigPolicyAuditRecords(auditPath, relativePath, Number.POSITIVE_INFINITY);
  const publish = records.find((record): record is SupportConfigPolicyPublishRecord =>
    record.action === 'publish' && record.publish_id === publishId
  );
  if (!publish) throw new Error('Published support-config policy change not found');

  const existingRollback = records.find((record): record is SupportConfigPolicyRollbackRecord =>
    record.action === 'rollback' && record.publish_id === publishId
  );
  if (existingRollback) {
    return {
      rollback: existingRollback,
      active_profile: await readActiveCompanyProfile(dir, input.profilePath),
      profile_path: relativePath,
      audit_path: auditPath,
    };
  }

  const profile = await readRawCompanyProfile(dir, input.profilePath);
  const currentPolicy = normalizedAgentOpsPolicy(profile.agent_ops_policy, profile.support_structure);
  const publishedNextPolicy = normalizedAgentOpsPolicy(publish.next_agent_ops_policy, profile.support_structure);
  const currentRoutingRules = profile.support_structure?.routing_rules;
  const publishedNextRoutingRules = publish.next_routing_rules || currentRoutingRules;
  if (!policyEquals(currentPolicy, publishedNextPolicy) || !routingRulesEqual(currentRoutingRules, publishedNextRoutingRules)) {
    throw new Error('Active policy no longer matches this publish record. Roll back the latest matching publish or create a new draft.');
  }

  const restoredPolicy = normalizedAgentOpsPolicy(publish.previous_agent_ops_policy, profile.support_structure);
  const restoredRoutingRules = publish.previous_routing_rules || currentRoutingRules;
  const validation: SupportConfigPolicyValidation = {
    ok: true,
    profile_path: relativePath,
    errors: [],
    warnings: [],
    normalized_policy: restoredPolicy,
    normalized_support_structure: restoredRoutingRules
      ? { routing_rules: restoredRoutingRules }
      : undefined,
    changes: supportConfigChanges({
      beforePolicy: currentPolicy,
      afterPolicy: restoredPolicy,
      beforeRoutingRules: currentRoutingRules,
      afterRoutingRules: restoredRoutingRules,
    }),
  };

  const nextProfile: RawCompanyProfile = {
    ...profile,
    agent_ops_policy: {
      ...(profile.agent_ops_policy || {}),
      ...restoredPolicy,
    },
    support_structure: profile.support_structure && restoredRoutingRules
      ? {
          ...profile.support_structure,
          routing_rules: restoredRoutingRules,
        }
      : profile.support_structure,
  };
  await fs.writeFile(/* turbopackIgnore: true */ profilePath, `${JSON.stringify(nextProfile, null, 2)}\n`, 'utf-8');

  const rollback: SupportConfigPolicyRollbackRecord = {
    action: 'rollback',
    rollback_id: randomUUID(),
    created_at: new Date().toISOString(),
    profile_path: relativePath,
    publish_id: publishId,
    actor,
    reason,
    status: 'rolled_back',
    validation,
    previous_agent_ops_policy: currentPolicy,
    restored_agent_ops_policy: restoredPolicy,
    previous_routing_rules: currentRoutingRules,
    restored_routing_rules: restoredRoutingRules,
    idempotency_key: cleanConfigString(input.idempotency_key) || undefined,
  };
  await fs.mkdir(path.dirname(auditPath), { recursive: true });
  await fs.appendFile(/* turbopackIgnore: true */ auditPath, `${JSON.stringify(rollback)}\n`, 'utf-8');

  return {
    rollback,
    active_profile: await readActiveCompanyProfile(dir, input.profilePath),
    profile_path: relativePath,
    audit_path: auditPath,
  };
}

export async function readSafetyBoundary(dir: string, requestedProfilePath?: string): Promise<string[]> {
  try {
    const profile = await readRawCompanyProfile(dir, requestedProfilePath);
    const forbidden = profile.safety_policy?.forbidden_without_human_approval;
    if (Array.isArray(forbidden) && forbidden.every((item) => typeof item === 'string')) {
      return forbidden;
    }
  } catch {
    // Fall back to conservative defaults when the local profile cannot be read.
  }

  return [
    'customer-facing promises',
    'refunds or billing actions',
    'account deletion or data mutation',
    'app code edits',
    'PR creation',
    'deployment',
  ];
}
