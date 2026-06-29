# Android Notifications Widgets And Entry Points Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: android
source_paths:
- app/android/app/src/main/kotlin/com/example/app/ExampleAppFirebaseMessagingService.kt
- app/lib/screens/main_screen.dart
- app/lib/services/notification_service.dart
- app/lib/services/notification_open_tracking_service.dart
- app/lib/services/task_notification_service.dart
- app/lib/services/widget_settings_service.dart

## What Android Entry Points Do

Android entry points include Firebase Cloud Messaging, local notifications, notification channels, widgets, app links, native blocking overlays/activities, and pending navigation into Flutter screens.

## Android-Specific Behavior

The Android FCM service stores refreshed tokens, validates the expected Firebase sender ID before rendering push data, creates competition, chat, and friend-request channels, and forwards relevant messages to Flutter or local notification display. Android notification behavior can be affected by channel settings, notification permission, force-stop state, background limits, and battery optimization.

## Diagnostics To Ask For

Capture notification type, channel if visible, what page opened, whether app was cold-started or already open, Android version, device manufacturer/model, app version, notification permission, channel state, battery/background restrictions, room/competition/support IDs when safe, and whether notification history recorded it.

## Support Response Boundary

The agent may explain Android notification channel/background behavior. It must not ask users to disable security protections broadly and must not claim a push was sent or received without logs/history.

## Escalation Rules

Escalate wrong-user content, push spoofing or unexpected sender concerns, repeated wrong routing, missing high-priority support/chat/competition notifications, or notifications tied to billing, account, privacy, competition, or blocking failures.
