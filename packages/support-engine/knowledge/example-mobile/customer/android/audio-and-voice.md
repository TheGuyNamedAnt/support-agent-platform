# Customer-Safe Android Audio And Voice Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: android
affected_areas: settings, notifications, auth

## Simple Explanation

On Android, ExampleApp audio and voice features can involve coach audio playback, notification audio, microphone recording, voice profile setup, and voice cloning. Android behavior can depend on audio focus, phone-state/call interruption permission, microphone permission, foreground services, notification permission, Bluetooth/headphones, and battery/background restrictions.

## Safe Checks To Ask The Customer

First use the diagnostic report if it is available. Android support requests may already include microphone permission, notification permission, battery/background state, device, OS version, and app version. Ask only for missing details or facts diagnostics cannot see, such as the audio route, exact feature, or what the customer heard/saw.

Ask:

- Is this coach audio playback, notification audio, microphone recording, voice profile setup, or voice cloning?
- If diagnostics do not include it, is microphone permission enabled for ExampleApp?
- If diagnostics do not include it, are notifications enabled if notification audio is involved?
- Did Android ask for phone/call-state permission for audio interruption handling?
- If diagnostics do not include it, is battery optimization restricting ExampleApp?
- Are headphones/Bluetooth connected, or is another app using audio or the microphone?
- What did the customer hear, see, record, or fail to play?

## Customer Response Pattern

"On Android, audio can depend on microphone permission, audio focus, and background restrictions. I can use the support diagnostics for permission and device state when available. Is this failing during playback, recording, or voice setup?"

## Boundaries

Do not ask the customer to weaken security settings beyond normal app permissions. Do not claim voice data was deleted or changed. Escalate unexpected recording, privacy concerns, private voice data exposure, voice deletion/export requests, paid voice feature failures, or repeated native audio failure.
