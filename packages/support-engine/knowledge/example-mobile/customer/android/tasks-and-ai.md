# Customer-Safe Android Tasks And AI Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: android
affected_areas: notifications, blocking, settings

## Simple Explanation

On Android, ExampleApp tasks can use local reminder notifications, location reminders, widgets, and blocking/unlock flows. Reminder reliability can depend on notification permission, exact alarm behavior, background/battery restrictions, and location permission when location reminders are used.

## Safe Checks To Ask The Customer

First use the diagnostic report if it is available. Android support requests may already include notification permission, exact alarm permission, battery/background state, device, OS version, app version, timezone, sync state, and active block state. Ask only for missing details or facts diagnostics cannot see, such as the specific task/reminder and what happened when it should have fired.

Ask:

- Was this a normal task, repeating task, widget task, time reminder, location reminder, or task used during blocking?
- Did the notification fail, arrive late, duplicate, or open the wrong page?
- If diagnostics do not include it, are notifications enabled for ExampleApp?
- If diagnostics do not include it, is battery optimization or background restriction enabled for ExampleApp?
- If this is a location reminder and diagnostics do not include it, is location permission enabled?
- What task/reminder was involved and when should it have fired?

## Customer Response Pattern

"On Android, task reminders can be affected by notification permission and background restrictions. I can use the support diagnostics for device and permission state when available. Was this a time reminder, location reminder, widget task, or task shown during blocking?"

## Boundaries

Do not promise the phone will always deliver reminders exactly on time. Do not promise to restore or change task data. Escalate deleted/missing tasks, wrong AI task actions, paid AI access failures, or repeated reminder failures despite permissions being enabled.
