import fs from 'fs/promises';
import path from 'path';

const PROFILE_PATH = path.resolve(process.cwd(), 'profiles', 'example-mobile.profile.json');
const KNOWLEDGE_EXTENSIONS = new Set(['.md']);
const ALLOWED_AUDIENCES = new Set(['customer', 'internal', 'engineering', 'policy']);

interface KnowledgeManifestDocument {
  id: string;
  path: string;
  audience: string;
  safe_for_customer: boolean;
  platforms: string[];
  affected_areas: string[];
  issue_types: string[];
  priority: number;
  max_tokens: number;
}

interface KnowledgeManifest {
  project: string;
  documents: KnowledgeManifestDocument[];
}

interface CompanyProfile {
  knowledge_manifest_path?: string;
}

async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await fs.readFile(filePath, 'utf-8')) as T;
}

async function walkMarkdownFiles(root: string): Promise<string[]> {
  const entries = await fs.readdir(root, { withFileTypes: true });
  const files = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(root, entry.name);
    if (entry.isDirectory()) return walkMarkdownFiles(entryPath);
    if (entry.isFile() && KNOWLEDGE_EXTENSIONS.has(path.extname(entry.name))) return [entryPath];
    return [];
  }));
  return files.flat().sort();
}

function metadataValue(content: string, key: string): string {
  const match = content.match(new RegExp(`^${key}:\\s*(.+)$`, 'im'));
  return match?.[1]?.trim() || '';
}

function inferKnowledgeRoot(manifestPath: string): string {
  return path.dirname(manifestPath);
}

function hasPathTraversal(relativePath: string): boolean {
  return relativePath.split(/[\\/]+/).includes('..') || path.isAbsolute(relativePath);
}

function expectedAudience(relativePath: string): string {
  if (relativePath.startsWith('customer/')) return 'customer';
  if (relativePath.startsWith('known-bugs/') || relativePath.startsWith('release-notes/')) return 'customer';
  if (relativePath.startsWith('engineering/')) return 'engineering';
  if (relativePath.startsWith('policies/') || relativePath.startsWith('support-policy/')) return 'policy';
  return 'internal';
}

function isCustomerSafePath(relativePath: string): boolean {
  return relativePath.startsWith('customer/') ||
    relativePath.startsWith('known-bugs/') ||
    relativePath.startsWith('release-notes/');
}

async function validate(): Promise<void> {
  const profile = await readJson<CompanyProfile>(PROFILE_PATH);
  if (!profile.knowledge_manifest_path) {
    throw new Error('Profile does not define knowledge_manifest_path');
  }

  const manifestPath = path.resolve(process.cwd(), profile.knowledge_manifest_path);
  const knowledgeRoot = inferKnowledgeRoot(manifestPath);
  const manifest = await readJson<KnowledgeManifest>(manifestPath);
  const errors: string[] = [];

  if (!Array.isArray(manifest.documents)) {
    errors.push('knowledge manifest documents must be an array');
  }

  const docs = Array.isArray(manifest.documents) ? manifest.documents : [];
  const ids = new Set<string>();
  const paths = new Set<string>();

  for (const [index, document] of docs.entries()) {
    const prefix = `documents[${index}]`;
    if (!document.id?.trim()) errors.push(`${prefix}.id must be a non-empty string`);
    if (!document.path?.trim()) errors.push(`${prefix}.path must be a non-empty string`);
    if (document.id && ids.has(document.id)) errors.push(`${prefix}.id duplicates ${document.id}`);
    if (document.path && paths.has(document.path)) errors.push(`${prefix}.path duplicates ${document.path}`);
    if (document.id) ids.add(document.id);
    if (document.path) paths.add(document.path);

    if (!ALLOWED_AUDIENCES.has(document.audience)) {
      errors.push(`${prefix}.audience must be one of ${[...ALLOWED_AUDIENCES].join(', ')}`);
    }
    if (typeof document.safe_for_customer !== 'boolean') errors.push(`${prefix}.safe_for_customer must be boolean`);
    if (!Array.isArray(document.platforms) || document.platforms.length === 0) errors.push(`${prefix}.platforms must be a non-empty array`);
    if (!Array.isArray(document.affected_areas) || document.affected_areas.length === 0) errors.push(`${prefix}.affected_areas must be a non-empty array`);
    if (!Array.isArray(document.issue_types) || document.issue_types.length === 0) errors.push(`${prefix}.issue_types must be a non-empty array`);
    if (typeof document.priority !== 'number' || !Number.isFinite(document.priority)) errors.push(`${prefix}.priority must be a finite number`);
    if (typeof document.max_tokens !== 'number' || document.max_tokens <= 0) errors.push(`${prefix}.max_tokens must be positive`);

    if (document.path && hasPathTraversal(document.path)) {
      errors.push(`${prefix}.path must be local to the knowledge root`);
      continue;
    }

    if (document.path) {
      const filePath = path.resolve(knowledgeRoot, document.path);
      if (!filePath.startsWith(`${knowledgeRoot}${path.sep}`)) {
        errors.push(`${prefix}.path resolves outside the knowledge root`);
      } else {
        try {
          await fs.access(filePath);
        } catch {
          errors.push(`${prefix}.path does not exist: ${document.path}`);
        }
      }

      const customerSafePath = isCustomerSafePath(document.path);
      if (document.safe_for_customer && !customerSafePath) {
        errors.push(`${prefix}.safe_for_customer is true for a non-customer-safe path: ${document.path}`);
      }
      const expectedDocumentAudience = expectedAudience(document.path);
      if (document.audience !== expectedDocumentAudience) {
        errors.push(`${prefix}.audience must be ${expectedDocumentAudience} for ${document.path}`);
      }
    }
  }

  const markdownFiles = await walkMarkdownFiles(knowledgeRoot);
  for (const filePath of markdownFiles) {
    const relativePath = path.relative(knowledgeRoot, filePath).split(path.sep).join('/');
    if (!paths.has(relativePath)) {
      errors.push(`manifest is missing ${relativePath}`);
    }

    const content = await fs.readFile(filePath, 'utf-8');
    for (const key of ['version', 'last_updated', 'audience']) {
      if (!metadataValue(content, key)) errors.push(`${relativePath} is missing ${key} metadata`);
    }

    const audience = metadataValue(content, 'audience');
    if (audience && !ALLOWED_AUDIENCES.has(audience)) {
      errors.push(`${relativePath} has unsupported audience metadata: ${audience}`);
    }
    const expected = expectedAudience(relativePath);
    if (audience && audience !== expected) {
      errors.push(`${relativePath} should use audience: ${expected}`);
    }
  }

  if (errors.length > 0) {
    throw new Error(`Knowledge manifest validation failed:\n${errors.map((error) => `- ${error}`).join('\n')}`);
  }

  console.log(`knowledge manifest validation passed (${docs.length} documents)`);
}

validate().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
