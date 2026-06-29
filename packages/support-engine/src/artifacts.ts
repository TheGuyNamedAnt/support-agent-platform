import path from 'path';
import type { CompanyProfile } from './triage-types.js';

const ARTIFACT_FALLBACKS: Record<string, string> = {
  triage_reports: 'local-triage-reports',
  observability: 'local-observability/triage-runs.jsonl',
  eval_results: 'local-eval-results',
  human_reviews: 'local-review-overrides/triage-reviews.jsonl',
  investigation_queue: 'local-investigation-queue',
  engineering_worker_runs: 'local-engineering-worker-runs',
  engineering_code_runs: 'local-engineering-code-runs',
  engineering_auto_runs: 'local-engineering-auto-runs',
  engineering_fix_runs: 'local-engineering-fix-runs',
  ground_truth_labels: 'local-ground-truth/reviewed-triage-labels.jsonl',
  agent_ops: 'local-agent-ops/agent-ops-state.json',
  agent_ops_audit: 'local-agent-ops/agent-ops-audit.jsonl',
  agent_ops_release_candidates: 'local-agent-ops/release-candidates.jsonl',
  agent_ops_release_candidate_approvals: 'local-agent-ops/release-candidate-approvals.jsonl',
  agent_ops_release_candidate_rollbacks: 'local-agent-ops/release-candidate-rollbacks.jsonl',
  agent_ops_release_performance_snapshots: 'local-agent-ops/release-performance-snapshots.jsonl',
};

function resolveArtifactPath(rootDir: string, artifactId: string, artifactPath: string): string {
  if (path.isAbsolute(artifactPath) || /^[a-zA-Z]:[\\/]/.test(artifactPath) || artifactPath.startsWith('\\\\')) {
    throw new Error(`Artifact destination for ${artifactId} must be a relative path`);
  }

  const root = path.resolve(rootDir);
  const candidate = path.resolve(root, artifactPath);
  if (candidate !== root && !candidate.startsWith(`${root}${path.sep}`)) {
    throw new Error(`Artifact destination for ${artifactId} must stay inside the support-engine directory`);
  }

  return candidate;
}

export function getArtifactPath(profile: CompanyProfile, artifactId: string): string {
  const configuredPath = profile.artifact_destinations?.find((destination) => destination.id === artifactId)?.path;
  const artifactPath = configuredPath || ARTIFACT_FALLBACKS[artifactId];

  if (!artifactPath) {
    throw new Error(`No artifact destination configured for ${artifactId}`);
  }

  return resolveArtifactPath(process.cwd(), artifactId, artifactPath);
}
