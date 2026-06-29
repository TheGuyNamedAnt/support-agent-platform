# Audio Focus Coach And Voice Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: shared
source_paths:
- app/lib/screens/audio_page.dart
- app/lib/screens/voice_cloning/character_profile_screen.dart
- app/lib/screens/voice_cloning/voice_recording_screen.dart
- app/lib/services/audio/**
- app/lib/services/audio_capture_service.dart
- app/lib/services/voice_coach_service.dart
- app/lib/services/voice_profile_service.dart
- app/lib/services/voice_cloning_service.dart
- app/lib/services/voice_selection_notifier.dart

## Scope

Use this file for common audio and voice behavior. Use the iOS or Android audio/voice file for native audio focus, interruption, permission, recording, and foreground-service differences.

## What Audio And Voice Do

ExampleApp can use focus/coach audio, notification audio, microphone capture, voice messages, voice profile setup, and voice-cloning style flows depending on feature access and platform support.

## Dependencies

Audio and voice behavior can depend on microphone permission, notification permission, Bluetooth/headphones, silent/focus modes, background audio rules, upload/storage state, account identity, billing or AI access, and platform-specific audio APIs.

## Diagnostics To Ask For

Ask whether the issue is playback, notification audio, microphone recording, upload/save, voice profile, or voice cloning. Capture permission state, connected audio devices, platform, app version, OS version, subscription/AI access state if relevant, and whether private media/data is involved.

## Support Response Boundary

The agent may ask safe diagnostic questions and suggest checking permissions/device audio state. It must not claim voice data was deleted or changed and must not promise availability of paid/AI voice features.

## Escalation Rules

Escalate privacy concerns, unexpected recording, voice data deletion/export requests, paid voice feature failures, upload/storage errors, or reports of private voice/media exposure.
