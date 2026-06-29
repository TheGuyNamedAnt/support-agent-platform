# Customer-Safe Tasks And AI Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: shared
affected_areas: blocking, notifications, settings

## Scope

Use this file for task and AI behavior that is common across iOS and Android. When platform is known, also retrieve the matching platform file because reminders, widgets, notification routing, and blocking entry points differ by platform.

## Simple Explanation

ExampleApp tasks can be created, edited, completed, scheduled, and used during blocking or unlock moments. Some task features may use reminders, widgets, location reminders, or the AI task assistant.

The AI task assistant can help turn a message into task actions, but task changes should still be treated as structured app actions, not as free-form promises from the model.

## Safe Checks To Ask The Customer

Ask:

- Was the task created manually, by the AI assistant, from a blocking screen, from a widget, or from a reminder?
- Is this about creating, editing, deleting, completing, duplicating, or syncing a task?
- Is the task tied to a date, time, repeat schedule, location, or notification?
- Did this happen after sign-in, reinstall, or switching devices?
- What exact message did you send to the AI assistant, if AI was involved?

## Customer Response Pattern

"I can help narrow down the task issue. Was this task created manually or through the AI assistant, and what did you expect to happen after saving or completing it?"

## Boundaries

Do not promise to recreate, delete, or restore a task. Do not say the AI definitely did or did not change data unless the app evidence confirms it. Escalate if the AI edited/deleted the wrong task, task data disappeared, paid AI access is blocked, or private task content appears in the wrong place.
