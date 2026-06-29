import type {
  ProjectProfile,
  SupportRouteResolution,
  TriageInput,
  TriageReport,
} from './triage-types.js';

type RoutingInput = Pick<TriageReport,
  | 'issue_type'
  | 'affected_area'
  | 'severity'
  | 'escalation_required'
  | 'escalation_target'
  | 'trust_or_safety_risk'
  | 'privacy_or_data_risk'
> & {
  platform?: string;
  customer_segment?: string;
  text?: string;
};

function valueMatches(expected: unknown, actual: unknown): boolean {
  if (expected === undefined) return true;
  if (Array.isArray(expected)) return expected.map(String).includes(String(actual));
  return String(expected) === String(actual);
}

function textPatternsMatch(patterns: unknown, text: string | undefined): boolean {
  if (!Array.isArray(patterns) || patterns.length === 0) return true;
  const haystack = text || '';
  return patterns.some((pattern) => {
    if (typeof pattern !== 'string') return false;
    try {
      return new RegExp(pattern, 'i').test(haystack);
    } catch {
      return false;
    }
  });
}

function routingRuleMatches(
  rule: NonNullable<ProjectProfile['support_structure']>['routing_rules'][number],
  input: RoutingInput
): boolean {
  const match = rule.match || {};
  if (!valueMatches(match.issue_type, input.issue_type)) return false;
  if (!valueMatches(match.affected_area, input.affected_area)) return false;
  if (!valueMatches(match.severity, input.severity)) return false;
  if (!valueMatches(match.escalation_required, input.escalation_required)) return false;
  if (!valueMatches(match.escalation_target, input.escalation_target)) return false;
  if (!valueMatches(match.platform, input.platform)) return false;
  if (!valueMatches(match.customer_segment, input.customer_segment)) return false;
  if (!valueMatches(match.trust_or_safety_risk, input.trust_or_safety_risk)) return false;
  if (!valueMatches(match.privacy_or_data_risk, input.privacy_or_data_risk)) return false;
  if (!textPatternsMatch(match.any_text_patterns, input.text)) return false;
  return true;
}

function fallbackRoutingRule(
  structure: NonNullable<ProjectProfile['support_structure']>
): NonNullable<ProjectProfile['support_structure']>['routing_rules'][number] {
  const queue =
    structure.queues.find((candidate) => candidate.id === 'standard_triage') ||
    structure.queues[0];
  const department =
    structure.departments.find((candidate) => candidate.id === queue?.department_id) ||
    structure.departments[0];
  const slaPolicy =
    structure.sla_policies.find((candidate) => candidate.id === queue?.default_sla_policy_id) ||
    structure.sla_policies[0];

  if (!queue || !department || !slaPolicy) {
    throw new Error('support_structure must define at least one queue, department, and SLA policy');
  }

  return {
    id: 'fallback_standard_triage',
    description: 'Fallback route used when no configured routing rule matched.',
    match: {},
    route_to: {
      queue_id: queue.id,
      department_id: department.id,
      escalation_target: department.escalation_target,
      priority: queue.default_priority,
      sla_policy_id: slaPolicy.id,
      allowed_action_class: 'read_only',
    },
  };
}

function buildResolution(
  profile: ProjectProfile,
  rule: NonNullable<ProjectProfile['support_structure']>['routing_rules'][number],
  fallbackUsed: boolean
): SupportRouteResolution {
  const structure = profile.support_structure;
  if (!structure) throw new Error('Active company profile does not define support_structure');

  const queue = structure.queues.find((candidate) => candidate.id === rule.route_to.queue_id);
  const department = structure.departments.find((candidate) => candidate.id === rule.route_to.department_id);
  const slaPolicy = structure.sla_policies.find((candidate) => candidate.id === rule.route_to.sla_policy_id);

  if (!queue || !department || !slaPolicy) {
    throw new Error(`Route ${rule.id} references an incomplete queue, department, or SLA policy`);
  }

  return {
    config_version: profile.config_lifecycle?.active_version || profile.schema_version,
    matched_rule_id: rule.id,
    matched_rule_description: rule.description,
    queue,
    department,
    sla_policy: slaPolicy,
    route_to: rule.route_to,
    fallback_used: fallbackUsed,
  };
}

export function resolveSupportRouteForReport(
  report: TriageReport,
  input: TriageInput,
  profile: ProjectProfile
): SupportRouteResolution | null {
  const structure = profile.support_structure;
  if (!structure) return null;

  const routingInput: RoutingInput = {
    issue_type: report.issue_type,
    affected_area: report.affected_area,
    severity: report.severity,
    escalation_required: report.escalation_required,
    escalation_target: report.escalation_target,
    platform: report.user_environment.platform,
    trust_or_safety_risk: report.trust_or_safety_risk,
    privacy_or_data_risk: report.privacy_or_data_risk,
    text: [
      input.complaint,
      input.diagnosticReport || '',
      input.conversationHistory || '',
      report.customer_summary,
      report.technical_summary,
    ].join('\n'),
  };

  const matchedRule = structure.routing_rules.find((rule) => routingRuleMatches(rule, routingInput));
  if (matchedRule) return buildResolution(profile, matchedRule, false);
  return buildResolution(profile, fallbackRoutingRule(structure), true);
}
