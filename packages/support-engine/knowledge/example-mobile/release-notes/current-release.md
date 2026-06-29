# Current Release Notes
version: 1.2.x-local-support-snapshot
last_updated: 2026-06-16
audience: customer

## Purpose
This local support snapshot gives the triage agent version-aware context for ExampleApp reports. It is not a substitute for App Store or Play Store release notes.

## Support-Relevant Areas
- Blocking and daily-limit reports should capture platform, app version, device, OS version, active block timing, and permission state.
- Screen-time tracking reports should capture whether the usage page is slow, wrong, empty, or stale.
- Friend accountability reports should capture both users' app versions, sign-in state, and last refresh time.
- Streak reports should capture configured daily limit, actual usage, timezone, and whether the customer is asking about policy or reporting a calculation bug.

## Customer-Facing Limits
The support agent can say it will pass a report to human review or engineering when escalation is required. It must not say a fix has shipped unless a release note explicitly says so.
