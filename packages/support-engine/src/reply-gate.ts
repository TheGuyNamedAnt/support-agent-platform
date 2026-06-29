import type {
  EvidenceSource,
  ReplyGate,
  ReplyGateNextAction,
  TriageReport,
} from './triage-types.js';

function sourceAudience(source: EvidenceSource): 'customer_safe' | 'internal_only' | 'engineering_only' {
  if (source.audience) return source.audience;
  if (source.type === 'code_reference') return 'engineering_only';
  if (source.type === 'human_note' || source.type === 'support_history') return 'internal_only';
  return 'customer_safe';
}

function sourcePolicy(report: TriageReport): ReplyGate['source_policy'] {
  const audiences = report.evidence_sources.map((source) => ({
    reference: source.reference,
    audience: sourceAudience(source),
  }));
  return {
    customer_safe_source_count: audiences.filter((source) => source.audience === 'customer_safe').length,
    internal_source_count: audiences.filter((source) => source.audience === 'internal_only').length,
    engineering_source_count: audiences.filter((source) => source.audience === 'engineering_only').length,
    unsafe_source_refs: audiences
      .filter((source) => source.audience !== 'customer_safe')
      .map((source) => source.reference)
      .filter(Boolean),
  };
}

function nextActionForDecision(decision: ReplyGate['decision'], report: TriageReport): ReplyGateNextAction {
  if (decision === 'auto_send_eligible') return 'send_customer_reply';
  if (decision === 'draft_for_human') return 'save_draft_for_human';
  if (decision === 'shadow_only') return report.resolution_status === 'waiting_customer'
    ? 'wait_for_customer'
    : 'save_draft_for_human';
  if (report.escalation_required || report.resolution_mode === 'needs_human' || report.resolution_mode === 'needs_investigation') {
    return 'escalate_to_human';
  }
  return 'do_not_reply';
}

function blockerReasons(report: TriageReport, sourcePolicyValue: ReplyGate['source_policy']): string[] {
  const blockers: string[] = [];
  if (report.escalation_required) blockers.push('Human escalation is required.');
  if (report.trust_or_safety_risk) blockers.push('Trust or safety risk is present.');
  if (report.privacy_or_data_risk) blockers.push('Privacy or data risk is present.');
  if (report.allowed_action_class === 'forbidden') blockers.push('The requested action class is forbidden.');
  if (!report.customer_response_draft.trim()) blockers.push('No customer response draft exists.');
  if (!report.customer_reply_allowed) blockers.push('The report does not allow a customer reply.');
  if (!report.deflection_eligible) blockers.push('The report is not eligible for AI deflection.');
  if (report.false_deflection_risk === 'high') blockers.push('False-deflection risk is high.');
  if (report.false_deflection_risk === 'medium') blockers.push('False-deflection risk needs confirmation or review.');
  if (report.resolution_confidence === 'low') blockers.push('Resolution confidence is low.');
  if (sourcePolicyValue.unsafe_source_refs.length > 0) {
    blockers.push('The answer used internal-only or engineering-only knowledge.');
  }
  if (report.resolution_mode === 'blocked') blockers.push('Resolution mode is blocked.');
  if (report.resolution_mode === 'needs_human') blockers.push('Resolution requires human support.');
  if (report.resolution_mode === 'needs_investigation') blockers.push('Resolution requires investigation.');
  return [...new Set(blockers)];
}

function decisionForReport(report: TriageReport, blockers: string[]): ReplyGate['decision'] {
  if (
    report.escalation_required ||
    report.allowed_action_class === 'forbidden' ||
    report.trust_or_safety_risk ||
    report.privacy_or_data_risk ||
    report.resolution_mode === 'blocked' ||
    report.resolution_mode === 'needs_human' ||
    report.resolution_mode === 'needs_investigation'
  ) {
    return 'blocked';
  }
  if (blockers.length === 0 && report.customer_safe_knowledge_only && report.false_deflection_risk === 'low') {
    return 'auto_send_eligible';
  }
  if (report.customer_response_draft.trim()) return 'draft_for_human';
  return 'shadow_only';
}

export function buildReplyGate(report: TriageReport): ReplyGate {
  const policy = sourcePolicy(report);
  const blockers = blockerReasons(report, policy);
  const decision = decisionForReport(report, blockers);
  const canSend = decision === 'auto_send_eligible';
  return {
    decision,
    can_send_to_customer: canSend,
    requires_human_approval: decision !== 'auto_send_eligible',
    allowed_next_action: nextActionForDecision(decision, report),
    reason: canSend
      ? 'The draft is customer-safe, evidence-backed, low-risk, and eligible for automatic customer reply.'
      : blockers[0] || 'The draft should remain under human or shadow review.',
    blockers,
    customer_confirmation_required: report.requires_customer_confirmation,
    customer_confirmation_question: report.customer_confirmation_question,
    success_criteria: report.resolution_success_criteria,
    source_policy: policy,
    handoff_summary: report.handoff_summary,
  };
}
