# iOS Streak Product Knowledge

version: 2026-06-18.2
last_updated: 2026-06-18
audience: internal
platform: ios
source_paths:
- app/lib/services/ios_daily_limit_monitor_service.dart
- app/ios/DeviceActivityMonitorExtension/DeviceActivityMonitorExtension.swift
- app/lib/services/streak_service.dart

## iOS Streak Evidence

iOS streak failure proof comes from DeviceActivityMonitorExtension. When the daily limit is exceeded, the extension records the date in dailyLimit.failedDates. Flutter later reads and processes those dates through IosDailyLimitMonitorService.processFailuresForStreak.

iOS also tracks active monitoring dates. For days where monitor proof is required, absence of active-date proof can prevent optimistic success from being recorded.

Failure dates are stronger evidence than an existing optimistic success row.

## Processing Timing

Today is not processed as a completed streak day. It is processed tomorrow or on the next app resume after midnight.

If failures are read from native but cannot be processed yet, ExampleApp keeps pending failures in SharedPreferences so they can be merged and retried later.

## Monitor Health

Streak confidence on iOS depends on Screen Time authorization, a selected time-waster set, a native active limit, and recent active-date proof. If any of these are missing, ExampleApp can mark iOS daily-limit monitoring as failed and optionally show a monitor-health notification.

## Diagnostics To Ask For

Ask for affected date, timezone, iOS version, app version, Screen Time authorization, selected apps/categories/websites, active dates, failed dates, monitor health reason, current streak, cached streak, and whether the app was opened after midnight.

## Support Response Boundary

The agent may say iOS streaks depend on native Screen Time failure/active-date proof. It must not promise a streak restore or say the reset was incorrect without diagnostic proof.

## Escalation Rules

Escalate when iOS failure dates and active dates conflict, Screen Time authorization and selection look healthy but streak processing failed, or a paid customer reports repeated unexplained iOS streak resets.
