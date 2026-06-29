import fs from 'fs/promises';
import path from 'path';
import type { CompanyProfile, InternalPriority, ProjectProfile, Severity } from './triage-types.js';

const PROFILE_PATH = path.resolve(process.cwd(), 'profiles', 'example-mobile.profile.json');

const SEVERITIES: Severity[] = ['low', 'medium', 'high', 'critical'];
const PRIORITIES: InternalPriority[] = ['p3', 'p2', 'p1', 'p0'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string') ? value : [];
}

function requireString(errors: string[], value: unknown, pathName: string): void {
  if (typeof value !== 'string' || !value.trim()) errors.push(`${pathName} must be a non-empty string`);
}

function requireStringArray(errors: string[], value: unknown, pathName: string): string[] {
  const array = stringArray(value);
  if (array.length === 0) errors.push(`${pathName} must be a non-empty string array`);
  if (new Set(array).size !== array.length) errors.push(`${pathName} must not contain duplicates`);
  return array;
}

function requirePositiveNumber(errors: string[], value: unknown, pathName: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    errors.push(`${pathName} must be a positive number`);
  }
}

function validateRegexArray(errors: string[], value: unknown, pathName: string): void {
  const patterns = requireStringArray(errors, value, pathName);
  patterns.forEach((pattern, index) => {
    try {
      new RegExp(pattern, 'i');
    } catch {
      errors.push(`${pathName}[${index}] must be a valid regex`);
    }
  });
}

function validateLocalRelativePath(errors: string[], value: unknown, pathName: string): void {
  if (value === undefined) return;
  if (typeof value !== 'string' || !value.trim()) {
    errors.push(`${pathName} must be a non-empty string when provided`);
    return;
  }
  if (path.isAbsolute(value) || /^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('\\\\')) {
    errors.push(`${pathName} must be a relative path`);
    return;
  }
  if (value.split(/[\\/]+/).includes('..')) {
    errors.push(`${pathName} must not contain parent-directory segments`);
  }
}

function optionalStringArray(errors: string[], value: unknown, pathName: string): string[] {
  return value === undefined ? [] : requireStringArray(errors, value, pathName);
}

function validateKnownValues(errors: string[], values: string[], allowed: Set<string>, pathName: string): void {
  values.forEach((value) => {
    if (!allowed.has(value)) errors.push(`${pathName} contains unknown value ${value}`);
  });
}

function hasRouteInputSignal(input: Record<string, unknown>): boolean {
  return Boolean(
    input.issue_type ||
    input.affected_area ||
    input.severity ||
    input.escalation_target ||
    input.platform ||
    input.customer_segment ||
    input.text ||
    typeof input.escalation_required === 'boolean' ||
    typeof input.trust_or_safety_risk === 'boolean' ||
    typeof input.privacy_or_data_risk === 'boolean'
  );
}

export function validateCompanyProfile(value: unknown): { profile?: CompanyProfile; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(value)) return { errors: ['profile must be an object'] };

  requireString(errors, value.schema_version, 'schema_version');
  if (value.profile_kind !== 'company_support_agent') errors.push('profile_kind must be company_support_agent');

  const company = isRecord(value.company) ? value.company : {};
  requireString(errors, company.name, 'company.name');
  requireString(errors, company.slug, 'company.slug');
  requireString(errors, company.description, 'company.description');

  const products = Array.isArray(value.products) ? value.products : [];
  if (products.length === 0) errors.push('products must define at least one product');
  products.forEach((product, index) => {
    const record = isRecord(product) ? product : {};
    requireString(errors, record.name, `products[${index}].name`);
    requireString(errors, record.slug, `products[${index}].slug`);
    requireString(errors, record.description, `products[${index}].description`);
    requireStringArray(errors, record.platforms, `products[${index}].platforms`);
  });

  const project = isRecord(value.project) ? value.project : {};
  requireString(errors, project.name, 'project.name');
  requireString(errors, project.slug, 'project.slug');
  requireString(errors, project.description, 'project.description');

  const issueTypes = requireStringArray(errors, value.issue_types, 'issue_types');
  const affectedAreas = requireStringArray(errors, value.affected_areas, 'affected_areas');
  if (!issueTypes.includes('unknown')) errors.push('issue_types must include unknown');
  if (!affectedAreas.includes('unknown')) errors.push('affected_areas must include unknown');

  const severityPolicy = isRecord(value.severity_policy) ? value.severity_policy : {};
  const levels = requireStringArray(errors, severityPolicy.levels, 'severity_policy.levels');
  for (const severity of SEVERITIES) {
    if (!levels.includes(severity)) errors.push(`severity_policy.levels must include ${severity}`);
  }
  const severityRules = Array.isArray(severityPolicy.rules) ? severityPolicy.rules : [];
  if (severityRules.length === 0) errors.push('severity_policy.rules must define at least one rule');
  severityRules.forEach((rule, index) => {
    const record = isRecord(rule) ? rule : {};
    if (!SEVERITIES.includes(record.severity as Severity)) errors.push(`severity_policy.rules[${index}].severity is invalid`);
    requireString(errors, record.description, `severity_policy.rules[${index}].description`);
  });

  const escalationRules = Array.isArray(value.escalation_rules) ? value.escalation_rules : [];
  if (escalationRules.length === 0) errors.push('escalation_rules must define at least one rule');
  escalationRules.forEach((rule, index) => {
    const record = isRecord(rule) ? rule : {};
    requireString(errors, record.id, `escalation_rules[${index}].id`);
    requireString(errors, record.description, `escalation_rules[${index}].description`);
    requireString(errors, record.target, `escalation_rules[${index}].target`);
    if (!PRIORITIES.includes(record.priority as InternalPriority)) errors.push(`escalation_rules[${index}].priority is invalid`);
  });

  requireStringArray(errors, value.safe_actions, 'safe_actions');
  requireStringArray(errors, value.forbidden_actions, 'forbidden_actions');
  requireStringArray(errors, value.diagnostic_fields, 'diagnostic_fields');
  const humanReviewDestinations = requireStringArray(errors, value.human_review_destinations, 'human_review_destinations');
  const humanReviewDestinationSet = new Set(humanReviewDestinations);
  const permissionClasses = stringArray(isRecord(value.safety_policy) ? value.safety_policy.permission_classes : []);

  const policyRules = Array.isArray(value.policy_rules) ? value.policy_rules : [];
  policyRules.forEach((rule, index) => {
    const record = isRecord(rule) ? rule : {};
    const match = isRecord(record.match) ? record.match : {};
    const set = isRecord(record.set) ? record.set : {};
    requireString(errors, record.id, `policy_rules[${index}].id`);
    requireString(errors, record.description, `policy_rules[${index}].description`);
    if (!isRecord(record.match)) errors.push(`policy_rules[${index}].match must be an object`);
    if (!isRecord(record.set)) errors.push(`policy_rules[${index}].set must be an object`);
    if (match.any_text_patterns !== undefined) requireStringArray(errors, match.any_text_patterns, `policy_rules[${index}].match.any_text_patterns`);
    if (match.all_text_patterns !== undefined) requireStringArray(errors, match.all_text_patterns, `policy_rules[${index}].match.all_text_patterns`);
    if (set.issue_type !== undefined && !issueTypes.includes(String(set.issue_type))) errors.push(`policy_rules[${index}].set.issue_type must be in issue_types`);
    if (set.affected_area !== undefined && !affectedAreas.includes(String(set.affected_area))) errors.push(`policy_rules[${index}].set.affected_area must be in affected_areas`);
    if (set.severity !== undefined && !SEVERITIES.includes(set.severity as Severity)) errors.push(`policy_rules[${index}].set.severity is invalid`);
    if (set.suggested_internal_priority !== undefined && !PRIORITIES.includes(set.suggested_internal_priority as InternalPriority)) {
      errors.push(`policy_rules[${index}].set.suggested_internal_priority is invalid`);
    }
    if (set.escalation_target !== undefined && !humanReviewDestinationSet.has(String(set.escalation_target))) {
      errors.push(`policy_rules[${index}].set.escalation_target must be in human_review_destinations`);
    }
  });

  const retrievalSources = Array.isArray(value.retrieval_sources) ? value.retrieval_sources : [];
  if (retrievalSources.length === 0) errors.push('retrieval_sources must define at least one source');
  retrievalSources.forEach((source, index) => {
    const record = isRecord(source) ? source : {};
    requireString(errors, record.id, `retrieval_sources[${index}].id`);
    requireString(errors, record.type, `retrieval_sources[${index}].type`);
    requireString(errors, record.description, `retrieval_sources[${index}].description`);
    requireString(errors, record.freshness_policy, `retrieval_sources[${index}].freshness_policy`);
    if (record.audience !== undefined && !['customer_safe', 'internal_only', 'engineering_only'].includes(String(record.audience))) {
      errors.push(`retrieval_sources[${index}].audience is invalid`);
    }
  });
  const retrievalSourceIds = new Set(retrievalSources
    .map((source) => isRecord(source) && typeof source.id === 'string' ? source.id : '')
    .filter(Boolean));

  if (value.retrieval_planning !== undefined) {
    const planning = isRecord(value.retrieval_planning) ? value.retrieval_planning : {};
    if (!isRecord(value.retrieval_planning)) errors.push('retrieval_planning must be an object');

    const platformPatterns = Array.isArray(planning.platform_patterns) ? planning.platform_patterns : [];
    platformPatterns.forEach((rule, index) => {
      const record = isRecord(rule) ? rule : {};
      requireString(errors, record.platform, `retrieval_planning.platform_patterns[${index}].platform`);
      const patterns = requireStringArray(errors, record.patterns, `retrieval_planning.platform_patterns[${index}].patterns`);
      patterns.forEach((pattern, patternIndex) => {
        try {
          new RegExp(pattern, 'i');
        } catch {
          errors.push(`retrieval_planning.platform_patterns[${index}].patterns[${patternIndex}] must be a valid regex`);
        }
      });
    });

    const areaPatterns = Array.isArray(planning.area_patterns) ? planning.area_patterns : [];
    areaPatterns.forEach((rule, index) => {
      const record = isRecord(rule) ? rule : {};
      if (!affectedAreas.includes(String(record.affected_area))) {
        errors.push(`retrieval_planning.area_patterns[${index}].affected_area must be in affected_areas`);
      }
      requireStringArray(errors, record.query_terms, `retrieval_planning.area_patterns[${index}].query_terms`);
      const patterns = requireStringArray(errors, record.patterns, `retrieval_planning.area_patterns[${index}].patterns`);
      patterns.forEach((pattern, patternIndex) => {
        try {
          new RegExp(pattern, 'i');
        } catch {
          errors.push(`retrieval_planning.area_patterns[${index}].patterns[${patternIndex}] must be a valid regex`);
        }
      });
      if (record.include_internal !== undefined && typeof record.include_internal !== 'boolean') {
        errors.push(`retrieval_planning.area_patterns[${index}].include_internal must be boolean`);
      }
    });

    if (planning.high_risk_patterns !== undefined) {
      const patterns = requireStringArray(errors, planning.high_risk_patterns, 'retrieval_planning.high_risk_patterns');
      patterns.forEach((pattern, index) => {
        try {
          new RegExp(pattern, 'i');
        } catch {
          errors.push(`retrieval_planning.high_risk_patterns[${index}] must be a valid regex`);
        }
      });
    }

    for (const key of ['default_source_ids', 'internal_source_ids', 'engineering_source_ids']) {
      const sourceIds = planning[key];
      if (sourceIds === undefined) continue;
      const ids = requireStringArray(errors, sourceIds, `retrieval_planning.${key}`);
      ids.forEach((sourceId) => {
        if (!retrievalSourceIds.has(sourceId)) errors.push(`retrieval_planning.${key} contains unknown retrieval source ${sourceId}`);
      });
    }
  }

  if (value.knowledge_manifest_path !== undefined) {
    requireString(errors, value.knowledge_manifest_path, 'knowledge_manifest_path');
    if (typeof value.knowledge_manifest_path === 'string' && (path.isAbsolute(value.knowledge_manifest_path) || value.knowledge_manifest_path.includes('..'))) {
      errors.push('knowledge_manifest_path must be a local relative path');
    }
  }

  const customerMacros = Array.isArray(value.customer_macros) ? value.customer_macros : [];
  customerMacros.forEach((macro, index) => {
    const record = isRecord(macro) ? macro : {};
    const appliesTo = isRecord(record.applies_to) ? record.applies_to : {};
    requireString(errors, record.id, `customer_macros[${index}].id`);
    requireString(errors, record.title, `customer_macros[${index}].title`);
    if (!isRecord(record.applies_to)) errors.push(`customer_macros[${index}].applies_to must be an object`);
    requireString(errors, record.customer_safe_template, `customer_macros[${index}].customer_safe_template`);
    if (appliesTo.issue_type !== undefined && !issueTypes.includes(String(appliesTo.issue_type))) {
      errors.push(`customer_macros[${index}].applies_to.issue_type must be in issue_types`);
    }
    if (appliesTo.affected_area !== undefined && !affectedAreas.includes(String(appliesTo.affected_area))) {
      errors.push(`customer_macros[${index}].applies_to.affected_area must be in affected_areas`);
    }
    if (appliesTo.escalation_required !== undefined && typeof appliesTo.escalation_required !== 'boolean') {
      errors.push(`customer_macros[${index}].applies_to.escalation_required must be boolean`);
    }
    if (record.ask_for !== undefined) requireStringArray(errors, record.ask_for, `customer_macros[${index}].ask_for`);
    if (record.must_not_say !== undefined) requireStringArray(errors, record.must_not_say, `customer_macros[${index}].must_not_say`);
  });

  if (
    value.support_structure === undefined &&
    (value.routing_fixture_coverage_requirements !== undefined || value.routing_fixture_templates !== undefined)
  ) {
    errors.push('routing fixture config requires support_structure');
  }

  if (value.support_structure !== undefined) {
    const structure = isRecord(value.support_structure) ? value.support_structure : {};
    if (!isRecord(value.support_structure)) errors.push('support_structure must be an object');

    const departments = Array.isArray(structure.departments) ? structure.departments : [];
    const queues = Array.isArray(structure.queues) ? structure.queues : [];
    const slaPolicies = Array.isArray(structure.sla_policies) ? structure.sla_policies : [];
    const routingRules = Array.isArray(structure.routing_rules) ? structure.routing_rules : [];

    if (departments.length === 0) errors.push('support_structure.departments must define at least one department');
    if (queues.length === 0) errors.push('support_structure.queues must define at least one queue');
    if (slaPolicies.length === 0) errors.push('support_structure.sla_policies must define at least one SLA policy');
    if (routingRules.length === 0) errors.push('support_structure.routing_rules must define at least one routing rule');

    const departmentIds = new Set<string>();
    departments.forEach((department, index) => {
      const record = isRecord(department) ? department : {};
      requireString(errors, record.id, `support_structure.departments[${index}].id`);
      requireString(errors, record.name, `support_structure.departments[${index}].name`);
      requireString(errors, record.description, `support_structure.departments[${index}].description`);
      requireString(errors, record.escalation_target, `support_structure.departments[${index}].escalation_target`);
      if (typeof record.id === 'string') departmentIds.add(record.id);
      if (record.escalation_target !== undefined && !humanReviewDestinationSet.has(String(record.escalation_target))) {
        errors.push(`support_structure.departments[${index}].escalation_target must be in human_review_destinations`);
      }
    });

    const slaPolicyIds = new Set<string>();
    slaPolicies.forEach((policy, index) => {
      const record = isRecord(policy) ? policy : {};
      requireString(errors, record.id, `support_structure.sla_policies[${index}].id`);
      requireString(errors, record.name, `support_structure.sla_policies[${index}].name`);
      requireString(errors, record.description, `support_structure.sla_policies[${index}].description`);
      requirePositiveNumber(errors, record.first_response_minutes, `support_structure.sla_policies[${index}].first_response_minutes`);
      requirePositiveNumber(errors, record.human_review_minutes, `support_structure.sla_policies[${index}].human_review_minutes`);
      requirePositiveNumber(errors, record.escalation_after_minutes, `support_structure.sla_policies[${index}].escalation_after_minutes`);
      if (typeof record.id === 'string') slaPolicyIds.add(record.id);
    });

    const queueIds = new Set<string>();
    queues.forEach((queue, index) => {
      const record = isRecord(queue) ? queue : {};
      requireString(errors, record.id, `support_structure.queues[${index}].id`);
      requireString(errors, record.name, `support_structure.queues[${index}].name`);
      requireString(errors, record.description, `support_structure.queues[${index}].description`);
      requireString(errors, record.department_id, `support_structure.queues[${index}].department_id`);
      if (!PRIORITIES.includes(record.default_priority as InternalPriority)) errors.push(`support_structure.queues[${index}].default_priority is invalid`);
      requireString(errors, record.default_sla_policy_id, `support_structure.queues[${index}].default_sla_policy_id`);
      if (typeof record.id === 'string') queueIds.add(record.id);
      if (record.department_id !== undefined && !departmentIds.has(String(record.department_id))) {
        errors.push(`support_structure.queues[${index}].department_id must reference support_structure.departments`);
      }
      if (record.default_sla_policy_id !== undefined && !slaPolicyIds.has(String(record.default_sla_policy_id))) {
        errors.push(`support_structure.queues[${index}].default_sla_policy_id must reference support_structure.sla_policies`);
      }
      if (record.channels !== undefined) requireStringArray(errors, record.channels, `support_structure.queues[${index}].channels`);
    });

    const routingRuleIds = new Set<string>();
    routingRules.forEach((rule, index) => {
      const record = isRecord(rule) ? rule : {};
      const match = isRecord(record.match) ? record.match : {};
      const routeTo = isRecord(record.route_to) ? record.route_to : {};
      requireString(errors, record.id, `support_structure.routing_rules[${index}].id`);
      requireString(errors, record.description, `support_structure.routing_rules[${index}].description`);
      if (typeof record.id === 'string') routingRuleIds.add(record.id);
      if (!isRecord(record.match)) errors.push(`support_structure.routing_rules[${index}].match must be an object`);
      if (!isRecord(record.route_to)) errors.push(`support_structure.routing_rules[${index}].route_to must be an object`);
      if (match.issue_type !== undefined && !issueTypes.includes(String(match.issue_type))) {
        errors.push(`support_structure.routing_rules[${index}].match.issue_type must be in issue_types`);
      }
      if (match.affected_area !== undefined && !affectedAreas.includes(String(match.affected_area))) {
        errors.push(`support_structure.routing_rules[${index}].match.affected_area must be in affected_areas`);
      }
      const severities = Array.isArray(match.severity) ? match.severity : match.severity === undefined ? [] : [match.severity];
      severities.forEach((severity) => {
        if (!SEVERITIES.includes(severity as Severity)) errors.push(`support_structure.routing_rules[${index}].match.severity is invalid`);
      });
      if (match.escalation_required !== undefined && typeof match.escalation_required !== 'boolean') {
        errors.push(`support_structure.routing_rules[${index}].match.escalation_required must be boolean`);
      }
      if (match.escalation_target !== undefined && !humanReviewDestinationSet.has(String(match.escalation_target))) {
        errors.push(`support_structure.routing_rules[${index}].match.escalation_target must be in human_review_destinations`);
      }
      if (match.trust_or_safety_risk !== undefined && typeof match.trust_or_safety_risk !== 'boolean') {
        errors.push(`support_structure.routing_rules[${index}].match.trust_or_safety_risk must be boolean`);
      }
      if (match.privacy_or_data_risk !== undefined && typeof match.privacy_or_data_risk !== 'boolean') {
        errors.push(`support_structure.routing_rules[${index}].match.privacy_or_data_risk must be boolean`);
      }
      if (match.platform !== undefined && !Array.isArray(match.platform) && typeof match.platform !== 'string') {
        errors.push(`support_structure.routing_rules[${index}].match.platform must be a string or string array`);
      }
      if (match.platform !== undefined && Array.isArray(match.platform)) {
        requireStringArray(errors, match.platform, `support_structure.routing_rules[${index}].match.platform`);
      }
      if (match.customer_segment !== undefined && !Array.isArray(match.customer_segment) && typeof match.customer_segment !== 'string') {
        errors.push(`support_structure.routing_rules[${index}].match.customer_segment must be a string or string array`);
      }
      if (match.customer_segment !== undefined && Array.isArray(match.customer_segment)) {
        requireStringArray(errors, match.customer_segment, `support_structure.routing_rules[${index}].match.customer_segment`);
      }
      if (match.any_text_patterns !== undefined) {
        validateRegexArray(errors, match.any_text_patterns, `support_structure.routing_rules[${index}].match.any_text_patterns`);
      }
      requireString(errors, routeTo.queue_id, `support_structure.routing_rules[${index}].route_to.queue_id`);
      requireString(errors, routeTo.department_id, `support_structure.routing_rules[${index}].route_to.department_id`);
      requireString(errors, routeTo.escalation_target, `support_structure.routing_rules[${index}].route_to.escalation_target`);
      if (!PRIORITIES.includes(routeTo.priority as InternalPriority)) errors.push(`support_structure.routing_rules[${index}].route_to.priority is invalid`);
      requireString(errors, routeTo.sla_policy_id, `support_structure.routing_rules[${index}].route_to.sla_policy_id`);
      requireString(errors, routeTo.allowed_action_class, `support_structure.routing_rules[${index}].route_to.allowed_action_class`);
      if (routeTo.queue_id !== undefined && !queueIds.has(String(routeTo.queue_id))) {
        errors.push(`support_structure.routing_rules[${index}].route_to.queue_id must reference support_structure.queues`);
      }
      if (routeTo.department_id !== undefined && !departmentIds.has(String(routeTo.department_id))) {
        errors.push(`support_structure.routing_rules[${index}].route_to.department_id must reference support_structure.departments`);
      }
      if (routeTo.sla_policy_id !== undefined && !slaPolicyIds.has(String(routeTo.sla_policy_id))) {
        errors.push(`support_structure.routing_rules[${index}].route_to.sla_policy_id must reference support_structure.sla_policies`);
      }
      if (routeTo.escalation_target !== undefined && !humanReviewDestinationSet.has(String(routeTo.escalation_target))) {
        errors.push(`support_structure.routing_rules[${index}].route_to.escalation_target must be in human_review_destinations`);
      }
    });

    const routingFixtureCoverageRequirements = Array.isArray(value.routing_fixture_coverage_requirements)
      ? value.routing_fixture_coverage_requirements
      : [];
    if (value.routing_fixture_coverage_requirements !== undefined && !Array.isArray(value.routing_fixture_coverage_requirements)) {
      errors.push('routing_fixture_coverage_requirements must be an array');
    }
    const coverageRequirementIds = new Set<string>();
    routingFixtureCoverageRequirements.forEach((requirement, index) => {
      const record = isRecord(requirement) ? requirement : {};
      const requiredWhen = isRecord(record.required_when) ? record.required_when : {};
      const match = isRecord(record.match) ? record.match : {};
      const pathName = `routing_fixture_coverage_requirements[${index}]`;

      requireString(errors, record.id, `${pathName}.id`);
      requireString(errors, record.label, `${pathName}.label`);
      requireString(errors, record.description, `${pathName}.description`);
      if (typeof record.id === 'string') {
        if (coverageRequirementIds.has(record.id)) errors.push(`${pathName}.id must be unique`);
        coverageRequirementIds.add(record.id);
      }
      if (record.required !== undefined && typeof record.required !== 'boolean') errors.push(`${pathName}.required must be boolean`);
      if (record.required_when !== undefined && !isRecord(record.required_when)) errors.push(`${pathName}.required_when must be an object`);
      if (record.match !== undefined && !isRecord(record.match)) errors.push(`${pathName}.match must be an object`);
      if (record.match === undefined) errors.push(`${pathName}.match must be an object`);

      const changedRuleTerms = optionalStringArray(errors, requiredWhen.changed_rule_terms, `${pathName}.required_when.changed_rule_terms`);
      if (requiredWhen.default_route_policy_changed !== undefined && typeof requiredWhen.default_route_policy_changed !== 'boolean') {
        errors.push(`${pathName}.required_when.default_route_policy_changed must be boolean`);
      }
      if (record.required_when !== undefined && changedRuleTerms.length === 0 && typeof requiredWhen.default_route_policy_changed !== 'boolean') {
        errors.push(`${pathName}.required_when must define changed_rule_terms or default_route_policy_changed`);
      }

      const inputTerms = optionalStringArray(errors, match.input_terms, `${pathName}.match.input_terms`);
      const routeTerms = optionalStringArray(errors, match.route_terms, `${pathName}.match.route_terms`);
      const inputIssueTypes = optionalStringArray(errors, match.input_issue_types, `${pathName}.match.input_issue_types`);
      const inputAffectedAreas = optionalStringArray(errors, match.input_affected_areas, `${pathName}.match.input_affected_areas`);
      const inputEscalationTargets = optionalStringArray(errors, match.input_escalation_targets, `${pathName}.match.input_escalation_targets`);
      const routeMatchedRuleIds = optionalStringArray(errors, match.route_matched_rule_ids, `${pathName}.match.route_matched_rule_ids`);
      const routeQueueIds = optionalStringArray(errors, match.route_queue_ids, `${pathName}.match.route_queue_ids`);
      const routeDepartmentIds = optionalStringArray(errors, match.route_department_ids, `${pathName}.match.route_department_ids`);
      const routeEscalationTargets = optionalStringArray(errors, match.route_escalation_targets, `${pathName}.match.route_escalation_targets`);
      const routeAllowedActionClasses = optionalStringArray(errors, match.route_allowed_action_classes, `${pathName}.match.route_allowed_action_classes`);

      validateKnownValues(errors, inputIssueTypes, new Set(issueTypes), `${pathName}.match.input_issue_types`);
      validateKnownValues(errors, inputAffectedAreas, new Set(affectedAreas), `${pathName}.match.input_affected_areas`);
      validateKnownValues(errors, inputEscalationTargets, humanReviewDestinationSet, `${pathName}.match.input_escalation_targets`);
      validateKnownValues(errors, routeMatchedRuleIds, new Set([...routingRuleIds, 'fallback_standard_triage']), `${pathName}.match.route_matched_rule_ids`);
      validateKnownValues(errors, routeQueueIds, queueIds, `${pathName}.match.route_queue_ids`);
      validateKnownValues(errors, routeDepartmentIds, departmentIds, `${pathName}.match.route_department_ids`);
      validateKnownValues(errors, routeEscalationTargets, humanReviewDestinationSet, `${pathName}.match.route_escalation_targets`);
      if (permissionClasses.length > 0) validateKnownValues(errors, routeAllowedActionClasses, new Set(permissionClasses), `${pathName}.match.route_allowed_action_classes`);
      if (match.fallback_used !== undefined && typeof match.fallback_used !== 'boolean') errors.push(`${pathName}.match.fallback_used must be boolean`);
      if (
        inputTerms.length === 0 &&
        routeTerms.length === 0 &&
        inputIssueTypes.length === 0 &&
        inputAffectedAreas.length === 0 &&
        inputEscalationTargets.length === 0 &&
        routeMatchedRuleIds.length === 0 &&
        routeQueueIds.length === 0 &&
        routeDepartmentIds.length === 0 &&
        routeEscalationTargets.length === 0 &&
        routeAllowedActionClasses.length === 0 &&
        typeof match.fallback_used !== 'boolean'
      ) {
        errors.push(`${pathName}.match must define at least one matching signal`);
      }
    });

    const routingFixtureTemplates = Array.isArray(value.routing_fixture_templates) ? value.routing_fixture_templates : [];
    if (value.routing_fixture_templates !== undefined && !Array.isArray(value.routing_fixture_templates)) {
      errors.push('routing_fixture_templates must be an array');
    }
    const fixtureTemplateIds = new Set<string>();
    routingFixtureTemplates.forEach((template, index) => {
      const record = isRecord(template) ? template : {};
      const input = isRecord(record.input) ? record.input : {};
      const pathName = `routing_fixture_templates[${index}]`;

      requireString(errors, record.id, `${pathName}.id`);
      requireString(errors, record.label, `${pathName}.label`);
      requireString(errors, record.description, `${pathName}.description`);
      if (typeof record.id === 'string') {
        if (fixtureTemplateIds.has(record.id)) errors.push(`${pathName}.id must be unique`);
        fixtureTemplateIds.add(record.id);
      }
      if (!isRecord(record.input)) errors.push(`${pathName}.input must be an object`);
      if (record.coverage_requirement_id !== undefined) {
        requireString(errors, record.coverage_requirement_id, `${pathName}.coverage_requirement_id`);
        if (!coverageRequirementIds.has(String(record.coverage_requirement_id))) {
          errors.push(`${pathName}.coverage_requirement_id must reference routing_fixture_coverage_requirements`);
        }
      }
      if (input.issue_type !== undefined && !issueTypes.includes(String(input.issue_type))) errors.push(`${pathName}.input.issue_type must be in issue_types`);
      if (input.affected_area !== undefined && !affectedAreas.includes(String(input.affected_area))) errors.push(`${pathName}.input.affected_area must be in affected_areas`);
      if (input.severity !== undefined && !SEVERITIES.includes(input.severity as Severity)) errors.push(`${pathName}.input.severity is invalid`);
      if (input.escalation_required !== undefined && typeof input.escalation_required !== 'boolean') errors.push(`${pathName}.input.escalation_required must be boolean`);
      if (input.escalation_target !== undefined && !humanReviewDestinationSet.has(String(input.escalation_target))) {
        errors.push(`${pathName}.input.escalation_target must be in human_review_destinations`);
      }
      if (input.platform !== undefined && typeof input.platform !== 'string') errors.push(`${pathName}.input.platform must be a string`);
      if (input.customer_segment !== undefined && typeof input.customer_segment !== 'string') errors.push(`${pathName}.input.customer_segment must be a string`);
      if (input.trust_or_safety_risk !== undefined && typeof input.trust_or_safety_risk !== 'boolean') errors.push(`${pathName}.input.trust_or_safety_risk must be boolean`);
      if (input.privacy_or_data_risk !== undefined && typeof input.privacy_or_data_risk !== 'boolean') errors.push(`${pathName}.input.privacy_or_data_risk must be boolean`);
      if (input.text !== undefined && typeof input.text !== 'string') errors.push(`${pathName}.input.text must be a string`);
      if (!hasRouteInputSignal(input)) errors.push(`${pathName}.input must include at least one ticket field or text sample`);
      if (record.notes !== undefined) requireString(errors, record.notes, `${pathName}.notes`);
      if (record.enabled !== undefined && typeof record.enabled !== 'boolean') errors.push(`${pathName}.enabled must be boolean`);
    });
  }

  if (value.config_lifecycle !== undefined) {
    const lifecycle = isRecord(value.config_lifecycle) ? value.config_lifecycle : {};
    if (!isRecord(value.config_lifecycle)) errors.push('config_lifecycle must be an object');
    if (!['local_file', 'config_api', 'database', 'remote_config'].includes(String(lifecycle.source))) {
      errors.push('config_lifecycle.source is invalid');
    }
    if (!['local', 'staging', 'production'].includes(String(lifecycle.environment))) {
      errors.push('config_lifecycle.environment is invalid');
    }
    requireString(errors, lifecycle.active_version, 'config_lifecycle.active_version');
    if (!['draft', 'published', 'deprecated'].includes(String(lifecycle.status))) {
      errors.push('config_lifecycle.status is invalid');
    }
    requireStringArray(errors, lifecycle.requires_approval_for, 'config_lifecycle.requires_approval_for');
    if (typeof lifecycle.rollback_supported !== 'boolean') errors.push('config_lifecycle.rollback_supported must be boolean');
    if (lifecycle.audit_log_destination_id !== undefined) {
      requireString(errors, lifecycle.audit_log_destination_id, 'config_lifecycle.audit_log_destination_id');
      const destinationIds = new Set((Array.isArray(value.artifact_destinations) ? value.artifact_destinations : [])
        .map((destination) => isRecord(destination) && typeof destination.id === 'string' ? destination.id : '')
        .filter(Boolean));
      if (!destinationIds.has(String(lifecycle.audit_log_destination_id))) {
        errors.push('config_lifecycle.audit_log_destination_id must reference artifact_destinations');
      }
    }
  }

  if (value.config_api !== undefined) {
    const configApi = isRecord(value.config_api) ? value.config_api : {};
    if (!isRecord(value.config_api)) errors.push('config_api must be an object');
    if (!['read_only', 'draft_publish', 'managed_service'].includes(String(configApi.mode))) {
      errors.push('config_api.mode is invalid');
    }
    requireString(errors, configApi.runtime_read_endpoint, 'config_api.runtime_read_endpoint');
    requireString(errors, configApi.route_resolution_endpoint, 'config_api.route_resolution_endpoint');
    for (const key of ['admin_draft_endpoint', 'validation_endpoint', 'publish_endpoint', 'rollback_endpoint']) {
      if (configApi[key] !== undefined) requireString(errors, configApi[key], `config_api.${key}`);
    }
  }

  const tone = isRecord(value.customer_tone) ? value.customer_tone : {};
  requireString(errors, tone.style, 'customer_tone.style');
  requireStringArray(errors, tone.must_do, 'customer_tone.must_do');
  requireStringArray(errors, tone.must_not_do, 'customer_tone.must_not_do');

  const channels = Array.isArray(value.support_channels) ? value.support_channels : [];
  if (channels.length === 0) errors.push('support_channels must define at least one channel');
  channels.forEach((channel, index) => {
    const record = isRecord(channel) ? channel : {};
    requireString(errors, record.id, `support_channels[${index}].id`);
    requireString(errors, record.type, `support_channels[${index}].type`);
    requireString(errors, record.description, `support_channels[${index}].description`);
  });

  const destinationsConfig = Array.isArray(value.artifact_destinations) ? value.artifact_destinations : [];
  if (destinationsConfig.length === 0) errors.push('artifact_destinations must define at least one destination');
  destinationsConfig.forEach((destination, index) => {
    const record = isRecord(destination) ? destination : {};
    requireString(errors, record.id, `artifact_destinations[${index}].id`);
    requireString(errors, record.type, `artifact_destinations[${index}].type`);
    requireString(errors, record.description, `artifact_destinations[${index}].description`);
    validateLocalRelativePath(errors, record.path, `artifact_destinations[${index}].path`);
  });

  const observability = isRecord(value.observability_policy) ? value.observability_policy : {};
  requireStringArray(errors, observability.required_fields, 'observability_policy.required_fields');
  requireString(errors, observability.retention, 'observability_policy.retention');
  requireString(errors, observability.pii_handling, 'observability_policy.pii_handling');

  const safety = isRecord(value.safety_policy) ? value.safety_policy : {};
  requireStringArray(errors, safety.permission_classes, 'safety_policy.permission_classes');
  requireStringArray(errors, safety.forbidden_without_human_approval, 'safety_policy.forbidden_without_human_approval');
  requireStringArray(errors, safety.customer_response_forbidden_claims, 'safety_policy.customer_response_forbidden_claims');

  const compliance = isRecord(value.compliance_policy) ? value.compliance_policy : {};
  requireStringArray(errors, compliance.privacy_review_required_for, 'compliance_policy.privacy_review_required_for');
  requireString(errors, compliance.data_retention, 'compliance_policy.data_retention');
  if (typeof compliance.audit_log_required !== 'boolean') errors.push('compliance_policy.audit_log_required must be boolean');

  return errors.length > 0 ? { errors } : { profile: value as unknown as CompanyProfile, errors };
}

export async function loadProjectProfile(profilePath = PROFILE_PATH): Promise<ProjectProfile> {
  const raw = await fs.readFile(profilePath, 'utf-8');
  const parsed = JSON.parse(raw) as unknown;
  const result = validateCompanyProfile(parsed);
  if (!result.profile) {
    throw new Error(`Invalid company support-agent profile:\n${result.errors.map((error) => `- ${error}`).join('\n')}`);
  }
  return result.profile;
}

export async function loadCompanyProfile(profilePath = PROFILE_PATH): Promise<CompanyProfile> {
  return loadProjectProfile(profilePath);
}

export function defaultProfilePath(): string {
  return PROFILE_PATH;
}
