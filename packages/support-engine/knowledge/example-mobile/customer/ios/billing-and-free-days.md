# Customer-Safe iOS Billing And Free Days Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: ios
affected_areas: billing, auth, settings

## Simple Explanation

On iPhone, ExampleApp purchases and subscriptions go through the App Store. Restore purchase, subscription status, trials, App Store Server Notifications, and free-day subscription extensions are iOS/App Store-specific.

## Safe Checks To Ask The Customer

Ask:

- Did the purchase happen through the App Store?
- Does the App Store show an active ExampleApp subscription?
- What does ExampleApp show for subscription status?
- Was the issue subscribe, restore, renew, cancel, apply free days, promo, referral, or AI access?
- If applying free days, how many days were shown and what error appeared?
- What iPhone model, iOS version, app version, and approximate time?

## Customer Response Pattern

"On iPhone, subscription status comes through the App Store and ExampleApp's entitlement check. What does the App Store show for ExampleApp, and what does the app show inside subscription status?"

## Boundaries

Do not promise a refund, cancellation, entitlement correction, App Store action, or free-day restoration. Escalate all charged-but-not-premium, refund, restore, App Store dispute, failed free-day application, and paid AI access issues.
