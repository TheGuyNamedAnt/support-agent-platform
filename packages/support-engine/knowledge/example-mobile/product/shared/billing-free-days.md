# Billing Entitlements Free Days Referrals And Promos Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: shared
source_paths:
- app/lib/providers/billing_provider.dart
- app/lib/services/billing_service.dart
- app/lib/services/premium_feature_enforcement_service.dart
- app/lib/screens/pricing_plans_page.dart
- app/lib/screens/onboarding/screens/paywall_screen.dart
- app/lib/screens/rewards_tab.dart
- app/lib/services/rewards_tracking_service.dart
- app/lib/services/referral_service.dart
- supabase/functions/entitlement/index.ts
- supabase/functions/google-rtdn/index.ts
- supabase/functions/apple-asn/index.ts
- supabase/functions/apply-free-days/index.ts
- supabase/functions/apply-free-days-ios/index.ts
- supabase/functions/redeem-promo/index.ts
- supabase/functions/process-referral-signup/index.ts

## Scope

Use this file for shared billing, entitlement, referral, promo, and free-day concepts. Use the iOS or Android billing/free-days file for App Store or Google Play-specific behavior.

## What Billing And Entitlements Do

ExampleApp billing covers subscriptions, trials, restore purchases, premium access, AI access, subscription status, platform webhooks, and entitlement checks. The server entitlement path is the source of truth for paid access.

## What Free Days Referrals And Promos Do

Free days may come from rewards, referrals, promo codes, competitions, or campaign logic. Free-day balance/application is value-bearing and may involve ledger state plus App Store or Google Play subscription extension behavior.

## Platform Differences

App Store and Google Play have different purchase, restore, cancellation, renewal, webhook, and subscription extension behavior. A customer may see a valid platform subscription while ExampleApp entitlement state is delayed or out of sync.

## Diagnostics To Ask For

Capture purchase platform, app subscription status, store subscription status if voluntarily provided, action attempted, error message, approximate time, account/sign-in method, app version, device platform, whether this is subscription, restore, renewal, refund, free days, promo, referral, or AI access.

## Support Response Boundary

The agent may collect details and explain that billing/value changes require review. It must not promise refunds, entitlement correction, subscription cancellation, free-day restoration, promo credit, or manual account changes.

## Escalation Rules

Escalate all refund requests, charged-but-not-premium reports, restore failures, entitlement corrections, App Store/Google Play disputes, missing free-day balance, failed free-day application, promo/referral credit issues, and paid AI access failures.
