# Customer-Safe Android Billing And Free Days Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: android
affected_areas: billing, auth, settings

## Simple Explanation

On Android, ExampleApp purchases and subscriptions go through Google Play. Restore purchase, subscription status, trials, Google Real-time Developer Notifications, and free-day subscription deferral are Android/Google Play-specific.

## Safe Checks To Ask The Customer

Ask:

- Did the purchase happen through Google Play?
- Does Google Play show an active ExampleApp subscription?
- What does ExampleApp show for subscription status?
- Was the issue subscribe, restore, renew, cancel, apply free days, promo, referral, or AI access?
- If applying free days, how many days were shown and what error appeared?
- What Android model, OS version, app version, and approximate time?

## Customer Response Pattern

"On Android, subscription status comes through Google Play and ExampleApp's entitlement check. What does Google Play show for ExampleApp, and what does the app show inside subscription status?"

## Boundaries

Do not promise a refund, cancellation, entitlement correction, Google Play action, or free-day restoration. Escalate all charged-but-not-premium, refund, restore, Google Play dispute, failed free-day application, and paid AI access issues.
