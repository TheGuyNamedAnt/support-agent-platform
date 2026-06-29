# Android Audio Focus Coach And Voice Product Knowledge

version: 2026-06-18.1
last_updated: 2026-06-18
audience: internal
platform: android
source_paths:
- app/lib/screens/audio_page.dart
- app/lib/screens/voice_cloning/character_profile_screen.dart
- app/lib/screens/voice_cloning/voice_recording_screen.dart
- app/lib/services/audio/**
- app/lib/services/audio_capture_service.dart
- app/android/app/src/main/kotlin/com/example/app/AudioFocusManager.kt
- app/android/app/src/main/kotlin/com/example/app/AudioPermissionService.kt
- app/android/app/src/main/kotlin/com/example/app/NotificationAudioPlugin.kt
- app/android/app/src/main/kotlin/com/example/app/MicrophoneForegroundService.kt
- app/android/app/src/main/kotlin/com/example/app/VoiceRecordingService.kt

## What Android Audio And Voice Do

Android uses the shared Flutter audio/voice stack plus native audio focus, notification audio, microphone foreground service, voice recording, and phone-state/call-interruption handling paths.

## Android-Specific Dependencies

Dependencies include microphone permission, notification permission, audio focus, phone-state permission for interruption handling, foreground service behavior, battery/background restrictions, Bluetooth/headphones, network access for remote voice messages, storage/upload state, account identity, and billing or AI access.

## Diagnostics To Ask For

Capture whether the issue is playback, notification audio, microphone capture, voice sample recording, upload/save, voice profile, or voice cloning. Ask for Android version, manufacturer/model, app version, microphone permission, notification permission, phone-state permission if shown, battery/background restrictions, audio route, subscription/AI access if relevant, and whether private media is involved.

## Support Response Boundary

The agent may explain Android audio focus and permission dependencies. It must not claim voice data was deleted or changed and must not ask the user to weaken security outside normal app permissions.

## Escalation Rules

Escalate unexpected recording, privacy concerns, private voice/media exposure, voice deletion/export requests, paid voice feature failures, repeated native audio failure, and upload/storage errors.
