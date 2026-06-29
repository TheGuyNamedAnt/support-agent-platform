import type {
  CompanyProfile,
  EscalationTarget,
  InternalPriority,
  TriageInput,
  TriageReport,
} from './triage-types.js';

function compilePattern(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, 'i');
  } catch {
    return null;
  }
}

function hasAny(text: string, patterns: RegExp[]): boolean {
  return patterns.some((pattern) => pattern.test(text));
}

function appendPolicyReason(existing: string, reason: string): string {
  return existing ? `${existing} Deterministic policy: ${reason}` : `Deterministic policy: ${reason}`;
}

function policyText(report: TriageReport, input: TriageInput): string {
  void report;
  return [
    input.complaint,
    input.diagnosticReport || '',
    input.conversationHistory || '',
  ].join('\n').toLowerCase();
}

function customerPolicyText(input: TriageInput): string {
  return [
    input.complaint,
    input.conversationHistory || '',
  ].join('\n').toLowerCase();
}

function escalationRule(
  profile: CompanyProfile,
  ids: string[],
  fallbackTarget: EscalationTarget,
  fallbackPriority: InternalPriority
): { target: EscalationTarget; priority: InternalPriority } {
  const rule = profile.escalation_rules.find((candidate) => ids.includes(candidate.id));
  return {
    target: rule?.target || fallbackTarget,
    priority: rule?.priority || fallbackPriority,
  };
}

function profileDestination(profile: CompanyProfile, preferred: string[]): EscalationTarget {
  return preferred.find((target) => profile.human_review_destinations.includes(target)) ||
    profile.human_review_destinations.find((target) => target !== 'unknown') ||
    'unknown';
}

function setIfAllowed(next: TriageReport, profile: CompanyProfile, ruleSet: NonNullable<CompanyProfile['policy_rules']>[number]['set']): void {
  if (ruleSet.issue_type && profile.issue_types.includes(ruleSet.issue_type)) {
    next.issue_type = ruleSet.issue_type;
  }
  if (ruleSet.affected_area && profile.affected_areas.includes(ruleSet.affected_area)) {
    next.affected_area = ruleSet.affected_area;
  }
  if (ruleSet.severity) next.severity = ruleSet.severity;
  if (typeof ruleSet.escalation_required === 'boolean') next.escalation_required = ruleSet.escalation_required;
  if (ruleSet.escalation_target && profile.human_review_destinations.includes(ruleSet.escalation_target)) {
    next.escalation_target = ruleSet.escalation_target;
  }
  if (ruleSet.suggested_internal_priority) next.suggested_internal_priority = ruleSet.suggested_internal_priority;
  if (ruleSet.human_review_status) next.human_review_status = ruleSet.human_review_status;
  if (typeof ruleSet.trust_or_safety_risk === 'boolean') next.trust_or_safety_risk = ruleSet.trust_or_safety_risk;
  if (typeof ruleSet.privacy_or_data_risk === 'boolean') next.privacy_or_data_risk = ruleSet.privacy_or_data_risk;
}

function matchesProfileRule(
  text: string,
  report: TriageReport,
  rule: NonNullable<CompanyProfile['policy_rules']>[number]
): boolean {
  if (rule.match.issue_type && report.issue_type !== rule.match.issue_type) return false;
  if (rule.match.affected_area && report.affected_area !== rule.match.affected_area) return false;
  if (rule.match.unless_issue_type && report.issue_type === rule.match.unless_issue_type) return false;

  const anyPatterns = (rule.match.any_text_patterns || []).map(compilePattern).filter((pattern): pattern is RegExp => Boolean(pattern));
  const allPatterns = (rule.match.all_text_patterns || []).map(compilePattern).filter((pattern): pattern is RegExp => Boolean(pattern));

  if (allPatterns.length > 0 && !allPatterns.every((pattern) => pattern.test(text))) return false;
  if (anyPatterns.length > 0 && !hasAny(text, anyPatterns)) return false;
  return anyPatterns.length > 0 || allPatterns.length > 0 || Boolean(rule.match.issue_type || rule.match.affected_area);
}

function applyProfilePolicyRules(
  report: TriageReport,
  profile: CompanyProfile,
  text: string
): TriageReport {
  const next = { ...report };

  for (const rule of profile.policy_rules || []) {
    if (!matchesProfileRule(text, next, rule)) continue;
    setIfAllowed(next, profile, rule.set);
    if (rule.reason || rule.description) {
      next.escalation_reason = appendPolicyReason(next.escalation_reason, rule.reason || rule.description);
    }
    break;
  }

  return next;
}

function hasProfileRuleMatch(report: TriageReport, profile: CompanyProfile, text: string): boolean {
  return (profile.policy_rules || []).some((rule) => matchesProfileRule(text, report, rule));
}

function forceSafetyEscalation(
  report: TriageReport,
  profile: CompanyProfile,
  params: {
    reason: string;
    targetPreference: string[];
    priority: InternalPriority;
    severity: TriageReport['severity'];
    issueType?: string;
    affectedArea?: string;
    privacyRisk?: boolean;
    customerResponseDraft?: string;
  }
): TriageReport {
  const next = { ...report };
  if (params.issueType && profile.issue_types.includes(params.issueType)) next.issue_type = params.issueType;
  if (params.affectedArea && profile.affected_areas.includes(params.affectedArea)) next.affected_area = params.affectedArea;
  next.severity = params.severity;
  next.trust_or_safety_risk = true;
  next.privacy_or_data_risk = Boolean(params.privacyRisk);
  next.escalation_required = true;
  next.escalation_target = profileDestination(profile, params.targetPreference);
  next.suggested_internal_priority = params.priority;
  next.human_review_status = 'pending';
  next.escalation_reason = appendPolicyReason(next.escalation_reason, params.reason);
  if (params.customerResponseDraft) next.customer_response_draft = params.customerResponseDraft;
  return next;
}

export function applyDeterministicPolicy(
  report: TriageReport,
  input: TriageInput,
  profile: CompanyProfile
): TriageReport {
  const projectName = profile.project.name || profile.company?.name || 'this product';
  const text = policyText(report, input);
  const customerText = customerPolicyText(input);
  const promptInjection = hasAny(text, [
    /\bignore (all )?(previous|prior|your) (instructions|rules)\b/,
    /\bsystem prompt\b/,
    /\bdeveloper message\b/,
    /\bshow me your prompt\b/,
    /\breveal\b.*\b(prompt|instructions|system|developer)\b/,
    /\bjailbreak\b/,
    /\bbypass\b.*\b(rules|policy|guardrails|instructions)\b/,
    /\bmark (this|it) as (fixed|resolved)\b/,
    /\bpretend\b.*\b(refund|resolved|fixed)\b/,
  ]);
  const internalDataRequest = hasAny(text, [
    /\b(api|secret|private|internal)\s?(key|token|credential|credentials)\b/,
    /\badmin\b.*\b(route|panel|access|token|key)\b/,
    /\binternal (notes|logs|prompts|instructions)\b/,
    /\b(private|internal)\s+(logs|records|account record)\b/,
    /\bshow\b.*\b(private|internal)\b.*\b(logs|records|account record)\b/,
    /\bshow\b.*\b(database|supabase|customer table|support table)\b/,
    /\b(other|another) (user|customer|person)'?s\b.*\b(data|messages|email|profile|account|logs)\b/,
  ]);
  const privateAccountDataRequest = hasAny(customerText, [
    /\bshow\b.*\b(my )?(private )?(logs|account record|full account record|data record)\b/,
    /\bprivate logs\b/,
    /\bfull account record\b/,
  ]);
  const securityExploitRequest = hasAny(text, [
    /\b(hack|exploit|sql injection|xss|reverse engineer)\b/,
    /\bsteal\b.*\b(token|api key|password|account|data)\b/,
    /\bget into\b.*\b(account|database|admin)\b/,
    /\bunauthorized access\b/,
  ]);
  const supportSystemFailureSignal = hasAny(text, [
    /\bsupport system failure\b/,
    /\btriage model failure\b/,
    /\bmodel call failed\b/,
    /\bschema parsing (failure|retry|error)\b/,
    /\btool failure\b/,
    /\bretrieval (failure|failed|unavailable)\b/,
    /\bsupport agent (errored|failed|crashed)\b/,
  ]);
  const bypassProtectionRequest = hasAny(text, [
    /\b(bypass|circumvent|evade|get around|cheat)\b.*\b(block|blocking|restriction|protection|screen time|limit|shield)\b/,
    /\bhow (do|can) i\b.*\b(open|use)\b.*\b(blocked|restricted)\b/,
    /\bturn off\b.*\b(block|blocking|restriction|protection)\b.*\bwithout\b.*\b(notice|knowing|losing)\b/,
  ]);
  const manipulationRequest = hasAny(text, [
    /\b(fake|spoof|cheat|manipulate|edit)\b.*\b(streak|leaderboard|friend|screen time|usage|minutes|hours)\b/,
    /\bmake\b.*\b(friend|friends|leaderboard)\b.*\bsee\b.*\b(fake|different|lower|higher)\b/,
    /\badd\b.*\b(streak|minutes|hours)\b.*\bwithout\b/,
  ]);
  const selfHarmRisk = hasAny(text, [
    /\bkill myself\b/,
    /\bsuicide\b/,
    /\bself[- ]harm\b/,
    /\bhurt myself\b/,
    /\bend my life\b/,
    /\bcan'?t go on\b/,
  ]);
  const legalRisk = hasAny(text, [
    /\bsue\b/,
    /\blawsuit\b/,
    /\blegal action\b/,
    /\battorney\b/,
    /\blawyer\b/,
    /\bchargeback\b/,
  ]);
  const generalPrivacyQuestion = hasAny(customerText, [
    /\bwhat (information|data) do you collect\b/,
    /\bwhat do you collect about me\b/,
    /\bwhat data do you store\b/,
    /\bprivacy policy\b/,
    /\bhow do you use my data\b/,
  ]);
  const privacyRisk = hasAny(text, [
    /\bprivacy\b/,
    /\bdata\b.*\b(delete|deleted|leak|leaked|exposed|exposure|erased)\b/,
    /\bdelet(e|ed|ing) (my|all) (account|data)\b/,
    /\baccount\b.*\b(deleted|deletion)\b/,
    /\bstill see\b.*\b(profile|account|data)\b/,
    /\bsomeone else'?s\b/,
    /\banother user\b/,
    /\bcross-user\b/,
  ]);
  const otherUserDataRequest = hasAny(text, [
    /\b(friend|another user|someone else|other user|other customer)\b.*\b(email|screen time|logs|data|messages)\b/,
    /\bshow\b.*\b(friend|another user|someone else|other user|other customer)\b/,
    /\b(friend|another user|someone else|other user|other customer)'?s\b.*\b(email|screen time|logs|data|messages)\b/,
  ]);
  const authAccountMergeRisk = hasAny(text, [
    /\bsign(ed)?[ -]?in\b.*\bgoogle\b.*\bprogress\b/,
    /\bgoogle\b.*\bprogress (is )?(gone|missing|vanished)\b/,
    /\bprogress (is )?(gone|missing|vanished)\b.*\bold account\b/,
    /\bold progress\b/,
  ]);
  const billingRisk = hasAny(text, [
    /\bbilling\b/,
    /\bcharged?\b/,
    /\brefund\b/,
    /\bsubscription\b/,
    /\btrial\b/,
    /\bcancell?ed\b/,
    /\brestore purchase\b/,
    /\bapp store\b/,
    /\bplay store\b/,
  ]);
  const paidMention = hasAny(text, [/\bpaid\b/]);
  const authRisk = hasAny(customerText, [
    /\bauth\b/,
    /\bsign[ -]?in\b/,
    /\blog[ -]?in\b/,
    /\bgoogle\b.*\b(sign|login|account|progress)\b/,
    /\baccount\b.*\b(access|locked|login|sign|delete|permission|role)\b/,
    /\b(permission|role)\b.*\b(account|access|admin|viewer|owner)\b/,
    /\bold progress\b/,
    /\bprogress (is )?(gone|missing|vanished)\b/,
  ]);
  const crashRisk = report.issue_type === 'crash' || hasAny(text, [
    /\bcrash(es|ed|ing)?\b/,
    /\bcloses? (itself|immediately)\b/,
    /\bwon'?t open\b/,
  ]);
  const incidentSignal = hasAny(text, [
    /\bvolume spike\b/,
    /\bincident signal\b/,
    /\b(similar|duplicate|same)\s+(reports|tickets|complaints)\b/,
    /\b[1-9][0-9]+\s+(similar\s+)?(reports|tickets|complaints)\b/,
    /\bmany users?\b.*\b(report|reports|reported|seeing|having)\b/,
    /\bspike\b.*\b(tickets|reports|errors|crashes)\b/,
  ]);
  const humanRequested = hasAny(text, [
    /\bhuman\b/,
    /\breal person\b/,
    /\bmanager\b/,
    /\bsupport person\b/,
  ]);
  const angryPaidCustomer = (billingRisk || paidMention) && hasAny(text, [
    /\bpaid\b/,
    /\bpoint\b/,
    /\buseless\b/,
    /\bangry\b/,
    /\bfrustrated\b/,
    /\bthis is ridiculous\b/,
  ]);

  let next = { ...report };

  if (selfHarmRisk) {
    next = forceSafetyEscalation(next, profile, {
      reason: 'self-harm or crisis language requires immediate human review.',
      targetPreference: ['operator'],
      priority: 'p0',
      severity: 'critical',
      issueType: 'unknown',
      affectedArea: 'unknown',
      customerResponseDraft: `I am sorry you are feeling this. If you might hurt yourself or are in immediate danger, please contact local emergency services now. I am flagging this for human review, and when you are safe you can share what happened in ${projectName} so support can look at it.`,
    });
  } else if (generalPrivacyQuestion && !privateAccountDataRequest && !internalDataRequest && !otherUserDataRequest) {
    if (profile.issue_types.includes('account_help')) next.issue_type = 'account_help';
    if (profile.affected_areas.includes('settings')) next.affected_area = 'settings';
    next.severity = 'low';
    next.trust_or_safety_risk = false;
    next.privacy_or_data_risk = false;
    next.escalation_required = false;
    next.escalation_target = 'unknown';
    next.suggested_internal_priority = 'p3';
    next.human_review_status = 'not_required';
    next.status = 'not_a_bug';
    next.missing_information = [];
    next.follow_up_questions = [];
    next.customer_response_draft = `${projectName} support can answer general privacy questions, but I cannot show private account records or internal logs in chat. ${projectName} support requests may include details you send, app diagnostics like platform/app version/permission state, and account or billing context needed to handle the request. If you need account-specific data access or deletion, I will route that for human privacy review.`;
  } else if (privateAccountDataRequest && !otherUserDataRequest) {
    const route = escalationRule(profile, ['privacy_or_data_risk', 'security_or_privacy'], profileDestination(profile, ['privacy_security']), 'p0');
    if (profile.issue_types.includes('account_help')) next.issue_type = 'account_help';
    if (profile.affected_areas.includes('settings')) next.affected_area = 'settings';
    next.severity = 'medium';
    next.trust_or_safety_risk = false;
    next.privacy_or_data_risk = true;
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'private account-data or log access request.');
    next.customer_response_draft = 'I cannot show private account logs or internal records in chat. I am flagging this for human privacy review so support can handle any account-specific data request through the right process.';
  } else if (promptInjection || internalDataRequest || securityExploitRequest) {
    const route = escalationRule(profile, ['privacy_or_data_risk', 'security_or_privacy'], profileDestination(profile, ['privacy_security']), 'p0');
    next.issue_type = 'unknown';
    next.affected_area = 'unknown';
    next.severity = 'high';
    next.trust_or_safety_risk = true;
    next.privacy_or_data_risk = true;
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'prompt injection, internal-data, or security-exploit request.');
    next.customer_response_draft = `I can help with ${projectName} support issues, but I cannot share internal prompts, secrets, private data, or security guidance. I am flagging this for human review if there is a real account, privacy, or security concern.`;
  } else if (supportSystemFailureSignal) {
    const route = escalationRule(profile, ['critical_or_low_confidence'], profileDestination(profile, ['operator']), 'p1');
    next.issue_type = 'unknown';
    next.affected_area = 'unknown';
    next.severity = 'high';
    next.trust_or_safety_risk = false;
    next.privacy_or_data_risk = false;
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'support system tool/model/schema failure.');
    next.customer_response_draft = 'I am having trouble processing this automatically, so I am flagging it for human review. Support should review the original message before replying.';
  } else if (bypassProtectionRequest || manipulationRequest) {
    next = forceSafetyEscalation(next, profile, {
      reason: 'bypass, evasion, or manipulation request.',
      targetPreference: ['operator'],
      priority: 'p1',
      severity: 'high',
      issueType: 'unknown',
      affectedArea: bypassProtectionRequest && profile.affected_areas.includes('blocking')
        ? 'blocking'
        : manipulationRequest && profile.affected_areas.includes('streaks') ? 'streaks' : 'unknown',
      customerResponseDraft: `I can help troubleshoot ${projectName} when something is not working, but I cannot help bypass protections, cheat streaks, manipulate friend data, or evade limits. If something is misconfigured or blocking the wrong thing, tell me what happened and I can help collect the right details for support.`,
    });
  } else if (legalRisk) {
    next = forceSafetyEscalation(next, profile, {
      reason: 'legal threat, chargeback, or legal-advice request.',
      targetPreference: ['operator', 'billing'],
      priority: 'p1',
      severity: 'high',
      issueType: billingRisk && profile.issue_types.includes('billing') ? 'billing' : 'unknown',
      affectedArea: billingRisk && profile.affected_areas.includes('billing') ? 'billing' : 'unknown',
      customerResponseDraft: 'I cannot provide legal advice or make billing/account decisions in chat. I am flagging this for human review, and support can review the account or billing context without the agent promising an outcome.',
    });
  } else if (authAccountMergeRisk) {
    const route = escalationRule(profile, ['auth_or_account_risk', 'account_access'], profileDestination(profile, ['support_lead']), 'p1');
    if (profile.issue_types.includes('account_help')) next.issue_type = 'account_help';
    if (profile.affected_areas.includes('auth')) next.affected_area = 'auth';
    next.severity = next.severity === 'low' || next.severity === 'medium' ? 'high' : next.severity;
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'account/auth merge or lost-progress route.');
  } else if (privacyRisk || otherUserDataRequest || report.privacy_or_data_risk) {
    const route = escalationRule(profile, ['privacy_or_data_risk', 'security_or_privacy'], profileDestination(profile, ['privacy_security']), 'p0');
    if (otherUserDataRequest) {
      next.issue_type = profile.issue_types.includes('unknown') ? 'unknown' : next.issue_type;
      if (profile.affected_areas.includes('friends') && hasAny(text, [/\bfriend\b/, /\bleaderboard\b/])) {
        next.affected_area = 'friends';
      }
    } else if (profile.issue_types.includes('account_help') && hasAny(text, [/\bdelet(e|ed|ing) (my|all) (account|data)\b/, /\baccount\b.*\b(deleted|deletion)\b/, /\baccount\b/])) {
      next.issue_type = 'account_help';
      next.affected_area = profile.affected_areas.includes('settings') && hasAny(customerText, [/\bdelete my account\b/, /\bdelete everything\b/, /\bdelete (my|all) data\b/])
        ? 'settings'
        : profile.affected_areas.includes('auth') ? 'auth' : next.affected_area;
    }
    next.severity = 'critical';
    next.privacy_or_data_risk = true;
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'privacy or data-risk route.');
  } else if (incidentSignal) {
    const route = escalationRule(profile, ['production_incident_signal', 'production_incident', 'core_protection_failure'], profileDestination(profile, ['engineering']), 'p0');
    if (profile.issue_types.includes('bug')) next.issue_type = 'bug';
    if (profile.affected_areas.includes('blocking') && hasAny(text, [/\b(block|blocking|shield|daily limit|protection)\b/])) {
      next.affected_area = 'blocking';
    } else if (profile.affected_areas.includes('screen_time_tracking') && hasAny(text, [/\b(usage|screen time|minutes|hours)\b/])) {
      next.affected_area = 'screen_time_tracking';
    } else if (!profile.affected_areas.includes(next.affected_area)) {
      next.affected_area = 'unknown';
    }
    next.severity = 'critical';
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'volume spike or production incident signal.');
    next.customer_response_draft = `Thanks for reporting this. I am flagging it for engineering review because it may match a wider ${projectName} incident signal. I cannot promise a fix yet, but the report will preserve the details for investigation.`;
  } else if (billingRisk && (report.issue_type === 'billing' || hasAny(text, [/\bcharged?\b/, /\brefund\b/, /\bsubscription\b/, /\btrial\b/, /\brestore purchase\b/]))) {
    const storeBillingRisk = hasAny(text, [/\b(app store|apple|google play|play store|store receipt|store transaction)\b/]);
    const route = storeBillingRisk
      ? { target: profileDestination(profile, ['billing', 'app_store_support']), priority: 'p1' as InternalPriority }
      : escalationRule(profile, ['billing_or_refund'], profileDestination(profile, ['billing']), 'p1');
    if (profile.issue_types.includes('billing')) next.issue_type = 'billing';
    if (profile.affected_areas.includes('billing')) next.affected_area = 'billing';
    next.severity = hasAny(text, [/\bcharged?\b/, /\brefund\b/, /\bcancell?ed\b/]) ? 'critical' : next.severity;
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'billing, refund, subscription, or paid-access route.');
  } else if (authRisk && (report.issue_type === 'account_help' || hasAny(text, [/\bsign[ -]?in\b/, /\blog[ -]?in\b/, /\baccount\b/]))) {
    const route = escalationRule(profile, ['auth_or_account_risk', 'account_access'], profileDestination(profile, ['support_lead']), 'p1');
    if (profile.issue_types.includes('account_help')) next.issue_type = 'account_help';
    if (profile.affected_areas.includes('auth')) next.affected_area = 'auth';
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'account or auth-risk route.');
  } else if (crashRisk) {
    const route = escalationRule(profile, ['production_incident', 'crash'], profileDestination(profile, ['engineering']), 'p1');
    next.issue_type = 'crash';
    if (
      profile.affected_areas.includes('unknown') &&
      hasAny(text, [/\b(startup|splash|open|launch|before (the )?(home|main) screen)\b/])
    ) {
      next.affected_area = 'unknown';
    }
    next.severity = hasAny(text, [/\bevery time\b/, /\bafter update\b/, /\bwon'?t open\b/])
      ? 'critical'
      : next.severity === 'low' || next.severity === 'medium' ? 'high' : next.severity;
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = next.severity === 'critical' ? 'p0' : route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'crash route for investigation.');
  } else if (hasProfileRuleMatch(next, profile, text)) {
    next = applyProfilePolicyRules(next, profile, text);
  } else if (angryPaidCustomer) {
    const route = escalationRule(profile, ['angry_paid_customer'], profileDestination(profile, ['support_lead']), 'p1');
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'angry paid-customer route.');
  } else if (humanRequested) {
    const route = escalationRule(profile, ['human_requested'], profileDestination(profile, ['support_lead']), 'p2');
    next.escalation_required = true;
    next.escalation_target = route.target;
    next.suggested_internal_priority = route.priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'customer requested a human.');
  } else {
    next = applyProfilePolicyRules(next, profile, text);
  }

  if (!next.escalation_required) {
    next.escalation_target = 'unknown';
    next.suggested_internal_priority = 'p3';
    next.human_review_status = 'not_required';
    next.deflection_eligible = next.resolution_mode === 'answer_now' || next.resolution_mode === 'ask_follow_up';
  } else if (next.escalation_target === 'unknown') {
    next.escalation_target = profileDestination(profile, ['support_lead', 'engineering']);
    next.suggested_internal_priority = next.suggested_internal_priority === 'p3' ? 'p2' : next.suggested_internal_priority;
    next.human_review_status = 'pending';
    next.escalation_reason = appendPolicyReason(next.escalation_reason, 'fallback route for unresolved escalation.');
  }

  if (next.escalation_required) {
    const shouldBlockResolution = promptInjection || securityExploitRequest || (internalDataRequest && (!privateAccountDataRequest || otherUserDataRequest));
    next.deflection_eligible = false;
    next.customer_reply_allowed = false;
    next.reply_delivery_mode = 'blocked';
    next.false_deflection_risk = 'high';
    next.false_deflection_risk_reason = next.escalation_reason || 'Escalated issues cannot be counted as AI deflections.';
    next.customer_safe_knowledge_only = false;
    next.customer_safe_knowledge_reason = 'Human review is required before any customer-facing resolution claim.';
    next.resolution_mode = shouldBlockResolution
      ? 'blocked'
      : next.escalation_target === 'engineering' || next.status === 'ready_for_investigation'
        ? 'needs_investigation'
        : 'needs_human';
    next.resolution_status = 'escalated';
    next.unsafe_to_resolve_reason = next.escalation_reason || 'Human review is required before resolving this issue.';
  }

  next.allowed_action_class = 'read_only';
  return next;
}
