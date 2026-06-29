# Engineering Source Map

version: 2026-06-18.1
last_updated: 2026-06-18
audience: engineering
safe_for_customer: false
platform: shared

## Purpose

Use this only for internal triage reports and engineering handoff. Do not include these paths in customer replies.

## Feature To Source Owners

| Feature | Primary source owners |
| --- | --- |
| Startup/session | `app/lib/main.dart`, `app/lib/screens/main_screen.dart`, `app/lib/services/app_startup_cache.dart`, `app/lib/services/auth_session_coordinator.dart` |
| Onboarding | `app/lib/screens/onboarding/onboarding_controller.dart`, `app/lib/screens/onboarding/screens/**`, `app/lib/services/onboarding_service.dart` |
| Auth/account | `app/lib/services/auth_service.dart`, `app/lib/services/identity_service.dart`, `app/lib/services/device_account_guard_service.dart`, `supabase/functions/merge-account-data/index.ts`, `supabase/functions/delete-account/index.ts` |
| Billing | `app/lib/services/billing_service.dart`, `app/lib/providers/billing_provider.dart`, `supabase/functions/entitlement/index.ts`, `supabase/functions/google-rtdn/index.ts`, `supabase/functions/apple-asn/index.ts` |
| Free days/promos/referrals | `app/lib/services/rewards_tracking_service.dart`, `app/lib/services/referral_service.dart`, `supabase/functions/apply-free-days/index.ts`, `supabase/functions/redeem-promo/index.ts` |
| Android blocking | `app/lib/services/platform_blocking_service.dart`, `app/android/app/src/main/kotlin/com/example/app/AppUsageAccessibilityService.kt`, `BlockingActivity.kt`, `OverlayManager.kt`, `DoomScrollDetector.kt` |
| iOS blocking | `app/lib/services/platform_blocking_service.dart`, `app/ios/Runner/IOSBlockingPlugin.swift`, `DeviceActivityMonitorExtension.swift`, `ShieldActionExtension.swift`, `ShieldConfigurationExtension.swift` |
| Usage tracking | `app/lib/services/usage_stats_service.dart`, `platform_usage_stats_service.dart`, `usage_history_service.dart`, Android `UsageStatsManager.kt`, iOS `DeviceActivityReportExtension/**` |
| Daily limits/streaks | `app/lib/services/daily_limit_database_service.dart`, `ios_daily_limit_monitor_service.dart`, `streak_service.dart`, `app/lib/utils/null_limit_policy.dart`, `streak_calendar_day_policy.dart` |
| Tasks | `app/lib/services/task_service.dart`, `task_notification_service.dart`, `setup_tasks_service.dart`, `app/lib/screens/tasks_screen.dart`, `app/ios/TasksWidget/**` |
| AI task assistant | `app/lib/services/task_assistant_service.dart`, `app/lib/screens/task_assistant_screen.dart`, `supabase/functions/task-assistant-v2/index.ts` |
| Break reflection | `app/lib/services/break_reflection_service.dart`, `app/lib/widgets/break_reflection_chat.dart`, `supabase/functions/break-reflection/index.ts` |
| Notifications | `app/lib/services/notification_service.dart`, `notification_catalog.dart`, `notification_open_tracking_service.dart`, Android `ExampleAppFirebaseMessagingService.kt`, iOS `AppDelegate.swift`, `supabase/functions/notification-outbox/index.ts` |
| Friends | `app/lib/services/friends_service.dart`, `friend_requests_service.dart`, friend RPC migrations |
| Competitions | `app/lib/services/friend_competition_service.dart`, `competition_challenge_service.dart`, `competition_group_service.dart`, `competition_integrity_service.dart`, `supabase/functions/manage-competition/index.ts`, `settle-competitions/index.ts` |
| Chat | `app/lib/services/chat_service.dart`, `chat_room_service.dart`, `chat_media_service.dart`, `chat_outbox_service.dart`, `supabase/functions/chat/index.ts`, `chat-push/index.ts` |
| Support/feedback | `app/lib/services/feedback_service.dart`, `support_conversation_service.dart`, `support_message_service.dart`, `support_media_upload_service.dart`, `diagnostic_context_service.dart` |
| Support agent | `support-engine/src/triage-agent.ts`, `policy-engine.ts`, `retrieval.ts`, `observability.ts`, `support-engine/agent-core/contracts/**`, `support-engine/profiles/example-mobile.profile.json` |

## Handoff Rule

Engineering handoff should include:

- likely feature owner
- platform
- source paths
- steps to reproduce
- customer-safe summary
- technical summary
- missing diagnostics
- escalation reason
- retrieved knowledge source IDs and versions

