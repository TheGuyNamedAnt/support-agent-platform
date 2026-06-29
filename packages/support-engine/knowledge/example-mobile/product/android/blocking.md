# Android Blocking Product Knowledge

version: 2026-06-18.3
last_updated: 2026-06-18
audience: internal
platform: android
source_paths:
- app/android/app/src/main/kotlin/com/example/app/BlockingActivity.kt
- app/android/app/src/main/kotlin/com/example/app/AppUsageAccessibilityService.kt
- app/android/app/src/main/kotlin/com/example/app/OverlayManager.kt
- app/android/app/src/main/kotlin/com/example/app/DoomScrollDetector.kt

## What Android Blocking Does

Android blocking uses native foreground detection, Accessibility Service behavior, daily-limit usage checks, and native blocking UI. The normal app-blocking path launches BlockingActivity. System overlay windows are still used for Scroll Guard and some website/PiP-style contexts, with Activity-based blocking as the fallback path.

## Permissions

Android blocking depends on the Accessibility Service for real-time foreground and website context detection. Overlay/display-over-other-apps permission matters for Scroll Guard/system-overlay paths. Usage Access matters for daily-limit blocking, usage totals, and streak calculations.

Battery/background restrictions can affect reliability on some Android manufacturers.

## Temporary Unlocks

Android can request temporary unlocks for a blocked package. Support should ask whether the user had recently used a temporary unlock or whether an allowed context was active.

## Common Android Failure Modes

- Accessibility Service disabled.
- Overlay/display-over-other-apps permission missing.
- Usage Access permission missing for daily-limit blocking or usage/streak reports.
- Battery optimization or background restriction prevents reliable detection.
- Browser/website context is not detected the way the customer expects.
- Temporary unlock or allowed/safe context is active.

## Diagnostics To Ask For

Ask for Android version, device manufacturer/model, app version, Accessibility Service status, overlay permission status when Scroll Guard or website/PiP blocking is involved, Usage Access status when daily-limit blocking or usage totals are involved, battery restriction setting, affected package/app/website, exact local time of failure, active block/daily limit state, universal unlock state, and temporary unlock state.

## Support Response Boundary

The agent may explain that Android blocking depends on native permissions and background reliability. It must not blame the customer, must not promise a fix, and must not give bypass instructions.

## Escalation Rules

Escalate to engineering when permissions are enabled but blocking repeatedly fails, a paid customer reports core blocking failure, website/app context detection appears wrong, or the issue clusters by Android device/manufacturer.
