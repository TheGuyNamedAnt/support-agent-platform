# Support Requests Feedback And Media Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: shared
source_paths:
- app/lib/screens/feedback_page.dart
- app/lib/screens/video_bug_submission_page.dart
- app/lib/screens/screen_recording_bug_report_page.dart
- app/lib/screens/support/support_submissions_screen.dart
- app/lib/screens/support/support_conversations_screen.dart
- app/lib/screens/support/support_chat_screen.dart
- app/lib/services/feedback_service.dart
- app/lib/services/feedback_image_upload_service.dart
- app/lib/services/support_conversation_service.dart
- app/lib/services/support_message_service.dart
- app/lib/services/support_media_upload_service.dart
- app/lib/services/diagnostic_context_service.dart

## Scope

Use this file for common support request, diagnostic, and media-upload behavior. Use the iOS or Android support media file for platform-specific screen recording, permission, and background/upload behavior.

## What Support Intake Does

ExampleApp support intake can collect a unified support request, diagnostic context, screenshots, videos, screen recordings, support conversations, and support chat media. The simplified support form should let the agent classify the issue instead of forcing the customer to pick a type.

For unified support requests and bug reports, the app can attach `diagnostic_context` and a human-readable `diagnostic_report`. These diagnostics may include platform, device, OS, app version, timezone, permission state, active blocks, sync health, streak/reward state, billing access flags, and OEM/background-restriction signals. The agent should treat these diagnostics as first-party runtime evidence, while remembering that permission granted does not prove the feature worked end-to-end.

## Diagnostics To Ask For

Ask whether this was the support form, support chat, screenshot, video, screen recording, edit submission, or notification-open flow. Capture error message, file type/size if known, whether failure happened before or after send, network state, and whether private media is involved. Do not ask for platform, app version, OS version, device, timezone, or permission state when the diagnostic report already contains them.

## Support Response Boundary

The agent should not pressure customers to send media. It should never request passwords, payment card details, or unrelated private information.

## Escalation Rules

Escalate private media exposure, wrong-user support conversation, upload URL/storage mismatch, repeated inability to contact support, and diagnostic context containing sensitive or incorrect data.
