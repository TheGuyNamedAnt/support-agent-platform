# iOS Onboarding Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: ios
source_paths:
- app/lib/screens/onboarding/onboarding_controller.dart
- app/lib/screens/onboarding/screens/ios_permission_screen.dart
- app/lib/screens/onboarding/screens/ios_app_selection_screen.dart
- app/lib/services/onboarding_service.dart
- app/lib/services/platform_blocking_service.dart

## What iOS Onboarding Does

iOS onboarding configures goals, account/save-progress, paywall or free-access path, Screen Time permission, app/category selection, notification permission, and final setup. The active app may use the free-for-now or iOS long flow depending on runtime configuration.

## iOS-Specific Dependencies

iOS setup depends on Apple Screen Time authorization, FamilyControls app/category/domain selection, DeviceActivity scheduling, and app-group/extension state. App selection uses opaque Apple tokens rather than normal package names.

## Diagnostics To Ask For

Capture current onboarding screen, step before failure, Screen Time permission state, whether app/category picker opened, whether notification permission appeared, whether the user signed in, app version, iOS version, device, timezone, and whether this happened after reinstall or account switch.

## Support Response Boundary

The agent may explain the dependency on Screen Time permission and selected apps/categories. It must not promise to change Screen Time permission, bypass Apple controls, restore progress, or confirm billing/access changes without human/backend verification.

## Escalation Rules

Escalate if onboarding cannot be completed, paid access is involved, account progress disappears, Screen Time permission appears granted but setup remains blocked, or multiple users report the same iOS setup failure.
