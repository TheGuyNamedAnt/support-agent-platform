# Customer-Safe Audio And Voice Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: shared
affected_areas: settings, notifications, auth

## Scope

Use this file for common audio and voice boundaries. When platform is known, also use the iOS or Android audio/voice file because audio focus, interruption handling, permissions, and recording services differ by platform.

## Simple Explanation

ExampleApp may use focus/coach audio, notification audio, microphone capture, voice messages, and voice profile or voice-cloning setup depending on feature access. Audio behavior can depend on microphone permission, notification settings, Bluetooth/headphones, system audio mode, and subscription or AI access.

## Safe Checks To Ask The Customer

Ask:

- Is this focus audio, notification audio, microphone recording, voice profile setup, or voice cloning?
- Did audio fail to play, record, save, upload, or stop?
- Is microphone permission enabled if recording is involved?
- Are headphones, Bluetooth, silent mode, or another audio app involved?
- Did this happen after sign-in, subscription change, or app update?

## Customer Response Pattern

"I can help narrow down the audio issue. Is this about playback, microphone recording, or voice setup, and does the problem happen with Bluetooth/headphones disconnected too?"

## Boundaries

Do not claim voice data was deleted or changed. Do not promise voice cloning availability. Escalate unexpected recording, privacy concerns, voice data deletion requests, paid voice feature failures, or upload/storage errors involving private media.
