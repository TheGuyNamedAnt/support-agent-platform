# Company Profile Guide

## Purpose

The support agent core should work for a company, product, or support operation without rewriting the core triage logic. ExampleApp is the first real profile. `profiles/example-saas.profile.json` is a portability fixture.

## Core Contract

The generic core owns:

- Triage report schema.
- Prompt and model provider interface.
- Conversation-to-report flow.
- Escalation policy inputs.
- Observability event shape.
- Eval runner.
- Human review and investigation handoff concepts.
- Artifact destination lookup.

The company profile owns:

- Company and product identity.
- Issue types and affected areas.
- Severity policy.
- Escalation rules and destinations.
- Product-specific policy rules for deterministic fallback routing.
- Safe and forbidden actions.
- Diagnostic fields.
- Retrieval sources.
- Retrieval planning rules: platform patterns, affected-area patterns, high-risk patterns, and source groups.
- Knowledge manifest path.
- Customer-safe macros.
- Support structure: departments, queues, SLA policies, and deterministic routing rules.
- Config lifecycle: active config version, environment, publish status, approval requirements, rollback support, and audit destination.
- Config API contract: runtime read endpoint, route-resolution endpoint, and future draft/publish/rollback endpoints.
- Customer tone.
- Local or production artifact destinations.
- Safety, compliance, and observability policy.

## Horizontal And Vertical Configuration

Horizontal configuration lets the same support-agent core run across different companies, products, platforms, environments, support channels, regions, and customer segments.

Vertical configuration lets one company route tickets through its internal operating model:

- `departments`: who owns a class of work, such as engineering, billing, privacy/security, or founder support.
- `queues`: where tickets wait for review or investigation.
- `sla_policies`: how quickly a response, review, or escalation should happen.
- `routing_rules`: deterministic rules that map a triage result to a queue, department, owner, priority, SLA, and allowed action class.
- `config_lifecycle`: how profile versions are approved, published, audited, and rolled back.
- `config_api`: how the runtime reads config and how future admin tools will validate, publish, and roll back drafts.

The LLM can propose issue type, affected area, severity, and escalation. The routing layer should deterministically decide where the ticket goes.

## Required Artifact IDs

The current local runner and admin console expect these destination IDs:

- `triage_reports`
- `observability`
- `eval_results`
- `human_reviews`
- `investigation_queue`
- `ground_truth_labels`

Each destination can point to a local path now and later to a database, queue, issue tracker, or warehouse adapter.

## Adding A Company

1. Copy `profiles/example-saas.profile.json`.
2. Change `company`, `products`, `issue_types`, `affected_areas`, and policies.
3. Keep `unknown` in `issue_types` and `affected_areas`.
4. Define human review destinations as company-specific strings.
5. Add `policy_rules` only for deterministic routes that are specific to this company/product.
6. Add `retrieval_planning` so the generic core can infer platform, affected area, source IDs, and high-risk retrieval needs without product-specific code.
7. Add `customer_macros` for approved customer-safe response patterns.
8. Add `support_structure` with departments, queues, SLA policies, and routing rules.
9. Add `routing_fixture_coverage_requirements` for the route classes this profile must prove before route-policy release.
10. Add `routing_fixture_templates` for sample ticket fixtures that satisfy those coverage requirements in the admin fixture library.
11. Add `config_lifecycle` and `config_api` so the profile is ready for a production config-control plane.
12. Add a versioned knowledge manifest and source folders for the profile.
13. Keep Phase 1 actions read-only or support-artifact-only.
14. Validate with `npm run validate:profile -- profiles/your-company.profile.json`.
15. Select the profile in the admin Conversation Lab or point the admin app at it with `SUPPORT_ENGINE_PROFILE=profiles/your-company.profile.json`.

## Current Boundaries

- Phase 1 does not mutate production data.
- Phase 1 does not edit app code.
- Phase 1 does not promise refunds, account actions, fixes, PRs, or deployments.
- Escalation targets are now profile-defined strings.
- Product-specific fallback routing belongs in `policy_rules`, not in the generic agent core.
- Company operating-model routing belongs in `support_structure.routing_rules`, not in prompts.
- Required route coverage gates belong in `routing_fixture_coverage_requirements`, not in admin UI code.
- Route fixture templates belong in `routing_fixture_templates` and should reference a coverage gate with `coverage_requirement_id`.
- Product-specific retrieval routing belongs in `retrieval_planning`, not in the generic agent core.
- Customer-facing language patterns belong in `customer_macros`, while hard safety blocks remain enforced by code and policy rules.
- Severity, confidence, status, internal priority, review status, and allowed action class are still platform-level enums.

## Next Portability Work

- Add per-profile eval datasets.
- Add draft/publish/rollback persistence for the config API.
- Show support structure and route resolution in the admin review queue.
- Add profile-specific production retrieval adapters.
- Add a second real project profile after ExampleApp to prove reuse.
