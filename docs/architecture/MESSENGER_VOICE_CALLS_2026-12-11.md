# Messenger voice calls: decision and implementation (MA-DEC-036, 2026-12-11)

**Status:** owner-requested, development only. Production has calls switched off: the API
answers `503` (reason `CALLS_UNAVAILABLE`) and refuses call sockets, and the phone button keeps
its earlier "not available yet" message. Video calls, group calls, meetings, recording, transcription and translation stay
unauthorized.

## What exists

- **Starting a call:** the existing phone button in a private conversation's header (the one
  that used to say "not available yet"). No new button was added; the video button is unchanged.
- **Call window:** a floating card on every signed-in page (`/home`, `/chat`, `/marketplace`,
  `/seller`, `/shop`, `/onboarding`). It does not block the page, so people keep chatting and
  moving around during a call. It sits above the Messenger composer and can be minimized to a
  bar.
  - Outgoing: avatar (initials), name, username, *Calling…* then *Ringing…*, a ringback tone,
    red Cancel.
  - Incoming: avatar, name, username, *Incoming Voice Call*, a ringtone, green Accept and red
    Decline. Screen readers hear "Incoming voice call from …". The microphone is not opened
    before Accept.
  - Active: *Connecting…*, then *Connected* with a timer that starts only when the media
    connection is established, connection quality from WebRTC statistics, Mute/Unmute, audio
    settings (microphone choice; speaker choice where the browser supports `setSinkId`),
    Minimize/Restore and red End.
  - Ended: why it ended (declined, didn't answer, on another call, cancelled, failed, ended),
    then the window closes by itself.
  - Light, Dark and Midnight themes and phone-sized screens are supported.
- **Tones** are generated with Web Audio: there are no audio files. Browsers keep a page silent
  until the person has interacted with it, so a ringtone may be silent on a page that was never
  touched. The visual incoming window always appears.
- **History:** every call ends with one timeline entry in the conversation, for both people:
  - *Outgoing voice call · 1:23*, *Incoming voice call · 1:23*
  - *Outgoing voice call · No answer / Declined / Busy*, *Cancelled voice call*
  - *Missed voice call*, *Declined voice call*, *Voice call failed*
  The entry is a record: it has no read receipts, cannot be edited and has no message menu.
  Existing text and voice messages are not changed.

## Architecture

```
Browser A ──call socket (Socket.IO, WebSocket)──► API ◄──call socket── Browser B
    │            invite, accept, leave,            │ Redis: active call, busy locks,
    │            SDP offer/answer, ICE, media      │        timeouts (atomic Lua)
    │                                              │ PostgreSQL: messenger.call, CALL entry
    └──────────── WebRTC audio (DTLS-SRTP, Opus) ──┴──── direct, or through STUN/TURN ────►
```

- **Call socket.** Each signed-in tab opens a second Socket.IO connection to the existing
  Messenger socket server with `auth.purpose = 'calls'` and a single-use socket ticket. It joins
  only `calls:<accountId>` and `session:<sessionId>`. It never counts as presence, gets no
  message events and cannot send typing. Session checks disconnect it like any other socket.
- **Signaling is relayed, not broadcast.** After Accept the call is bound to one socket on each
  side. SDP and ICE are relayed only between those two sockets. Other tabs of the same person,
  and everyone else, get nothing. Signals are validated (offer/answer SDP ≤ 6000 characters,
  candidates ≤ 1000) and limited to 300 per minute per socket. Nothing is stored.
- **Roles.** The caller always sends the offer and the callee always answers, so offers never
  collide. The caller restarts ICE when the connection drops (`restartIce`).
- **Redis** holds the active call (`mz:call:<id>`, 5 h TTL), a busy lock per person, and the set
  of active calls. Every transition is one Lua script, so two instances or two tabs never both
  win: begin (fails if either person is busy), update (compare-and-set on the state) and finish
  (once only). Any Redis error refuses the operation (fail closed).
- **PostgreSQL** keeps `messenger.call` (conversation, caller, callee, state, created, answered,
  connected, ended) and the timeline entry (`message.kind = 'CALL'`, sealed JSON with the final
  status and duration, `clientMessageId` = call id, so it is written once).
- **No media through the server.** Audio goes browser to browser. Socket.IO and Redis carry
  only control messages, SDP and ICE candidates. Nothing records or stores call audio.

### Lifecycle and timeouts

| State | Next | Trigger |
|---|---|---|
| RINGING | CONNECTING | the callee accepts (on one tab; the other tabs stop ringing) |
| RINGING | DECLINED / CANCELLED | callee declines / caller cancels or closes the tab |
| RINGING | MISSED | no answer in 45 s |
| CONNECTING | CONNECTED | a bound tab reports the media connection |
| CONNECTING | FAILED | no media connection within 30 s |
| CONNECTED | ENDED | either side hangs up, a block, or a tab gone for 30 s |
| (any active) | ENDED | 4 h cap |

- **Offline:** if the callee has no call socket at all, the caller is told at once and a missed
  call is recorded.
- **Busy:** if the callee is in another call, the caller is told and a busy call is recorded;
  nothing rings.
- **Both call each other at once:** the second invite returns the first call, which is the one
  that rings.
- **Network interruption:** the call socket reconnects and takes its call back with a resume
  token (only its hash is stored). The caller restarts ICE. If the peer connection stays down for
  20 s, the call fails.
- **Multiple tabs:** every tab rings; Accept binds the call to that tab; the others show
  "Answered on another device" and stop. A second call from a busy person is refused.
- **Leaving the page** during a call asks for confirmation; if the page closes, the call ends.
- A sweep on every API instance runs the timeouts every 3 s. Calls left open in PostgreSQL by a
  crashed instance are closed as FAILED after their Redis state expires.

## Microphone

- `getUserMedia({audio: {echoCancellation, noiseSuppression, autoGainControl}, video: false})`.
  The camera is never requested, and `Permissions-Policy` keeps `camera=()`.
- The caller opens the microphone before the call rings, so a refused microphone never rings the
  other person. The callee opens it only on Accept.
- Built-in, USB and Bluetooth microphones are listed and can be switched during the call. The
  new track replaces the old one without renegotiation. When a device disappears (its track
  ends), the call switches to the default microphone. `devicechange` updates the lists.
- Problems are told apart:
  - **Permissions-Policy:** the page is not allowed to use the microphone.
  - **The browser's site permission:** blocked for this site.
  - **The operating system's privacy setting:** e.g. macOS System Settings › Privacy & Security
    › Microphone.
  - **No secure context.**
  - **No microphone found.**
  - **Microphone in use or failed to start.**
  - **Unsupported browser.**
- Calls need no header change of their own. Voice messages set `microphone=(self)`
  (MA-DEC-035) for local development; on Vercel the header stays `microphone=()`.

## Security

- Every operation needs a valid session, an ACTIVE account and a Messenger profile.
- Invites and answers require membership of the private conversation and no block either way.
  These are checked again at the moment of answering.
- A block between the two people ends their call at once.
- Every event is authorized for its participant and, after Accept, for the bound socket only.
  Unrelated people get `NOT_FOUND`, never details.
- Rate limits: 6 call invites a minute and 40 an hour per person.
- Expiry: 45 s ringing, 30 s connecting, 30 s gone.
- **Media:** WebRTC always encrypts media in transit (DTLS-SRTP). A TURN server relays only
  encrypted packets.
- **No end-to-end encryption claim.** The application does not verify identities end to end. The
  signaling server could, in principle, substitute fingerprints. This is not claimed as
  end-to-end encrypted calling.
- CORS (exact origin), CSRF protection, CSP, and authentication are unchanged.

## Configuration (API)

| Variable | Default | Meaning |
|---|---|---|
| `MESSENGER_CALLS` | on in development | `0` turns calls off. Production: always off. |
| `MESSENGER_STUN_URLS` | `stun:stun.l.google.com:19302` | Comma-separated STUN URLs; `none` for host candidates only. |
| `MESSENGER_TURN_URLS` | none | Comma-separated TURN URLs (e.g. a coturn server). |
| `MESSENGER_TURN_SECRET` | none | coturn `static-auth-secret`, at least 32 characters, required with TURN URLs. |

`GET /api/v1/messenger/calls/config` returns `{iceServers, ringSeconds}` to a signed-in person.

- TURN credentials follow the coturn REST scheme: the username is `<expiry>:<accountId>` and
  the password is an HMAC-SHA1 of it.
- The credentials are valid for 1 hour. The secret never leaves the API.
- Without TURN, calls connect on the same network and across most home routers, but not between
  two strict NATs or restrictive firewalls.

## API

Socket events on the call socket, acknowledged `{ok: true, …}` or `{ok: false, code, reason?}`:

| Event (client → server) | Body | Result |
|---|---|---|
| `call.invite` | `{conversationId}` | `RINGING` `{callId, resumeToken, ringUntil}`, `MISSED` (`OFFLINE`), `BUSY`, `GLARE` `{callId}` |
| `call.accept` | `{callId}` | `{callId, resumeToken, caller, conversationId}` |
| `call.leave` | `{callId}` | cancel, decline or hang up, by state |
| `call.media` | `{callId, state: connected \| reconnecting \| failed}` | |
| `call.resume` | `{callId, token}` | `{state, connectedAt}` |
| `call.signal` | `{callId, signal}` | relayed to the other bound socket |

Server → client: `call.incoming`, `call.accepted`, `call.taken`, `call.signal`, `call.state`
(`CONNECTED`, `RECONNECTING`, `PEER_AWAY`, `PEER_BACK`) and `call.ended` `{callId, state,
durationMs}`.

## Files

- **API:**
  - `apps/api/src/messenger/calls.ts` (CallService, Redis scripts, ICE configuration)
  - `realtime.ts` (call socket and handlers)
  - `messenger.service.ts` (`callParties`, `recordCall`, `kind: 'call'`)
  - `messenger.controller.ts` (`calls/config`)
  - `rules.ts`, `limits.ts`, `messenger.config.ts`, `messenger.module.ts`
- **Database:**
  - migration `20261211000300_messenger_voice_calls`, which adds `messenger.call` and the
    `CALL` message kind
  - `schema.prisma` (`Call`)
- **Web:**
  - `apps/web/src/components/calls/` (`call-provider.tsx`, `call-panel.tsx`,
    `call.module.css`, `media.ts`, `tones.ts`)
  - the root layout mounts the provider
  - `live-conversation.tsx` (the phone button and the timeline entry)
  - `thread.ts` (`callLabel`)
  - `chat.module.css` (`.callEntry`)
- **Tests:**
  - `apps/api/src/messenger/calls.test.ts`
  - `apps/web/src/components/calls/media.test.ts`
  - call integration tests in `apps/api/test/messenger.integration.test.mjs`

## Before production (not authorized)

- A persistent WebSocket host for the API (MR-B2). Vercel Functions cannot hold sockets.
- A TURN server (for example coturn) with TLS on 443, monitoring, bandwidth budget and abuse
  controls. No paid service was provisioned.
- Push notifications or a service worker to ring when no tab is open. Today a person with no
  signed-in tab open gets a missed call.
- Background tabs:
  - Some browsers throttle timers in background tabs.
  - The ringtone needs a prior interaction with the page (autoplay policy).
  - Mobile browsers may suspend a backgrounded page.
- `microphone=(self)` in `Permissions-Policy` on Vercel (`apps/web/next.config.ts`).
- A separate decision for production enablement and privacy notice wording.
