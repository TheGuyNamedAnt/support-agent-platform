import assert from 'assert/strict';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';

import {
  runSupportRagExport,
  type RagCoreModule,
} from './rag-support-export.js';
import { EMPTY_TRIAGE_REPORT, type TriageReport } from './triage-types.js';

async function main(): Promise<void> {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'example-mobile-rag-export-test-'));
  await writeProfile(tempRoot);
  const reportPath = await writeArtifacts(tempRoot);

  let capturedInput: unknown;
  const fakeCore: RagCoreModule = {
    exportAdminSupportTicketEvents(input) {
      capturedInput = input;
      return {
        schemaVersion: 1,
        exportId: 'test-export',
        generatedAt: input.generatedAt ?? '2026-06-24T00:00:00.000Z',
        events: [{
          event_id: 'safe-event',
          source_system: 'admin_support',
          summary: 'Safe support event',
        }],
        ledger: { status: 'ready' },
        metrics: {
          eventCount: 1,
          processableEventCount: 1,
          duplicateEventCount: 0,
          conflictEventCount: 0,
          proposedKnowledgeActionCount: 1,
        },
        evidenceBoundary: ['Safe operational facts only.'],
      };
    },
  };

  const result = await runSupportRagExport({
    supportRoot: tempRoot,
    profilePath: path.join('profiles', 'example-mobile.profile.json'),
    generatedAt: '2026-06-24T00:00:00.000Z',
    eventsPath: path.join(tempRoot, 'out', 'events.jsonl'),
    decisionsPath: path.join(tempRoot, 'out', 'decisions.jsonl'),
    reportDir: path.join(tempRoot, 'out', 'report'),
    ragCore: fakeCore,
  });

  assert.equal(result.loaded.triageReports, 1);
  assert.equal(result.loaded.ticketRecords, 1);
  assert.equal(result.loaded.humanReviews, 1);
  assert.equal(result.loaded.routeCorrections, 1);
  assert.equal(result.loaded.replyApprovals, 1);
  assert.equal(result.loaded.replyDeliveryPreviews, 1);
  assert.equal(result.loaded.investigations, 1);
  assert.equal(result.loaded.engineeringAutoRuns, 1);

  const captured = JSON.stringify(capturedInput);
  assert(captured.includes('"knownIssueRelated":true'), 'known issue signal should be exported');
  assert(captured.includes('"duplicatePossible":true'), 'duplicate signal should be exported');
  assert(captured.includes('"defaultNamespaceId":"example-mobile-support"'), 'namespace should be exported');
  assert(captured.includes('"namespaceId":"example-mobile-support"'), 'trace refs should carry namespace');
  assert(captured.includes('"sourceReportFile":"local-triage-reports/report.json"'), 'absolute report paths should be made relative');
  assert(!captured.includes('RAW_CUSTOMER_SECRET'), 'raw customer text must not cross into RAG export input');
  assert(!captured.includes('DRAFT_WITH_SECRET'), 'reply drafts must not cross into RAG export input');
  assert(!captured.includes(reportPath), 'absolute source artifact paths must not cross into RAG export input');

  const eventsBody = await fs.readFile(result.eventsPath, 'utf-8');
  assert(eventsBody.includes('Safe support event'));
  const decisionsBody = await fs.readFile(result.decisionsPath, 'utf-8');
  assert.equal(decisionsBody, '');

  console.log('rag support export tests passed');
}

async function writeProfile(root: string): Promise<void> {
  const source = path.resolve(process.cwd(), 'profiles', 'example-mobile.profile.json');
  const target = path.join(root, 'profiles', 'example-mobile.profile.json');
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.copyFile(source, target);
}

async function writeArtifacts(root: string): Promise<string> {
  const reportPath = path.join(root, 'local-triage-reports', 'report.json');
  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  const report = buildReport();
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');

  await writeJsonl(path.join(root, 'local-review-overrides', 'triage-reviews.jsonl'), [{
    review_id: 'review-1',
    reviewed_at: '2026-06-24T00:03:00.000Z',
    run_id: report.run_id,
    trace_id: report.trace_id,
    human_review_status: 'corrected',
    corrected_issue_type: 'bug',
    corrected_severity: 'high',
    corrected_affected_area: 'blocking',
    marked_for_investigation: true,
    notes: 'Reviewed without raw customer text.',
  }]);

  await writeJsonl(path.join(root, 'local-route-corrections', 'triage-route-corrections.jsonl'), [{
    event_id: 'route-1',
    created_at: '2026-06-24T00:04:00.000Z',
    run_id: report.run_id,
    trace_id: report.trace_id,
    actor: 'operator',
    reason: 'Route corrected.',
    idempotency_key: 'route-key-1',
    source_report_file: reportPath,
    previous_route: report.support_route,
    next_route: report.support_route,
    previous_allowed_action_class: 'read_only',
    next_allowed_action_class: 'support_artifact_write',
    previous_suggested_internal_priority: 'p2',
    next_suggested_internal_priority: 'p1',
  }]);

  await writeJsonl(path.join(root, 'local-reply-approvals', 'reply-approvals.jsonl'), [{
    approval_id: 'approval-1',
    created_at: '2026-06-24T00:05:00.000Z',
    run_id: report.run_id,
    trace_id: report.trace_id,
    approver: 'operator',
    decision: 'needs_revision',
    allowed_delivery_mode: 'draft_for_human',
    final_send_allowed: false,
    gate_decision: 'draft_for_human',
    draft: 'DRAFT_WITH_SECRET',
    blockers: ['Needs human review.'],
  }]);

  await writeJsonl(path.join(root, 'local-reply-delivery-previews', 'reply-delivery-previews.jsonl'), [{
    delivery_preview_id: 'preview-1',
    approval_id: 'approval-1',
    created_at: '2026-06-24T00:06:00.000Z',
    run_id: report.run_id,
    trace_id: report.trace_id,
    actor: 'support-agent',
    reason: 'Preview only.',
    status: 'send_disabled_pending_integration',
    send_enabled: false,
    send_disabled_reason: 'Integration disabled.',
    draft: 'DRAFT_WITH_SECRET',
  }]);

  await writeJson(path.join(root, 'local-investigation-queue', 'investigation.json'), {
    investigation_id: 'investigation-1',
    created_at: '2026-06-24T00:07:00.000Z',
    run_id: report.run_id,
    trace_id: report.trace_id,
    status: 'duplicate_known_issue',
    source_report_file: reportPath,
    report: {
      suggested_next_action: 'Investigate without exposing RAW_CUSTOMER_SECRET.',
    },
  });

  await writeJson(path.join(root, 'local-engineering-auto-runs', 'auto.json'), {
    auto_run_id: 'auto-1',
    created_at: '2026-06-24T00:08:00.000Z',
    actor: 'support-agent-auto',
    reason: 'Automatic status update.',
    run_id: report.run_id,
    trace_id: report.trace_id,
    status: 'patch_ready_for_review',
    outcome_summary: 'Patch ready for review.',
    tool_actions_requested: true,
    tool_actions_performed: true,
    final_review_required: true,
    source_report_file: reportPath,
  });

  return reportPath;
}

function buildReport(): TriageReport {
  return {
    ...EMPTY_TRIAGE_REPORT,
    run_id: 'run-1',
    trace_id: 'trace-1',
    prompt_version: 'test-prompt',
    model: 'test-model',
    input_source: 'support_chat',
    title: 'Blocking failure linked to known issue',
    issue_type: 'bug',
    affected_area: 'blocking',
    severity: 'high',
    status: 'duplicate_possible',
    escalation_required: true,
    escalation_target: 'engineering',
    suggested_internal_priority: 'p1',
    allowed_action_class: 'read_only',
    customer_summary: 'Safe summary only.',
    technical_summary: 'Safe technical summary only.',
    replay_input: {
      complaint: 'RAW_CUSTOMER_SECRET',
      diagnostic_report: 'RAW_CUSTOMER_SECRET',
      conversation_history: 'RAW_CUSTOMER_SECRET',
    },
    evidence_sources: [{
      type: 'known_bug',
      reference: 'knowledge/example-mobile/known-bugs/active-known-bugs.md',
      summary: 'Known issue reference.',
      audience: 'customer_safe',
    }],
    support_route: {
      config_version: 'example-mobile-support-config-v1',
      matched_rule_id: 'engineering_escalation_to_investigation',
      matched_rule_description: 'Engineering route.',
      queue: {
        id: 'engineering_investigation',
        name: 'Engineering Investigation',
        description: 'Engineering queue.',
        department_id: 'product_engineering',
        default_priority: 'p1',
        default_sla_policy_id: 'same_day_human_review',
      },
      department: {
        id: 'product_engineering',
        name: 'Product Engineering',
        description: 'Product engineering.',
        escalation_target: 'engineering',
      },
      sla_policy: {
        id: 'same_day_human_review',
        name: 'Same Day Human Review',
        description: 'Same day review.',
        first_response_minutes: 60,
        human_review_minutes: 240,
        escalation_after_minutes: 480,
      },
      route_to: {
        queue_id: 'engineering_investigation',
        department_id: 'product_engineering',
        escalation_target: 'engineering',
        priority: 'p1',
        sla_policy_id: 'same_day_human_review',
        allowed_action_class: 'support_artifact_write',
      },
      fallback_used: false,
    },
  };
}

async function writeJson(filePath: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf-8');
}

async function writeJsonl(filePath: string, values: readonly unknown[]): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${values.map((value) => JSON.stringify(value)).join('\n')}\n`, 'utf-8');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
