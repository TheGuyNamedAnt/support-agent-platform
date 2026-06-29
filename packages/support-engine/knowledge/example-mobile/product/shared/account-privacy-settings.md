# Account Privacy Settings And Localization Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: shared
source_paths:
- app/lib/screens/settings_screen.dart
- app/lib/screens/extra_settings_screen.dart
- app/lib/screens/privacy_security_screen.dart
- app/lib/screens/notification_settings_screen.dart
- app/lib/screens/widget_settings_screen.dart
- app/lib/screens/faq_screen.dart
- app/lib/screens/auth/sign_in_screen.dart
- app/lib/screens/auth/password_reset_screen.dart
- app/lib/services/auth_service.dart
- app/lib/services/identity_service.dart
- app/lib/services/account_cleanup_service.dart
- app/lib/services/account_progress_reset_service.dart
- app/lib/services/data_export_service.dart
- app/lib/providers/app_settings_provider.dart
- app/lib/services/app_localization_lookup.dart

## What This Area Does

Settings covers account controls, sign-in, password reset, privacy/security, data export/deletion style requests, notification preferences, widget settings, stop-button settings, language/localization, help/FAQ, subscription status, and support entry points.

## Sensitive Actions

Account deletion, data export, progress reset, account merge/transfer, wrong-account data, privacy complaints, and subscription state changes are sensitive. The support agent can collect details and route them, but should not claim completion.

## Diagnostics To Ask For

Capture setting/control name, whether it failed immediately or reset later, sign-in provider, reinstall/device switch timing, selected language if localization is involved, platform, app version, OS version, and whether private/account/billing data is affected.

## Support Response Boundary

The agent may explain where a setting lives and what information support needs. It must not say data was deleted/exported/reset, account state changed, or subscription state changed unless verified by the relevant backend/action path.

## Escalation Rules

Escalate privacy/data requests, account lockout, account deletion/reset/merge, wrong-account data, billing-linked settings, language that affects trust/legal meaning, and repeated settings persistence failures.
