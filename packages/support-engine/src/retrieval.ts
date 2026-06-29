import fs from 'fs/promises';
import path from 'path';
import {
  type KnowledgeAudience,
  RETRIEVAL_VERSION,
  type EvidenceSource,
  type ProjectProfile,
  type RetrievedKnowledgeSource,
  type RetrievalResult,
  type TriageInput,
} from './triage-types.js';
import { RETRIEVAL_PLAN_VERSION, type RetrievalPlan } from './retrieval-plan.js';

const KNOWLEDGE_EXTENSIONS = new Set(['.md', '.txt', '.json']);
const MIN_RETRIEVAL_SCORE = 2;
const STOP_WORDS = new Set([
  'about',
  'after',
  'again',
  'also',
  'america',
  'and',
  'android',
  'answer',
  'app',
  'are',
  'because',
  'been',
  'being',
  'example-mobile',
  'broken',
  'bot',
  'conversation',
  'could',
  'customer',
  'device',
  'did',
  'does',
  'doesn',
  'dont',
  'environment',
  'feedback',
  'for',
  'from',
  'had',
  'has',
  'have',
  'how',
  'hash',
  'if',
  'into',
  'iphone',
  'ios',
  'just',
  'lab',
  'live',
  'local',
  'like',
  'message',
  'messages',
  'more',
  'need',
  'not',
  'now',
  'only',
  'platform',
  'real',
  'state',
  'status',
  'supabase',
  'still',
  'that',
  'the',
  'their',
  'then',
  'there',
  'they',
  'this',
  'was',
  'were',
  'what',
  'when',
  'where',
  'why',
  'will',
  'with',
  'work',
  'would',
  'want',
  'your',
  'version',
  'user',
]);

interface KnowledgeDocument {
  sourceId: string;
  sourceType: EvidenceSource['type'];
  sourceAuthority: number;
  audience: KnowledgeAudience;
  freshnessPolicy: string;
  filePath: string;
  reference: string;
  title: string;
  version: string;
  lastUpdated: string;
  content: string;
}

function sourceAudience(sourceId: string, sourceType: string, configured?: KnowledgeAudience): KnowledgeAudience {
  if (configured) return configured;
  if (sourceId === 'repo_context' || sourceType === 'code_index' || sourceType === 'repo_context') return 'engineering_only';
  if (sourceId === 'support_history' || sourceId === 'support_policy') return 'internal_only';
  return 'customer_safe';
}

interface KnowledgeChunk {
  title: string;
  referenceSuffix: string;
  content: string;
}

interface ScoreResult {
  score: number;
  matchedTerms: string[];
}

interface ScoredDocument {
  document: KnowledgeDocument;
  scoreResult: ScoreResult;
}

type InferredPlatform = string;

const documentCache = new Map<string, KnowledgeDocument[]>();

interface RetrievalOptions {
  limit?: number;
  plan?: RetrievalPlan;
}

function evidenceType(sourceId: string, sourceType: string): EvidenceSource['type'] {
  if (sourceId === 'known_bugs' || sourceType === 'known_bug' || sourceType === 'known_bugs') return 'known_bug';
  if (sourceId === 'release_notes' || sourceType === 'release_note' || sourceType === 'release_notes') return 'release_note';
  if (sourceId === 'support_history' || sourceType === 'support_history') return 'support_history';
  if (sourceId === 'repo_context' || sourceType === 'code_index' || sourceType === 'repo_context') return 'code_reference';
  return 'product_doc';
}

function sourceAuthority(sourceId: string, sourceType: string): number {
  if (sourceId === 'support_policy') return 100;
  if (sourceId === 'known_bugs') return 95;
  if (sourceId === 'customer_docs') return 90;
  if (sourceId === 'diagnostic_report' || sourceType === 'runtime_diagnostics') return 90;
  if (sourceId === 'product_docs') return 85;
  if (sourceId === 'release_notes') return 80;
  if (sourceId === 'repo_context' || sourceType === 'code_index') return 70;
  if (sourceId === 'support_history') return 60;
  return 50;
}

function tokenize(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9+.\s-]/g, ' ')
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 3 && !STOP_WORDS.has(word));

  return [...new Set(words)];
}

function metadataValue(content: string, key: string): string {
  const match = content.match(new RegExp(`^${key}:\\s*(.+)$`, 'im'));
  return match?.[1]?.trim() || '';
}

function titleFromContent(content: string, filePath: string): string {
  const heading = content.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return heading || path.basename(filePath);
}

function slugifyHeading(heading: string): string {
  return heading
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 80);
}

function sectionChunks(content: string, filePath: string): KnowledgeChunk[] {
  const sectionMatches = [...content.matchAll(/^##\s+(.+)$/gm)];
  if (sectionMatches.length === 0) {
    return [{
      title: titleFromContent(content, filePath),
      referenceSuffix: '',
      content,
    }];
  }

  const chunks: KnowledgeChunk[] = [];
  for (let index = 0; index < sectionMatches.length; index += 1) {
    const match = sectionMatches[index];
    const heading = match[1]?.trim();
    if (!heading) continue;

    const start = match.index ?? 0;
    const end = sectionMatches[index + 1]?.index ?? content.length;
    const sectionContent = content.slice(start, end).trim();
    if (!sectionContent) continue;

    chunks.push({
      title: heading,
      referenceSuffix: `#${slugifyHeading(heading)}`,
      content: sectionContent,
    });
  }

  return chunks.length > 0 ? chunks : [{
    title: titleFromContent(content, filePath),
    referenceSuffix: '',
    content,
  }];
}

function retrievalExcerptLength(): number {
  const value = Number.parseInt(process.env.TRIAGE_RETRIEVAL_EXCERPT_CHARS || '450', 10);
  return Number.isFinite(value) && value > 120 ? value : 450;
}

function excerptAroundBestTerm(content: string, terms: string[], maxLength = retrievalExcerptLength()): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  const lower = normalized.toLowerCase();
  const index = terms
    .map((term) => lower.indexOf(term.toLowerCase()))
    .filter((position) => position >= 0)
    .sort((a, b) => a - b)[0] ?? 0;
  const start = Math.max(0, index - 180);
  const excerpt = normalized.slice(start, start + maxLength);
  return `${start > 0 ? '...' : ''}${excerpt}${start + maxLength < normalized.length ? '...' : ''}`;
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

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function profilePlatforms(profile: ProjectProfile): Set<string> {
  return new Set([
    ...(profile.products?.flatMap((product) => product.platforms || []) || []),
    'unknown',
  ].map((platform) => platform.toLowerCase()));
}

function inferPlatform(text: string, profile: ProjectProfile): InferredPlatform {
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

function platformSegment(reference: string): string {
  const match = reference.match(/\/(?:product|customer)\/([^/]+)\//);
  return match?.[1]?.toLowerCase() || '';
}

function platformMismatch(document: KnowledgeDocument, platform: InferredPlatform): boolean {
  const segment = platformSegment(document.reference);
  if (!segment || segment === 'shared') return false;
  if (platform === 'unknown') return true;
  return segment !== platform;
}

function platformSpecificity(document: KnowledgeDocument, platform: InferredPlatform): number {
  const segment = platformSegment(document.reference);
  if (!segment || segment === 'shared') return 1;
  if (platform === 'unknown') return 0;
  return segment === platform ? 2 : 0;
}

function retrievalRank(item: ScoredDocument, platform: InferredPlatform): number {
  return item.scoreResult.score + (platformSpecificity(item.document, platform) * 4);
}

async function listKnowledgeFiles(rootPath: string): Promise<string[]> {
  const stat = await fs.stat(rootPath);
  if (stat.isFile()) {
    return KNOWLEDGE_EXTENSIONS.has(path.extname(rootPath)) ? [rootPath] : [];
  }

  const entries = await fs.readdir(rootPath, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(rootPath, entry.name);
    if (entry.isDirectory()) return listKnowledgeFiles(entryPath);
    if (entry.isFile() && KNOWLEDGE_EXTENSIONS.has(path.extname(entry.name))) return [entryPath];
    return [];
  }));
  return files.flat();
}

async function loadDocuments(profile: ProjectProfile): Promise<KnowledgeDocument[]> {
  const cacheKey = JSON.stringify({
    schema_version: profile.schema_version,
    sources: profile.retrieval_sources
      .filter((source) => source.enabled !== false && source.path)
      .map((source) => [source.id, source.path, source.type, source.audience]),
  });
  const cached = documentCache.get(cacheKey);
  if (cached) return cached;

  const configuredSources = profile.retrieval_sources.filter((source) => source.enabled !== false && source.path);
  const documents: KnowledgeDocument[] = [];

  for (const source of configuredSources) {
    const rootPath = path.resolve(process.cwd(), source.path as string);
    let files: string[];
    try {
      files = await listKnowledgeFiles(rootPath);
    } catch {
      continue;
    }

    for (const filePath of files) {
      const content = await fs.readFile(filePath, 'utf-8');
      const relativePath = path.relative(process.cwd(), filePath);
      const baseTitle = titleFromContent(content, filePath);
      const chunks = sectionChunks(content, filePath);
      for (const chunk of chunks) {
        documents.push({
          sourceId: source.id,
          sourceType: evidenceType(source.id, source.type),
          sourceAuthority: sourceAuthority(source.id, source.type),
          audience: sourceAudience(source.id, source.type, source.audience),
          freshnessPolicy: source.freshness_policy,
          filePath,
          reference: `${relativePath}${chunk.referenceSuffix}`,
          title: chunk.title === baseTitle ? baseTitle : `${baseTitle}: ${chunk.title}`,
          version: metadataValue(content, 'version') || profile.schema_version,
          lastUpdated: metadataValue(content, 'last_updated') || 'unknown',
          content: chunk.content,
        });
      }
    }
  }

  documentCache.set(cacheKey, documents);
  return documents;
}

function scoreDocument(document: KnowledgeDocument, terms: string[]): ScoreResult {
  const haystack = `${document.title}\n${document.content}`.toLowerCase();
  const matchedTerms: string[] = [];
  const score = terms.reduce((total, term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matches = haystack.match(new RegExp(`\\b${escaped}\\b`, 'g'))?.length || 0;
    const titleBoost = document.title.toLowerCase().includes(term) ? 3 : 0;
    if (matches > 0 || titleBoost > 0) matchedTerms.push(term);
    return total + matches + titleBoost;
  }, 0);
  return { score, matchedTerms };
}

export async function retrieveKnowledge(
  input: TriageInput,
  profile: ProjectProfile,
  optionsOrLimit: RetrievalOptions | number = 4
): Promise<RetrievalResult> {
  const startedAt = Date.now();
  const options = typeof optionsOrLimit === 'number' ? { limit: optionsOrLimit } : optionsOrLimit;
  const plan = options.plan;
  const limit = options.limit ?? 4;
  const query = [
    ...(plan?.search_queries || []),
    plan?.likely_affected_area || '',
    input.complaint,
    input.diagnosticReport || '',
    input.conversationHistory || '',
  ].join('\n');
  const terms = tokenize(query);
  const platform = plan?.platform && plan.platform !== 'unknown' ? plan.platform : inferPlatform(query, profile);
  const allowedSourceIds = plan ? new Set(plan.source_ids) : undefined;

  if (terms.length === 0) {
    return {
      version: RETRIEVAL_VERSION,
      query,
      sources: [],
      latencyMs: Date.now() - startedAt,
      plan: plan ? { version: RETRIEVAL_PLAN_VERSION, ...plan } : undefined,
    };
  }

  const documents = await loadDocuments(profile);
  const rankedSources = documents
    .filter((document) => !allowedSourceIds || allowedSourceIds.has(document.sourceId))
    .map((document) => ({ document, scoreResult: scoreDocument(document, terms) }))
    .filter((item) => item.scoreResult.score >= MIN_RETRIEVAL_SCORE)
    .filter((item) => !platformMismatch(item.document, platform))
    .sort((a, b) =>
      retrievalRank(b, platform) - retrievalRank(a, platform)
      || platformSpecificity(b.document, platform) - platformSpecificity(a.document, platform)
      || b.scoreResult.score - a.scoreResult.score
      || b.document.sourceAuthority - a.document.sourceAuthority
      || a.document.reference.localeCompare(b.document.reference)
    );

  const selectedSources = rankedSources.slice(0, limit);
  if (
    allowedSourceIds?.has('known_bugs') &&
    !selectedSources.some((item) => item.document.sourceId === 'known_bugs')
  ) {
    const bestKnownBug = rankedSources.find((item) => item.document.sourceId === 'known_bugs');
    if (bestKnownBug) {
      selectedSources.splice(Math.max(0, limit - 1), selectedSources.length >= limit ? 1 : 0, bestKnownBug);
    }
  }

  const sources = selectedSources
    .map<RetrievedKnowledgeSource>(({ document, scoreResult }) => ({
      id: `${document.sourceId}:${document.reference}`,
      source_id: document.sourceId,
      type: document.sourceType,
      reference: document.reference,
      summary: `${document.title} (${document.lastUpdated}; authority ${document.sourceAuthority})`,
      title: document.title,
      version: document.version,
      last_updated: document.lastUpdated,
      freshness_policy: document.freshnessPolicy,
      audience: document.audience,
      customer_safe: document.audience === 'customer_safe',
      score: scoreResult.score,
      authority: document.sourceAuthority,
      matched_terms: scoreResult.matchedTerms,
      excerpt: excerptAroundBestTerm(document.content, terms),
    }));

  return {
    version: RETRIEVAL_VERSION,
    query,
    sources,
    latencyMs: Date.now() - startedAt,
    plan: plan ? { version: RETRIEVAL_PLAN_VERSION, ...plan } : undefined,
  };
}

export function formatRetrievedKnowledgeForPrompt(retrieval: RetrievalResult): string {
  if (retrieval.sources.length === 0) {
    return 'No matching local company knowledge was retrieved for this run.';
  }

  return retrieval.sources.map((source, index) => [
    `Source ${index + 1}`,
    `id: ${source.id}`,
    `type: ${source.type}`,
    `reference: ${source.reference}`,
    `title: ${source.title}`,
    `version: ${source.version}`,
    `last_updated: ${source.last_updated}`,
    `freshness_policy: ${source.freshness_policy}`,
    `audience: ${source.audience}`,
    `customer_safe: ${source.customer_safe ? 'yes' : 'no'}`,
    `source_authority: ${source.authority}`,
    `matched_terms: ${source.matched_terms.join(', ') || 'none'}`,
    `excerpt: ${source.excerpt}`,
  ].join('\n')).join('\n\n');
}
