import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isLegacyLiveSupportAutomationExplicitlyEnabled,
  LEGACY_SUPPORT_PROCESSOR_ENV,
  LIVE_SUPPORT_ENGINE_ENV,
} from './automation-gate.js';

type CheckStatus = 'pass' | 'warn' | 'fail';

interface ProductReadinessCheck {
  id: string;
  status: CheckStatus;
  detail: string;
  path?: string;
}

const supportEngineRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(supportEngineRoot, '..', '..');
const defaultAdminRoot = path.resolve(repoRoot, 'apps', 'admin-console');
const adminRoot = path.resolve(process.env.SUPPORT_AGENT_ADMIN_CONSOLE_DIR || defaultAdminRoot);
const outputJson = process.argv.includes('--json');

const checks: ProductReadinessCheck[] = [];

const supportEngineRequiredFiles = [
  'profiles/example-mobile.profile.json',
  'profiles/example-saas.profile.json',
  'agent-core/contracts/project-profile.schema.json',
  'agent-core/contracts/triage-report.schema.json',
  'knowledge/example-mobile/knowledge-manifest.json',
  'src/automation-gate.ts',
  'src/validate-knowledge-manifest.ts',
  'TICKET_PRODUCTION_LINE.md',
  'PRODUCTION_AGENT_TRACKING.md',
];

const adminRequiredFiles = [
  'src/components/AgentPlatformShell.tsx',
  'src/app/page.tsx',
  'src/app/triage/page.tsx',
  'src/app/conversation-lab/page.tsx',
  'src/app/stats/page.tsx',
  'src/app/knowledge/page.tsx',
  'src/app/profiles/page.tsx',
  'src/app/agent-ops/page.tsx',
  'src/app/engineering/page.tsx',
  'src/app/evals/page.tsx',
  'src/app/api/triage-runs/route.ts',
  'src/app/api/triage-conversation/route.ts',
  'src/app/api/live-support-intake/route.ts',
  'src/app/api/reply-approvals/route.ts',
  'src/app/api/reply-delivery-previews/route.ts',
  'src/app/api/agent-ops/route.ts',
  'src/app/api/support-config/route.ts',
  'src/app/api/support-config/resolve-route/route.ts',
  'src/lib/local-triage-server.ts',
  'src/lib/triage.ts',
  'src/lib/ticket-spine.ts',
  'src/lib/agent-ops-server.ts',
  'src/lib/support-rag-sync.ts',
];

const supportEngineIgnoredArtifacts = [
  '.env',
  'node_modules/',
  'local-triage-reports/',
  'local-observability/',
  'local-eval-results/',
  'local-review-overrides/',
  'local-investigation-queue/',
  'local-engineering-runs/',
  'local-engineering-worker-runs/',
  'local-engineering-code-runs/',
  'local-engineering-auto-runs/',
  'local-engineering-fix-runs/',
  'local-ground-truth/',
  'local-agent-ops/',
  'local-route-corrections/',
  'local-routing-fixtures/',
  'local-example-saas/',
  'local-eval-action-reviews/',
  'local-rag-support-export/',
  'local-rag-support-sync/',
  'local-reply-approvals/',
  'local-reply-delivery-previews/',
];

function addCheck(check: ProductReadinessCheck): void {
  checks.push(check);
}

function git(repoRoot: string, args: string[]): SpawnSyncReturns<string> {
  return spawnSync('git', ['-C', repoRoot, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function isGitTracked(repoRoot: string, relativePath: string): boolean {
  return git(repoRoot, ['ls-files', '--error-unmatch', relativePath]).status === 0;
}

function gitTrackedEntries(repoRoot: string, relativePath: string): string[] {
  return git(repoRoot, ['ls-files', '--', relativePath])
    .stdout.split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function gitStatus(repoRoot: string, relativePath: string): string {
  return git(repoRoot, ['status', '--porcelain', '--', relativePath]).stdout.trim();
}

function isGitIgnored(repoRoot: string, relativePath: string): boolean {
  return git(repoRoot, ['check-ignore', '-q', relativePath]).status === 0;
}

function checkRequiredFile(repoRoot: string, relativePath: string, scope: string): void {
  const absolutePath = path.join(repoRoot, relativePath);
  const id = `${scope}:required:${relativePath}`;

  if (!existsSync(absolutePath)) {
    addCheck({
      id,
      status: 'fail',
      detail: 'Required product-line file is missing.',
      path: absolutePath,
    });
    return;
  }

  if (!isGitTracked(repoRoot, relativePath)) {
    addCheck({
      id,
      status: 'fail',
      detail: 'Required product-line file exists but is not tracked by git.',
      path: absolutePath,
    });
    return;
  }

  const status = gitStatus(repoRoot, relativePath);
  if (status) {
    addCheck({
      id,
      status: 'fail',
      detail: `Required product-line file is tracked but has uncommitted changes: ${status}`,
      path: absolutePath,
    });
    return;
  }

  addCheck({
    id,
    status: 'pass',
    detail: 'Required product-line file exists, is tracked, and has no local git diff.',
    path: absolutePath,
  });
}

function checkIgnoredArtifact(repoRoot: string, relativePath: string, scope: string): void {
  const id = `${scope}:ignored:${relativePath}`;
  const trackedEntries = gitTrackedEntries(repoRoot, relativePath);
  if (trackedEntries.length > 0) {
    addCheck({
      id,
      status: 'fail',
      detail: `Local runtime artifact is currently tracked by git (${trackedEntries.length} tracked entries). Remove it from the git index and keep it ignored.`,
      path: path.join(repoRoot, relativePath),
    });
    return;
  }

  if (isGitIgnored(repoRoot, relativePath)) {
    addCheck({
      id,
      status: 'pass',
      detail: 'Local runtime artifact is ignored by git.',
      path: path.join(repoRoot, relativePath),
    });
    return;
  }

  addCheck({
    id,
    status: 'warn',
    detail: 'Local runtime artifact is not ignored by git; this can leak generated data or secrets.',
    path: path.join(repoRoot, relativePath),
  });
}

function readJson<T>(filePath: string): T | null {
  try {
    return JSON.parse(readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function checkAdminConsolePresence(): void {
  if (!existsSync(adminRoot)) {
    addCheck({
      id: 'admin-console:repo-present',
      status: 'fail',
      detail: 'Admin console app was not found. Set SUPPORT_AGENT_ADMIN_CONSOLE_DIR if it lives somewhere else.',
      path: adminRoot,
    });
    return;
  }

  addCheck({
    id: 'admin-console:repo-present',
    status: 'pass',
    detail: 'Admin console repository was found.',
    path: adminRoot,
  });

  for (const relativePath of adminRequiredFiles) {
    checkRequiredFile(adminRoot, relativePath, 'admin-console');
  }
}

function checkManifestInventory(): void {
  const manifestPath = path.join(supportEngineRoot, 'knowledge/example-mobile/knowledge-manifest.json');
  const manifest = readJson<{
    project?: string;
    last_updated?: string;
    documents?: Array<{ id?: string; path?: string; audience?: string; safe_for_customer?: boolean }>;
  }>(manifestPath);

  if (!manifest) {
    addCheck({
      id: 'support-engine:knowledge-manifest:json',
      status: 'fail',
      detail: 'ExampleApp knowledge manifest is not valid JSON.',
      path: manifestPath,
    });
    return;
  }

  addCheck({
    id: 'support-engine:knowledge-manifest:project',
    status: manifest.project === 'example-mobile' ? 'pass' : 'fail',
    detail:
      manifest.project === 'example-mobile'
        ? 'ExampleApp manifest is scoped to the ExampleApp profile.'
        : `Expected manifest project "example-mobile", got "${manifest.project || 'missing'}".`,
    path: manifestPath,
  });

  const documents = manifest.documents || [];
  addCheck({
    id: 'support-engine:knowledge-manifest:document-count',
    status: documents.length >= 50 ? 'pass' : 'warn',
    detail: `ExampleApp manifest contains ${documents.length} document entries.`,
    path: manifestPath,
  });

  const unsafeCustomerDocs = documents.filter(
    (doc) => doc.audience === 'customer' && doc.safe_for_customer !== true,
  );
  addCheck({
    id: 'support-engine:knowledge-manifest:customer-safe-boundary',
    status: unsafeCustomerDocs.length === 0 ? 'pass' : 'fail',
    detail:
      unsafeCustomerDocs.length === 0
        ? 'Customer-audience docs are marked safe for customer use.'
        : `${unsafeCustomerDocs.length} customer-audience docs are not marked safe_for_customer=true.`,
    path: manifestPath,
  });

  const missingReferencedDocs = documents.filter(
    (doc) => !doc.path || !existsSync(path.join(supportEngineRoot, 'knowledge/example-mobile', doc.path)),
  );
  addCheck({
    id: 'support-engine:knowledge-manifest:referenced-docs',
    status: missingReferencedDocs.length === 0 ? 'pass' : 'fail',
    detail:
      missingReferencedDocs.length === 0
        ? 'All manifest document paths exist on disk.'
        : `${missingReferencedDocs.length} manifest document paths are missing on disk.`,
    path: manifestPath,
  });
}

function checkAutomationGateDefault(): void {
  const originalLive = process.env[LIVE_SUPPORT_ENGINE_ENV];
  const originalLegacy = process.env[LEGACY_SUPPORT_PROCESSOR_ENV];

  try {
    delete process.env[LIVE_SUPPORT_ENGINE_ENV];
    delete process.env[LEGACY_SUPPORT_PROCESSOR_ENV];
    const enabled = isLegacyLiveSupportAutomationExplicitlyEnabled();
    addCheck({
      id: 'support-engine:automation-gate:default-fail-closed',
      status: enabled ? 'fail' : 'pass',
      detail: enabled
        ? 'Legacy live automation is enabled without explicit env gates.'
        : 'Legacy live automation is disabled unless both live env gates are explicit.',
    });
  } finally {
    if (originalLive === undefined) delete process.env[LIVE_SUPPORT_ENGINE_ENV];
    else process.env[LIVE_SUPPORT_ENGINE_ENV] = originalLive;

    if (originalLegacy === undefined) delete process.env[LEGACY_SUPPORT_PROCESSOR_ENV];
    else process.env[LEGACY_SUPPORT_PROCESSOR_ENV] = originalLegacy;
  }
}

function printSummary(): void {
  const counts = checks.reduce(
    (acc, check) => {
      acc[check.status] += 1;
      return acc;
    },
    { pass: 0, warn: 0, fail: 0 } satisfies Record<CheckStatus, number>,
  );

  const result = {
    ok: counts.fail === 0,
    support_engine_root: supportEngineRoot,
    admin_console_root: adminRoot,
    summary: counts,
    checks,
  };

  if (outputJson) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  console.log(`Product readiness: ${result.ok ? 'PASS' : 'FAIL'}`);
  console.log(`Roots: support-engine=${supportEngineRoot}`);
  console.log(`       admin-console=${adminRoot}`);
  console.log(`Summary: ${counts.pass} pass, ${counts.warn} warn, ${counts.fail} fail`);

  const actionableChecks = checks.filter((check) => check.status !== 'pass');
  if (actionableChecks.length > 0) {
    console.log('\nAction required:');
    for (const check of actionableChecks) {
      console.log(`- [${check.status.toUpperCase()}] ${check.id}`);
      console.log(`  ${check.detail}`);
      if (check.path) console.log(`  ${check.path}`);
    }
  }

  console.log('\nRun with --json for the full machine-readable check list.');
}

for (const relativePath of supportEngineRequiredFiles) {
  checkRequiredFile(supportEngineRoot, relativePath, 'support-engine');
}

for (const relativePath of supportEngineIgnoredArtifacts) {
  checkIgnoredArtifact(supportEngineRoot, relativePath, 'support-engine');
}

checkAdminConsolePresence();
checkManifestInventory();
checkAutomationGateDefault();
printSummary();

const failedCount = checks.filter((check) => check.status === 'fail').length;
process.exit(failedCount > 0 ? 1 : 0);
