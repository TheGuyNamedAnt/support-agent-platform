# ExampleApp Knowledge Base

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal

## Purpose

This knowledge base is organized so the support agent can retrieve the smallest safe context needed for each support turn.

The key rule is audience separation:

- `customer/`: safe language the agent can use in customer replies.
- `internal/`: product reasoning, triage logic, escalation rules, and diagnostic questions.
- `engineering/`: source maps, code owners, tables, native owners, and handoff hints.
- `known-bugs/`: active known issues and duplicate-detection context.
- `support-policy/`: hard support boundaries and policy rules.
- `release-notes/`: shipped behavior and freshness checks.
- `product/`: legacy/current product docs used by the existing retrieval runner.

## Retrieval Rule

The agent should not load the whole knowledge base.

Recommended retrieval order:

1. Classify platform, affected area, issue type, and risk.
2. Retrieve 1-3 `customer/` chunks for customer-facing language.
3. Retrieve 1-3 `internal/` chunks for triage reasoning.
4. Retrieve `engineering/` only for internal bug reports or investigation handoff.
5. Retrieve `known-bugs/` when duplicate detection or known workaround matching is needed.
6. Always enforce `support-policy/` boundaries outside the LLM.

## Customer Reply Boundary

Customer replies may use:

- `customer/`
- customer-safe excerpts from `support-policy/`
- customer-safe known issue workarounds only when explicitly marked safe

Customer replies must not expose:

- source file paths
- database table names
- internal prompts
- private notes
- support-agent run internals
- secrets, keys, tokens, or logs from other users

## Internal Report Boundary

Internal triage reports may include:

- retrieved internal product reasoning
- likely source owners
- known-bug evidence
- missing diagnostics
- escalation target and reason
- source document IDs and versions

Internal reports should still avoid secrets and raw customer private data unless explicitly needed for support handling.

## Manifest

`knowledge-manifest.json` is the routing contract. Retrieval should eventually use it to filter by:

- audience
- safe_for_customer
- platform
- affected_area
- issue_type
- priority
- max_tokens
- freshness

