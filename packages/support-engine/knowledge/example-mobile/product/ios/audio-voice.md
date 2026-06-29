# iOS Audio Focus Coach And Voice Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: ios
source_paths:
- app/lib/screens/audio_page.dart
- app/lib/screens/voice_cloning/character_profile_screen.dart
- app/lib/screens/voice_cloning/voice_recording_screen.dart
- app/lib/services/audio/**
- app/lib/services/audio_capture_service.dart
- app/lib/services/voice_coach_service.dart
- app/lib/services/voice_profile_service.dart
- app/lib/services/voice_cloning_service.dart

## What iOS Audio And Voice Do

iOS uses the shared Flutter audio/voice stack for coach playback, notification voice selection, cached voice messages, microphone recording, voice profile setup, and voice cloning flows. In the audio page, call/audio interruptions are handled by iOS audio session behavior.

## iOS-Specific Dependencies

Dependencies include microphone permission, notification permission, system audio route, silent/focus modes, Bluetooth/headphones, network access for remote voice messages, storage/upload state for voice samples, account identity, and billing or AI access.

## Diagnostics To Ask For

Capture whether the issue is playback, notification audio, microphone capture, voice sample recording, upload/save, voice profile, or voice cloning. Ask for iOS version, app version, device, audio route, microphone permission, notification permission, subscription/AI access if relevant, and whether private media is involved.

## Support Response Boundary

The agent may ask about permission/audio route and upload state. It must not claim voice data was deleted or changed and must not promise voice cloning availability.

## Escalation Rules

Escalate unexpected recording, privacy concerns, private voice/media exposure, voice deletion/export requests, paid voice feature failures, and upload/storage errors.
