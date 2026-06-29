# Support Agent Platform

Portable AI support-agent platform for production-shaped customer support workflows.

The repo contains two local-first packages:

- `packages/support-engine`: profile-driven support triage, policy gates, evals, observability artifacts, retrieval planning, and guarded engineering handoff.
- `apps/admin-console`: Next.js operator console for triage review, conversation lab, evals, knowledge, Agent Ops, stats, profiles, and engineering lanes.

This repo is separated from the original private app code. The included `example-mobile` and `example-saas` profiles are demo/project profiles, not live customer data.

## What This Is

- A reusable support-agent core.
- A configurable project/profile adapter system.
- A local admin console for reviewing agent decisions.
- A portfolio-grade example of evals, replayability, policy gates, escalation, safe replies, and engineering handoff.

## What This Is Not

- It is not connected to a live production app by default.
- It does not include private mobile app code.
- It does not ship real customer data, private support tickets, service accounts, or `.env` files.
- It does not send customer replies, refund users, mutate account data, merge PRs, or deploy code without explicit integration work.

## Quick Start

```bash
npm install
cp .env.example .env
cp packages/support-engine/.env.example packages/support-engine/.env
npm run check:engine
npm run check:admin
npm run dev
```

The admin console runs from `apps/admin-console` and reads local support-engine artifacts from `packages/support-engine`.

## Core Ideas

- The model proposes; deterministic code validates, blocks, routes, or escalates.
- Profiles define taxonomy, product areas, routing, SLAs, policies, safe actions, forbidden actions, and retrieval sources.
- Every run should be replayable from input, profile, prompt/model config, evidence, output, and human corrections.
- Customer-facing replies are separated from internal notes and gated before delivery.
- Engineering handoff is local and review-first by default.

## Repo Map

```text
apps/admin-console/        Operator UI and local API routes
packages/support-engine/   Support-agent runtime, profiles, evals, knowledge, docs
```

## Public Safety Notes

Before pushing this repo publicly:

```bash
git status --short
rg -n "[s]k_live|[s]k_test|[s]ervice_role|PRIVATE KEY|[T]RIAGE_LLM_API_KEY=.{8,}" .
npm run check
```

No generated `local-*` artifacts should be committed.

## License

No license is granted yet. Add a license before presenting this as open source. Without a license, this is source-visible portfolio code only.
