# Android Streak Product Knowledge

version: 2026-06-18.2
last_updated: 2026-06-18
audience: internal
platform: android
source_paths:
- app/android/app/src/main/kotlin/com/example/app/StreakVerificationManager.kt
- app/lib/utils/null_limit_policy.dart
- app/lib/providers/app_settings_provider.dart

## Android Streak Calculation

Android has native streak verification in StreakVerificationManager. It can run without Flutter and save the calculated streak into Flutter SharedPreferences for fast display when the app opens.

Android evaluates missed days oldest-first. If a day succeeds, the streak increments. If a day fails, the streak resets to zero, but later successful days can rebuild the streak.

## Success Rule

A day succeeds when time-waster usage is less than or equal to the applicable daily limit. No daily limit, zero limit, or invalid negative limit means no limit is set, and the day counts as successful.

The onboarding day can count toward the streak. It is evaluated like any other day.

## Historical Limits

Android first tries to load the historical daily limit for the evaluated date. If no historical limit exists, it falls back to the current active limit. Support should ask whether the user recently changed their daily limit.

## Usage Data Rules

Android uses UsageStatsManager.queryAndAggregateUsageStats to avoid duplicate package entries. It counts only apps categorized as time-wasters on or before the evaluated day, subtracts same-day categorization baseline time, and subtracts safe context time for supported apps.

Catch-up evaluation is capped at seven missed days because UsageStats retention is limited and device-dependent.

## Diagnostics To Ask For

Ask for affected date, timezone, Android version, device model/manufacturer, current streak, cached streak, daily limit for that date, whether selected apps changed that day, Usage Access status, Accessibility status, and ExampleApp usage shown for that date.

## Support Response Boundary

The agent may explain that short usage can matter if the user was near the limit, but must not claim the reset was incorrect without evidence and must not promise a streak restore.

## Escalation Rules

Escalate when diagnostics show the user stayed within the applicable limit but the streak reset, recent UsageStats data is missing despite permission, or a paid customer reports repeated unexplained Android streak resets.
