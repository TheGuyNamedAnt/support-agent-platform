# Customer-Safe iOS Tasks And AI Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: ios
affected_areas: notifications, blocking, settings

## Simple Explanation

On iPhone, ExampleApp tasks can appear in the main Tasks screen, iOS threshold task flows, reminders, location reminders, and iOS widgets. Some task entry points can come from Screen Time shield or usage-progress notifications.

## Safe Checks To Ask The Customer

First use the diagnostic report if it is available. iPhone support requests may already include notification permission, Screen Time authorization, device, iOS version, app version, timezone, sync state, and active block state. Ask only for missing details or facts diagnostics cannot see, such as the specific task/reminder and what happened when it should have fired.

Ask:

- Was this in the main Tasks tab, an iOS usage-progress task screen, a widget, a reminder, or a blocking/shield flow?
- Did tapping a notification open Tasks, the active block dashboard, or the wrong page?
- Was the task created manually, through the AI assistant, or during an unlock/blocking moment?
- If diagnostics do not include it, are notification permission and location permission enabled if reminders are involved?
- What task/reminder was involved and when should it have fired?

## Customer Response Pattern

"On iPhone, tasks can be opened from the Tasks tab, widgets, reminders, or Screen Time-related notifications. Where did you create or open the task, and what happened after you tapped it?"

## Boundaries

Do not promise to restore, delete, or modify a task. Do not promise that iOS widgets or Screen Time notification routing can be changed from chat. Escalate missing task data, wrong AI task action, privacy exposure, or repeated notification/widget routing failures.
