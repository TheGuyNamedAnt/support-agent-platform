# Customer-Safe Notifications And Entry Points Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: shared
affected_areas: notifications, blocking, friends, settings

## Scope

Use this file for notification questions before the platform is known or for common routing boundaries. When platform is known, also use the iOS or Android notification file because delivery, channels, widgets, and blocking entry points differ.

## Simple Explanation

ExampleApp notifications can come from reminders, tasks, usage progress, support replies, chat, friend requests, competitions, subscriptions, or blocking-related flows. Tapping a notification may open a tab, detail screen, chat, task, support conversation, or blocking dashboard.

iOS and Android deliver notifications differently, so platform and permission state matter.

## Safe Checks To Ask The Customer

Ask:

- What kind of notification was it?
- Did the notification arrive late, duplicate, not arrive, or open the wrong page?
- Did it appear in ExampleApp's notification history?
- What page opened when you tapped it?
- Are notifications enabled for ExampleApp in system settings?
- Platform, app version, device, OS version, and approximate time.

## Customer Response Pattern

"Notifications can come from several ExampleApp systems, so I want to identify which one sent it. Was it a task, usage, chat, competition, support, or subscription notification, and what opened when you tapped it?"

## Boundaries

Do not promise delivery timing. Do not claim a notification was sent unless the event is visible in logs or history. Escalate if notifications expose private content, open the wrong user's conversation, or repeatedly route to the wrong screen.
