# iOS Screen Time Tracking Product Knowledge

version: 2026-06-18.2
last_updated: 2026-06-18
audience: internal
platform: ios
source_paths:
- app/ios/UsageReportViewFactory.swift
- app/lib/widgets/ios_usage_report_view.dart
- app/lib/services/ios_daily_limit_monitor_service.dart
- app/ios/DeviceActivityMonitorExtension/DeviceActivityMonitorExtension.swift

## What iOS Screen Time Tracking Does

iOS usage data is rendered through Apple's DeviceActivityReport extension embedded as a native UIKit platform view in Flutter. ExampleApp uses this because app names, icons, and Screen Time data are protected by Apple privacy APIs.

## Usage Report Rendering

UsageReportPlatformView creates a DeviceActivityReport with a DeviceActivityFilter for the selected date interval. It uses hourly segmentation because daily segmentation can return incomplete app lists on Apple APIs.

The report is rendered out-of-process by Apple's Screen Time extension. It can temporarily appear blank while starting, after memory pressure, or after Flutter view reparenting.

ExampleApp uses height polling, a loading signal after 10 seconds, a second polling round, and an extensionFailed state with retry when the extension cannot provide content height. A 30-second watchdog can recreate the report surface to reduce blank remote extension states.

## Authorization Behavior

The Flutter IOSUsageReportView checks Screen Time authorization through PlatformBlockingService.getAuthorizationStatus before rendering the report. If authorization is missing, it shows an iOS permission banner instead of the report.

Support should separate permission problems from extension loading problems.

## Progress Tracking

iOS screen-time progress comes from DeviceActivityMonitor threshold events. The extension stores the highest reached minute for the active interval. Flutter reads this through IosDailyLimitMonitorService.getScreenTimeProgress.

Progress is threshold-based, not a continuous live timer. It includes reached minutes, limit minutes, interval date key, and timezone offset.

Exactly at the daily limit is still treated as success for competition sync. Genuine over-limit events and pending failure dates mark failure.

## Common iOS Failure Modes

- Screen Time authorization missing or revoked.
- DeviceActivityReport extension is still loading.
- Extension returns blank after memory pressure or reparenting.
- Extension fails to report height after retry.
- Selected date interval has no usage data.
- Customer expects live second-by-second progress, but iOS progress is threshold-based.

## Diagnostics To Ask For

Ask for iOS version, app version, device, timezone, Screen Time authorization, selected date range, whether the report is blank/loading/failed, how long it spins, whether retry or reopening helps, and whether the issue affects app usage breakdown, time-wasted total, daily-limit progress, or streak calculation.

## Support Response Boundary

The agent may explain that iOS usage data comes from Apple's Screen Time report extension and can take time to load. It must not say usage data is lost unless evidence proves it, must not blame Apple as the definite cause, and must not promise a future update fixes it.

## Escalation Rules

Escalate to engineering when authorized iOS users repeatedly see blank or failed reports, the report shows impossible data for a recent date, usage data affects streak/trust/paid-customer risk, or many reports cluster around the same iOS/app version.
