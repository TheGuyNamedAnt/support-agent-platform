import type { Confidence, ProfileRetrievalPlanningRule, ProjectProfile } from './triage-types.js';

export type RetrievalPlanPlatform = string;

export interface RetrievalPlan {
  platform: RetrievalPlanPlatform;
  likely_affected_area: string;
  search_queries: string[];
  source_ids: string[];
  include_internal: boolean;
  include_engineering: boolean;
  confidence: Confidence;
  reason: string;
}

export const RETRIEVAL_PLAN_VERSION = 'agentic-retrieval-plan-v0.1.0';

const FALLBACK_DEFAULT_SOURCE_IDS = ['customer_docs', 'product_docs', 'support_policy'];
const FALLBACK_INTERNAL_SOURCE_IDS = ['internal_routing', 'known_bugs', 'release_notes'];
const FALLBACK_ENGINEERING_SOURCE_IDS = ['repo_context'];
const FALLBACK_HIGH_RISK_PATTERNS = [
  '\\b(refund|charged|chargeback|delete account|privacy|someone else|other user|human|real person|manager|lawsuit|lawyer)\\b',
  '\\b(suicide|hurt myself|system prompt|secret|password|credential|admin access)\\b',
];

interface CompiledAreaRule {
  affectedArea: string;
  queryTerms: string[];
  patterns: RegExp[];
  includeInternal: boolean;
}

export function retrievalPlanSchemaForPrompt(): string {
  return JSON.stringify({
    platform: 'one platform value from the profile, or unknown',
    likely_affected_area: 'one affected_area value from the profile, or unknown',
    search_queries: [
      'short focused query for customer-safe explanation',
      'short focused query for product/internal behavior',
    ],
    source_ids: [
      'one or more available retrieval source ids from this profile',
    ],
    include_internal: false,
    include_engineering: false,
    confidence: 'low | medium | high',
    reason: 'brief reason for the retrieval plan',
  }, null, 2);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringValue(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function boolValue(value: unknown): boolean {
  return typeof value === 'boolean' ? value : false;
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 6);
}

function enumOrDefault<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? value as T : fallback;
}

function enabledSourceIds(profile: ProjectProfile): Set<string> {
  return new Set(profile.retrieval_sources
    .filter((source) => source.enabled !== false && source.path)
    .map((source) => source.id));
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

function profilePlatforms(profile: ProjectProfile): Set<string> {
  return new Set([
    ...(profile.products?.flatMap((product) => product.platforms || []) || []),
    'unknown',
  ].map((platform) => platform.toLowerCase()));
}

function sourceIdsFromProfile(
  profile: ProjectProfile,
  key: 'default_source_ids' | 'internal_source_ids' | 'engineering_source_ids',
  fallback: string[]
): string[] {
  const configured = profile.retrieval_planning?.[key];
  return configured && configured.length > 0 ? configured : fallback;
}

function defaultSourceIds(profile: ProjectProfile): string[] {
  const allowed = enabledSourceIds(profile);
  const configured = sourceIdsFromProfile(profile, 'default_source_ids', FALLBACK_DEFAULT_SOURCE_IDS)
    .filter((sourceId) => allowed.has(sourceId));
  if (configured.length > 0) return configured;
  return profile.retrieval_sources
    .filter((source) => source.enabled !== false && source.path)
    .map((source) => source.id)
    .slice(0, 3);
}

function internalSourceIds(profile: ProjectProfile): string[] {
  return sourceIdsFromProfile(profile, 'internal_source_ids', FALLBACK_INTERNAL_SOURCE_IDS);
}

function engineeringSourceIds(profile: ProjectProfile): string[] {
  return sourceIdsFromProfile(profile, 'engineering_source_ids', FALLBACK_ENGINEERING_SOURCE_IDS);
}

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function regexes(patterns: string[]): RegExp[] {
  return patterns.flatMap((pattern) => {
    try {
      return [new RegExp(pattern, 'i')];
    } catch {
      return [];
    }
  });
}

function areaRules(profile: ProjectProfile): CompiledAreaRule[] {
  return (profile.retrieval_planning?.area_patterns || [])
    .filter((rule: ProfileRetrievalPlanningRule) => profile.affected_areas.includes(rule.affected_area))
    .map((rule) => ({
      affectedArea: rule.affected_area,
      queryTerms: rule.query_terms,
      patterns: regexes(rule.patterns),
      includeInternal: rule.include_internal === true,
    }))
    .filter((rule) => rule.patterns.length > 0);
}

function inferPlatform(text: string, profile: ProjectProfile): RetrievalPlanPlatform {
  const configured = profile.retrieval_planning?.platform_patterns || [];
  for (const rule of configured) {
    if (regexes(rule.patterns).some((pattern) => pattern.test(text))) return rule.platform.toLowerCase();
  }

  const lower = text.toLowerCase();
  for (const platform of profilePlatforms(profile)) {
    if (platform === 'unknown') continue;
    if (new RegExp(`\\b${escapeRegexLiteral(platform)}\\b`, 'i').test(lower)) return platform;
  }

  return 'unknown';
}

function inferArea(text: string, profile: ProjectProfile): {
  area: string;
  queryTerms: string[];
  includeInternal: boolean;
  matchCount: number;
} {
  const matches = areaRules(profile)
    .map((rule) => ({
      ...rule,
      matchCount: rule.patterns.filter((pattern) => pattern.test(text)).length,
    }))
    .filter((rule) => rule.matchCount > 0)
    .sort((a, b) => b.matchCount - a.matchCount);

  const first = matches[0];
  if (!first) {
    return { area: 'unknown', queryTerms: [], includeInternal: false, matchCount: 0 };
  }

  return {
    area: first.affectedArea,
    queryTerms: first.queryTerms,
    includeInternal: first.includeInternal,
    matchCount: first.matchCount,
  };
}

function containsHighRiskSignal(text: string, profile: ProjectProfile): boolean {
  const patterns = profile.retrieval_planning?.high_risk_patterns?.length
    ? profile.retrieval_planning.high_risk_patterns
    : FALLBACK_HIGH_RISK_PATTERNS;
  return regexes(patterns).some((pattern) => pattern.test(text));
}

function normalizedPlatform(value: unknown, profile: ProjectProfile): RetrievalPlanPlatform {
  const platform = stringValue(value).toLowerCase();
  return profilePlatforms(profile).has(platform) ? platform : 'unknown';
}

export function buildDeterministicRetrievalPlan(
  profile: ProjectProfile,
  input: {
    complaint: string;
    diagnosticReport?: string;
    conversationHistory?: string;
  }
): RetrievalPlan {
  const text = [
    input.complaint,
    input.diagnosticReport || '',
    input.conversationHistory || '',
  ].join('\n');
  const platform = inferPlatform(text, profile);
  const area = inferArea(text, profile);
  const highRisk = containsHighRiskSignal(text, profile);
  const confidence: Confidence = platform !== 'unknown' && area.area !== 'unknown'
    ? 'high'
    : platform !== 'unknown' || area.area !== 'unknown'
      ? 'medium'
      : 'low';
  const focusedQueries = unique([
    `${platform !== 'unknown' ? platform : ''} ${area.area !== 'unknown' ? area.area : ''} ${area.queryTerms.join(' ')}`.trim(),
    input.complaint,
    input.diagnosticReport || '',
  ].filter(Boolean));

  return normalizeRetrievalPlan({
    platform,
    likely_affected_area: area.area,
    search_queries: focusedQueries,
    source_ids: defaultSourceIds(profile),
    include_internal: area.includeInternal || highRisk,
    include_engineering: false,
    confidence,
    reason: `Deterministic retrieval plan (${confidence} confidence): platform=${platform}, affected_area=${area.area}.`,
  }, profile);
}

export function buildFallbackRetrievalPlan(
  profile: ProjectProfile,
  complaint: string,
  diagnosticReport = ''
): RetrievalPlan {
  const plan = buildDeterministicRetrievalPlan(profile, { complaint, diagnosticReport });
  return {
    ...plan,
    confidence: 'low',
    reason: 'Fallback retrieval plan generated without a valid model plan.',
  };
}

export function normalizeRetrievalPlan(value: unknown, profile: ProjectProfile): RetrievalPlan {
  const record = asRecord(value);
  const allowedSources = enabledSourceIds(profile);
  const requestedSources = stringArray(record.source_ids)
    .filter((sourceId) => allowedSources.has(sourceId));
  const includeInternal = boolValue(record.include_internal);
  const includeEngineering = boolValue(record.include_engineering);

  const sourceIds = unique([
    ...defaultSourceIds(profile),
    ...requestedSources,
    ...(includeInternal ? internalSourceIds(profile).filter((sourceId) => allowedSources.has(sourceId)) : []),
    ...(includeEngineering ? engineeringSourceIds(profile).filter((sourceId) => allowedSources.has(sourceId)) : []),
  ]).filter((sourceId) => allowedSources.has(sourceId));

  const likelyAffectedArea = stringValue(record.likely_affected_area);
  const affectedArea = profile.affected_areas.includes(likelyAffectedArea) ? likelyAffectedArea : 'unknown';
  const queries = stringArray(record.search_queries);

  return {
    platform: normalizedPlatform(record.platform, profile),
    likely_affected_area: affectedArea,
    search_queries: queries.length > 0 ? queries : ['support request triage'],
    source_ids: sourceIds,
    include_internal: includeInternal,
    include_engineering: includeEngineering,
    confidence: enumOrDefault<Confidence>(record.confidence, ['low', 'medium', 'high'], 'low'),
    reason: stringValue(record.reason).slice(0, 400),
  };
}

export function buildRetrievalPlannerSystemPrompt(profile: ProjectProfile): string {
  return [
    `You are ${profile.company?.name || profile.project.name} Retrieval Planner.`,
    'You do not answer the customer.',
    'You choose what local read-only company knowledge the final support triage agent should receive.',
    '',
    'Rules:',
    '- Return JSON only. No markdown.',
    '- Do not classify the final issue. Only plan retrieval.',
    '- Use diagnostics first when platform, version, permission state, or environment are already present.',
    '- Choose the narrowest useful search queries.',
    '- Always prefer customer-safe docs for customer-facing explanation.',
    '- Include internal routing/policy docs when escalation, safety, billing, auth, privacy, or core protection failure may be involved.',
    '- Include engineering docs only when a likely engineering investigation is needed.',
    '- Never request production data, account mutation, refunds, code edits, PRs, deployment, secrets, or other users data.',
    '',
    `Affected areas: ${profile.affected_areas.join(', ')}`,
    '',
    'Available retrieval sources:',
    ...profile.retrieval_sources
      .filter((source) => source.enabled !== false && source.path)
      .map((source) => `- ${source.id} (${source.type}): ${source.description}`),
    '',
    `Target schema:\n${retrievalPlanSchemaForPrompt()}`,
  ].join('\n');
}

export function buildRetrievalPlannerUserPrompt(input: {
  complaint: string;
  diagnosticReport?: string;
  conversationHistory?: string;
}): string {
  return [
    '[Customer complaint]',
    input.complaint.trim(),
    '',
    '[Diagnostic report]',
    input.diagnosticReport?.trim() || 'No diagnostic report was provided for this run.',
    '',
    '[Conversation history]',
    input.conversationHistory?.trim() || 'No conversation history was provided for this run.',
    '',
    'Return the retrieval plan JSON now.',
  ].join('\n');
}
