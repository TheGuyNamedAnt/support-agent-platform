# iOS Notifications Widgets And Entry Points Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: ios
source_paths:
- app/ios/Runner/AppDelegate.swift
- app/ios/NotificationServiceExtension/NotificationService.swift
- app/ios/ShieldActionExtension/ShieldActionExtension.swift
- app/ios/TasksWidget
- app/lib/screens/main_screen.dart
- app/lib/services/notification_service.dart
- app/lib/services/notification_open_tracking_service.dart

## What iOS Entry Points Do

iOS entry points include APNs push, local notifications, iOS communication notification handling for chat, Screen Time shield action notifications, DeviceActivity monitor notifications, widgets, app links, and pending navigation drained by Flutter after launch.

## iOS-Specific Behavior

AppDelegate routes task/geofence taps to Tasks, competition taps to competitions, friend-request pushes to friend request surfaces, Screen Time shield events to active block dashboard or iOS threshold tasks, monitor health notifications to app usage, and chat pushes to chat rooms. Notification Service Extension can modify chat notifications for iOS communication notification behavior.

## Diagnostics To Ask For

Capture notification type, APNs/local/widget/shield/monitor source if known, what page opened, whether app was cold-started or already open, iOS version, app version, permission state, room/competition/support IDs when safe, and whether the same notification appears in history.

## Support Response Boundary

The agent may explain that iOS has separate APNs, local, widget, and Screen Time entry paths. It must not claim a push was sent or received without logs/history.

## Escalation Rules

Escalate wrong-user content, malformed routing to private chat/support, repeated shield notification failure, widget deep-link failure that blocks task usage, or push delivery failures affecting competitions, support, account, or billing.
