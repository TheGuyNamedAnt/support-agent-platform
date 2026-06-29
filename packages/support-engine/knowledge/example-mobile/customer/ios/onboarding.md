# Customer-Safe iOS Onboarding Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: ios
affected_areas: onboarding, auth, billing, blocking, screen_time_tracking, notifications

## Simple Explanation

On iPhone, ExampleApp onboarding sets up goals, Screen Time permission, selected apps/categories, notification permission, account/save-progress, and sometimes paywall or free-access steps. The most important platform-specific part is Apple's Screen Time permission and app/category selection.

## Safe Checks To Ask The Customer

Ask:

- Which onboarding screen are you stuck on?
- Did this happen before or after signing in?
- Did this happen before or after the paywall or free-access screen?
- Is Screen Time permission enabled for ExampleApp?
- Did the Apple app/category picker open and let you select apps?
- Did notification permission appear?
- What iPhone model, iOS version, and ExampleApp app version are you using?

## Customer Response Pattern

"On iPhone, setup depends on Apple's Screen Time permission and the apps/categories selected during onboarding. Which screen are you on right now, and did Screen Time permission or app selection complete successfully?"

## Boundaries

Do not promise that onboarding progress, subscription state, or Screen Time permission can be fixed from chat. Escalate when the customer cannot finish onboarding, paid access is involved, account data is missing after sign-in, or Screen Time permission appears enabled but setup still fails.
