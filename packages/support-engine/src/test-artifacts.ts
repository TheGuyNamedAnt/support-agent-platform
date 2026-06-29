import assert from 'node:assert/strict';
import path from 'node:path';
import { getArtifactPath } from './artifacts.js';
import { validateCompanyProfile } from './profile.js';
import type { CompanyProfile } from './triage-types.js';

const baseProfile = {
  artifact_destinations: [
    {
      id: 'triage_reports',
      type: 'local_directory',
      path: 'local-triage-reports',
      description: 'Local triage reports',
    },
  ],
} as CompanyProfile;

function run(): void {
  const safePath = getArtifactPath(baseProfile, 'triage_reports');
  assert.equal(safePath, path.resolve(process.cwd(), 'local-triage-reports'));

  assert.throws(
    () => getArtifactPath({
      ...baseProfile,
      artifact_destinations: [{
        id: 'triage_reports',
        type: 'local_directory',
        path: '../outside',
        description: 'Escaped reports',
      }],
    } as CompanyProfile, 'triage_reports'),
    /must stay inside/
  );

  assert.throws(
    () => getArtifactPath({
      ...baseProfile,
      artifact_destinations: [{
        id: 'triage_reports',
        type: 'local_directory',
        path: '/tmp/outside',
        description: 'Absolute reports',
      }],
    } as CompanyProfile, 'triage_reports'),
    /must be a relative path/
  );

  const validation = validateCompanyProfile({
    schema_version: '1',
    profile_kind: 'company_support_agent',
    company: { name: 'Test', slug: 'test', description: 'Test company' },
    products: [{ name: 'App', slug: 'app', description: 'Test app', platforms: ['web'] }],
    project: { name: 'Test', slug: 'test', description: 'Test project' },
    issue_types: ['bug'],
    affected_areas: ['unknown'],
    human_review_destinations: ['support'],
    support_channels: [{ id: 'support', type: 'email', description: 'Support' }],
    artifact_destinations: [{
      id: 'triage_reports',
      type: 'local_directory',
      path: '../outside',
      description: 'Escaped reports',
    }],
    observability_policy: {
      required_fields: ['run_id'],
      retention: 'local',
      pii_handling: 'redact',
    },
    safety_policy: {
      permission_classes: ['read_only'],
      forbidden_without_human_approval: ['refunds'],
      customer_response_forbidden_claims: ['promise fix'],
    },
    compliance_policy: {
      privacy_review_required_for: ['privacy'],
      data_retention: 'local',
      audit_log_required: true,
    },
    customer_tone: {
      style: 'concise',
      must_do: ['be clear'],
      must_not_do: ['promise fixes'],
    },
  });
  assert.ok(validation.errors.some((error) => error.includes('must not contain parent-directory segments')));

  console.log('artifact path tests passed');
}

run();
