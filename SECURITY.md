# Security Policy

This repository is local-first demo infrastructure for a portable support-agent
platform. It must not contain production credentials, private app source code,
real customer tickets, or live support data.

## Reporting

Do not open a public issue for a vulnerability that includes secrets, private
data, exploit details, or account-access risk. Contact the repository owner
privately first.

## Expected Boundaries

- `.env` files are ignored and must stay local.
- `packages/support-engine/local-*` directories are generated artifacts and must
  not be committed.
- Customer data in examples must be fake or anonymized.
- Tool actions, customer replies, refunds, account actions, PR creation, and
  deployment are disabled unless an adopter wires them into their own guarded
  environment.
- Provider API keys must be supplied through environment variables only.

## Pre-Publish Security Check

Run these before pushing:

```bash
npm run check
rg -n "[s]k_live|[s]k_test|PRIVATE KEY|[T]RIAGE_LLM_API_KEY=.{8,}" .
git status --short
```
