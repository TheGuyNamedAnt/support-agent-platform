# iOS Billing Entitlements And Free Days Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: ios
source_paths:
- app/lib/services/billing_service.dart
- app/lib/providers/billing_provider.dart
- app/ios/Runner/IOSBillingPlugin.swift
- supabase/functions/apple-asn/index.ts
- supabase/functions/apply-free-days-ios/index.ts
- supabase/functions/entitlement/index.ts

## What iOS Billing Does

iOS billing uses StoreKit/App Store purchase state, Apple-signed transaction data, App Store Server Notifications, ExampleApp entitlement checks, and original transaction IDs for subscription-linked actions.

## iOS Free Days

iOS free-day application can use Apple's Extend Subscription Renewal Date API when eligible. Apple limits extension requests to 1-90 days per request and two extensions per customer in a rolling 365-day window. ExampleApp can reserve ledger state while waiting for Apple confirmation and may surface an in-flight state if confirmation is ambiguous.

## Diagnostics To Ask For

Capture App Store subscription status, ExampleApp subscription status, restore result, original platform, free days pending/applied, error message, whether Apple says renewal was extended, app version, iOS version, approximate time, and whether the user recently changed Apple ID or ExampleApp account.

## Support Response Boundary

The agent must not promise refunds, cancellations, free-day restoration, App Store extension, or entitlement correction. It may explain that iOS billing/free-day changes require App Store plus ExampleApp entitlement review.

## Escalation Rules

Escalate refund requests, charged-but-not-premium reports, restore failures, Apple extension errors, in-flight free-day reservations, 90-day limit issues, two-extension/year issues, Apple ID/account mismatch, and paid AI access failures.
