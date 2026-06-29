import 'dotenv/config';
import fs from 'fs/promises';
import path from 'path';
import { defaultProfilePath, loadCompanyProfile } from './profile.js';

async function validateProfile(profilePath: string): Promise<Record<string, unknown>> {
  const profile = await loadCompanyProfile(profilePath);
  const productList = profile.products?.map((product) => product.slug).join(', ') || profile.project.slug;

  return {
    ok: true,
    profile_path: profilePath,
    schema_version: profile.schema_version,
    profile_kind: profile.profile_kind,
    company: profile.company?.slug || profile.project.slug,
    products: productList,
    issue_types: profile.issue_types.length,
    affected_areas: profile.affected_areas.length,
    escalation_rules: profile.escalation_rules.length,
    policy_rules: profile.policy_rules?.length || 0,
    retrieval_sources: profile.retrieval_sources.length,
    departments: profile.support_structure?.departments.length || 0,
    queues: profile.support_structure?.queues.length || 0,
    sla_policies: profile.support_structure?.sla_policies.length || 0,
    routing_rules: profile.support_structure?.routing_rules.length || 0,
    config_version: profile.config_lifecycle?.active_version,
    artifact_destinations: profile.artifact_destinations?.length || 0,
  };
}

async function profilePathsFromDir(): Promise<string[]> {
  const profilesDir = path.resolve(process.cwd(), 'profiles');
  const names = await fs.readdir(profilesDir);
  return names
    .filter((name) => name.endsWith('.profile.json'))
    .sort()
    .map((name) => path.join(profilesDir, name));
}

async function main(): Promise<void> {
  const profilePaths = process.argv.includes('--all')
    ? await profilePathsFromDir()
    : [path.resolve(process.cwd(), process.argv[2] || process.env.TRIAGE_PROFILE_PATH || defaultProfilePath())];

  const results = await Promise.all(profilePaths.map((profilePath) => validateProfile(profilePath)));
  process.stdout.write(`${JSON.stringify(process.argv.includes('--all') ? { ok: true, profiles: results } : results[0], null, 2)}\n`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
