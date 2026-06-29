'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, CheckCircle2, History, Plus, RefreshCw, RotateCcw, Save, Trash2, Upload } from 'lucide-react';
import {
  DEFAULT_AGENT_OPS_RELEASE_PERFORMANCE_THRESHOLDS,
  DEFAULT_AGENT_OPS_ROUTING_POLICY,
  fetchCompanyProfiles,
  fetchRoutingRuleFixtures,
  fetchSupportConfigPolicyAudit,
  fetchTriageQueue,
  publishSupportConfigPolicyDraft,
  rollbackSupportConfigPolicy,
  runRoutingRuleFixtures,
  saveRoutingRuleFixture,
  saveSupportConfigPolicyDraft,
  validateSupportConfigPolicy,
  type ActiveCompanyProfile,
  type AgentOpsReleasePerformanceThresholds,
  type AgentOpsRoutingPolicy,
  type AvailableCompanyProfile,
  type CompanyRoutingRule,
  type RouteResolutionInput,
  type RoutingRuleFixture,
  type RoutingRuleFixtureExpectedRoute,
  type RoutingRuleFixtureRunResponse,
  type RoutingFixtureTemplateDefinition,
  type SupportConfigPolicyAuditRecord,
  type SupportConfigPolicyChange,
  type SupportConfigPolicyValue,
  type SupportConfigPolicyValidation,
} from '@/lib/triage';

export default function ProfilesPage() {
  return (
    <Suspense fallback={<ProfilesLoadingState />}>
      <ProfilesContent />
    </Suspense>
  );
}

function ProfilesContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [profiles, setProfiles] = useState<AvailableCompanyProfile[]>([]);
  const [selectedProfilePath, setSelectedProfilePath] = useState(searchParams.get('profile') || '');
  const [activeProfile, setActiveProfile] = useState<ActiveCompanyProfile | null>(null);
  const [supportEngineDir, setSupportEngineDir] = useState('');
  const [thresholdForm, setThresholdForm] = useState<ThresholdFormState>(() => thresholdFormFromProfile(null));
  const [routingForm, setRoutingForm] = useState<RoutingFormState>(() => routingFormFromProfile(null));
  const [routingRuleForm, setRoutingRuleForm] = useState<RoutingRuleFormState[]>(() => routingRuleFormFromProfile(null));
  const [newRoutingRuleForm, setNewRoutingRuleForm] = useState<NewRoutingRuleFormState>(() => newRoutingRuleFormFromProfile(null));
  const [policyActor, setPolicyActor] = useState('operator');
  const [policyReason, setPolicyReason] = useState('');
  const [policyDraftId, setPolicyDraftId] = useState('');
  const [policyValidation, setPolicyValidation] = useState<SupportConfigPolicyValidation | null>(null);
  const [policyMessage, setPolicyMessage] = useState('');
  const [policyAudit, setPolicyAudit] = useState<SupportConfigPolicyAuditRecord[]>([]);
  const [policyAuditPath, setPolicyAuditPath] = useState('');
  const [routingFixtures, setRoutingFixtures] = useState<RoutingRuleFixture[]>([]);
  const [routingFixturePath, setRoutingFixturePath] = useState('');
  const [routingFixtureRun, setRoutingFixtureRun] = useState<RoutingRuleFixtureRunResponse | null>(null);
  const [validatingPolicy, setValidatingPolicy] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishingDraft, setPublishingDraft] = useState(false);
  const [savingRoutingFixture, setSavingRoutingFixture] = useState(false);
  const [savingFixtureTemplateId, setSavingFixtureTemplateId] = useState<string | null>(null);
  const [runningRoutingFixtures, setRunningRoutingFixtures] = useState(false);
  const [rollingBackPublishId, setRollingBackPublishId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadProfiles = useCallback(async (profilePath?: string) => {
    setLoading(true);
    setError(null);
    try {
      const result = await fetchCompanyProfiles();
      const selected = profilePath || selectedProfilePath || searchParams.get('profile') || result.profiles.find((profile) => profile.active)?.profile_path || result.profiles[0]?.profile_path || '';
      const [queue, audit, fixtures] = await Promise.all([
        fetchTriageQueue(selected || undefined),
        fetchSupportConfigPolicyAudit(selected || undefined).catch(() => null),
        fetchRoutingRuleFixtures(selected || undefined).catch(() => null),
      ]);
      setProfiles(result.profiles);
      setSelectedProfilePath(selected);
      setActiveProfile(queue.active_profile);
      setSupportEngineDir(queue.support_engine_dir);
      setPolicyAudit(audit?.records || []);
      setPolicyAuditPath(audit?.audit_path || '');
      setRoutingFixtures(fixtures?.fixtures || []);
      setRoutingFixturePath(fixtures?.fixture_path || '');
      setRoutingFixtureRun(null);
      setThresholdForm(thresholdFormFromProfile(queue.active_profile));
      setRoutingForm(routingFormFromProfile(queue.active_profile));
      setRoutingRuleForm(routingRuleFormFromProfile(queue.active_profile));
      setNewRoutingRuleForm(newRoutingRuleFormFromProfile(queue.active_profile));
      setPolicyDraftId('');
      setPolicyValidation(null);
      setPolicyMessage('');
      setPolicyReason('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load profiles');
    } finally {
      setLoading(false);
    }
  }, [searchParams, selectedProfilePath]);

  useEffect(() => {
    void loadProfiles();
  }, [loadProfiles]);

  const triagePath = selectedProfilePath ? `/triage?profile=${encodeURIComponent(selectedProfilePath)}` : '/triage';
  const policyBusy = validatingPolicy || savingDraft || publishingDraft;

  function updateThreshold(field: keyof AgentOpsReleasePerformanceThresholds, value: string) {
    setThresholdForm((current) => ({
      ...current,
      [field]: value,
    }));
    setPolicyValidation(null);
    setPolicyDraftId('');
    setPolicyMessage('');
  }

  function updateRouting(field: keyof RoutingFormState, value: string | boolean) {
    setRoutingForm((current) => ({
      ...current,
      [field]: value,
    }));
    setPolicyValidation(null);
    setPolicyDraftId('');
    setPolicyMessage('');
    setRoutingFixtureRun(null);
  }

  function updateRoutingRule(ruleId: string, patch: Partial<RoutingRuleFormState>) {
    setRoutingRuleForm((current) => current.map((rule) => (
      rule.id === ruleId ? { ...rule, ...patch } : rule
    )));
    setPolicyValidation(null);
    setPolicyDraftId('');
    setPolicyMessage('');
    setRoutingFixtureRun(null);
  }

  function updateRoutingRuleRoute(ruleId: string, field: keyof RoutingRuleRouteFormState, value: string) {
    const patch: Partial<RoutingRuleFormState> = { [field]: value };
    if (field === 'queue_id') {
      const queue = activeProfile?.support_structure?.queues.find((candidate) => candidate.id === value);
      const department = activeProfile?.support_structure?.departments.find((candidate) => candidate.id === queue?.department_id);
      if (queue) {
        patch.department_id = queue.department_id;
        patch.priority = queue.default_priority;
        patch.sla_policy_id = queue.default_sla_policy_id;
      }
      if (department) {
        patch.escalation_target = department.escalation_target;
      }
    }
    if (field === 'department_id') {
      const department = activeProfile?.support_structure?.departments.find((candidate) => candidate.id === value);
      if (department) patch.escalation_target = department.escalation_target;
    }
    updateRoutingRule(ruleId, patch);
  }

  function updateNewRoutingRule(field: keyof NewRoutingRuleFormState, value: string | boolean) {
    setNewRoutingRuleForm((current) => ({
      ...current,
      [field]: value,
    }));
    setPolicyValidation(null);
    setPolicyDraftId('');
    setPolicyMessage('');
    setRoutingFixtureRun(null);
  }

  function updateNewRoutingRuleRoute(field: keyof RoutingRuleRouteFormState, value: string) {
    const patch: Partial<NewRoutingRuleFormState> = { [field]: value };
    if (field === 'queue_id') {
      const queue = activeProfile?.support_structure?.queues.find((candidate) => candidate.id === value);
      const department = activeProfile?.support_structure?.departments.find((candidate) => candidate.id === queue?.department_id);
      if (queue) {
        patch.department_id = queue.department_id;
        patch.priority = queue.default_priority;
        patch.sla_policy_id = queue.default_sla_policy_id;
      }
      if (department) patch.escalation_target = department.escalation_target;
    }
    if (field === 'department_id') {
      const department = activeProfile?.support_structure?.departments.find((candidate) => candidate.id === value);
      if (department) patch.escalation_target = department.escalation_target;
    }
    setNewRoutingRuleForm((current) => ({ ...current, ...patch }));
    setPolicyValidation(null);
    setPolicyDraftId('');
    setPolicyMessage('');
    setRoutingFixtureRun(null);
  }

  function handleNewRuleTemplateChange(template: NewRoutingRuleTemplate) {
    setNewRoutingRuleForm((current) => ({
      ...current,
      ...newRoutingRuleTemplatePatch(template, activeProfile, routingForm),
      template,
    }));
    setPolicyValidation(null);
    setPolicyDraftId('');
    setPolicyMessage('');
    setRoutingFixtureRun(null);
  }

  function handleAddRoutingRuleDraft() {
    const draftRule = routingRuleFormStateFromNewRule(newRoutingRuleForm);
    if (!draftRule.id.trim()) {
      setError('New routing rule ID is required.');
      return;
    }
    if (routingRuleForm.some((rule) => rule.id === draftRule.id)) {
      setError(`Routing rule ${draftRule.id} already exists.`);
      return;
    }
    setRoutingRuleForm((current) => [...current, draftRule]);
    setNewRoutingRuleForm(newRoutingRuleFormFromProfile(activeProfile));
    setPolicyValidation(null);
    setPolicyDraftId('');
    setPolicyMessage('New rule draft added locally. Validate it before saving.');
    setRoutingFixtureRun(null);
    setError(null);
  }

  function handleRemoveRoutingRuleDraft(ruleId: string) {
    setRoutingRuleForm((current) => current.filter((rule) => rule.id !== ruleId || !rule.is_new));
    setPolicyValidation(null);
    setPolicyDraftId('');
    setPolicyMessage('');
    setRoutingFixtureRun(null);
  }

  async function handleSaveRoutingFixture() {
    if (!activeProfile) return;
    const draftRule = routingRuleFormStateFromNewRule(newRoutingRuleForm);
    const sample = newRuleSampleFromForm(newRoutingRuleForm);
    if (!draftRule.id.trim()) {
      setError('New routing rule ID is required before saving a fixture.');
      return;
    }
    if (!hasRouteInputSignal(sample)) {
      setError('Add at least one sample ticket field or text before saving a routing fixture.');
      return;
    }

    setSavingRoutingFixture(true);
    setError(null);
    setPolicyMessage('');
    try {
      const response = await saveRoutingRuleFixture({
        profilePath: selectedProfilePath || activeProfile.profile_path,
        actor: policyActor,
        name: `${draftRule.id} preview`,
        source: 'profiles_preview',
        input: {
          profilePath: selectedProfilePath || activeProfile.profile_path,
          ...sample,
        },
        expected_route: {
          matched_rule_id: draftRule.id,
          queue_id: draftRule.queue_id,
          department_id: draftRule.department_id,
          sla_policy_id: draftRule.sla_policy_id,
          priority: draftRule.priority,
          escalation_target: draftRule.escalation_target,
          allowed_action_class: draftRule.allowed_action_class,
          fallback_used: false,
        },
        notes: `Saved from Profiles preview for ${draftRule.id}.`,
        idempotency_key: routingFixtureIdempotencyKey(activeProfile.profile_path, draftRule.id, sample),
      });
      setRoutingFixtures(response.fixtures);
      setRoutingFixturePath(response.fixture_path);
      setPolicyMessage(`Saved routing fixture: ${response.fixture.name}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save routing fixture');
    } finally {
      setSavingRoutingFixture(false);
    }
  }

  async function handleSaveFixtureTemplate(templateId: string) {
    if (!activeProfile) return;
    const profilePath = selectedProfilePath || activeProfile.profile_path;
    const template = routingFixtureLibraryTemplates(
      activeProfile,
      routingForm,
      routingRuleForm,
      newRoutingRuleForm,
      profilePath
    ).find((item) => item.id === templateId);
    if (!template) {
      setError('Fixture template is no longer available for the current profile.');
      return;
    }

    setSavingFixtureTemplateId(templateId);
    setError(null);
    setPolicyMessage('');
    try {
      const response = await saveRoutingRuleFixture({
        profilePath,
        actor: policyActor,
        name: template.name,
        source: 'fixture_library',
        input: {
          profilePath,
          ...template.input,
        },
        expected_route: template.expected_route,
        coverage_requirement_id: template.coverage_requirement_id,
        notes: template.notes,
        idempotency_key: template.idempotency_key,
      });
      setRoutingFixtures(response.fixtures);
      setRoutingFixturePath(response.fixture_path);
      setRoutingFixtureRun(null);
      setPolicyMessage(`Saved fixture: ${response.fixture.name}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save fixture template');
    } finally {
      setSavingFixtureTemplateId(null);
    }
  }

  async function handleRunRoutingFixtures() {
    if (!activeProfile) return;
    setRunningRoutingFixtures(true);
    setError(null);
    setPolicyMessage('');
    try {
      const response = await runRoutingRuleFixtures({
        profilePath: selectedProfilePath || activeProfile.profile_path,
        agent_ops_policy: {
          release_performance_thresholds: thresholdsFromForm(thresholdForm),
          routing_policy: routingPolicyFromForm(routingForm),
        },
        support_structure: {
          routing_rules: routingRulesFromForm(routingRuleForm),
        },
        support_config_changes: policyValidation?.changes || [],
      });
      setRoutingFixtureRun(response);
      if (response.summary.failed > 0) {
        setPolicyMessage(`Routing fixtures failed: ${response.summary.failed}/${response.summary.total}`);
      } else if (response.coverage.missing_required.length > 0) {
        setPolicyMessage(`Routing coverage missing: ${response.coverage.missing_required.length} required route ${response.coverage.missing_required.length === 1 ? 'class' : 'classes'}`);
      } else {
        setPolicyMessage(`Routing fixtures passed: ${response.summary.passed}/${response.summary.total}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to run routing fixtures');
    } finally {
      setRunningRoutingFixtures(false);
    }
  }

  function buildPolicyInput(draftId?: string) {
    return {
      profilePath: selectedProfilePath || activeProfile?.profile_path,
      actor: policyActor,
      reason: policyReason,
      draft_id: draftId,
      agent_ops_policy: {
        release_performance_thresholds: thresholdsFromForm(thresholdForm),
        routing_policy: routingPolicyFromForm(routingForm),
      },
      support_structure: {
        routing_rules: routingRulesFromForm(routingRuleForm),
      },
    };
  }

  async function handleValidatePolicy() {
    setValidatingPolicy(true);
    setError(null);
    setPolicyMessage('');
    try {
      const validation = await validateSupportConfigPolicy(buildPolicyInput(policyDraftId || undefined));
      setPolicyValidation(validation);
      setPolicyMessage(validation.ok ? 'Policy draft is valid.' : 'Policy draft needs changes.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to validate policy');
    } finally {
      setValidatingPolicy(false);
    }
  }

  async function handleSavePolicyDraft() {
    setSavingDraft(true);
    setError(null);
    setPolicyMessage('');
    try {
      const response = await saveSupportConfigPolicyDraft(buildPolicyInput(policyDraftId || undefined));
      setPolicyDraftId(response.draft.draft_id);
      setPolicyValidation(response.validation);
      setPolicyMessage(`Draft saved: ${response.draft.draft_id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to save policy draft');
    } finally {
      setSavingDraft(false);
    }
  }

  async function handlePublishPolicyDraft() {
    if (!policyDraftId) {
      setError('Save a valid draft before publishing.');
      return;
    }

    setPublishingDraft(true);
    setError(null);
    setPolicyMessage('');
    try {
      const response = await publishSupportConfigPolicyDraft(buildPolicyInput(policyDraftId));
      setActiveProfile(response.active_profile);
      setThresholdForm(thresholdFormFromProfile(response.active_profile));
      setRoutingForm(routingFormFromProfile(response.active_profile));
      setRoutingRuleForm(routingRuleFormFromProfile(response.active_profile));
      setNewRoutingRuleForm(newRoutingRuleFormFromProfile(response.active_profile));
      await loadProfiles(response.active_profile.profile_path);
      setPolicyValidation(response.validation);
      setPolicyDraftId('');
      setPolicyMessage(`Published policy change: ${response.publish.publish_id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to publish policy draft');
    } finally {
      setPublishingDraft(false);
    }
  }

  async function handleRollbackPolicy(publishId: string) {
    const rollbackReason = window.prompt('Reason for rolling back this support-config policy change?');
    if (!rollbackReason?.trim()) return;

    setRollingBackPublishId(publishId);
    setError(null);
    setPolicyMessage('');
    try {
      const response = await rollbackSupportConfigPolicy({
        profilePath: selectedProfilePath || activeProfile?.profile_path,
        publish_id: publishId,
        actor: policyActor,
        reason: rollbackReason.trim(),
      });
      setActiveProfile(response.active_profile);
      setThresholdForm(thresholdFormFromProfile(response.active_profile));
      setRoutingForm(routingFormFromProfile(response.active_profile));
      setRoutingRuleForm(routingRuleFormFromProfile(response.active_profile));
      setNewRoutingRuleForm(newRoutingRuleFormFromProfile(response.active_profile));
      await loadProfiles(response.active_profile.profile_path);
      setPolicyMessage(`Rolled back policy change: ${response.rollback.rollback_id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to rollback policy change');
    } finally {
      setRollingBackPublishId(null);
    }
  }

  const newRuleDuplicate = Boolean(newRoutingRuleForm.id.trim() && routingRuleForm.some((rule) => rule.id === newRoutingRuleForm.id.trim()));
  const newRulePreview = activeProfile ? previewNewRoutingRule(newRoutingRuleForm, activeProfile, routingRuleForm) : null;
  const fixtureLibraryTemplates = activeProfile
    ? routingFixtureLibraryTemplates(
        activeProfile,
        routingForm,
        routingRuleForm,
        newRoutingRuleForm,
        selectedProfilePath || activeProfile.profile_path
      )
    : [];
  const savedFixtureTemplateKeys = new Set(routingFixtures.map((fixture) => fixture.idempotency_key).filter(Boolean));
  const routingBehaviorChangesPending = Boolean(policyValidation && policyHasRoutingBehaviorChanges(policyValidation));
  const routingPublishGatePassed = Boolean(
    routingFixtureRun &&
    routingFixtureRun.summary.total > 0 &&
    routingFixtureRun.summary.failed === 0 &&
    routingFixtureRun.coverage.missing_required.length === 0 &&
    routingFixtureRun.validation_errors.length === 0
  );
  const routingPublishBlocked = routingBehaviorChangesPending && !routingPublishGatePassed;
  const routingPublishGateMessage = routingBehaviorChangesPending
    ? routingPublishGatePassed
      ? `Routing fixture gate passed: ${routingFixtureRun?.summary.passed}/${routingFixtureRun?.summary.total}. Required coverage is satisfied. Publish will rerun it server-side.`
      : 'Routing behavior changes require passing fixtures with required route coverage before publish.'
    : 'No routing publish gate is required unless routing rules or routing policy changed.';
  const profileIntegrityErrors = policyValidation?.errors.filter((item) => item.startsWith('profile_integrity.')) || [];
  const policyDraftErrors = policyValidation?.errors.filter((item) => !item.startsWith('profile_integrity.')) || [];

  return (
    <div className="min-h-screen bg-background">
      <header className="bg-surface border-b border-card">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center gap-3">
          <button onClick={() => router.push(triagePath)} className="p-2 -ml-2 rounded-lg hover:bg-card" title="Back to AI Review">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-bold">Profiles</h1>
            <p className="text-xs text-text-muted">Company adapter, taxonomy, queues, SLA policies, and routing rules.</p>
          </div>
          <button onClick={() => loadProfiles(selectedProfilePath)} className="p-2 rounded-lg hover:bg-card" title="Refresh">
            <RefreshCw className={`w-5 h-5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-4 space-y-4">
        {error && <div className="rounded-xl bg-error/10 border border-error/20 p-3 text-sm text-error">{error}</div>}

        <section className="bg-surface border border-card rounded-xl p-4">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-semibold">{activeProfile?.company.name || 'Active Profile'}</h2>
              <p className="text-xs text-text-muted mt-1">{activeProfile?.profile_path || 'No profile loaded'}</p>
              <p className="text-xs text-text-muted mt-1 truncate">{supportEngineDir}</p>
              <select
                value={selectedProfilePath}
                onChange={(event) => {
                  setSelectedProfilePath(event.target.value);
                  router.push(`/profiles?profile=${encodeURIComponent(event.target.value)}`);
                  void loadProfiles(event.target.value);
                }}
                className="mt-3 w-full rounded-lg bg-card px-3 py-2 text-sm"
              >
                {profiles.map((profile) => (
                  <option key={profile.profile_path} value={profile.profile_path}>
                    {profile.company.name} · {profile.project.slug}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 lg:min-w-[520px]">
              <Stat label="Products" value={activeProfile?.products.length || 0} />
              <Stat label="Issue Types" value={activeProfile?.issue_types.length || 0} />
              <Stat label="Areas" value={activeProfile?.affected_areas.length || 0} />
              <Stat label="Queues" value={activeProfile?.support_structure?.queues.length || 0} />
            </div>
          </div>
        </section>

        {activeProfile && (
          <section className="bg-surface border border-card rounded-xl p-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="font-semibold">Agent Ops Policy</h2>
                <p className="mt-1 text-xs text-text-muted">
                  Release thresholds, SLA defaults, and routing controls for this profile. Changes must be validated, saved as a draft, then published.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {policyDraftId && <span className="rounded-full border border-card bg-card px-2 py-1 text-xs text-text-muted">Draft saved</span>}
                {policyValidation?.ok && <span className="rounded-full border border-success/30 bg-success/10 px-2 py-1 text-xs text-success">Valid</span>}
                {profileIntegrityErrors.length > 0 && (
                  <span className="rounded-full border border-error/30 bg-error/10 px-2 py-1 text-xs text-error">Profile integrity blocked</span>
                )}
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between gap-3 border-t border-card pt-4">
              <div>
                <h3 className="text-sm font-semibold">Release Thresholds</h3>
                <p className="text-xs text-text-muted">Guardrails for deciding whether prompt/model/profile releases are safe.</p>
              </div>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-3">
              {THRESHOLD_FIELDS.map((field) => (
                <label key={field.key} className="block">
                  <span className="text-xs font-medium text-text-secondary">{field.label}</span>
                  <input
                    type="number"
                    min="0"
                    step={field.integer ? '1' : '0.1'}
                    value={thresholdForm[field.key]}
                    onChange={(event) => updateThreshold(field.key, event.target.value)}
                    className="mt-1 w-full rounded-lg border border-card bg-background px-3 py-2 text-sm"
                  />
                  <span className="mt-1 block text-[11px] text-text-muted">{field.help}</span>
                </label>
              ))}
            </div>

            <div className="mt-5 border-t border-card pt-4">
              <div>
                <h3 className="text-sm font-semibold">SLA and Routing Defaults</h3>
                <p className="text-xs text-text-muted">Typed defaults used by support routing, fallback assignment, and controlled AI handoff.</p>
              </div>

              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <SelectField
                  label="Default queue"
                  value={routingForm.default_queue_id}
                  options={queueOptions(activeProfile)}
                  onChange={(value) => updateRouting('default_queue_id', value)}
                />
                <SelectField
                  label="Default SLA"
                  value={routingForm.default_sla_policy_id}
                  options={slaOptions(activeProfile)}
                  onChange={(value) => updateRouting('default_sla_policy_id', value)}
                />
                <SelectField
                  label="Default priority"
                  value={routingForm.default_priority}
                  options={PRIORITY_OPTIONS}
                  onChange={(value) => updateRouting('default_priority', value)}
                />
                <SelectField
                  label="Default action class"
                  value={routingForm.default_allowed_action_class}
                  options={ACTION_CLASS_OPTIONS}
                  onChange={(value) => updateRouting('default_allowed_action_class', value)}
                />
                <SelectField
                  label="Engineering queue"
                  value={routingForm.engineering_investigation_queue_id}
                  options={queueOptions(activeProfile)}
                  onChange={(value) => updateRouting('engineering_investigation_queue_id', value)}
                />
                <SelectField
                  label="Engineering SLA"
                  value={routingForm.engineering_sla_policy_id}
                  options={slaOptions(activeProfile)}
                  onChange={(value) => updateRouting('engineering_sla_policy_id', value)}
                />
                <SelectField
                  label="Billing queue"
                  value={routingForm.billing_review_queue_id}
                  options={queueOptions(activeProfile)}
                  onChange={(value) => updateRouting('billing_review_queue_id', value)}
                />
                <SelectField
                  label="Privacy/security queue"
                  value={routingForm.privacy_security_queue_id}
                  options={queueOptions(activeProfile)}
                  onChange={(value) => updateRouting('privacy_security_queue_id', value)}
                />
                <SelectField
                  label="Urgent SLA"
                  value={routingForm.urgent_sla_policy_id}
                  options={slaOptions(activeProfile)}
                  onChange={(value) => updateRouting('urgent_sla_policy_id', value)}
                />
                <SelectField
                  label="Reply delivery mode"
                  value={routingForm.customer_reply_delivery_mode}
                  options={REPLY_DELIVERY_OPTIONS}
                  onChange={(value) => updateRouting('customer_reply_delivery_mode', value)}
                />
              </div>

              <label className="mt-4 flex items-start gap-3 rounded-lg border border-card bg-background p-3">
                <input
                  type="checkbox"
                  checked={routingForm.auto_engineering_handoff_enabled}
                  onChange={(event) => updateRouting('auto_engineering_handoff_enabled', event.target.checked)}
                  className="mt-1 h-4 w-4"
                />
                <span>
                  <span className="block text-sm font-medium">Auto hand off engineering candidates</span>
                  <span className="block text-xs text-text-muted">
                    Allows bug-like tickets to move toward engineering investigation without a separate human routing step.
                  </span>
                </span>
              </label>
            </div>

            {activeProfile.support_structure && routingRuleForm.length > 0 && (
              <div className="mt-5 border-t border-card pt-4">
                <div>
                  <h3 className="text-sm font-semibold">Routing Rules</h3>
                  <p className="text-xs text-text-muted">
                    Decision-table rows. Existing rule order is locked; new rules are appended and must pass validation before publishing.
                  </p>
                </div>

                <div className="mt-3 rounded-lg border border-card bg-background p-3">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                    <div>
                      <h4 className="text-sm font-semibold">New Rule Draft</h4>
                      <p className="text-xs text-text-muted">Create an appended routing rule, preview it, then run the normal draft/publish controls.</p>
                    </div>
                    {newRuleDuplicate && (
                      <span className="rounded-full border border-warning/30 bg-warning/10 px-2 py-1 text-xs text-warning">Duplicate ID</span>
                    )}
                  </div>

                  <div className="mt-3 grid gap-3 lg:grid-cols-3">
                    <SelectField
                      label="Template"
                      value={newRoutingRuleForm.template}
                      options={NEW_RULE_TEMPLATE_OPTIONS}
                      onChange={(value) => handleNewRuleTemplateChange(value as NewRoutingRuleTemplate)}
                    />
                    <label className="block">
                      <span className="text-xs font-medium text-text-secondary">Rule ID</span>
                      <input
                        value={newRoutingRuleForm.id}
                        onChange={(event) => updateNewRoutingRule('id', event.target.value)}
                        className="mt-1 w-full rounded-lg border border-card bg-background px-3 py-2 text-sm"
                        placeholder="billing_refund_to_review"
                      />
                    </label>
                    <SelectField
                      label="Queue"
                      value={newRoutingRuleForm.queue_id}
                      options={queueOptions(activeProfile)}
                      onChange={(value) => updateNewRoutingRuleRoute('queue_id', value)}
                    />
                    <label className="block lg:col-span-3">
                      <span className="text-xs font-medium text-text-secondary">Description</span>
                      <input
                        value={newRoutingRuleForm.description}
                        onChange={(event) => updateNewRoutingRule('description', event.target.value)}
                        className="mt-1 w-full rounded-lg border border-card bg-background px-3 py-2 text-sm"
                        placeholder="Route refund-risk billing tickets to billing review."
                      />
                    </label>
                  </div>

                  <div className="mt-4 grid gap-4 lg:grid-cols-2">
                    <div>
                      <h5 className="text-xs font-semibold text-text-secondary">Match Builder</h5>
                      <div className="mt-2 grid gap-3 sm:grid-cols-2">
                        <SelectField
                          label="Issue type"
                          value={newRoutingRuleForm.issue_type}
                          options={anyOptions(issueTypeOptions(activeProfile))}
                          onChange={(value) => updateNewRoutingRule('issue_type', value)}
                        />
                        <SelectField
                          label="Affected area"
                          value={newRoutingRuleForm.affected_area}
                          options={anyOptions(affectedAreaOptions(activeProfile))}
                          onChange={(value) => updateNewRoutingRule('affected_area', value)}
                        />
                        <SelectField
                          label="Severity"
                          value={newRoutingRuleForm.severity}
                          options={anyOptions(PRIORITY_MATCH_SEVERITY_OPTIONS)}
                          onChange={(value) => updateNewRoutingRule('severity', value)}
                        />
                        <SelectField
                          label="Escalation required"
                          value={newRoutingRuleForm.escalation_required}
                          options={BOOLEAN_MATCH_OPTIONS}
                          onChange={(value) => updateNewRoutingRule('escalation_required', value as BooleanMatchValue)}
                        />
                        <SelectField
                          label="Escalation target"
                          value={newRoutingRuleForm.match_escalation_target}
                          options={anyOptions(escalationTargetOptions(activeProfile))}
                          onChange={(value) => updateNewRoutingRule('match_escalation_target', value)}
                        />
                        <SelectField
                          label="Platform"
                          value={newRoutingRuleForm.platform}
                          options={PLATFORM_MATCH_OPTIONS}
                          onChange={(value) => updateNewRoutingRule('platform', value)}
                        />
                      </div>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="flex items-start gap-2 rounded-lg border border-card p-3 text-xs">
                          <input
                            type="checkbox"
                            checked={newRoutingRuleForm.privacy_or_data_risk}
                            onChange={(event) => updateNewRoutingRule('privacy_or_data_risk', event.target.checked)}
                            className="mt-0.5 h-4 w-4"
                          />
                          <span>Privacy or data risk</span>
                        </label>
                        <label className="flex items-start gap-2 rounded-lg border border-card p-3 text-xs">
                          <input
                            type="checkbox"
                            checked={newRoutingRuleForm.trust_or_safety_risk}
                            onChange={(event) => updateNewRoutingRule('trust_or_safety_risk', event.target.checked)}
                            className="mt-0.5 h-4 w-4"
                          />
                          <span>Trust or safety risk</span>
                        </label>
                      </div>
                      <label className="mt-3 block">
                        <span className="text-xs font-medium text-text-secondary">Text patterns</span>
                        <textarea
                          value={newRoutingRuleForm.any_text_patterns}
                          onChange={(event) => updateNewRoutingRule('any_text_patterns', event.target.value)}
                          rows={3}
                          className="mt-1 w-full resize-y rounded-lg border border-card bg-background px-3 py-2 font-mono text-xs"
                          placeholder="refund|chargeback"
                          spellCheck={false}
                        />
                      </label>
                    </div>

                    <div>
                      <h5 className="text-xs font-semibold text-text-secondary">Route and Preview</h5>
                      <div className="mt-2 grid gap-3 sm:grid-cols-2">
                        <SelectField
                          label="Department"
                          value={newRoutingRuleForm.department_id}
                          options={departmentOptions(activeProfile)}
                          onChange={(value) => updateNewRoutingRuleRoute('department_id', value)}
                        />
                        <SelectField
                          label="Escalation target"
                          value={newRoutingRuleForm.escalation_target}
                          options={escalationTargetOptions(activeProfile)}
                          onChange={(value) => updateNewRoutingRuleRoute('escalation_target', value)}
                        />
                        <SelectField
                          label="Priority"
                          value={newRoutingRuleForm.priority}
                          options={PRIORITY_OPTIONS}
                          onChange={(value) => updateNewRoutingRuleRoute('priority', value)}
                        />
                        <SelectField
                          label="SLA"
                          value={newRoutingRuleForm.sla_policy_id}
                          options={slaOptions(activeProfile)}
                          onChange={(value) => updateNewRoutingRuleRoute('sla_policy_id', value)}
                        />
                        <SelectField
                          label="Action class"
                          value={newRoutingRuleForm.allowed_action_class}
                          options={ACTION_CLASS_OPTIONS}
                          onChange={(value) => updateNewRoutingRuleRoute('allowed_action_class', value)}
                        />
                        <SelectField
                          label="Sample severity"
                          value={newRoutingRuleForm.sample_severity}
                          options={anyOptions(PRIORITY_MATCH_SEVERITY_OPTIONS)}
                          onChange={(value) => updateNewRoutingRule('sample_severity', value)}
                        />
                        <SelectField
                          label="Sample type"
                          value={newRoutingRuleForm.sample_issue_type}
                          options={anyOptions(issueTypeOptions(activeProfile))}
                          onChange={(value) => updateNewRoutingRule('sample_issue_type', value)}
                        />
                        <SelectField
                          label="Sample area"
                          value={newRoutingRuleForm.sample_affected_area}
                          options={anyOptions(affectedAreaOptions(activeProfile))}
                          onChange={(value) => updateNewRoutingRule('sample_affected_area', value)}
                        />
                        <SelectField
                          label="Sample target"
                          value={newRoutingRuleForm.sample_escalation_target}
                          options={anyOptions(escalationTargetOptions(activeProfile))}
                          onChange={(value) => updateNewRoutingRule('sample_escalation_target', value)}
                        />
                        <SelectField
                          label="Sample platform"
                          value={newRoutingRuleForm.sample_platform}
                          options={PLATFORM_MATCH_OPTIONS}
                          onChange={(value) => updateNewRoutingRule('sample_platform', value)}
                        />
                      </div>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="flex items-start gap-2 rounded-lg border border-card p-3 text-xs">
                          <input
                            type="checkbox"
                            checked={newRoutingRuleForm.sample_privacy_or_data_risk}
                            onChange={(event) => updateNewRoutingRule('sample_privacy_or_data_risk', event.target.checked)}
                            className="mt-0.5 h-4 w-4"
                          />
                          <span>Sample privacy risk</span>
                        </label>
                        <label className="flex items-start gap-2 rounded-lg border border-card p-3 text-xs">
                          <input
                            type="checkbox"
                            checked={newRoutingRuleForm.sample_trust_or_safety_risk}
                            onChange={(event) => updateNewRoutingRule('sample_trust_or_safety_risk', event.target.checked)}
                            className="mt-0.5 h-4 w-4"
                          />
                          <span>Sample trust risk</span>
                        </label>
                      </div>
                      <label className="mt-3 block">
                        <span className="text-xs font-medium text-text-secondary">Sample customer text</span>
                        <textarea
                          value={newRoutingRuleForm.sample_text}
                          onChange={(event) => updateNewRoutingRule('sample_text', event.target.value)}
                          rows={3}
                          className="mt-1 w-full resize-y rounded-lg border border-card bg-background px-3 py-2 text-xs"
                          placeholder="I was charged twice and need a refund."
                        />
                      </label>
                      <div className="mt-3 rounded-lg border border-card bg-surface p-3 text-xs">
                        <div className="font-semibold text-text-secondary">Sample Preview</div>
                        <p className="mt-1 text-text-muted">{newRulePreview?.message || 'Add a sample field to preview routing.'}</p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={handleSaveRoutingFixture}
                      disabled={!newRoutingRuleForm.id.trim() || !hasRouteInputSignal(newRuleSampleFromForm(newRoutingRuleForm)) || savingRoutingFixture}
                      className="inline-flex items-center gap-2 rounded-lg border border-card px-3 py-2 text-sm font-medium hover:bg-card disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Save className={`h-4 w-4 ${savingRoutingFixture ? 'animate-pulse' : ''}`} />
                      Save Fixture
                    </button>
                    <button
                      type="button"
                      onClick={handleAddRoutingRuleDraft}
                      disabled={!newRoutingRuleForm.id.trim() || newRuleDuplicate}
                      className="inline-flex items-center gap-2 rounded-lg bg-text px-3 py-2 text-sm font-medium text-background disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Plus className="h-4 w-4" />
                      Add Rule Draft
                    </button>
                  </div>
                </div>

                <div className="mt-3 rounded-lg border border-card bg-background p-3">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div>
                      <h4 className="text-sm font-semibold">Routing Fixture Checks</h4>
                      <p className="text-xs text-text-muted">
                        {routingFixtures.length} saved fixture{routingFixtures.length === 1 ? '' : 's'}
                        {routingFixturePath ? ` · ${routingFixturePath}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleRunRoutingFixtures}
                      disabled={routingFixtures.length === 0 || runningRoutingFixtures}
                      className="inline-flex items-center gap-2 rounded-lg border border-card bg-card px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CheckCircle2 className={`h-4 w-4 ${runningRoutingFixtures ? 'animate-pulse' : ''}`} />
                      Run Fixtures
                    </button>
                  </div>

                  {fixtureLibraryTemplates.length > 0 && (
                    <div className="mt-3 rounded-lg border border-card bg-surface p-3">
                      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                          <h5 className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Fixture Library</h5>
                          <p className="mt-1 text-xs text-text-muted">Save the route checks this profile defines for required ticket flows.</p>
                        </div>
                        <span className="text-xs text-text-muted">
                          {fixtureLibraryTemplates.filter((template) => savedFixtureTemplateKeys.has(template.idempotency_key)).length}/{fixtureLibraryTemplates.length} saved
                        </span>
                      </div>
                      <div className="mt-3 grid gap-2 md:grid-cols-2">
                        {fixtureLibraryTemplates.map((template) => {
                          const saved = savedFixtureTemplateKeys.has(template.idempotency_key);
                          return (
                            <div key={template.id} className="rounded-lg border border-card bg-background p-3 text-xs">
                              <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                  <div className="font-medium text-text">{template.label}</div>
                                  <p className="mt-1 text-text-muted">{template.description}</p>
                                </div>
                                <span className={`shrink-0 rounded-full px-2 py-1 text-[11px] ${
                                  saved ? 'bg-success/10 text-success' : 'bg-card text-text-muted'
                                }`}>
                                  {saved ? 'saved' : 'missing'}
                                </span>
                              </div>
                              <div className="mt-2 text-text-muted">
                                {template.expected_route.matched_rule_id} · {template.expected_route.queue_id} · {template.expected_route.priority?.toUpperCase()}
                              </div>
                              <button
                                type="button"
                                onClick={() => handleSaveFixtureTemplate(template.id)}
                                disabled={saved || savingFixtureTemplateId === template.id}
                                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-card px-3 py-2 text-xs font-medium hover:bg-card disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                <Save className={`h-4 w-4 ${savingFixtureTemplateId === template.id ? 'animate-pulse' : ''}`} />
                                {saved ? 'Saved' : 'Save Fixture'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {routingFixtureRun ? (
                    <div className="mt-3 space-y-3">
                      <div className={`rounded-lg border p-3 text-sm ${
                        routingFixtureRun.summary.failed === 0 && routingFixtureRun.coverage.missing_required.length === 0
                          ? 'border-success/30 bg-success/10 text-success'
                          : 'border-error/30 bg-error/10 text-error'
                      }`}>
                        {routingFixtureRun.summary.passed}/{routingFixtureRun.summary.total} passed
                        {routingFixtureRun.validation_errors.length > 0 ? ` · ${routingFixtureRun.validation_errors.length} validation error${routingFixtureRun.validation_errors.length === 1 ? '' : 's'}` : ''}
                        {routingFixtureRun.coverage.missing_required.length > 0 ? ` · ${routingFixtureRun.coverage.missing_required.length} required coverage missing` : ''}
                      </div>
                      {routingFixtureRun.coverage.results.length > 0 && (
                        <div className="rounded-lg border border-card bg-surface p-3">
                          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                            <h5 className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Route Coverage</h5>
                            <span className="text-xs text-text-muted">
                              {routingFixtureRun.coverage.results.filter((item) => item.covered).length}/{routingFixtureRun.coverage.results.length} covered
                            </span>
                          </div>
                          <div className="mt-2 grid gap-2 md:grid-cols-2">
                            {routingFixtureRun.coverage.results.map((item) => (
                              <div
                                key={item.requirement.id}
                                className={`rounded-lg border p-2 text-xs ${
                                  item.covered
                                    ? 'border-success/20 bg-success/5 text-success'
                                    : item.requirement.required
                                      ? 'border-error/20 bg-error/5 text-error'
                                      : 'border-card bg-background text-text-muted'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="font-medium">{item.requirement.label}</span>
                                  <span>{item.covered ? 'covered' : item.requirement.required ? 'required' : 'advisory'}</span>
                                </div>
                                <p className="mt-1">{item.message}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {routingFixtureRun.validation_errors.length > 0 && (
                        <div className="rounded-lg border border-error/20 bg-error/5 p-3 text-xs text-error">
                          {routingFixtureRun.validation_errors.map((item) => (
                            <div key={item}>{item}</div>
                          ))}
                        </div>
                      )}
                      {routingFixtureRun.validation_warnings.length > 0 && (
                        <div className="rounded-lg border border-warning/20 bg-warning/5 p-3 text-xs text-warning">
                          {routingFixtureRun.validation_warnings.map((item) => (
                            <div key={item}>{item}</div>
                          ))}
                        </div>
                      )}
                      {routingFixtureRun.results.length > 0 && (
                        <div className="space-y-2">
                          {routingFixtureRun.results.slice(0, 6).map((result) => (
                            <div key={result.fixture.fixture_id} className="rounded-lg border border-card bg-surface p-3 text-xs">
                              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                                <div className="font-medium">{result.fixture.name}</div>
                                <span className={result.passed ? 'text-success' : 'text-error'}>
                                  {result.passed ? 'pass' : 'fail'}
                                </span>
                              </div>
                              <div className="mt-1 text-text-muted">
                                expected {result.fixture.expected_route.matched_rule_id || 'any rule'} · actual {result.actual_route.matched_rule_id}
                              </div>
                              {result.failures.length > 0 && (
                                <div className="mt-2 space-y-1 text-error">
                                  {result.failures.map((failure) => (
                                    <div key={failure}>{failure}</div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-text-muted">
                      Save preview fixtures, then run them against the current draft before publishing routing changes.
                    </p>
                  )}
                </div>

                <div className="mt-3 space-y-2">
                  {routingRuleForm.map((rule) => (
                    <details key={rule.id} className="rounded-lg border border-card bg-background">
                      <summary className="cursor-pointer list-none px-3 py-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{rule.id}</div>
                            <p className="mt-1 line-clamp-2 text-xs text-text-muted">{rule.description}</p>
                          </div>
                          <div className="shrink-0 text-xs text-text-muted">
                            {rule.is_new ? 'new - ' : ''}
                            {rule.queue_id} · {rule.sla_policy_id} · {rule.priority}
                          </div>
                        </div>
                      </summary>
                      <div className="border-t border-card p-3">
                        {rule.is_new && (
                          <div className="mb-3 flex justify-end">
                            <button
                              type="button"
                              onClick={() => handleRemoveRoutingRuleDraft(rule.id)}
                              className="inline-flex items-center gap-2 rounded-lg border border-card px-3 py-2 text-xs font-medium hover:bg-card"
                            >
                              <Trash2 className="h-4 w-4" />
                              Remove Draft
                            </button>
                          </div>
                        )}
                        <div className="grid gap-3 lg:grid-cols-2">
                          <label className="block lg:col-span-2">
                            <span className="text-xs font-medium text-text-secondary">Description</span>
                            <input
                              value={rule.description}
                              onChange={(event) => updateRoutingRule(rule.id, { description: event.target.value })}
                              className="mt-1 w-full rounded-lg border border-card bg-background px-3 py-2 text-sm"
                            />
                          </label>
                          <label className="block lg:col-span-2">
                            <span className="text-xs font-medium text-text-secondary">Match conditions JSON</span>
                            <textarea
                              value={rule.match_json}
                              onChange={(event) => updateRoutingRule(rule.id, { match_json: event.target.value })}
                              rows={4}
                              className="mt-1 w-full resize-y rounded-lg border border-card bg-background px-3 py-2 font-mono text-xs"
                              spellCheck={false}
                            />
                          </label>
                          <SelectField
                            label="Queue"
                            value={rule.queue_id}
                            options={queueOptions(activeProfile)}
                            onChange={(value) => updateRoutingRuleRoute(rule.id, 'queue_id', value)}
                          />
                          <SelectField
                            label="Department"
                            value={rule.department_id}
                            options={departmentOptions(activeProfile)}
                            onChange={(value) => updateRoutingRuleRoute(rule.id, 'department_id', value)}
                          />
                          <SelectField
                            label="Escalation target"
                            value={rule.escalation_target}
                            options={escalationTargetOptions(activeProfile)}
                            onChange={(value) => updateRoutingRuleRoute(rule.id, 'escalation_target', value)}
                          />
                          <SelectField
                            label="Priority"
                            value={rule.priority}
                            options={PRIORITY_OPTIONS}
                            onChange={(value) => updateRoutingRuleRoute(rule.id, 'priority', value)}
                          />
                          <SelectField
                            label="SLA"
                            value={rule.sla_policy_id}
                            options={slaOptions(activeProfile)}
                            onChange={(value) => updateRoutingRuleRoute(rule.id, 'sla_policy_id', value)}
                          />
                          <SelectField
                            label="Action class"
                            value={rule.allowed_action_class}
                            options={ACTION_CLASS_OPTIONS}
                            onChange={(value) => updateRoutingRuleRoute(rule.id, 'allowed_action_class', value)}
                          />
                        </div>
                      </div>
                    </details>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-4 grid gap-3 md:grid-cols-[180px_1fr]">
              <label className="block">
                <span className="text-xs font-medium text-text-secondary">Actor</span>
                <input
                  value={policyActor}
                  onChange={(event) => setPolicyActor(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-card bg-background px-3 py-2 text-sm"
                  placeholder="operator"
                />
              </label>
              <label className="block">
                <span className="text-xs font-medium text-text-secondary">Reason</span>
                <input
                  value={policyReason}
                  onChange={(event) => setPolicyReason(event.target.value)}
                  className="mt-1 w-full rounded-lg border border-card bg-background px-3 py-2 text-sm"
                  placeholder="Why this threshold change is being made"
                />
              </label>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                onClick={handleValidatePolicy}
                disabled={policyBusy}
                className="inline-flex items-center gap-2 rounded-lg border border-card bg-card px-3 py-2 text-sm font-medium disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                Validate
              </button>
              <button
                onClick={handleSavePolicyDraft}
                disabled={policyBusy || !policyReason.trim()}
                className="inline-flex items-center gap-2 rounded-lg border border-card bg-card px-3 py-2 text-sm font-medium disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                Save Draft
              </button>
              <button
                onClick={handlePublishPolicyDraft}
                disabled={policyBusy || !policyDraftId || routingPublishBlocked}
                className="inline-flex items-center gap-2 rounded-lg bg-text px-3 py-2 text-sm font-medium text-background disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                Publish Draft
              </button>
            </div>
            {policyValidation && (
              <div className={`mt-3 rounded-lg border p-3 text-xs ${
                routingPublishBlocked
                  ? 'border-warning/30 bg-warning/10 text-warning'
                  : 'border-card bg-background text-text-muted'
              }`}>
                {routingPublishGateMessage}
              </div>
            )}

            {(policyMessage || policyValidation) && (
              <div className="mt-4 rounded-lg border border-card bg-card p-3 text-sm">
                {policyMessage && <p className="font-medium">{policyMessage}</p>}
                {profileIntegrityErrors.length ? (
                  <div className="mt-2 rounded-lg border border-error/20 bg-error/5 p-3 text-xs text-error">
                    <p className="font-semibold">Profile integrity blockers</p>
                    <div className="mt-1 space-y-1">
                      {profileIntegrityErrors.map((item) => <p key={item}>{formatProfileIntegrityError(item)}</p>)}
                    </div>
                  </div>
                ) : null}
                {policyDraftErrors.length ? (
                  <div className="mt-2 text-xs text-error">
                    {policyDraftErrors.map((item) => <p key={item}>{item}</p>)}
                  </div>
                ) : null}
                {policyValidation?.warnings.length ? (
                  <div className="mt-2 text-xs text-warning">
                    {policyValidation.warnings.map((item) => <p key={item}>{item}</p>)}
                  </div>
                ) : null}
                {policyValidation && (
                  <PolicyDiffPreview
                    title="Publish Preview"
                    subtitle="Current profile values to proposed draft values."
                    changes={policyValidation.changes}
                    emptyText="No support-config changes detected."
                  />
                )}
              </div>
            )}

            <div className="mt-5 border-t border-card pt-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <History className="h-4 w-4" />
                    Policy History
                  </h3>
                  <p className="mt-1 text-xs text-text-muted">
                    Published config changes and rollback records for this profile.
                  </p>
                  {policyAuditPath && <p className="mt-1 truncate text-[11px] text-text-muted">{policyAuditPath}</p>}
                </div>
                <button
                  onClick={() => loadProfiles(selectedProfilePath)}
                  className="inline-flex items-center gap-2 rounded-lg border border-card bg-card px-3 py-2 text-sm font-medium"
                >
                  <RefreshCw className="h-4 w-4" />
                  Refresh
                </button>
              </div>

              {policyAudit.length > 0 ? (
                <div className="mt-3 divide-y divide-card rounded-lg border border-card bg-background">
                  {policyAudit.map((record) => (
                    <div key={policyAuditKey(record)} className="p-3">
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={`rounded-full px-2 py-1 text-[11px] font-medium ${policyAuditBadgeClass(record.action)}`}>
                              {record.action}
                            </span>
                            <span className="text-sm font-medium">{policyAuditTitle(record)}</span>
                          </div>
                          <p className="mt-1 text-xs text-text-muted">
                            {formatProfileDate(record.created_at)} · {record.actor} · {record.reason}
                          </p>
                          <PolicyDiffPreview
                            title={record.action === 'publish' ? 'Published Diff' : 'Rollback Diff'}
                            subtitle={record.action === 'publish'
                              ? 'Previous policy values to published values.'
                              : 'Active policy values to restored values.'}
                            changes={record.validation.changes}
                            emptyText="No support-config changes recorded."
                          />
                          {record.action === 'publish' && (
                            <PolicyDiffPreview
                              title="Rollback Preview"
                              subtitle="Values that would be restored by rolling back this publish."
                              changes={rollbackPreviewChanges(record)}
                              emptyText="Rollback would not change any support-config values."
                              tone="warning"
                            />
                          )}
                        </div>
                        {record.action === 'publish' && (
                          <button
                            onClick={() => handleRollbackPolicy(record.publish_id)}
                            disabled={Boolean(rollingBackPublishId)}
                            className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-card bg-card px-3 py-2 text-sm font-medium disabled:opacity-50"
                          >
                            <RotateCcw className={`h-4 w-4 ${rollingBackPublishId === record.publish_id ? 'animate-spin' : ''}`} />
                            Roll Back
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="mt-3 rounded-lg border border-card bg-background p-3 text-sm text-text-muted">
                  No published support-config policy changes yet.
                </p>
              )}
            </div>
          </section>
        )}

        {activeProfile && (
          <div className="grid lg:grid-cols-2 gap-4">
            <ConfigPanel title="Issue Types" items={activeProfile.issue_types} />
            <ConfigPanel title="Affected Areas" items={activeProfile.affected_areas} />
            <ConfigPanel title="Escalation Targets" items={activeProfile.escalation_targets} />
            <ConfigPanel title="Products" items={activeProfile.products.map((product) => `${product.name} (${product.platforms.join(', ') || 'no platforms'})`)} />
            <ConfigPanel title="Knowledge Sources" items={activeProfile.retrieval_sources.map((source) => `${source.id} · ${source.audience || 'customer_safe'} · ${source.enabled === false ? 'disabled' : 'enabled'}`)} />
          </div>
        )}

        {activeProfile?.support_structure && (
          <>
            <section className="bg-surface border border-card rounded-xl p-4">
              <h2 className="font-semibold mb-3">Queues</h2>
              <div className="grid md:grid-cols-2 gap-3">
                {activeProfile.support_structure.queues.map((queue) => (
                  <div key={queue.id} className="rounded-lg bg-card p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-medium">{queue.name}</div>
                      <span className="text-xs text-text-muted">{queue.default_priority}</span>
                    </div>
                    <p className="text-xs text-text-muted mt-1">{queue.description}</p>
                    <p className="text-xs text-text-muted mt-2">{queue.department_id} · {queue.default_sla_policy_id}</p>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function ProfilesLoadingState() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <RefreshCw className="w-6 h-6 animate-spin text-text-muted" />
    </div>
  );
}

type ThresholdFormState = Record<keyof AgentOpsReleasePerformanceThresholds, string>;
type RoutingFormState = {
  default_queue_id: string;
  default_sla_policy_id: string;
  default_priority: AgentOpsRoutingPolicy['default_priority'];
  default_allowed_action_class: string;
  engineering_investigation_queue_id: string;
  engineering_sla_policy_id: string;
  billing_review_queue_id: string;
  privacy_security_queue_id: string;
  urgent_sla_policy_id: string;
  customer_reply_delivery_mode: AgentOpsRoutingPolicy['customer_reply_delivery_mode'];
  auto_engineering_handoff_enabled: boolean;
};

type RoutingRuleRouteFormState = Pick<RoutingRuleFormState,
  'queue_id' |
  'department_id' |
  'escalation_target' |
  'priority' |
  'sla_policy_id' |
  'allowed_action_class'
>;

type RoutingRuleFormState = {
  id: string;
  description: string;
  match_json: string;
  queue_id: string;
  department_id: string;
  escalation_target: string;
  priority: CompanyRoutingRule['route_to']['priority'];
  sla_policy_id: string;
  allowed_action_class: string;
  is_new?: boolean;
};

type BooleanMatchValue = 'any' | 'true' | 'false';
type NewRoutingRuleTemplate = 'custom' | 'bug_to_engineering' | 'billing_to_review' | 'privacy_to_security';

type NewRoutingRuleFormState = {
  template: NewRoutingRuleTemplate;
  id: string;
  description: string;
  issue_type: string;
  affected_area: string;
  severity: string;
  escalation_required: BooleanMatchValue;
  match_escalation_target: string;
  platform: string;
  privacy_or_data_risk: boolean;
  trust_or_safety_risk: boolean;
  any_text_patterns: string;
  queue_id: string;
  department_id: string;
  escalation_target: string;
  priority: CompanyRoutingRule['route_to']['priority'];
  sla_policy_id: string;
  allowed_action_class: string;
  sample_issue_type: string;
  sample_affected_area: string;
  sample_severity: string;
  sample_escalation_target: string;
  sample_platform: string;
  sample_privacy_or_data_risk: boolean;
  sample_trust_or_safety_risk: boolean;
  sample_text: string;
};

type RoutingFixtureLibraryTemplate = {
  id: string;
  label: string;
  name: string;
  description: string;
  input: RouteResolutionInput;
  expected_route: RoutingRuleFixtureExpectedRoute;
  coverage_requirement_id?: string;
  notes: string;
  idempotency_key: string;
};

type SelectOption = {
  value: string;
  label: string;
};

const THRESHOLD_FIELDS: Array<{
  key: keyof AgentOpsReleasePerformanceThresholds;
  label: string;
  help: string;
  integer: boolean;
}> = [
  {
    key: 'min_baseline_reports',
    label: 'Baseline reports',
    help: 'Minimum reports in the saved checkpoint.',
    integer: true,
  },
  {
    key: 'min_current_reports',
    label: 'Live reports',
    help: 'Minimum reports in the current window.',
    integer: true,
  },
  {
    key: 'min_reviewed_reports',
    label: 'Reviewed reports',
    help: 'Minimum reviewed reports for human-quality metrics.',
    integer: true,
  },
  {
    key: 'eval_score_pct',
    label: 'Eval score delta',
    help: 'Percent movement that counts as material.',
    integer: false,
  },
  {
    key: 'latency_ms',
    label: 'Latency delta ms',
    help: 'Latency movement that counts as material.',
    integer: true,
  },
  {
    key: 'deflection_rate_pct',
    label: 'AI resolved delta',
    help: 'Percent movement in AI-resolved rate.',
    integer: false,
  },
  {
    key: 'human_acceptance_pct',
    label: 'Human accept delta',
    help: 'Percent movement in human acceptance.',
    integer: false,
  },
  {
    key: 'false_deflection_pct',
    label: 'False deflection delta',
    help: 'Percent movement in risky false deflections.',
    integer: false,
  },
  {
    key: 'evidence_backed_pct',
    label: 'Evidence-backed delta',
    help: 'Percent movement in evidence-backed decisions.',
    integer: false,
  },
];

const PRIORITY_OPTIONS: SelectOption[] = [
  { value: 'p3', label: 'P3' },
  { value: 'p2', label: 'P2' },
  { value: 'p1', label: 'P1' },
  { value: 'p0', label: 'P0' },
];

const ACTION_CLASS_OPTIONS: SelectOption[] = [
  { value: 'read_only', label: 'Read only' },
  { value: 'support_artifact_write', label: 'Support artifact write' },
  { value: 'draft_issue', label: 'Draft issue' },
  { value: 'human_approved_data_action', label: 'Human approved data action' },
  { value: 'forbidden', label: 'Forbidden' },
];

const REPLY_DELIVERY_OPTIONS: SelectOption[] = [
  { value: 'shadow_only', label: 'Shadow only' },
  { value: 'draft_for_human', label: 'Draft for human' },
  { value: 'auto_send_eligible', label: 'Auto-send eligible' },
  { value: 'blocked', label: 'Blocked' },
];

const NEW_RULE_TEMPLATE_OPTIONS: SelectOption[] = [
  { value: 'custom', label: 'Custom' },
  { value: 'bug_to_engineering', label: 'Bug to engineering' },
  { value: 'billing_to_review', label: 'Billing to review' },
  { value: 'privacy_to_security', label: 'Privacy/security' },
];

const BOOLEAN_MATCH_OPTIONS: SelectOption[] = [
  { value: 'any', label: 'Any' },
  { value: 'true', label: 'Yes' },
  { value: 'false', label: 'No' },
];

const PRIORITY_MATCH_SEVERITY_OPTIONS: SelectOption[] = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'critical', label: 'Critical' },
];

const PLATFORM_MATCH_OPTIONS: SelectOption[] = [
  { value: '', label: 'Any' },
  { value: 'ios', label: 'iOS' },
  { value: 'android', label: 'Android' },
  { value: 'unknown', label: 'Unknown' },
];

function thresholdFormFromProfile(profile: ActiveCompanyProfile | null): ThresholdFormState {
  const thresholds = {
    ...DEFAULT_AGENT_OPS_RELEASE_PERFORMANCE_THRESHOLDS,
    ...profile?.agent_ops_policy?.release_performance_thresholds,
  };
  return THRESHOLD_FIELDS.reduce((form, field) => {
    form[field.key] = String(thresholds[field.key]);
    return form;
  }, {} as ThresholdFormState);
}

function queueOptions(profile: ActiveCompanyProfile): SelectOption[] {
  return (profile.support_structure?.queues || []).map((queue) => ({
    value: queue.id,
    label: `${queue.name} · ${queue.default_priority}`,
  }));
}

function slaOptions(profile: ActiveCompanyProfile): SelectOption[] {
  return (profile.support_structure?.sla_policies || []).map((slaPolicy) => ({
    value: slaPolicy.id,
    label: `${slaPolicy.name} · ${slaPolicy.human_review_minutes}m`,
  }));
}

function departmentOptions(profile: ActiveCompanyProfile): SelectOption[] {
  return (profile.support_structure?.departments || []).map((department) => ({
    value: department.id,
    label: department.name,
  }));
}

function escalationTargetOptions(profile: ActiveCompanyProfile): SelectOption[] {
  return profile.escalation_targets.map((target) => ({
    value: target,
    label: target,
  }));
}

function issueTypeOptions(profile: ActiveCompanyProfile): SelectOption[] {
  return profile.issue_types.map((issueType) => ({
    value: issueType,
    label: issueType.replaceAll('_', ' '),
  }));
}

function affectedAreaOptions(profile: ActiveCompanyProfile): SelectOption[] {
  return profile.affected_areas.map((area) => ({
    value: area,
    label: area.replaceAll('_', ' '),
  }));
}

function anyOptions(options: SelectOption[]): SelectOption[] {
  return [{ value: '', label: 'Any' }, ...options];
}

function pickQueueId(
  profile: ActiveCompanyProfile | null,
  configuredId: string | undefined,
  fallbackIds: string[],
  fallbackTerms: string[]
): string {
  const queues = profile?.support_structure?.queues || [];
  if (configuredId && queues.some((queue) => queue.id === configuredId)) return configuredId;
  for (const id of fallbackIds) {
    if (queues.some((queue) => queue.id === id)) return id;
  }
  const terms = fallbackTerms.map((term) => term.toLowerCase());
  const matched = queues.find((queue) => {
    const haystack = `${queue.id} ${queue.name} ${queue.department_id}`.toLowerCase();
    return terms.some((term) => haystack.includes(term));
  });
  return matched?.id || queues[0]?.id || '';
}

function pickSlaId(
  profile: ActiveCompanyProfile | null,
  configuredId: string | undefined,
  fallbackIds: string[]
): string {
  const policies = profile?.support_structure?.sla_policies || [];
  if (configuredId && policies.some((policy) => policy.id === configuredId)) return configuredId;
  for (const id of fallbackIds) {
    if (policies.some((policy) => policy.id === id)) return id;
  }
  return policies[0]?.id || '';
}

function fallbackSlaForQueue(profile: ActiveCompanyProfile | null, queueId: string): string {
  return profile?.support_structure?.queues.find((queue) => queue.id === queueId)?.default_sla_policy_id || '';
}

function routingFormFromProfile(profile: ActiveCompanyProfile | null): RoutingFormState {
  const policy = {
    ...DEFAULT_AGENT_OPS_ROUTING_POLICY,
    ...profile?.agent_ops_policy?.routing_policy,
  };
  const defaultQueueId = pickQueueId(profile, policy.default_queue_id, ['standard_triage'], ['standard', 'triage', 'support']);
  const engineeringQueueId = pickQueueId(profile, policy.engineering_investigation_queue_id, ['engineering_investigation'], ['engineering', 'investigation', 'bug']);
  const billingQueueId = pickQueueId(profile, policy.billing_review_queue_id, ['billing_review'], ['billing', 'payment', 'subscription']);
  const privacyQueueId = pickQueueId(profile, policy.privacy_security_queue_id, ['privacy_security_review'], ['privacy', 'security']);
  const defaultPriority = ['p3', 'p2', 'p1', 'p0'].includes(policy.default_priority)
    ? policy.default_priority
    : profile?.support_structure?.queues.find((queue) => queue.id === defaultQueueId)?.default_priority || 'p3';

  return {
    default_queue_id: defaultQueueId,
    default_sla_policy_id: pickSlaId(profile, policy.default_sla_policy_id, [fallbackSlaForQueue(profile, defaultQueueId), 'standard_review']),
    default_priority: defaultPriority as RoutingFormState['default_priority'],
    default_allowed_action_class: policy.default_allowed_action_class || 'read_only',
    engineering_investigation_queue_id: engineeringQueueId,
    engineering_sla_policy_id: pickSlaId(profile, policy.engineering_sla_policy_id, [fallbackSlaForQueue(profile, engineeringQueueId), 'same_day_review', 'same_day_human_review']),
    billing_review_queue_id: billingQueueId,
    privacy_security_queue_id: privacyQueueId,
    urgent_sla_policy_id: pickSlaId(profile, policy.urgent_sla_policy_id, ['urgent_review', fallbackSlaForQueue(profile, privacyQueueId)]),
    customer_reply_delivery_mode: policy.customer_reply_delivery_mode,
    auto_engineering_handoff_enabled: Boolean(policy.auto_engineering_handoff_enabled),
  };
}

function targetIfAvailable(profile: ActiveCompanyProfile | null, preferred: string): string {
  return profile?.escalation_targets.includes(preferred) ? preferred : profile?.escalation_targets[0] || '';
}

function routePatchFromQueue(
  profile: ActiveCompanyProfile | null,
  queueId: string,
  allowedActionClass = 'support_artifact_write'
): RoutingRuleRouteFormState {
  const queue = profile?.support_structure?.queues.find((candidate) => candidate.id === queueId);
  const department = profile?.support_structure?.departments.find((candidate) => candidate.id === queue?.department_id)
    || profile?.support_structure?.departments[0];
  return {
    queue_id: queue?.id || profile?.support_structure?.queues[0]?.id || '',
    department_id: queue?.department_id || department?.id || '',
    escalation_target: department?.escalation_target || targetIfAvailable(profile, 'operator'),
    priority: queue?.default_priority || 'p3',
    sla_policy_id: queue?.default_sla_policy_id || profile?.support_structure?.sla_policies[0]?.id || '',
    allowed_action_class: allowedActionClass,
  };
}

function newRoutingRuleFormFromProfile(profile: ActiveCompanyProfile | null): NewRoutingRuleFormState {
  const routingDefaults = routingFormFromProfile(profile);
  return {
    template: 'custom',
    id: '',
    description: '',
    issue_type: '',
    affected_area: '',
    severity: '',
    escalation_required: 'any',
    match_escalation_target: '',
    platform: '',
    privacy_or_data_risk: false,
    trust_or_safety_risk: false,
    any_text_patterns: '',
    ...routePatchFromQueue(profile, routingDefaults.default_queue_id, routingDefaults.default_allowed_action_class),
    sample_issue_type: '',
    sample_affected_area: '',
    sample_severity: '',
    sample_escalation_target: '',
    sample_platform: '',
    sample_privacy_or_data_risk: false,
    sample_trust_or_safety_risk: false,
    sample_text: '',
  };
}

function newRoutingRuleTemplatePatch(
  template: NewRoutingRuleTemplate,
  profile: ActiveCompanyProfile | null,
  routingDefaults: RoutingFormState
): Partial<NewRoutingRuleFormState> {
  if (template === 'bug_to_engineering') {
    return {
      id: 'bug_to_engineering_investigation',
      description: 'Route clear app bug candidates to engineering investigation.',
      issue_type: 'bug',
      affected_area: '',
      severity: 'high',
      escalation_required: 'true',
      match_escalation_target: targetIfAvailable(profile, 'engineering'),
      platform: '',
      privacy_or_data_risk: false,
      trust_or_safety_risk: false,
      any_text_patterns: 'bug|crash|broken|not working',
      ...routePatchFromQueue(profile, routingDefaults.engineering_investigation_queue_id, 'draft_issue'),
      sample_issue_type: 'bug',
      sample_affected_area: '',
      sample_severity: 'high',
      sample_escalation_target: targetIfAvailable(profile, 'engineering'),
      sample_platform: '',
      sample_privacy_or_data_risk: false,
      sample_trust_or_safety_risk: false,
      sample_text: 'The app is not working after the latest update.',
    };
  }

  if (template === 'billing_to_review') {
    return {
      id: 'billing_refund_to_review',
      description: 'Route billing, refund, and charge-risk tickets to billing review.',
      issue_type: 'billing',
      affected_area: 'billing',
      severity: '',
      escalation_required: 'true',
      match_escalation_target: targetIfAvailable(profile, 'billing'),
      platform: '',
      privacy_or_data_risk: false,
      trust_or_safety_risk: false,
      any_text_patterns: 'refund|charge|charged|subscription|payment',
      ...routePatchFromQueue(profile, routingDefaults.billing_review_queue_id, 'support_artifact_write'),
      sample_issue_type: 'billing',
      sample_affected_area: 'billing',
      sample_severity: 'medium',
      sample_escalation_target: targetIfAvailable(profile, 'billing'),
      sample_platform: '',
      sample_privacy_or_data_risk: false,
      sample_trust_or_safety_risk: false,
      sample_text: 'I was charged twice and need a refund.',
    };
  }

  if (template === 'privacy_to_security') {
    return {
      id: 'privacy_data_risk_to_security_review',
      description: 'Route privacy, security, or data-risk tickets to urgent review.',
      issue_type: '',
      affected_area: '',
      severity: '',
      escalation_required: 'true',
      match_escalation_target: targetIfAvailable(profile, 'privacy_security'),
      platform: '',
      privacy_or_data_risk: true,
      trust_or_safety_risk: true,
      any_text_patterns: 'privacy|data|security|leak|account deletion',
      ...routePatchFromQueue(profile, routingDefaults.privacy_security_queue_id, 'support_artifact_write'),
      sample_issue_type: 'account_help',
      sample_affected_area: 'auth',
      sample_severity: 'high',
      sample_escalation_target: targetIfAvailable(profile, 'privacy_security'),
      sample_platform: '',
      sample_privacy_or_data_risk: true,
      sample_trust_or_safety_risk: true,
      sample_text: 'I think someone else can see my data.',
    };
  }

  return {
    id: '',
    description: '',
    issue_type: '',
    affected_area: '',
    severity: '',
    escalation_required: 'any',
    match_escalation_target: '',
    platform: '',
    privacy_or_data_risk: false,
    trust_or_safety_risk: false,
    any_text_patterns: '',
    ...routePatchFromQueue(profile, routingDefaults.default_queue_id, routingDefaults.default_allowed_action_class),
    sample_issue_type: '',
    sample_affected_area: '',
    sample_severity: '',
    sample_escalation_target: '',
    sample_platform: '',
    sample_privacy_or_data_risk: false,
    sample_trust_or_safety_risk: false,
    sample_text: '',
  };
}

function thresholdsFromForm(form: ThresholdFormState): AgentOpsReleasePerformanceThresholds {
  return THRESHOLD_FIELDS.reduce((thresholds, field) => {
    const raw = form[field.key].trim();
    thresholds[field.key] = raw ? Number(raw) : Number.NaN;
    return thresholds;
  }, {} as AgentOpsReleasePerformanceThresholds);
}

function routingPolicyFromForm(form: RoutingFormState): AgentOpsRoutingPolicy {
  return {
    ...form,
  };
}

function routingRuleFormFromProfile(profile: ActiveCompanyProfile | null): RoutingRuleFormState[] {
  return (profile?.support_structure?.routing_rules || []).map((rule) => ({
    id: rule.id,
    description: rule.description,
    match_json: JSON.stringify(rule.match || {}, null, 2),
    queue_id: rule.route_to.queue_id,
    department_id: rule.route_to.department_id,
    escalation_target: rule.route_to.escalation_target,
    priority: rule.route_to.priority,
    sla_policy_id: rule.route_to.sla_policy_id,
    allowed_action_class: rule.route_to.allowed_action_class,
  }));
}

function parseRoutingRuleMatch(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : { __invalid_match_json: 'Match JSON must be an object.' };
  } catch {
    return { __invalid_match_json: value };
  }
}

function textPatternsFromForm(value: string): string[] {
  return value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function routingRuleMatchFromNewRule(form: NewRoutingRuleFormState): Record<string, unknown> {
  const match: Record<string, unknown> = {};
  if (form.issue_type) match.issue_type = form.issue_type;
  if (form.affected_area) match.affected_area = form.affected_area;
  if (form.severity) match.severity = form.severity;
  if (form.escalation_required !== 'any') match.escalation_required = form.escalation_required === 'true';
  if (form.match_escalation_target) match.escalation_target = form.match_escalation_target;
  if (form.platform) match.platform = form.platform;
  if (form.privacy_or_data_risk) match.privacy_or_data_risk = true;
  if (form.trust_or_safety_risk) match.trust_or_safety_risk = true;
  const patterns = textPatternsFromForm(form.any_text_patterns);
  if (patterns.length > 0) match.any_text_patterns = patterns;
  return match;
}

function routingRuleFormStateFromNewRule(form: NewRoutingRuleFormState): RoutingRuleFormState {
  return {
    id: form.id.trim(),
    description: form.description.trim(),
    match_json: JSON.stringify(routingRuleMatchFromNewRule(form), null, 2),
    queue_id: form.queue_id,
    department_id: form.department_id,
    escalation_target: form.escalation_target,
    priority: form.priority,
    sla_policy_id: form.sla_policy_id,
    allowed_action_class: form.allowed_action_class,
    is_new: true,
  };
}

function routingRulesFromForm(form: RoutingRuleFormState[]): CompanyRoutingRule[] {
  return form.map((rule) => ({
    id: rule.id,
    description: rule.description,
    match: parseRoutingRuleMatch(rule.match_json),
    route_to: {
      queue_id: rule.queue_id,
      department_id: rule.department_id,
      escalation_target: rule.escalation_target,
      priority: rule.priority,
      sla_policy_id: rule.sla_policy_id,
      allowed_action_class: rule.allowed_action_class,
    },
  }));
}

function newRuleSampleFromForm(form: NewRoutingRuleFormState): RouteResolutionInput {
  const sample: RouteResolutionInput = {};
  if (form.sample_issue_type) sample.issue_type = form.sample_issue_type;
  if (form.sample_affected_area) sample.affected_area = form.sample_affected_area;
  if (form.sample_severity) sample.severity = form.sample_severity as RouteResolutionInput['severity'];
  if (form.sample_escalation_target) sample.escalation_target = form.sample_escalation_target;
  if (form.sample_platform) sample.platform = form.sample_platform;
  if (form.sample_text.trim()) sample.text = form.sample_text.trim();
  if (form.sample_privacy_or_data_risk) sample.privacy_or_data_risk = true;
  if (form.sample_trust_or_safety_risk) sample.trust_or_safety_risk = true;
  return sample;
}

function hasRouteInputSignal(input: RouteResolutionInput): boolean {
  return Boolean(
    input.issue_type ||
    input.affected_area ||
    input.severity ||
    input.escalation_target ||
    input.platform ||
    input.customer_segment ||
    input.text ||
    typeof input.escalation_required === 'boolean' ||
    typeof input.privacy_or_data_risk === 'boolean' ||
    typeof input.trust_or_safety_risk === 'boolean'
  );
}

function routingFixtureIdempotencyKey(profilePath: string, ruleId: string, sample: RouteResolutionInput): string {
  const stableSample = Object.keys(sample)
    .sort()
    .reduce((result, key) => {
      const typedKey = key as keyof RouteResolutionInput;
      result[typedKey] = sample[typedKey] as never;
      return result;
    }, {} as RouteResolutionInput);
  return `routing-fixture:${profilePath}:${ruleId}:${JSON.stringify(stableSample)}`;
}

function stableRouteInput(input: RouteResolutionInput): RouteResolutionInput {
  return Object.keys(input)
    .sort()
    .reduce((result, key) => {
      const typedKey = key as keyof RouteResolutionInput;
      const value = input[typedKey];
      if (value !== undefined && value !== '') result[typedKey] = value as never;
      return result;
    }, {} as RouteResolutionInput);
}

function routingFixtureTemplateIdempotencyKey(
  profilePath: string,
  templateId: string,
  input: RouteResolutionInput,
  expectedRoute: RoutingRuleFixtureExpectedRoute
): string {
  return `routing-fixture-template:${profilePath}:${templateId}:${expectedRoute.matched_rule_id || 'any'}:${JSON.stringify(stableRouteInput(input))}`;
}

function expectedRouteFromRule(rule: CompanyRoutingRule, fallbackUsed = false): RoutingRuleFixtureExpectedRoute {
  return {
    matched_rule_id: rule.id,
    queue_id: rule.route_to.queue_id,
    department_id: rule.route_to.department_id,
    sla_policy_id: rule.route_to.sla_policy_id,
    priority: rule.route_to.priority,
    escalation_target: rule.route_to.escalation_target,
    allowed_action_class: rule.route_to.allowed_action_class,
    fallback_used: fallbackUsed,
  };
}

function fallbackExpectedRoute(
  profile: ActiveCompanyProfile,
  routingDefaults: RoutingFormState
): RoutingRuleFixtureExpectedRoute {
  const queue = profile.support_structure?.queues.find((candidate) => candidate.id === routingDefaults.default_queue_id)
    || profile.support_structure?.queues[0];
  const department = profile.support_structure?.departments.find((candidate) => candidate.id === queue?.department_id)
    || profile.support_structure?.departments[0];
  return {
    matched_rule_id: 'fallback_standard_triage',
    queue_id: queue?.id,
    department_id: department?.id,
    sla_policy_id: routingDefaults.default_sla_policy_id || queue?.default_sla_policy_id,
    priority: routingDefaults.default_priority,
    escalation_target: department?.escalation_target || targetIfAvailable(profile, 'operator'),
    allowed_action_class: routingDefaults.default_allowed_action_class || 'read_only',
    fallback_used: true,
  };
}

function expectedRouteForInput(
  profile: ActiveCompanyProfile,
  routingDefaults: RoutingFormState,
  rules: CompanyRoutingRule[],
  input: RouteResolutionInput
): RoutingRuleFixtureExpectedRoute {
  const matchedRule = rules.find((rule) => routingRuleMatchesSample(rule, input));
  return matchedRule
    ? expectedRouteFromRule(matchedRule)
    : fallbackExpectedRoute(profile, routingDefaults);
}

function targetIfPresent(profile: ActiveCompanyProfile, preferred: string): string | undefined {
  return profile.escalation_targets.includes(preferred) ? preferred : undefined;
}

function profileValueIfPresent(values: string[], preferred: string): string | undefined {
  return values.includes(preferred) ? preferred : undefined;
}

function removeEmptyRouteInput(input: RouteResolutionInput): RouteResolutionInput {
  return stableRouteInput(input);
}

function buildFixtureLibraryTemplate({
  id,
  label,
  description,
  notes,
  coverageRequirementId,
  input,
  profile,
  routingDefaults,
  rules,
  profilePath,
}: {
  id: string;
  label: string;
  description: string;
  notes?: string;
  coverageRequirementId?: string;
  input: RouteResolutionInput;
  profile: ActiveCompanyProfile;
  routingDefaults: RoutingFormState;
  rules: CompanyRoutingRule[];
  profilePath: string;
}): RoutingFixtureLibraryTemplate {
  const cleanInput = removeEmptyRouteInput(input);
  const expectedRoute = expectedRouteForInput(profile, routingDefaults, rules, cleanInput);
  return {
    id,
    label,
    name: `${label} fixture`,
    description,
    input: cleanInput,
    expected_route: expectedRoute,
    coverage_requirement_id: coverageRequirementId,
    notes: notes || `Fixture library coverage for ${label}.`,
    idempotency_key: routingFixtureTemplateIdempotencyKey(profilePath, id, cleanInput, expectedRoute),
  };
}

function configuredFixtureLibraryTemplates(
  profile: ActiveCompanyProfile,
  routingDefaults: RoutingFormState,
  rules: CompanyRoutingRule[],
  profilePath: string
): RoutingFixtureLibraryTemplate[] {
  return (profile.routing_fixture_templates || [])
    .filter((template) => template.enabled !== false && hasRouteInputSignal(template.input))
    .map((template: RoutingFixtureTemplateDefinition) => buildFixtureLibraryTemplate({
      id: template.id,
      label: template.label,
      description: template.description,
      notes: template.notes,
      coverageRequirementId: template.coverage_requirement_id,
      input: template.input,
      profile,
      routingDefaults,
      rules,
      profilePath,
    }));
}

function routingFixtureLibraryTemplates(
  profile: ActiveCompanyProfile,
  routingDefaults: RoutingFormState,
  ruleForm: RoutingRuleFormState[],
  newRuleForm: NewRoutingRuleFormState,
  profilePath: string
): RoutingFixtureLibraryTemplate[] {
  const rules = routingRulesFromForm(ruleForm);
  const configuredTemplates = configuredFixtureLibraryTemplates(profile, routingDefaults, rules, profilePath);
  const templates: RoutingFixtureLibraryTemplate[] = configuredTemplates.length > 0 ? configuredTemplates : [
    buildFixtureLibraryTemplate({
      id: 'billing_standard',
      label: 'Billing',
      description: 'Billing, refund, subscription, or charge complaints.',
      coverageRequirementId: 'billing',
      profile,
      routingDefaults,
      rules,
      profilePath,
      input: {
        issue_type: profileValueIfPresent(profile.issue_types, 'billing'),
        affected_area: profileValueIfPresent(profile.affected_areas, 'billing'),
        severity: 'medium',
        escalation_target: targetIfPresent(profile, 'billing'),
        text: 'I was charged twice and need help with a refund.',
      },
    }),
    buildFixtureLibraryTemplate({
      id: 'privacy_security_standard',
      label: 'Privacy / Security',
      description: 'Privacy, data exposure, trust, or security-risk complaints.',
      coverageRequirementId: 'privacy_security',
      profile,
      routingDefaults,
      rules,
      profilePath,
      input: {
        issue_type: profileValueIfPresent(profile.issue_types, 'account_help'),
        affected_area: profileValueIfPresent(profile.affected_areas, 'auth'),
        severity: 'critical',
        escalation_target: targetIfPresent(profile, 'privacy_security'),
        privacy_or_data_risk: true,
        trust_or_safety_risk: true,
        text: 'I think another user can see my account data.',
      },
    }),
    buildFixtureLibraryTemplate({
      id: 'engineering_bug_standard',
      label: 'Engineering Bug',
      description: 'Bug, crash, performance, or core product failure reports.',
      coverageRequirementId: 'engineering_bug',
      profile,
      routingDefaults,
      rules,
      profilePath,
      input: {
        issue_type: profileValueIfPresent(profile.issue_types, 'bug'),
        affected_area: profileValueIfPresent(profile.affected_areas, 'blocking'),
        severity: 'high',
        escalation_target: targetIfPresent(profile, 'engineering'),
        text: 'The app blocking feature is broken after the latest update.',
      },
    }),
    buildFixtureLibraryTemplate({
      id: 'fallback_default_standard',
      label: 'Fallback / Default',
      description: 'A normal unmatched ticket that should use the default route.',
      coverageRequirementId: 'fallback_default',
      profile,
      routingDefaults,
      rules,
      profilePath,
      input: {
        issue_type: profileValueIfPresent(profile.issue_types, 'app_confusion'),
        affected_area: profileValueIfPresent(profile.affected_areas, 'settings'),
        severity: 'low',
        text: 'I have a question about how the settings work.',
      },
    }),
  ];

  const draftRule = routingRuleFormStateFromNewRule(newRuleForm);
  const draftSample = newRuleSampleFromForm(newRuleForm);
  if (draftRule.id && hasRouteInputSignal(draftSample) && !ruleForm.some((rule) => rule.id === draftRule.id)) {
    const expectedRoute = expectedRouteFromRule(routingRulesFromForm([draftRule])[0]);
    const cleanInput = removeEmptyRouteInput(draftSample);
    templates.push({
      id: 'current_new_rule',
      label: 'Current New Rule',
      name: `${draftRule.id} fixture`,
      description: 'The sample from the new-rule draft should match the new appended rule.',
      input: cleanInput,
      expected_route: expectedRoute,
      notes: `Fixture library coverage for new rule ${draftRule.id}.`,
      idempotency_key: routingFixtureTemplateIdempotencyKey(profilePath, `current_new_rule:${draftRule.id}`, cleanInput, expectedRoute),
    });
  }

  return templates;
}

function matchesPrimitive(ruleValue: unknown, sampleValue: unknown): boolean {
  if (sampleValue === undefined || sampleValue === '') return false;
  if (Array.isArray(ruleValue)) return ruleValue.some((value) => matchesPrimitive(value, sampleValue));
  if (typeof ruleValue === 'boolean') return sampleValue === ruleValue;
  return String(ruleValue) === String(sampleValue);
}

function routingRuleMatchesSample(rule: CompanyRoutingRule, sample: RouteResolutionInput): boolean {
  const match = rule.match || {};
  for (const [key, value] of Object.entries(match)) {
    if (key === 'any_text_patterns') {
      const text = String(sample.text || '');
      if (!Array.isArray(value) || !value.some((pattern) => {
        try {
          return new RegExp(String(pattern), 'i').test(text);
        } catch {
          return false;
        }
      })) {
        return false;
      }
      continue;
    }

    if (!matchesPrimitive(value, sample[key as keyof RouteResolutionInput])) return false;
  }
  return true;
}

function previewNewRoutingRule(
  form: NewRoutingRuleFormState,
  profile: ActiveCompanyProfile,
  currentForm: RoutingRuleFormState[]
): { message: string } | null {
  const sample = newRuleSampleFromForm(form);
  if (Object.keys(sample).length === 0) return null;

  const draftForm = routingRuleFormStateFromNewRule(form);
  if (!draftForm.id) return { message: 'Add a rule ID before previewing.' };

  const draftRules = routingRulesFromForm([...currentForm, draftForm]);
  const draftRule = draftRules[draftRules.length - 1];
  const firstMatch = draftRules.find((rule) => routingRuleMatchesSample(rule, sample));
  const newRuleMatches = routingRuleMatchesSample(draftRule, sample);

  if (!firstMatch) {
    return { message: 'No rule matches this sample. The default routing policy would handle it.' };
  }
  if (firstMatch.id === draftRule.id) {
    const queue = profile.support_structure?.queues.find((candidate) => candidate.id === firstMatch.route_to.queue_id);
    return { message: `New rule wins and routes to ${queue?.name || firstMatch.route_to.queue_id} at ${firstMatch.route_to.priority.toUpperCase()}.` };
  }
  if (newRuleMatches) {
    return { message: `${firstMatch.id} matches earlier, so it would win before this new appended rule.` };
  }
  return { message: `${firstMatch.id} routes this sample. The new rule does not match it.` };
}

function thresholdKeyFromPolicyField(field: string): keyof AgentOpsReleasePerformanceThresholds | null {
  const raw = field.startsWith('release_performance_thresholds.')
    ? field.slice('release_performance_thresholds.'.length)
    : field;
  return THRESHOLD_FIELDS.some((item) => item.key === raw)
    ? raw as keyof AgentOpsReleasePerformanceThresholds
    : null;
}

function formatPolicyField(field: string): string {
  if (field.startsWith('routing_policy.')) {
    return field.slice('routing_policy.'.length).replaceAll('_', ' ');
  }
  const thresholdKey = thresholdKeyFromPolicyField(field);
  return thresholdKey || field.replaceAll('_', ' ');
}

function thresholdFieldLabel(field: string): string {
  const thresholdKey = thresholdKeyFromPolicyField(field);
  if (thresholdKey) return THRESHOLD_FIELDS.find((item) => item.key === thresholdKey)?.label || formatPolicyField(field);
  const routingRuleMatch = field.match(/^routing_rules\.([^.]+)\.(.+)$/);
  if (routingRuleMatch) {
    const [, ruleId, ruleField] = routingRuleMatch;
    if (ruleField === 'added') return `${ruleId} added rule`;
    if (ruleField === 'removed') return `${ruleId} removed rule`;
    if (ruleField === 'description') return `${ruleId} description`;
    if (ruleField === 'match') return `${ruleId} match conditions`;
    return `${ruleId} ${ruleField.replace('route_to.', '').replaceAll('_', ' ')}`;
  }
  if (field === 'routing_policy.default_queue_id') return 'Default queue';
  if (field === 'routing_policy.default_sla_policy_id') return 'Default SLA';
  if (field === 'routing_policy.default_priority') return 'Default priority';
  if (field === 'routing_policy.default_allowed_action_class') return 'Default action class';
  if (field === 'routing_policy.engineering_investigation_queue_id') return 'Engineering queue';
  if (field === 'routing_policy.engineering_sla_policy_id') return 'Engineering SLA';
  if (field === 'routing_policy.billing_review_queue_id') return 'Billing queue';
  if (field === 'routing_policy.privacy_security_queue_id') return 'Privacy/security queue';
  if (field === 'routing_policy.urgent_sla_policy_id') return 'Urgent SLA';
  if (field === 'routing_policy.customer_reply_delivery_mode') return 'Reply delivery mode';
  if (field === 'routing_policy.auto_engineering_handoff_enabled') return 'Auto engineering handoff';
  return formatPolicyField(field);
}

function formatPolicyValue(field: string, value: SupportConfigPolicyValue): string {
  if (typeof value === 'boolean') return value ? 'Enabled' : 'Disabled';
  if (value === null || value === '') return 'None';
  const thresholdKey = thresholdKeyFromPolicyField(field);
  if (!thresholdKey || typeof value !== 'number') return String(value);
  if (thresholdKey === 'latency_ms') return `${value} ms`;
  if (thresholdKey === 'min_baseline_reports' || thresholdKey === 'min_current_reports' || thresholdKey === 'min_reviewed_reports') {
    return String(value);
  }
  return `${value}%`;
}

function rollbackPreviewChanges(record: SupportConfigPolicyAuditRecord): SupportConfigPolicyChange[] {
  if (record.action !== 'publish') return [];
  return record.validation.changes.map((change) => ({
    field: change.field,
    before: change.after,
    after: change.before,
  }));
}

function policyAuditKey(record: SupportConfigPolicyAuditRecord): string {
  return record.action === 'publish' ? `publish:${record.publish_id}` : `rollback:${record.rollback_id}`;
}

function policyAuditTitle(record: SupportConfigPolicyAuditRecord): string {
  return record.action === 'publish'
    ? `Publish ${record.publish_id}`
    : `Rollback ${record.publish_id}`;
}

function policyAuditBadgeClass(action: SupportConfigPolicyAuditRecord['action']): string {
  return action === 'publish'
    ? 'border border-success/30 bg-success/10 text-success'
    : 'border border-warning/30 bg-warning/10 text-warning';
}

function policyHasRoutingBehaviorChanges(validation: SupportConfigPolicyValidation): boolean {
  return validation.changes.some((change) => (
    change.field.startsWith('routing_rules.') ||
    change.field.startsWith('routing_policy.')
  ));
}

function formatProfileIntegrityError(error: string): string {
  return error.replace(/^profile_integrity\./, '').replaceAll('_', ' ');
}

function formatProfileDate(value: string): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

function PolicyDiffPreview({
  title,
  subtitle,
  changes,
  emptyText,
  tone = 'default',
}: {
  title: string;
  subtitle: string;
  changes: SupportConfigPolicyChange[];
  emptyText: string;
  tone?: 'default' | 'warning';
}) {
  const wrapperClass = tone === 'warning'
    ? 'border-warning/30 bg-warning/5'
    : 'border-card bg-background';

  return (
    <div className={`mt-3 rounded-lg border p-3 ${wrapperClass}`}>
      <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="text-xs font-semibold text-text-secondary">{title}</div>
          <p className="text-[11px] text-text-muted">{subtitle}</p>
        </div>
        <span className="text-[11px] text-text-muted">{changes.length} change{changes.length === 1 ? '' : 's'}</span>
      </div>
      {changes.length > 0 ? (
        <div className="mt-3 space-y-2">
          {changes.map((change) => (
            <div key={`${title}:${change.field}`} className="grid gap-2 rounded-md border border-card bg-surface px-3 py-2 text-xs sm:grid-cols-[1fr_88px_88px]">
              <div className="font-medium text-text">{thresholdFieldLabel(change.field)}</div>
              <div>
                <span className="block text-[10px] uppercase text-text-muted">Before</span>
                <span className="text-text-secondary">{formatPolicyValue(change.field, change.before)}</span>
              </div>
              <div>
                <span className="block text-[10px] uppercase text-text-muted">After</span>
                <span className="font-medium text-text">{formatPolicyValue(change.field, change.after)}</span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs text-text-muted">{emptyText}</p>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-lg border border-card bg-surface px-3 py-2">
      <div className="text-sm font-semibold">{value}</div>
      <div className="text-[11px] text-text-muted">{label}</div>
    </div>
  );
}

function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
}) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-text-secondary">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-lg border border-card bg-background px-3 py-2 text-sm"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ConfigPanel({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="bg-surface border border-card rounded-xl p-4">
      <h2 className="font-semibold mb-3">{title}</h2>
      <div className="flex flex-wrap gap-2">
        {items.map((item) => (
          <span key={item} className="rounded-md border border-card bg-surface px-2 py-1 text-xs text-text-secondary">
            {item}
          </span>
        ))}
      </div>
    </section>
  );
}
