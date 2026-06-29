# Customer-Safe Android Notifications And Entry Points Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: android
affected_areas: notifications, blocking, friends, settings

## Simple Explanation

On Android, ExampleApp notifications can come from local reminders, Firebase push messages, notification channels, chat, support, competitions, friend requests, usage reminders, widgets, and blocking overlays. Android delivery can depend on notification permission, notification channel settings, background restrictions, and battery optimization.

## Safe Checks To Ask The Customer

Ask:

- What kind of notification was missing, late, duplicated, or routed incorrectly?
- Are ExampleApp notifications enabled in Android system settings?
- Are the relevant notification channels enabled?
- Is battery optimization or background restriction enabled for ExampleApp?
- Did tapping the notification open the wrong tab or screen?
- What Android model, OS version, app version, and approximate time?

## Customer Response Pattern

"On Android, notification delivery can depend on both ExampleApp settings and Android system channel/background settings. Which notification type was it, and are ExampleApp notifications enabled in system settings?"

## Boundaries

Do not promise exact delivery timing. Do not ask the customer to weaken security settings beyond normal app notification/background permissions. Escalate wrong-user content, repeated wrong routing, push spoofing concerns, or missing notifications that affect billing, safety/trust, blocking, or competition results.
