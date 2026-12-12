# Messenger voice messages: decision and implementation (MA-DEC-035, 2026-12-11)

**Status:** owner-requested, development only. Production returns `503 VOICE_UNAVAILABLE`.
Calls, video and other attachments stay unauthorized.

## What exists

- **Recording:** the composer's existing microphone button records with `MediaRecorder`:
  - Opus in WebM or Ogg; AAC in MP4 on Safari; 32 kbit/s.
  - While recording, the message field is replaced by Delete, a red indicator, the duration, a live waveform (Web Audio `AnalyserNode`), Stop and Send.
  - Stop gives a preview with Play/Pause, seeking and the duration; Delete and Send stay.
  - Escape or Delete discards the recording.
  - The microphone is released on every exit path, including leaving the conversation.
  - Recordings are limited to 5 minutes.
- **Upload:** `POST conversations/:id/voice-messages`.
  - The raw `audio/webm`, `audio/ogg` or `audio/mp4` body is limited to 4 MB.
  - The query carries `clientMessageId`, `durationMs` (300–300000) and `waveform` (up to 64 levels, base64url).
  - The container is checked from its magic bytes and must match the declared type.
  - The `send` and `voice` rate limits both apply (40 per 10 minutes).
  - A retry with the same `clientMessageId` stores the message once; different audio under that id gets 409.
- **Storage and encryption:**
  - The audio is sealed with AES-256-GCM under its own data key, bound to the message id.
  - The encrypted object goes to a `VoiceStorage` adapter.
  - The data key, duration and waveform go into the message's sealed content (the existing envelope encryption), with `message.kind = 'VOICE'`.
  - Delete for everyone erases that content, which crypto-shreds the audio, and removes the object.
  - The database, Redis and Socket.IO never carry audio. Real time sends only the outbox event and the message view (metadata).
- **Playback:** `GET messages/:id/voice`.
  - Only members of the conversation get the audio, and only if they have not hidden the message. Everyone else gets 404; without a session, 401.
  - A single byte `Range` is supported (206/416), for seeking.
  - Responses carry `Cache-Control: private, no-store` and `Cross-Origin-Resource-Policy: same-origin`.
- **Web policy:**
  - `Permissions-Policy` has `microphone=(self)` in local development: this origin only, never in a frame. On Vercel it stays `microphone=()` while voice is development only. Camera and geolocation stay blocked.
  - The CSP adds `media-src 'self' blob:`.
- **Bubbles:** Play/Pause, a waveform with playback progress (click, drag or arrow keys to seek), the duration or position, and speed 1×, 1.5× and 2×. Only one recording plays at a time.
  - Light, Dark and Midnight use the existing tokens. Desktop and mobile are supported.
  - Voice messages cannot be edited or copied.

## Development storage

`LocalVoiceStorage` writes one file per message (`<messageId>.voice`, mode 0600) under `MESSENGER_VOICE_DIR`. The default is `.local/messenger-voice`, which git ignores. `MESSENGER_VOICE=0` turns voice off.

## Production requirements (not done; needs its own decision)

1. A **private** object store, S3-compatible or equivalent:
   - no public URLs and no listing;
   - server-side encryption, on top of the per-message encryption above;
   - a dedicated bucket and credentials scoped to it.
2. A `VoiceStorage` adapter for that store. Playback keeps going through the API, or through short-lived signed URLs issued only after the membership check.
3. Retention and deletion rules for audio objects aligned with [message retention](message-retention/README.md), including clean-up of orphaned objects.
4. The upload size limit must fit the hosting proxy. Vercel Functions cannot carry Messenger at all (MR-B2).
5. Monitoring of storage use and per-account upload limits.

No service was purchased.

## Tests

| Kind | Where | Coverage |
|---|---|---|
| Unit | `apps/api/src/messenger/voice.test.ts`, `apps/web/src/app/chat/live/voice.test.ts` | Format detection, sealing, byte ranges, metadata validation, local storage, waveform summary, list preview |
| Integration | `apps/api/test/messenger.integration.test.mjs` (5 voice tests) | Encryption at rest, members-only playback, outsiders, disguised formats, size, idempotency, no editing, delete for me and delete for everyone, blocks, missing storage |
| E2E | `apps/web/e2e/voice.spec.ts` | Bubble playback, speed and seeking, accessibility, menu, blocked microphone, no `MediaRecorder` (mocked API) |
| Manual | Two real accounts against the real local API, Postgres, Redis and Socket.IO, with Chrome's fake microphone | Recording, preview, sending, real-time delivery, refresh, sign-out and sign-in, themes, mobile, upload failure and retry |
