# Support Engine

Portable profile-driven AI support-agent engine.

The engine turns customer messages and diagnostics into structured triage reports,
safe reply drafts, routing decisions, eval evidence, observability records, and
guarded engineering handoff artifacts.

## Local Setup

```bash
cd packages/support-engine
npm install
cp .env.example .env
npm run typecheck
npm test
```

Configure a local or hosted model provider in `.env`:

```bash
TRIAGE_LLM_BASE_URL=https://ollama.com
TRIAGE_LLM_API_KEY=<your-local-model-provider-key>
TRIAGE_LLM_MODEL=glm-5.1:cloud
TRIAGE_LLM_MAX_TOKENS=1800
```

## Main Commands

```bash
npm run triage
npm run triage:json
npm run eval:triage
npm run eval:conversation
npm run eval:safety
npm run eval:engineering
npm run validate:profiles
npm run validate:knowledge
npm run check:product-readiness
```

## Package Map

```text
agent-core/       Portable schemas, contracts, and manual triage rubric
context/          Legacy/simple prompt reference
evals/            Ground-truth support, safety, conversation, and engineering datasets
knowledge/        Project knowledge packs and manifests
profiles/         Project/company support profiles
src/              Runtime, policy engine, eval runners, retrieval, observability, engineering lanes
```

## Profiles

`profiles/example-mobile.profile.json` is the default mobile-app profile used for local demos.
`profiles/example-saas.profile.json` proves the same core can run against a different product profile.

## Safety Boundary

- Live automation is fail-closed by default.
- Customer replies are drafted separately from internal notes.
- Billing, account, privacy, refund, deployment, and PR actions require explicit gates.
- Local `local-*` artifacts are ignored and should not be published.
- Evals and tests use synthetic cases.
