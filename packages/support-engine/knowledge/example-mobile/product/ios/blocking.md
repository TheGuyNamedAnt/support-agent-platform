# iOS Blocking Product Knowledge

version: 2026-06-18.2
last_updated: 2026-06-18
audience: internal
platform: ios
source_paths:
- app/lib/services/platform_blocking_service.dart
- app/ios/Runner/IOSBlockingPlugin.swift
- app/ios/DeviceActivityMonitorExtension/DeviceActivityMonitorExtension.swift
- app/ios/ShieldConfigurationExtension/ShieldConfigurationExtension.swift
- app/ios/ShieldActionExtension/ShieldActionExtension.swift

## What iOS Blocking Does

iOS blocking uses Apple's Screen Time stack. ExampleApp relies on FamilyControls authorization, FamilyActivitySelection tokens, DeviceActivity monitoring, ManagedSettings shield stores, and Screen Time extensions.

The Flutter app talks to iOS through PlatformBlockingService. Native iOS code stores shield copy and selected apps/categories/web domains in the App Group so Screen Time extensions can work even when the main Flutter app is not open.

## Permissions And Selection

Screen Time authorization must be approved. Newer iOS versions can return approvedWithDataAccess, which ExampleApp treats as authorized.

The iOS app picker can select application tokens, category tokens, and web domain tokens. If no time-waster apps/categories/websites are selected, daily-limit monitoring may be unhealthy even when Screen Time authorization exists.

During an active daily-limit day, some selection changes can be deferred until midnight so the visible usage report and DeviceActivityMonitor keep a stable app set.

## Time Blocks And Shields

When a scheduled time block interval starts, DeviceActivityMonitorExtension applies shields for the selected apps/categories/web domains. When the interval ends, it clears shields if no other block is active, or recalculates shields for overlapping active blocks.

Temporary unlocks are handled as one-shot schedules. When the temporary unlock expires, the extension reapplies the appropriate shields without requiring the main app to be foregrounded.

Apple caps shield.applications at 50 application tokens. ExampleApp truncates individual app tokens rather than falling back to shielding everything.

## Daily Limit Blocking

Daily-limit blocking is separate from scheduled time blocks. When the dailyLimitExceeded event fires, ExampleApp records a daily-limit failure date, marks a pending checkpoint, applies a daily-limit checkpoint shield unless a temporary unlock is active, and sends a limit-reached notification.

Screen-time progress checkpoint events can also apply a checkpoint shield before the limit is fully exceeded.

## Common iOS Failure Modes

- Screen Time authorization missing, denied, or revoked.
- No selected time-waster apps/categories/websites.
- Daily-limit monitor inactive or stale.
- User changed selected apps/categories during an active day and changes are deferred.
- Temporary unlock is active.
- More than 50 individual app tokens were selected, causing truncation.
- Customer expected iOS Scroll Guard, but iOS Scroll Guard is no longer a product surface.

## Diagnostics To Ask For

Ask for iOS version, app version, device, timezone, Screen Time authorization status, selected app/category/web-domain counts, active time block or daily limit state, temporary unlock state, exact local time of failure, and whether selected apps/categories changed that day.

## Support Response Boundary

The agent may explain that iOS blocking depends on Screen Time permission and selected apps/categories. It must not promise a fix, blame Apple as the definite cause, or promise a streak restore.

## Escalation Rules

Escalate to engineering when a selected app opens during an active block or daily limit, a paid customer reports repeated iOS blocking failure, diagnostics show authorization and selection are valid but shields still fail, or multiple customers report the same iOS version/app version failure.
