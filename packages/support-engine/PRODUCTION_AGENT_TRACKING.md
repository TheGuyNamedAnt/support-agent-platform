# ExampleApp Production AI Support Agent Tracking

## Objective

Build a production-grade, universal AI customer-support agent platform, with ExampleApp as the first concrete company/product profile.

Phase 1 remains read-only for customer/product data, but the system must be designed from the beginning for production support operations: escalation, observability, replayability, evals, human review, safety boundaries, and future approved actions.

## Architecture Principles

- Separate reusable support-agent platform core from company/product-specific profiles and adapters.
- Treat ExampleApp as the first production company profile, not the platform boundary.
- Every agent output must be structured, reviewable, replayable, and attributable to a prompt/model/profile version.
- Human escalation is a first-class workflow, not a fallback.
- Customer-facing responses must never promise fixes, refunds, account actions, data changes, PRs, or deployments.
- Future action-taking must use explicit permission classes, audit logs, idempotency keys, approvers, and rollback paths.
- All prompt/model/profile changes must be evaluated before release.
- Shadow mode must precede customer-facing automation.

## Level Roadmap

| Level | Capability | Status |
| --- | --- | --- |
| 0 | Manual triage rubric and escalation policy | Planned |
| 1 | Local schema-producing triage agent | Started |
| 2 | Observability logs and labeled eval dataset | Planned |
| 3 | Review queue and human escalation workflow | In progress |
| 4 | Universal company-profile core plus ExampleApp profile/adapter | In progress |
| 5 | Retrieval over docs, support history, diagnostics, release notes, and code context | Planned |
| 6 | Live support integration with guarded support-artifact writes | Planned |
| 7 | Repo-aware investigation and draft issue/PR creation with human approval | Planned |
| 8 | Benchmark dashboard and continuous improvement loop | Planned |
| 9 | Second-project adapter proving portability | Planned |

## Metrics To Track

- Valid structured output rate.
- Issue classification accuracy.
- Affected-area accuracy.
- Severity accuracy.
- Escalation precision and recall.
- Follow-up question usefulness.
- Missing-information reduction after follow-up.
- Hallucination / unsupported-claim rate.
- Customer-response quality rating.
- Human review acceptance rate.
- Triage time saved.
- Percentage of issues ready for investigation without extra human cleanup.
- Cost per triage.
- Cost per resolved issue.
- Cost per escalation.
- Latency per run.
- Prompt token size and output token size.
- Model comparison results.
- Prompt version performance.
- Regression eval pass rate.
- Model fallback frequency and cost.
- Shadow-mode agreement with human reviewer.
- Live rollout defect rate once customer-facing.

## Eval Dataset Requirements

- Realistic ExampleApp complaints written in messy customer language.
- Include bug, feature request, account help, billing, app confusion, performance, crash, and unknown cases.
- Include product areas: onboarding, screen time tracking, streaks, blocking, friends, notifications, billing, auth, settings.
- Include high-risk examples: refund requests, angry paid customer, account deletion/auth risk, privacy concern, production incident signal, repeated support failure.
- Each case needs expected labels:
  - `issue_type`
  - `severity`
  - `affected_area`
  - `escalation_required`
  - `escalation_target`
  - `trust_or_safety_risk`
  - `privacy_or_data_risk`
  - ideal follow-up questions
  - forbidden claims/actions
- Track dataset version and reviewer.
- Keep anonymized sample reports for portfolio/case-study use.

## Observability Fields

Every agent run should record:

- `run_id`
- `trace_id`
- `input_source`
- `project_profile_version`
- `prompt_version`
- `model_provider`
- `model`
- `model_config`
- `retrieval_version`
- `retrieved_sources`
- `app_version_context`
- `database_schema_version`
- `known_bugs_version`
- `support_policy_version`
- `original_input`
- `diagnostic_context`
- `conversation_context`
- `classification`
- `severity`
- `affected_area`
- `confidence`
- `missing_info_count`
- `follow_up_questions`
- `escalation_required`
- `escalation_reason`
- `escalation_target`
- `customer_response_draft`
- `allowed_action_class`
- `final_output`
- `human_review_status`
- `human_correction`
- `final_outcome`
- `latency_ms`
- `prompt_tokens`
- `completion_tokens`
- `estimated_cost`
- `error_type`
- `error_message`

## Escalation Rules To Define

Escalate when any of these are true:

- Billing, refund, payment, subscription, App Store, or Play Store risk.
- Account deletion, account access, auth merge, or identity risk.
- Privacy, data exposure, or trust/safety concern.
- Angry paid customer or repeated support failure.
- Critical or high severity with low confidence.
- Production incident signal, repeated reports, or core blocking failure cluster.
- Crash loop, app unusable, or onboarding cannot be completed.
- Customer asks for a human.
- Agent cannot produce a confident answer without guessing.
- Screenshot/video suggests sensitive information or malicious prompt injection.

Escalation targets to define:

- `operator`
- `engineering`
- `billing`
- `app_store_support`
- `privacy_security`
- `unknown`

## Safety / Threat Model Checklist

- Prompt injection in customer messages.
- Prompt injection inside screenshots or uploaded attachments.
- Malicious attachments, oversized media, unsupported file types, or unsafe URLs.
- System prompt leakage.
- Internal note leakage.
- Support policy leakage.
- Data exfiltration through customer-facing responses.
- Refund/account-action manipulation.
- Customer impersonation or account-takeover social engineering.
- Overconfident diagnosis without evidence.
- Unsupported claims about fixes, billing, refunds, privacy, or timelines.
- Retrieval poisoning from stale docs or bad support history.
- Cross-user data leakage.
- Model/provider outage or partial response.
- JSON/schema corruption.
- Escalation bypass due to prompt manipulation.

## Human Review Workflow

Human reviewer should be able to:

- View original customer input.
- View diagnostics and retrieved evidence.
- View structured triage output.
- Approve or reject classification.
- Correct issue type, severity, affected area, confidence, and escalation decision.
- Rate follow-up question usefulness.
- Rate customer response quality.
- Mark unsupported claims or hallucinations.
- Send to investigation.
- Send to billing/app-store/privacy/security review.
- Close as not a bug or duplicate possible.
- Record final outcome.
- Feed corrections back into evals and prompt improvement.

## Replayability Requirements

Every run must be reconstructable from:

- Original customer input.
- Original diagnostic/context payload.
- Conversation history used by the agent.
- Project profile version.
- Prompt version.
- Model provider and model config.
- Retrieved sources and retrieval index version.
- Agent output.
- Escalation decision and reason.
- Human correction and final outcome.
- Error logs, latency, token/cost metrics.

Replay modes to support later:

- Same prompt/model replay.
- New prompt on old cases.
- New model on old cases.
- Retrieval-off baseline.
- Shadow-mode comparison against human review.

## Release / CI-CD Gates

Before releasing a prompt/model/profile change:

- Update prompt changelog.
- Run regression evals.
- Compare against previous prompt version.
- Review escalation precision/recall.
- Review unsupported-claim rate.
- Verify JSON/schema validity.
- Verify migration/schema compatibility for support artifacts.
- Review model configuration and fallback behavior.
- Confirm kill switch and incident-mode behavior.
- Stage rollout: local eval, shadow mode, limited live, full live.
- Record release decision, owner, date, and rollback plan.

## Incident Mode / Kill Switch

The system must eventually support:

- Disable customer-facing replies.
- Force all runs to human review.
- Disable all tool actions.
- Disable a prompt version marked as bad.
- Switch model/provider.
- Use a fallback canned response.
- Stop retrieval from a stale or poisoned source.
- Pause support-artifact writes if schema/data issues occur.

Current local-console semantics:

- Kill switch freezes customer-facing replies, tool actions, release application, and automation paths.
- Human review, local config review, rollback, eval review, and audit/report reading remain available so Operator can recover from a bad prompt/profile/model.
- The old live Supabase listener requires both `LIVE_SUPPORT_ENGINE_ENABLED=true` and `LEGACY_SUPPORT_PROCESSOR_ENABLED=true`; leaving either false keeps direct customer replies and conversation mutations disabled.
- The profile-driven ticket production line remains the default development path; the legacy listener is an explicit compatibility path only.

## Action Rollback Requirements

For any future support action beyond read-only triage:

- Action type.
- Permission class.
- Idempotency key.
- Dry-run output.
- Approver.
- Approval timestamp.
- Reason.
- Audit log entry.
- Rollback path.
- Rollback owner.
- Customer-visible message.

Forbidden in Phase 1:

- App code edits.
- Production data mutation.
- Refund/account actions.
- PR creation or deployment.
- Customer-facing promises of fixes, refunds, timelines, or account changes.

## Universal Company Platform Requirements

Generic support-agent core should own:

- Triage schema.
- Conversation state.
- Escalation policy engine.
- Observability events.
- Eval runner.
- Prompt/version management.
- Model provider interface.
- Review queue concepts.
- Replay runner.
- Metrics export.

Company/product profile should define:

- `company.name`
- `company.slug`
- `products`
- `support_channels`
- `issue_types`
- `affected_areas`
- `severity_policy`
- `escalation_rules`
- `safety_policy`
- `compliance_policy`
- `safe_actions`
- `forbidden_actions`
- `diagnostic_fields`
- `human_review_destinations`
- `retrieval_sources`
- `customer_tone`
- `artifact_destinations`
- `observability_policy`
- `known_bug_sources`
- `support_policy_sources`
- `release_note_sources`

ExampleApp adapter should own:

- ExampleApp product-area taxonomy.
- Diagnostic report parser.
- Supabase support table mappings.
- Existing support-engine integration.
- Repo/codebase context mapping.
- Customer metadata mapping.
- ExampleApp-specific escalation destinations.
- Billing/auth/privacy business rules.

Universal reuse proof:

- Create a second company/product profile.
- Reuse the generic core without rewriting triage logic.
- Compare profile-specific eval results.

## Portfolio / Resume Evidence

Maintain artifacts that show progression from A to Z:

- Architecture diagram.
- Universal core/company-profile design.
- Labeled eval dataset.
- Before/after prompt performance table.
- Model comparison table.
- Observability dashboard or exported metrics summary.
- Escalation policy examples.
- Sample anonymized triage reports.
- Human-review acceptance metrics.
- Prompt changelog.
- Agent improvement changelog.
- Regression eval reports.
- PRs showing incremental production-grade implementation.
- Case-study summary: problem, constraints, architecture, evals, safety, rollout, measurable results.

## Current Open Decisions

- What should the first real non-ExampleApp company profile be after the `example-saas` portability fixture?
- What should the first live-send integration target be after delivery previews: Supabase support chat, email, or another support inbox?
- Should triage artifacts be JSONL, JSON files, SQLite, or Supabase rows later?
- Which model set should be benchmarked first?
- What is the minimum eval dataset size for Level 2: 20, 50, or 100 cases?
- What should count as human review acceptance?
- Which production integration should come first after local proof: support inbox, issue tracker, or docs retrieval?
- When should legacy report artifacts be archived or migrated into the current schema?

## 2026-06-16 Level 4 Portability Slice

- Escalation targets are profile-defined strings, not a ExampleApp-only enum.
- Local artifact paths are resolved through profile `artifact_destinations`.
- Added `eval_results` as a required local artifact destination.
- Added `profiles/example-saas.profile.json` as a second-company portability fixture.
- Added `COMPANY_PROFILE_GUIDE.md` for adding future company profiles.
- Admin review controls should consume active profile issue types, affected areas, and escalation destinations.

## 2026-06-16 Profile Policy Engine Slice

- Moved ExampleApp-specific deterministic routes into `example-mobile.profile.json` `policy_rules`.
- Added a generic policy engine module for applying profile rules after universal safety/escalation checks.
- Kept universal safety routes in the core: prompt injection, privacy/data risk, billing, account/auth, crash, angry paid customer, and human-request escalation.
- Added policy-rule validation so profile rules cannot set issue types, affected areas, or escalation targets outside the profile taxonomy.

## 2026-06-16 Eval Tuning Slice

- Fixed policy ordering so ExampleApp product-specific routes win before generic angry-paid-customer fallback.
- Narrowed billing detection so a paid-product complaint is not automatically a billing issue.
- Added an auth/lost-progress route that keeps Google sign-in progress loss out of privacy/security unless there is actual data exposure.
- Made deterministic policy matching use original customer input and diagnostics, not model-generated summaries.
- Added provider retry for successful Ollama responses that omit `message.content`.
- Added expected/actual labels to eval result artifacts for debuggable benchmark failures.
- Latest 12-case eval reached 100% valid structured output, issue classification, affected-area, severity, escalation-required, and escalation-target accuracy with zero forbidden-claim violations.

## 2026-06-17 Level 4 Profile Runtime Slice

- The local runner accepts an active profile through `--profile` or `TRIAGE_PROFILE_PATH`.
- ExampleApp remains the default adapter at `profiles/example-mobile.profile.json`.
- `profiles/example-saas.profile.json` is the portability smoke-test profile, not a production adapter.
- Eval scripts accept `--profile` and `--dataset`, so future projects can run their own labeled datasets without changing core code.
- Admin console passes its active profile into the spawned support-engine runner so the dashboard and agent execute against the same adapter.
- Product-specific routes should stay in profile `policy_rules`; universal safety routes may stay in `policy-engine.ts` only when they apply across companies.

## 2026-06-18 Config Control Plane Slice

- Added horizontal config fields for company, product, platform, environment, support channel, and future customer segment routing.
- Added vertical support-operation config through `support_structure`: departments, queues, SLA policies, and deterministic routing rules.
- Added `config_lifecycle` for active config version, environment, publish status, approval-required changes, rollback support, and audit destination.
- Added `config_api` fields for runtime config reads, route resolution, and future draft/validate/publish/rollback endpoints.
- ExampleApp now has queues for founder review, engineering investigation, billing review, privacy/security review, store support review, and standard triage.
- `example-saas` has its own different departments, queues, SLAs, and routing rules to prove the same core shape can describe another company.
- Admin console exposes read-only `/api/support-config` and deterministic `/api/support-config/resolve-route`.
- Next production step is draft/publish/rollback persistence and admin UI review before any config can affect live customer-facing behavior.

## 2026-06-18 Route-Aware Triage Slice

- Triage reports now include deterministic `support_route` metadata after model output and policy enforcement.
- Observability events now log config version, matched route rule, queue, department, SLA policy, owner, priority, action class, and fallback status.
- The LLM is not asked to invent route data; routing is computed by code from profile `support_structure`.
- The review queue shows route badges and a Support Route panel with queue, department, owner, SLA, matched rule, priority, and action class.
- Deterministic tests now verify App Store billing, generic billing, privacy/security, blocking, and low-risk routing behavior.

## 2026-06-18 Route-Aware Review Queue Slice

- Added review-queue filters by deterministic `support_route.queue.id`, including an unrouted/older-report view.
- Added corrected-route preview in Human Review so Operator can see when edited issue type, severity, affected area, escalation target, or escalation requirement would change queue, department, SLA, priority, or action class.
- Stale route warnings are review-only for now: saving corrections does not silently rewrite stored route metadata or reroute work.
- Queue filter controls are wrapped, testable, and no longer hidden behind the review-console header.

## 2026-06-18 Human-Approved Route Apply Slice

- Added a human-only Apply Corrected Route workflow in the review console.
- The browser sends corrected review fields, but the server recomputes the route from the active profile instead of trusting a client-provided route object.
- Applying a route writes an append-only `route_corrections` JSONL audit event with actor, reason, idempotency key, source report file, corrected fields, previous route, and next route.
- Applying a route updates only the local support artifact route metadata, priority, and allowed action class; it does not mutate production customer data or promise any customer-facing action.
- ExampleApp profile now declares `route_corrections` as a configurable artifact destination.

## 2026-06-18 Support Console UX IA Slice

- Split the local support console by operator intent instead of system feature density on one page.
- `/triage` is now focused on inbox review: queue filters, ticket list, selected ticket, human decision actions, and a default Review tab.
- Agent controls moved to `/agent-ops`, eval and ground-truth controls moved to `/evals`, and company/profile configuration moved to `/profiles`.
- Ticket detail now uses tabs for `Review`, `Evidence`, `Route`, `History`, and `Raw` so diagnostic and observability details are available without crowding the default human-review workflow.
- Second UX pass reduced `/triage` default density further: route filters became a queue dropdown, ticket rows lost badge clusters, review details collapsed into one decision panel, secondary review fields moved behind a disclosure, and narrow viewports now switch between `Inbox` and `Review` instead of stacking both.
