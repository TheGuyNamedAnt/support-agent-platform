# Customer-Safe iOS Notifications And Entry Points Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: ios
affected_areas: notifications, blocking, friends, settings

## Simple Explanation

On iPhone, ExampleApp notifications can come from APNs push, local reminders, Screen Time shield actions, usage-progress/checkpoint events, chat, support, competitions, friend requests, widgets, or app links. Some Screen Time shield actions cannot open the app directly, so ExampleApp may use a local notification that the customer taps.

## Safe Checks To Ask The Customer

Ask:

- Was this a task, chat, support, competition, friend request, usage progress, Screen Time shield, or widget notification?
- Did it not arrive, arrive late, duplicate, or open the wrong screen?
- Did tapping it open Tasks, Home, chat, support, competitions, or active block dashboard?
- Are notifications enabled for ExampleApp in iOS Settings?
- What iPhone model, iOS version, app version, and approximate time?

## Customer Response Pattern

"On iPhone, some ExampleApp notifications come from push and some come from local Screen Time or reminder flows. What kind of notification was it, and what page opened when you tapped it?"

## Boundaries

Do not promise exact notification timing. Do not claim a push was sent unless logs or notification history confirm it. Escalate wrong-user content, support/chat privacy issues, repeated wrong routing, or Screen Time shield notifications that trap the user in the wrong flow.
