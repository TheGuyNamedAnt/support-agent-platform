# Universal Company Support Agent Core

This folder defines reusable support-agent platform contracts that should stay company- and product-agnostic.

ExampleApp-specific details belong in `../profiles/example-mobile.profile.json` as the first company profile, not inside the generic core contracts.

## Core Responsibilities

- Triage report schema.
- Company profile schema.
- Observability event schema.
- Model provider contract.
- Eval dataset format.
- Prompt and model version tracking.
- Human review and escalation concepts.

## Adapter Responsibilities

- Product issue taxonomy.
- Product affected areas.
- Diagnostics parsing.
- Support storage/table mappings.
- Retrieval source mappings.
- Human escalation destinations.
- Product-specific safety and business rules.

## Active Profile Selection

ExampleApp remains the default profile, but the core runner is profile-driven:

```bash
npm run triage -- --profile profiles/example-saas.profile.json "Customer complaint text"
npm run eval:triage -- --profile profiles/example-mobile.profile.json --dataset evals/example-mobile-support-v1.jsonl
npm run validate:profiles
```

The admin console process should pass the same active profile into the support-engine runner through `TRIAGE_PROFILE_PATH`. New products should add a profile in `profiles/*.profile.json` and keep product-specific policy rules there instead of adding hardcoded product routes to the core.

## Current Files

- `contracts/project-profile.schema.json` - validates universal company support-agent profile configuration.
- `contracts/triage-report.schema.json` - validates structured agent output.
- `contracts/observability-event.schema.json` - validates replayable run logs.
- `contracts/model-provider.contract.md` - model-provider interface requirements.
