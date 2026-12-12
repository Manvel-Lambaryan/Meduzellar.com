# Messenger private messaging MVP — authorization and architecture record, 2026-12-08

**Authority:** explicit owner directive in the active conversation, 2026-12-08 ("Real-Time Private Messaging Backend Implementation"): real 1-to-1 messaging between registered Meduzellar users through the approved Chat UI. Recorded as [MA-DEC-022](DECISION_REGISTER_HY.md). **Branch:** `dev-Rado` (uncommitted work of 2026-12-07 included). **Environment:** development and disposable local databases only.

## Granted

- Messenger module in `apps/api` (modular monolith, no separate service): private 1-to-1 conversations, messages, receipts, edits, deletions, blocks, report references, Messenger public profiles (username and display name) and people search. Since [MA-DEC-027](DECISION_REGISTER_HY.md) every ACTIVE account with a name gets its public profile automatically.
- Development migration in the `messenger` schema (ADR-013/015) and the runtime role `mdz_api_messenger` (ADR-014) for local databases.
- Real-time gateway with Socket.IO on the API's persistent Node process, Redis for socket coordination, presence, typing relay, socket tickets and rate limits.
- Connecting the private part of the `/chat` UI to this backend.

## Not granted

- Groups, channels, AI, calls, WebRTC, attachments, translation, notifications (email/push).
  Voice messages were added later by [MA-DEC-035](DECISION_REGISTER_HY.md) (development only); other attachments stay closed.
  Replies, reactions, pins, message search, drafts and the other additions of 2026-12-12 are in [MA-DEC-037](MESSENGER_PRIVATE_COMPLETION_2026-12-12.md).
- Evidence vault, legal holds, extended retention of deleted content, moderation review of reports.
- Production: Messenger refuses to start when `NODE_ENV=production` or on Vercel. Production database migration, KMS selection and hosting of the socket server are separate decisions.

## Conflicts found and how they are resolved

| Source                                                                   | Says                                                                            | Resolution                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [SECURITY_MODEL.md](message-retention/SECURITY_MODEL.md) §1              | "KMS choice is an open owner decision. Until chosen, no content may be stored." | Development only: envelope encryption with a key-encryption key from configuration (`MESSENGER_KEK`), the same pattern Identity uses for `IDENTITY_DATA_KEY`. Production stays blocked until a KMS is chosen (blocker MR-B1). The control is not weakened: content is still encrypted per message and erased by destroying its key |
| [CHAT_UI_AUTHORIZATION](CHAT_UI_AUTHORIZATION_2026-12-07.md)             | `/chat` is a fixtures-only preview                                              | Private conversations become real; groups, channels and the AI assistant stay preview fixtures, labeled as such                                                                                                                                                                                                                    |
| [ACCESS_CONTROL.md](message-retention/ACCESS_CONTROL.md) §6              | No evidence review with one person                                              | Reports are stored as references only (ids and reason, no content snapshot); nobody reviews them in this scope                                                                                                                                                                                                                     |
| ADR-014 (no cross-owner table access)                                    | Messenger cannot read `identity` tables                                         | Messenger uses an in-process Identity contract (`IdentityAccess`): session check, account eligibility. Public names live in Messenger's own `messenger.profile`, which the person sets explicitly                                                                                                                                  |
| [Hosting (TECH_CARD)](../TECH_CARD.md), [vercel.json](../../vercel.json) | The hosted API is a Vercel Function                                             | Functions cannot hold WebSocket connections. The gateway runs only in a persistent Node process (local `pnpm dev:api`); a container host is required before any hosted use (blocker MR-B2)                                                                                                                                         |

## Data owner and boundaries

- **Owner:** Messenger (`apps/api/src/messenger/`), schema `messenger`, owner role `mdz_owner_messenger`, runtime role `mdz_api_messenger` (SELECT, INSERT, UPDATE on its tables; DELETE only on `block`). No other module reads these tables.
- **Identity contract** (`apps/api/src/identity/access.ts`, in process, ADR-014): `fromRequest`/`fromToken` → principal `{accountId, sessionId}` for FULL, non-decoy sessions only; `validSessions(ids)` (session valid and account ACTIVE); `activeAccounts(ids)`; `onSessionEnded(listener)`, fired by sign-out and session revocation.
- **Web:** `apps/web/src/app/chat/live/` talks only to same-origin `/api/v1/*` (src/proxy.ts) with the HttpOnly session cookie, plus one WebSocket to the realtime origin. Nothing is stored in browser storage.

## Database (development migration `20261208000100_messenger_private_mvp`)

| Table                 | Purpose and key constraints                                                                                                                                                                                                                                                                           |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `profile`             | Public messaging identity: `account_id` PK, `username` unique (`^[a-z][a-z0-9_]{2,31}$`), `display_name` 1–64, `discoverable`, `show_last_seen`, `last_seen_at`. No email or phone                                                                                                                    |
| `conversation`        | `kind` CHECK `PRIVATE`, `pair_key` unique (`minId:maxId`): one conversation per pair even under concurrent creation; `last_sequence` (per-conversation counter), `last_message_at`                                                                                                                    |
| `conversation_member` | PK `(conversation_id, account_id)`, `delivered_sequence` ≥ `read_sequence` (CHECK): Delivered and Seen cursors                                                                                                                                                                                        |
| `message`             | `sequence` unique per conversation (gap-free, assigned by `UPDATE … last_sequence+1 RETURNING`), unique `(conversation_id, sender, client_message_id)` (idempotency), `revision`, `state` VISIBLE/DELETED, `ciphertext`, `wrapped_key`, `key_id`, `request_hash`. CHECK: DELETED rows hold no content |
| `message_hidden`      | Delete for me: `(message_id, account_id)`                                                                                                                                                                                                                                                             |
| `block`               | `(blocker, blocked)`, distinct accounts; enforced in both directions on send, open, search and presence                                                                                                                                                                                               |
| `report`              | References only: reporter, conversation, optional message, reason `spam`/`harassment`/`other`, status `RECEIVED`. No content snapshot, nobody reviews them in this scope                                                                                                                              |
| `outbox_event`        | Transactional outbox: written in the same transaction as the change, published after commit (`FOR UPDATE SKIP LOCKED`)                                                                                                                                                                                |

Applied to `meduzellar_test` and `meduzellar_dev` (local). Not applied to any hosted database.

## HTTP contract (`/api/v1`, session cookie, `Cache-Control: no-store`)

Errors use the envelope `{error: {code, message, correlationId, reason?, retryAfter?}}`. Codes: `VALIDATION_FAILED` 400, `UNAUTHENTICATED` 401, `FORBIDDEN` 403, `NOT_FOUND` 404, `STATE_CONFLICT` 409, `RATE_LIMITED` 429, `DEPENDENCY_UNAVAILABLE` 503. Reasons: `PROFILE_REQUIRED`, `USERNAME_TAKEN`, `CANNOT_MESSAGE`, `IDEMPOTENCY_MISMATCH`, `REVISION_MISMATCH`, `DELETED`. A conversation the viewer is not a member of is always 404.

| Method and path                                                | Body / query                                                                                                          | Answer                                                                                                                                                                           |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET messenger/profile`                                        | —                                                                                                                     | `{profile \| null}`                                                                                                                                                              |
| `PUT messenger/profile`                                        | `{username, displayName, discoverable?, showLastSeen?}`                                                               | `{profile}`; 409 `USERNAME_TAKEN`                                                                                                                                                |
| `GET messenger/people`                                         | `q` (3–32, leading `@` ignored), `cursor`                                                                             | `{items: [{accountId, username, displayName}], nextCursor}`; discoverable, active, not blocked either way, never the viewer                                                      |
| `GET messenger/people/:accountId`                              | —                                                                                                                     | `{person: {accountId, username, displayName, accountType, presence                                                                                                               | null, professional | null, conversationId, blockedByMe}}`; 404 when not visible ([MA-DEC-034](DECISION_REGISTER_HY.md)) |
| `GET messenger/people` (since MA-DEC-027, 2026-12-09)          | `q` (1–64, any script, case-insensitive, leading `@` ignored), `cursor` (`<rank>:<username>`, only for 3+ characters) | Up to 20 `{accountId, username, displayName}`, ranked: exact username, exact display name, username prefix, name or word prefix, substring; ties by username. Same privacy rules |
| `POST messenger/socket-tickets`                                | `{}`                                                                                                                  | 201 `{ticket, expiresAt, path}`: single use, 60 s                                                                                                                                |
| `POST messenger/blocks` / `DELETE messenger/blocks/:accountId` | `{accountId}`                                                                                                         | 204                                                                                                                                                                              |
| `POST messenger/reports`                                       | `{conversationId, messageId?, reason}`                                                                                | 201 `{id}`                                                                                                                                                                       |
| `GET conversations`                                            | `cursor`                                                                                                              | `{items: ConversationView[], nextCursor}` (newest activity first)                                                                                                                |
| `POST conversations`                                           | `{peerAccountId}`                                                                                                     | `{conversation}`: opens or creates the one private conversation                                                                                                                  |
| `GET conversations/:id`                                        | —                                                                                                                     | `{conversation}`                                                                                                                                                                 |
| `GET conversations/:id/messages`                               | `before` \| `after`, `limit` ≤ 100                                                                                    | `{items: MessageView[], hasMore}` in sequence order                                                                                                                              |
| `POST conversations/:id/messages`                              | `{clientMessageId (uuid), text (1–4000, NFC, no control characters)}`                                                 | 201 stored now, 200 already stored (same id and text), 409 `IDEMPOTENCY_MISMATCH`, 403 `CANNOT_MESSAGE`                                                                          |
| `POST conversations/:id/receipts`                              | `{delivered?, read?}`                                                                                                 | `{delivered, read}`: monotonic, clamped to the last sequence; read implies delivered                                                                                             |
| `PATCH messages/:id`                                           | `{text, expectedRevision}`                                                                                            | `{message}`; sender only; 409 `REVISION_MISMATCH` / `DELETED`                                                                                                                    |
| `DELETE messages/:id?scope=me\|everyone`                       | —                                                                                                                     | 204; `everyone`: sender only, erases ciphertext and key                                                                                                                          |
| `POST conversations/:id/voice-messages` | raw `audio/webm`, `audio/ogg` or `audio/mp4` body (≤ 4 MB); query `clientMessageId`, `durationMs` (≤ 300000), `waveform` (base64url, ≤ 64 levels) | 201 `{message}` with `kind: "voice"` and `voice: {durationMs, waveform, mimeType, size}`; 200 on a repeated `clientMessageId`; 400 `UNSUPPORTED_AUDIO` for another format; 503 `VOICE_UNAVAILABLE` where storage is not configured ([MA-DEC-035](DECISION_REGISTER_HY.md)) |
| `GET messages/:id/voice` | `Range` optional | The decrypted audio for conversation members only (`206` for a range), `Cache-Control: private, no-store`; 404 otherwise |
| `GET messenger/calls/config` | — | `{iceServers, ringSeconds}` for voice calls (STUN, short-lived TURN credentials); 503 `CALLS_UNAVAILABLE` where calls are off, always in production ([MA-DEC-036](MESSENGER_VOICE_CALLS_2026-12-11.md)). Call signaling uses the call socket (`auth.purpose = 'calls'`), not HTTP |

`ConversationView`: `id, kind, peer {accountId, username, displayName, online, lastSeenAt}, lastSequence, lastMessageAt, delivered, read, peerDelivered, peerRead, unread, lastMessage, blockedByMe, canSend`. `MessageView`: `id, conversationId, sequence, senderAccountId, mine, clientMessageId (own only), state, text (null when deleted), revision, createdAt, editedAt, deletedAt`.

Rate limits per account (Redis): search 30/min (90/min and 600/h since MA-DEC-027), open 20/min, send 30/10 s, edit/delete 60/min, receipts 240/min, profile 10/min, tickets 30/min, blocks 30/h, reports 10/h.

## Socket.IO contract

- **Endpoint:** the API process, path `/api/v1/messenger/socket`, WebSocket transport only (no long-polling, no cookies), exact `Origin` check against Identity's trusted origins before the handshake, 8 KB frames, Redis adapter for multi-instance rooms.
- **Authentication:** `auth: {ticket}` from `POST messenger/socket-tickets`. The ticket is stored hashed in Redis and consumed with `GETDEL`; the session must still be valid. A refused socket receives `session.ended` and is disconnected.
- **Rooms:** chosen by the server only: `account:<id>`, `session:<id>`. Clients cannot join anything.
- **Session end:** sign-out and revocation disconnect that session's sockets at once (`onSessionEnded`); a 15 s sweep drops sockets whose session expired or whose account is no longer ACTIVE.

| Server → client                                           | Payload                                        | To                               |
| --------------------------------------------------------- | ---------------------------------------------- | -------------------------------- |
| `ready`                                                   | `{accountId}`                                  | the socket, after authentication |
| `conversation.created`                                    | `{conversation}` (per viewer)                  | both members                     |
| `message.created` / `message.updated` / `message.deleted` | `{message}` (per viewer)                       | members who did not hide it      |
| `message.hidden`                                          | `{conversationId, messageId}`                  | the account that hid it          |
| `receipt.updated`                                         | `{conversationId, accountId, delivered, read}` | both members                     |
| `presence.changed`                                        | `{accountId, online, lastSeenAt}`              | contacts not blocked either way  |
| `typing.changed`                                          | `{conversationId, accountId, typing}`          | the other member                 |
| `block.changed`                                           | `{accountId, blocked}`                         | the blocker only                 |
| `session.ended`                                           | `{}`                                           | sockets of an ended session      |

Client → server: `typing.start` / `typing.stop` `{conversationId}` (membership checked, 20 per 10 s per socket). Messages are never sent over the socket: HTTP is the only write path, the socket only announces durable changes from the outbox.

## Message lifecycle

1. The client creates `clientMessageId`, shows the message as Sending, and `POST`s it.
2. In one transaction the server checks membership, blocks and eligibility, assigns the next sequence, seals the text (random data key, AES-256-GCM, AAD `messageId:revision`, key wrapped with the KEK), advances the sender's cursors and writes `message.created` to the outbox.
3. After commit the relay publishes per-viewer events. The recipient's client posts `delivered`, and `read` while the conversation is visible on screen; the sender sees Delivered and Seen from `receipt.updated`.
4. Retry uses the same `clientMessageId`: the server returns the stored message (200) instead of a duplicate.
5. After a reconnect the client reloads the list and asks `messages?after=<newest stored sequence>` for every open thread, then retries failed sends.
6. Edit re-seals with a new data key (revision + 1). Delete for everyone nulls ciphertext, wrapped key, key id and request hash (crypto-erasure). Delete for me hides the message for that account only.

Presence (Redis sorted set, 60 s TTL, refreshed every 15 s) and typing (memory, 6 s client expiry) are never stored in PostgreSQL. `last_seen_at` is stored only when the person shares it. Logs and outbox payloads carry ids, never text.

## Tests and evidence (2026-12-08)

- `apps/api/test/messenger.integration.test.mjs`: 17 tests on the real `meduzellar_test` database, Redis db 13 and real Identity accounts. They cover:
  - search privacy, username uniqueness, a RESTRICTED session never being a principal
  - one conversation per pair under a race, a third party receiving 404 everywhere
  - ciphertext at rest and no text in the outbox
  - idempotency under 5 concurrent sends, gap-free sequences
  - edit authorization, delete erasure, monotonic receipts, blocks in both directions
  - relay events per member, single-use tickets, multi-tab presence, a revoked session being invalidated

  Identity's 47 tests still pass (64 in total).

- **Real two-user browser test (21/21 steps passed).** Setup:
  - the real web (`next start`) and the real API with Socket.IO, run against an isolated `meduzellar_test` database and Redis db 14
  - installed Chrome, with three independent browser contexts

  Registration and email verification run through the UI. The test covers:
  - landing on `/chat`, profile setup, search and conversation creation
  - live delivery both ways, refresh with history kept, typing, online and last seen, Delivered and Seen
  - offline catch-up with an automatic, non-duplicated resend
  - concurrent duplicate submissions (one stored, 409 on reused id with other text)
  - edit, delete for everyone and delete for me
  - blocking (API 403, composer replaced on both sides), a third user receiving 404
  - sign-out closing another tab's socket from the server, and signing in again

  The database check after the run: every visible message was ciphertext, the deleted message had no ciphertext, and the outbox held no text.

- **Socket handshake probes:**
  - no ticket → refused with `session.ended`
  - forged ticket → refused with `session.ended`
  - foreign `Origin` → handshake rejected
  - no `Origin` → handshake rejected
- **Browser suite** (`apps/web/e2e`):
  - The live private chat runs with mocked Messenger answers. This checks the UI only and is not evidence that messaging works.
  - Socket off (`MEDUZELLAR_REALTIME_ORIGIN=none`).
  - Sample groups, channels and AI are unchanged.

## Local start (development)

```sh
pnpm --filter @meduzellar/api db:local migrate meduzellar_dev   # applies the messenger migration
# .env: IDENTITY_ENABLED=1, MESSENGER_ENABLED=1, MESSENGER_KEK=<64 hex, own secret>,
#       MDZ_DATABASE_MESSENGER_URL=postgresql://mdz_api_messenger@127.0.0.1:5432/meduzellar_dev,
#       MDZ_DATABASE_API_OWNER_POOLS=2, MDZ_DATABASE_OWNER_POOL_MAX=4, REDIS_URL running
pnpm dev:api    # API and Socket.IO on 127.0.0.1:4100
pnpm dev        # web on http://localhost:3000; the socket origin defaults to the loopback API
```

## Open blockers before any hosted use

- **MR-B1 KMS:** the key-encryption key comes from configuration. Production needs a chosen KMS and key rotation; until then Messenger refuses production.
- **MR-B2 socket host:** Vercel Functions cannot hold WebSockets. A container or VM host for the API (or a separate realtime process), `MEDUZELLAR_REALTIME_ORIGIN` (https) and a reviewed cross-origin WebSocket policy are required.
- **MR-B3 retention:** message retention periods are PROPOSED in [message-retention](message-retention/README.md); nothing is purged automatically yet.
- **MR-B4 moderation:** reports are stored as references; review needs a second person (ACCESS_CONTROL §6).
- Production database migration, monitoring of the outbox relay and load testing are not done.
