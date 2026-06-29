# Android Tasks AI And Reminders Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: android
source_paths:
- app/lib/screens/tasks_screen.dart
- app/lib/screens/task_assistant_screen.dart
- app/lib/services/task_service.dart
- app/lib/services/task_notification_service.dart
- app/lib/services/geofence_service.dart
- app/lib/services/widget_settings_service.dart
- app/android/app/src/main/kotlin/com/example/app

## What Android Tasks Do

Android tasks use the shared Flutter task UI plus Android-specific local notification channels, widget refresh through native method channels, location reminders through native geofence handling, and blocking/unlock entry points from Android native protection flows.

## Android-Specific Dependencies

Android task reminders can depend on notification permission, notification channel state, exact alarm support, background/battery restrictions, location permission for geofence reminders, native widget refresh, and whether the app has been force-stopped or restricted by the device manufacturer.

## Diagnostics To Ask For

Capture whether the issue came from the Tasks tab, task assistant, Android widget, time reminder, location reminder, blocking overlay, or notification tap. Ask for Android version, device manufacturer/model, app version, timezone, notification permission/channel state, battery/background settings, location permission, task title, and reminder type.

## Support Response Boundary

The agent may explain Android notification/background constraints. It must not promise exact reminder timing, task restoration, widget refresh timing, or backend data mutation.

## Escalation Rules

Escalate missing/deleted task data, wrong AI task action, private task exposure, repeated reminder failures with permissions enabled, location reminder failures with permissions enabled, widget sync failures, and paid AI access issues.
