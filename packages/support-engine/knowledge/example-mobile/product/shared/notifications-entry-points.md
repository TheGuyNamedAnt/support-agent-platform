# Notifications Widgets And Entry Points Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: shared
source_paths:
- app/lib/screens/main_screen.dart
- app/lib/screens/notification_settings_screen.dart
- app/lib/screens/notification_history_screen.dart
- app/lib/services/notification_service.dart
- app/lib/services/notification_catalog.dart
- app/lib/services/notification_preference_service.dart
- app/lib/services/notification_open_tracking_service.dart
- app/lib/services/deep_link_service.dart
- app/lib/services/deep_link_router.dart
- app/lib/services/task_notification_service.dart
- app/lib/services/chat_notification_service.dart
- app/lib/services/support_notification_service.dart
- app/lib/services/competition_notification_service.dart

## Scope

Use this file for the shared notification routing model. Use the iOS or Android notification file for platform-specific delivery systems and native routing behavior.

## What Notifications And Entry Points Do

ExampleApp can open from local notifications, push notifications, support/chat notifications, competition/friend notifications, usage progress notifications, subscription notifications, widgets, deep links, native block overlays, and iOS shield actions.

## Platform Differences

iOS notification behavior can involve APNs, notification extensions, Screen Time shield actions, widgets, and system notification settings. Android behavior can involve Firebase messaging, notification channels, local reminders, background restrictions, accessibility/blocking entry points, and battery optimization.

## Diagnostics To Ask For

Capture notification type, approximate send/open time, whether it appeared in notification history, permission state, platform, app version, device, OS version, whether the app was already open, what page opened, and whether the issue was missing, late, duplicate, wrong-language, wrong-badge, or wrong-route.

## Support Response Boundary

The agent may explain that different notification types route to different places. It must not claim a push was sent unless logs/history prove it.

## Escalation Rules

Escalate private-content leakage, wrong-user chat/support route, repeated wrong routing, duplicate spam, or notifications tied to billing, account, competition outcome, or blocking failure.
