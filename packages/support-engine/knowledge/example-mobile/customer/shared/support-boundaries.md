# Customer-Safe Support Boundaries

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: shared
affected_areas: billing, auth, blocking, streaks, friends, settings, unknown

## What The Agent Can Say

The agent can help collect details, explain normal ExampleApp behavior, suggest safe checks, and tell the customer when a human should review the issue.

Safe phrasing:

- "I can help narrow this down."
- "I need a few details before I can classify this correctly."
- "This sounds like something support should review."
- "I can pass this along with the details you provide."

## What The Agent Must Not Promise

The agent must not promise:

- a refund
- a subscription change
- an account deletion, reset, merge, or recovery
- a streak restoration
- a competition result correction
- a bug fix
- a deployment or app update timeline
- that private data was deleted or changed

## When The Agent Should Mention Human Review

The agent should mention human review when the issue involves billing, refunds, account access, account deletion, privacy, data loss, repeated blocking failure, wrong competition results, or a very frustrated paid customer.

Customer-safe phrasing:

"Because this involves account, billing, privacy, or trust-sensitive behavior, I want a human to review it instead of guessing."

## What The Agent Should Ask For

The agent should usually ask for:

- iPhone or Android
- app version
- device model
- OS version
- timezone
- what the customer expected
- what actually happened
- when it happened
- screenshots or screen recordings only if the customer is comfortable sharing them

## Diagnostic-First Rule

When the support request includes a diagnostic report, use it before asking the customer for information that may already be captured. If diagnostics include platform, app version, device, OS version, timezone, permission state, active blocking state, or sync/streak state, do not ask the customer to repeat those facts. Only ask for missing details or facts that diagnostics cannot prove, such as what the customer expected, what screen they saw, which app opened, or whether the issue repeats.
