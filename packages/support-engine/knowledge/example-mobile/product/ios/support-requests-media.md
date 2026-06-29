# iOS Support Requests Feedback And Media Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: ios
source_paths:
- app/lib/screens/feedback_page.dart
- app/lib/screens/video_bug_submission_page.dart
- app/lib/screens/screen_recording_bug_report_page.dart
- app/lib/screens/support/support_chat_screen.dart
- app/lib/services/feedback_service.dart
- app/lib/services/support_media_upload_service.dart
- app/lib/services/diagnostic_context_service.dart
- app/ios/Runner/ScreenRecordingPlugin.swift

## What iOS Support Media Does

iOS support intake can collect written support requests, diagnostics, screenshots, videos, screen recordings, support conversation messages, and support chat media. iOS screen recording and media access depend on platform permission/recording flows before upload.

## Diagnostics To Ask For

Capture whether the failure happened in the support form, support chat, screenshot picker, video picker, screen recording flow, upload step, or send step. Ask for iOS version, app version, device, file type/size/duration if known, network state, error text, and whether private media is involved.

## Support Response Boundary

The agent should not pressure customers to share media and should not request sensitive content that is not needed. It must not expose diagnostic internals to the customer.

## Escalation Rules

Escalate private media exposure, wrong-user support content, upload URL/storage mismatch, repeated support intake failure, and diagnostics/media that may contain sensitive data.
