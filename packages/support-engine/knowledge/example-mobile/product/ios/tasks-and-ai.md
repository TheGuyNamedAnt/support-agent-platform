# iOS Tasks AI And Reminders Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: ios
source_paths:
- app/lib/screens/tasks_screen.dart
- app/lib/screens/task_assistant_screen.dart
- app/lib/screens/ios_threshold_tasks_screen.dart
- app/lib/services/task_service.dart
- app/lib/services/task_notification_service.dart
- app/lib/services/geofence_service.dart
- app/lib/services/widget_settings_service.dart
- app/ios/TasksWidget
- app/ios/Runner/AppDelegate.swift

## What iOS Tasks Do

iOS tasks use the shared Flutter task UI plus iOS-specific entry points: the iOS threshold tasks screen, iOS widget refresh through App Group state, notification taps routed in AppDelegate, and Screen Time shield or usage-progress flows that can open task-related screens.

## iOS-Specific Dependencies

iOS task behavior can depend on local notification permission, APNs/local notification tap routing, App Group widget sync, iOS widget timeline refresh, location permission for geofence reminders, and Screen Time shield actions that route through local notifications.

## Diagnostics To Ask For

Capture whether the issue came from the Tasks tab, task assistant, iOS threshold task screen, widget, local reminder, location reminder, Screen Time shield notification, or usage-progress notification. Ask for iOS version, app version, device, timezone, permission state, task title, reminder type, and what screen opened.

## Support Response Boundary

The agent may explain that iOS has widget/App Group and Screen Time notification routing. It must not promise task restoration, widget refresh timing, exact notification delivery, or backend data mutation.

## Escalation Rules

Escalate missing/deleted task data, wrong AI task action, private task exposure, repeated widget or notification routing failures, location reminder failures with permissions enabled, and paid AI access issues.
