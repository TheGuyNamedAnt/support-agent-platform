# Android Onboarding Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: android
source_paths:
- app/lib/screens/onboarding/onboarding_controller.dart
- app/lib/screens/onboarding/screens/usage_permissions_screen.dart
- app/lib/screens/onboarding/screens/smart_categorization_screen.dart
- app/lib/screens/onboarding/screens/daily_limit_screen.dart
- app/lib/services/onboarding_service.dart
- app/lib/services/usage_stats_service.dart
- app/lib/services/platform_blocking_service.dart

## What Android Onboarding Does

Android onboarding configures goals, account/save-progress, paywall or free-access path, usage permission, installed-app selection/categorization, daily limit, and blocking-related permissions.

## Android-Specific Dependencies

Android setup depends on Usage Access for tracking, Accessibility for blocking behavior, installed app list loading, overlay permission for some blocking surfaces, notification permission on newer Android versions, and background/battery behavior.

## Diagnostics To Ask For

Capture current onboarding screen, step before failure, Usage Access state, Accessibility state, installed app list loading status, daily limit shown, app version, Android version, device model, timezone, and whether battery optimization or device security settings restrict ExampleApp.

## Support Response Boundary

The agent may guide the customer to check permissions and identify the stuck step. It must not give bypass instructions, promise permission repair, or claim account/billing changes were completed.

## Escalation Rules

Escalate if onboarding cannot be completed, permissions are enabled but setup remains blocked, app list never loads, paid access is involved, or the issue repeats across Android devices/versions.
