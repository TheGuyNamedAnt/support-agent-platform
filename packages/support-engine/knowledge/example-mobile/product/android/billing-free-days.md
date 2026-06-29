# Android Billing Entitlements And Free Days Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: android
source_paths:
- app/lib/services/billing_service.dart
- app/lib/providers/billing_provider.dart
- supabase/functions/google-rtdn/index.ts
- supabase/functions/apply-free-days/index.ts
- supabase/functions/entitlement/index.ts

## What Android Billing Does

Android billing uses Google Play purchase state, purchase tokens, Play Billing acknowledgement/restore behavior, Google Real-time Developer Notifications, ExampleApp entitlement checks, and Google Play API refresh.

## Android Free Days

Android free-day application uses Google Play subscription deferral. ExampleApp reserves a ledger row before calling Google Play, rolls the reservation back if deferral fails, and updates ledger/internal premium expiry after a successful deferral.

## Diagnostics To Ask For

Capture Google Play subscription status, ExampleApp subscription status, restore result, free days pending/applied, error message, app version, Android version, approximate time, whether Google Play shows the subscription under the same account, and whether the user recently changed Google account or ExampleApp account.

## Support Response Boundary

The agent must not promise refunds, cancellations, free-day restoration, Google Play deferral, or entitlement correction. It may explain that Android billing/free-day changes require Google Play plus ExampleApp entitlement review.

## Escalation Rules

Escalate refund requests, charged-but-not-premium reports, restore failures, Google Play deferral errors, reserved free-day rollback/in-flight issues, Play account mismatch, cross-account free-day restrictions, and paid AI access failures.
