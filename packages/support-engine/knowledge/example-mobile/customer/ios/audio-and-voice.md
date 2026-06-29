# Customer-Safe iOS Audio And Voice Help

version: 2026-06-18.1
last_updated: 2026-06-18
audience: customer
safe_for_customer: true
platform: ios
affected_areas: settings, notifications, auth

## Simple Explanation

On iPhone, ExampleApp audio and voice features can involve coach audio playback, notification audio, microphone recording, voice profile setup, and voice cloning. iPhone support should focus on microphone permission, notification permission, silent/focus modes, Bluetooth/headphones, and upload/playback state.

## Safe Checks To Ask The Customer

First use the diagnostic report if it is available. iPhone support requests may already include microphone permission, notification permission, device, iOS version, and app version. Ask only for missing details or facts diagnostics cannot see, such as the audio route, exact feature, or what the customer heard/saw.

Ask:

- Is this coach audio playback, notification audio, microphone recording, voice profile setup, or voice cloning?
- If diagnostics do not include it, is microphone permission enabled for ExampleApp?
- If diagnostics do not include it, are notifications enabled if notification audio is involved?
- Is the iPhone in silent mode, Focus mode, connected to Bluetooth, or playing other audio?
- Did the issue happen while recording, uploading, saving, or playing?
- What did the customer hear, see, record, or fail to play?

## Customer Response Pattern

"On iPhone, audio issues are usually tied to playback state, microphone permission, notification permission, or connected audio devices. Is this happening during playback, recording, or voice setup?"

## Boundaries

Do not claim voice data was deleted or changed. Do not promise voice cloning availability. Escalate unexpected recording, privacy concerns, private voice data exposure, voice deletion/export requests, or paid voice feature failures.
