# Customer-Safe iOS Blocking Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: ios
affected_areas: blocking, screen_time_tracking, onboarding

## Simple Explanation

On iPhone, ExampleApp uses Apple's Screen Time permission system to help block selected apps and categories. Blocking depends on Screen Time permission being allowed and the right apps/categories being selected inside ExampleApp.

## Safe Checks To Ask The Customer

First use the diagnostic report if it is available. iPhone support requests may already include Screen Time/Family Controls authorization, notification permission, device, iOS version, app version, active block, and sync/streak details. Ask only for permission details that are missing or unclear.

Ask the customer:

- Is Screen Time permission still enabled for ExampleApp?
- Which app or website should have been blocked?
- Was the block active at that exact time?
- Did you recently change selected apps/categories?
- Did you use a temporary unlock?
- What iOS version and ExampleApp app version are you on?

## Customer Response Pattern

"That sounds like an iPhone blocking issue. I can use the diagnostics from your support request to check Screen Time authorization and app state. Which app opened, and was a block active at that exact time?"

## Boundaries

Do not promise a fix, do not blame Apple as the definite cause, and do not promise streak restoration.

If a selected app opens during an active block or daily limit, especially for a paid customer or repeated issue, the agent should say a human/support engineer should review it.
