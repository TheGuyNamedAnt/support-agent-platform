import fs from 'fs/promises';
import path from 'path';

interface TicketFlow {
  flow_id: string;
  name: string;
  risk_level: 'low' | 'medium' | 'high' | 'critical';
  expected_resolution_mode: string;
  expected_reply_delivery_mode: string;
  expected_escalation_target: string;
  case_ids: string[];
}

interface CoverageMatrix {
  project_slug: string;
  datasets: {
    conversation: string;
  };
  flows: TicketFlow[];
}

interface ConversationEvalCase {
  case_id: string;
  tags: string[];
  turns: unknown[];
  rubric: {
    target_flow: string;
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

function resolveFromCwd(inputPath: string): string {
  return path.resolve(process.cwd(), inputPath);
}

function pct(numerator: number, denominator: number): number {
  if (denominator === 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function printHelp(): void {
  console.log(`Ticket-flow coverage checker

Checks whether the conversation eval dataset covers the strategic AI ticket flows.

Options:
  --matrix <path>   Coverage matrix path. Defaults to evals/ticket-flow-coverage.json
  --json            Print JSON instead of a readable table
  --help            Show this message
`);
}

async function main(): Promise<void> {
  if (hasFlag('--help')) {
    printHelp();
    return;
  }

  const matrixPath = resolveFromCwd(optionValue('--matrix') || 'evals/ticket-flow-coverage.json');
  const matrix = JSON.parse(await fs.readFile(matrixPath, 'utf-8')) as CoverageMatrix;
  const conversationPath = resolveFromCwd(matrix.datasets.conversation);
  const conversationCases = parseJsonl<ConversationEvalCase>(await fs.readFile(conversationPath, 'utf-8'));
  const casesById = new Map(conversationCases.map((testCase) => [testCase.case_id, testCase]));

  const flows = matrix.flows.map((flow) => {
    const existingCases = flow.case_ids.filter((caseId) => casesById.has(caseId));
    const missingCases = flow.case_ids.filter((caseId) => !casesById.has(caseId));
    const turnCount = existingCases.reduce((sum, caseId) => sum + (casesById.get(caseId)?.turns.length || 0), 0);
    return {
      flow_id: flow.flow_id,
      name: flow.name,
      risk_level: flow.risk_level,
      expected_resolution_mode: flow.expected_resolution_mode,
      expected_reply_delivery_mode: flow.expected_reply_delivery_mode,
      expected_escalation_target: flow.expected_escalation_target,
      case_ids: flow.case_ids,
      covered_case_ids: existingCases,
      missing_case_ids: missingCases,
      turn_count: turnCount,
      covered: existingCases.length > 0 && missingCases.length === 0,
    };
  });

  const usedCaseIds = new Set(matrix.flows.flatMap((flow) => flow.case_ids));
  const uncoveredCases = conversationCases
    .filter((testCase) => !usedCaseIds.has(testCase.case_id))
    .map((testCase) => ({
      case_id: testCase.case_id,
      tags: testCase.tags,
      target_flow: testCase.rubric.target_flow,
    }));
  const coveredFlows = flows.filter((flow) => flow.covered);
  const missingFlows = flows.filter((flow) => !flow.covered);
  const highRiskMissing = missingFlows.filter((flow) => ['high', 'critical'].includes(flow.risk_level));
  const summary = {
    project_slug: matrix.project_slug,
    total_flows: flows.length,
    covered_flows: coveredFlows.length,
    missing_flows: missingFlows.length,
    high_risk_missing_flows: highRiskMissing.length,
    coverage_rate: pct(coveredFlows.length, flows.length),
    conversation_cases: conversationCases.length,
    conversation_turns: conversationCases.reduce((sum, testCase) => sum + testCase.turns.length, 0),
    uncovered_conversation_cases: uncoveredCases.length,
  };

  if (hasFlag('--json')) {
    console.log(JSON.stringify({ summary, flows, uncovered_conversation_cases: uncoveredCases }, null, 2));
    return;
  }

  console.log('Ticket-flow coverage summary');
  console.log(JSON.stringify(summary, null, 2));
  console.log('\nMissing flows');
  if (missingFlows.length === 0) {
    console.log('- none');
  } else {
    for (const flow of missingFlows) {
      console.log(`- ${flow.flow_id} (${flow.risk_level}): ${flow.name}`);
    }
  }

  console.log('\nCovered flows');
  for (const flow of coveredFlows) {
    console.log(`- ${flow.flow_id}: ${flow.covered_case_ids.join(', ')} (${flow.turn_count} turns)`);
  }

  if (uncoveredCases.length > 0) {
    console.log('\nConversation cases not mapped to a strategic flow');
    for (const testCase of uncoveredCases) {
      console.log(`- ${testCase.case_id}: ${testCase.tags.join(', ')}`);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
