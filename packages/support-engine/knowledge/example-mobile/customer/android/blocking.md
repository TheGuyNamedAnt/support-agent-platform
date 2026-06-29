# Customer-Safe Android Blocking Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: android
affected_areas: blocking, screen_time_tracking, onboarding

## Simple Explanation

On Android, ExampleApp blocking depends on Android permissions that let the app detect app usage and show blocking screens. The most important permissions are Accessibility Service, Usage Access, and sometimes display-over-other-apps for overlay-style protection.

## Safe Checks To Ask The Customer

First use the diagnostic report if it is available. Android support requests may already include Usage Access, Accessibility, overlay, notification, battery, exact-alarm, device, OS, app version, active block, and sync details. Ask only for permission details that are missing or unclear.

Ask the customer:

- Is ExampleApp's Accessibility Service enabled?
- Is Usage Access enabled for ExampleApp?
- If this is website or overlay-style blocking, is display-over-other-apps enabled?
- What app or website should have been blocked?
- Was the block active at that exact time?
- What Android version, phone model, and ExampleApp app version are you on?
- Is battery optimization restricting ExampleApp?

## Customer Response Pattern

"That sounds like an Android blocking issue. I can use the diagnostics from your support request to check the permission and blocking state. Which app or website opened, and was a block active at that exact time?"

## Boundaries

Do not give bypass instructions. Do not promise a fix or say the customer caused the issue.

If permissions are enabled but blocking repeatedly fails, the agent should route the issue for human/engineering review.
