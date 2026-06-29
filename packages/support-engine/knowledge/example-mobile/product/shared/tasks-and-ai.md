# Tasks AI Assistant And Break Reflection Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: shared
source_paths:
- app/lib/screens/tasks_screen.dart
- app/lib/screens/task_assistant_screen.dart
- app/lib/services/task_service.dart
- app/lib/services/task_assistant_service.dart
- app/lib/services/task_notification_service.dart
- app/lib/services/break_reflection_service.dart
- supabase/functions/task-assistant-v2/index.ts
- supabase/functions/break-reflection/index.ts

## Scope

Use this file for common task, AI assistant, and break reflection behavior. Use the iOS or Android task file for platform-specific reminder, widget, notification, and blocking-entry behavior.

## What Tasks Do

Tasks can be created, edited, completed, scheduled, repeated, reminded, used in widgets, and used during blocking/unlock moments. Task state may involve local cache, Supabase sync beta paths, notifications, widgets, and geofence/location reminders.

## What The AI Task Assistant Does

The AI task assistant converts customer messages into structured task actions such as create, edit, delete, complete, reminders, dates, priorities, locations, and steps. The client should approve/apply structured actions rather than treating free-form LLM text as a direct mutation.

## What Break Reflection Does

Break reflection is scoped to unlock or break requests. It should help the user explain why they need access and redirect unrelated chat back to the break/unlock context.

## Diagnostics To Ask For

Ask whether the task was manual, AI-created, widget-created, notification-created, or created from a block screen. Capture exact AI prompt if involved, proposed action, whether the customer confirmed it, task title, reminder type, platform, sign-in/reinstall/device switch timing, and whether data disappeared or duplicated.

## Support Response Boundary

The agent must not promise to restore, delete, or modify tasks. It should distinguish task confusion from AI action errors and from sync/data-loss reports.

## Escalation Rules

Escalate AI wrong-action reports, deleted/missing task data, repeated duplicate tasks, paid AI access failures, private task data exposure, and break reflection behavior that grants/denies access in a trust-sensitive way.
