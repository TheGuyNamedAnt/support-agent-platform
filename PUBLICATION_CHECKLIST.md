# Publication Checklist

Use this before making the repository public.

## Must Be True

- No `.env` files are tracked.
- No generated `local-*` artifacts are tracked.
- No private mobile app source code is included.
- No real support tickets, customer identifiers, screenshots, logs, or media are included.
- No provider API keys, Supabase keys, service-role keys, Telegram tokens, or OAuth secrets are included.
- Profiles use generic demo companies such as `example-mobile` and `example-saas`.
- Admin console points at `packages/support-engine` by default.
- Support-engine and admin-console checks pass.
- README states that this is source-visible portfolio code unless a license changes.

## Verification Commands

```bash
npm install
npm run check:engine
npm run check:admin
npm run check
rg -n "[B]reakAway|[B]reakaway|[b]reakaway|/Users/[^/]+|[s]k_live|[s]k_test|PRIVATE KEY|[T]RIAGE_LLM_API_KEY=.{8,}" .
git status --short
```

## Manual Review

- Review `packages/support-engine/profiles/*.profile.json`.
- Review `packages/support-engine/knowledge/**`.
- Review `packages/support-engine/evals/**`.
- Review `apps/admin-console/src/app/api/**` for local-only assumptions.
- Confirm any future live adapters are documented as optional integrations.

## Not Included

- Live production support integration.
- Real customer data.
- Private app code.
- Production database credentials.
- Automatic customer-facing sends.
- Automatic merge, deploy, refund, or account actions.
