# Android Usage Tracking Product Knowledge

version: 2026-06-18.2
last_updated: 2026-06-18
audience: internal
platform: android
source_paths:
- app/android/app/src/main/kotlin/com/example/app/StreakVerificationManager.kt
- app/lib/services/app_startup_cache.dart

## What Android Usage Tracking Does

Android usage tracking uses UsageStatsManager to query foreground usage by package. Native streak verification uses queryAndAggregateUsageStats so duplicate package entries do not inflate totals.

Only apps categorized as time-wasters are counted for streak and limit evaluation.

## Time-Waster Counting Rules

ExampleApp counts apps categorized as time-wasters on or before the evaluated day. If an app was categorized as a time-waster during the same day, ExampleApp subtracts baseline usage so only usage after categorization counts.

For supported smart-detection apps, safe context time such as messaging/DM time can be subtracted from raw foreground time.

## Retention And Missing Data

Android UsageStats retention is device-dependent. Native streak verification limits catch-up evaluation to seven missed days. If an old day has zero usage and is older than seven days, ExampleApp treats it conservatively as failure because usage data may have been purged.

## Common Android Failure Modes

- Usage Access permission missing.
- Device-specific UsageStats retention gaps.
- Same-day category changes make displayed/counted time lower than raw phone usage.
- Safe context subtraction lowers counted time.
- Battery/background restrictions affect supporting services.

## Diagnostics To Ask For

Ask for Android version, device model/manufacturer, Usage Access status, affected date, selected time-waster apps, whether the app was categorized that day, daily limit at the time, raw usage shown by Android if available, and ExampleApp usage shown for that day.

## Support Response Boundary

The agent may explain baseline and safe-context subtraction. It must not say usage data is lost unless evidence proves it, and must not promise a future fix.

## Escalation Rules

Escalate when Usage Access is enabled but recent usage is missing/impossible, usage discrepancies affect streak or paid-customer trust, or the same issue clusters by Android device/manufacturer.
