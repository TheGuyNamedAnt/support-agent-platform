# Active Known Bugs
version: 2026-06-16.1
last_updated: 2026-06-16
audience: customer

## Purpose
This document is the local Level 5 known-bugs source for ExampleApp support triage. It is not customer-facing by itself. The triage agent may cite it only as internal evidence for classification, duplicate detection, likely affected area, and follow-up questions.

## Known Issue: iOS Screen Time Usage Spinner
Affected area: screen_time_tracking
Platforms: ios
Status: investigating

Some iOS reports mention the usage screen taking a long time to load or showing a spinner. Treat these as performance reports unless the customer also reports lost data, privacy risk, billing harm, or a crash. Useful follow-up questions: app version, iOS version, whether the spinner resolves, and whether Family Controls permission is authorized.

## Known Issue: Friend Leaderboard Stale Values
Affected area: friends
Platforms: ios, android
Status: investigating

Reports where a user sees a different friend usage value than the friend expects should be classified under friends unless the complaint is clearly about the user's own screen-time tracking page. Useful follow-up questions: both users' app versions, whether both are signed in, when each value last updated, and whether the mismatch appears after refresh.

## Known Issue: Core Blocking Failure During Active Window
Affected area: blocking
Platforms: ios, android
Status: urgent investigation if reproducible

If a customer says an app was not blocked during an active block window, treat it as a high-severity blocking bug and escalate to engineering. The agent must not promise a fix or timeline. Useful follow-up questions: app version, platform, app that bypassed blocking, scheduled block time, permission state, and whether it happened once or repeatedly.
