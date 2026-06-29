# Customer-Safe iOS App Selection And Limits Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: ios
affected_areas: blocking, screen_time_tracking, streaks, onboarding, settings

## Simple Explanation

On iPhone, ExampleApp uses Apple's Screen Time picker to choose apps, categories, and websites. Those selections affect usage tracking, daily limits, streaks, and blocking. Because Apple gives apps private selection tokens, support cannot always see the selected app names directly from outside the device.

## Safe Checks To Ask The Customer

First use the diagnostic report if it is available. iPhone support requests may already include Screen Time/Family Controls authorization, device, iOS version, app version, timezone, active blocks, and streak/sync state. Ask only for missing details or facts diagnostics cannot see, such as the exact app/category/website the customer expected to be tracked or blocked.

Ask:

- Which app, category, or website is missing or counted wrong?
- Did you select it in the Screen Time picker?
- Did you change selected apps/categories recently?
- What daily limit was set?
- What date and timezone is the issue about?
- Does the issue affect usage, blocking, streaks, or all of them?

## Customer Response Pattern

"On iPhone, the selected Screen Time apps/categories control what ExampleApp tracks and blocks. Can you check whether that app/category is still selected, and tell me whether the problem is usage, blocking, or streaks?"

## Boundaries

Do not claim support can inspect Apple's private app selection tokens directly. Do not promise a streak restore or data correction. Escalate if selected apps appear correct but usage, blocking, or streak results are repeatedly wrong.
