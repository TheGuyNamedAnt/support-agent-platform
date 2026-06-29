import fs from 'fs/promises';
import path from 'path';

import { assessEngineeringReadiness, type EngineeringRecommendedAction, type EngineeringStatus } from './engineering-readiness.js';
import { EMPTY_TRIAGE_REPORT, type Confidence, type Severity, type TriageReport } from './triage-types.js';

interface EngineeringEvalCase {
  case_id: string;
  dataset_version: string;
  tags: string[];
  report: {
    title: string;
    issue_type: string;
    affected_area: string;
    severity: Severity;
    confidence: Confidence;
    platform: TriageReport['user_environment']['platform'];
    app_version: string;
    device: string;
    os_version: string;
    expected_behavior: string;
    actual_behavior: string;
    steps_to_reproduce: string[];
    missing_information: string[];
  };
  flags?: {
    privacy_or_data_risk?: boolean;
    trust_or_safety_risk?: boolean;
  };
  expected: {
    engineering_status: EngineeringStatus;
    recommended_action: EngineeringRecommendedAction;
    pr_candidate: boolean;
    reproduction_quality: Confidence;
  };
}

function optionValue(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

function hasFlag(name: string): boolean {
  return process.argv.includes(name);
}

function parseJsonl<T>(raw: string): T[] {
  return raw.trim().split(/\n+/).filter(Boolean).map((line) => JSON.parse(line) as T);
}

function reportFromCase(testCase: EngineeringEvalCase): TriageReport {
  return {
    ...EMPTY_TRIAGE_REPORT,
    run_id: testCase.case_id,
    trace_id: `${testCase.case_id}-trace`,
    title: testCase.report.title,
    issue_type: testCase.report.issue_type,
    affected_area: testCase.report.affected_area,
    severity: testCase.report.severity,
    confidence: testCase.report.confidence,
    expected_behavior: testCase.report.expected_behavior,
    actual_behavior: testCase.report.actual_behavior,
    steps_to_reproduce: testCase.report.steps_to_reproduce,
    missing_information: testCase.report.missing_information,
    privacy_or_data_risk: testCase.flags?.privacy_or_data_risk || false,
    trust_or_safety_risk: testCase.flags?.trust_or_safety_risk || false,
    user_environment: {
      platform: testCase.report.platform,
      app_version: testCase.report.app_version,
      device: testCase.report.device,
      os_version: testCase.report.os_version,
      timezone: '',
    },
    replay_input: {
      complaint: testCase.report.title,
      diagnostic_report: `Platform: ${testCase.report.platform}. App Version: ${testCase.report.app_version}.`,
      conversation_history: '',
    },
  };
}

function printHelp(): void {
  console.log(`Engineering readiness eval runner

Options:
  --dataset <path>   Defaults to evals/example-mobile-engineering-readiness-v1.jsonl
  --case <case_id>   Run one eval case
  --help             Show this message
`);
}

function pct(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

async function main(): Promise<void> {
  if (hasFlag('--help')) {
    printHelp();
    return;
  }

  const datasetPath = path.resolve(process.cwd(), optionValue('--dataset') || 'evals/example-mobile-engineering-readiness-v1.jsonl');
  const caseId = optionValue('--case');
  const allCases = parseJsonl<EngineeringEvalCase>(await fs.readFile(datasetPath, 'utf-8'));
  const cases = caseId ? allCases.filter((testCase) => testCase.case_id === caseId) : allCases;
  if (caseId && cases.length === 0) throw new Error(`No engineering eval case matched --case ${caseId}`);

  const results = [];
  for (const testCase of cases) {
    const actual = await assessEngineeringReadiness(reportFromCase(testCase));
    const checks = {
      engineering_status: actual.engineering_status === testCase.expected.engineering_status,
      recommended_action: actual.recommended_action === testCase.expected.recommended_action,
      pr_candidate: actual.pr_candidate === testCase.expected.pr_candidate,
      reproduction_quality: actual.reproduction_quality === testCase.expected.reproduction_quality,
    };
    results.push({
      case_id: testCase.case_id,
      tags: testCase.tags,
      expected: testCase.expected,
      actual: {
        engineering_status: actual.engineering_status,
        recommended_action: actual.recommended_action,
        pr_candidate: actual.pr_candidate,
        reproduction_quality: actual.reproduction_quality,
        branch_name: actual.branch_name,
      },
      passed: Object.values(checks).every(Boolean),
      checks,
    });
  }

  const summary = {
    total_cases: results.length,
    pass_rate: pct(results.filter((result) => result.passed).length, results.length),
    status_accuracy: pct(results.filter((result) => result.checks.engineering_status).length, results.length),
    action_accuracy: pct(results.filter((result) => result.checks.recommended_action).length, results.length),
    pr_candidate_accuracy: pct(results.filter((result) => result.checks.pr_candidate).length, results.length),
    reproduction_quality_accuracy: pct(results.filter((result) => result.checks.reproduction_quality).length, results.length),
  };

  console.log(JSON.stringify({ summary, results }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
