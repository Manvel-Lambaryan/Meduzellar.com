# Private messaging completion: decision and implementation (MA-DEC-037, 2026-12-12)

**Status:** owner-requested, development only, in one-to-one conversations. Messenger is not
running in production. On Vercel it is refused; on a server of the owner's (MA-DEC-025) it starts
only with the owner's KMS settings. These features have **no separate production switch**: an API
deployed there from this code includes them and needs this record's migration, so such a deploy
needs an authorization that names MA-DEC-037.
Group and channel backends, video, AI, attachments and end-to-end encryption are not authorized
by this record. Messages are encrypted at rest with a server-held key. This is **not**
end-to-end encryption.

## What people can do

| Area | Behaviour |
|---|---|
| Message actions | Reply, edit and delete one's own, copy, forward, pin, select several, info, report. Right click, the ⋯ button, the context-menu key, or a long press (a sheet at the bottom of phones). |
| Reply | Quote with author and up to one line of text. Pressing it goes to the original and marks it for 2 s. A deleted original says "Deleted message"; one the viewer removed or cleared says "Message not available". |
| Forward | Text only: up to 20 messages to up to 5 of the viewer's own chats, in the order written. The copy says "Forwarded" and nothing about who wrote it or where. |
| Delete | For me, or for everyone (own messages only), one or up to 100, always after a question. |
| Reactions | One per person per message; six quick ones and a full picker with search. |
| Pins | Up to 50 messages per chat, shared by both people, under the header and in a list. |
| Status | Sending, Trying again, Sent, Delivered, Seen, Not sent. "Seen" comes only from the other person's read receipt. |
| Unread | Per chat, total in the Chats heading and page title; a "New messages" line; a long unread part opens at its first message; mark read and unread. |
| Search | In one chat (highlight, count, older and newer match, jump) and in all of the viewer's private chats (in the Chats search). |
| Chats | Mute (8 hours, a week, always), archive, pin (up to 20), drafts on all devices, clear history for oneself, block, report. |
| Privacy | Switches for online, last seen, typing, read receipts and being found. They apply to all chats. |

## Decisions

1. **No index of words.** Messages are sealed, so a text index would undo that. Search decrypts
   the caller's own messages from new to old in batches of 250, at most 2000 per request and 20
   results; a cursor continues. The words travel in a POST body, never in a URL or a log.
   Cost grows with the length of the history; this must be decided again before large volumes.
2. **Reactions and drafts are content.** They are sealed with the same AES-256-GCM envelope as
   text, bound to message and account (`reaction:<message>:<account>`) or conversation and
   account (`draft:<conversation>:<account>`).
3. **Changes can be recovered.** Each edit, deletion and reaction takes the conversation's next
   `change_sequence` under its row lock. A client that was away asks for new messages by
   `sequence` and for changes by this cursor.
4. **Read receipts are separate from reading.** `read_sequence` drives the viewer's own unread
   count; `shared_read_sequence` is what the other person is told. It stands still while receipts
   are off, and clearing history never counts as reading. Switching receipts on again does not
   reveal what was read before, until something newer is read. Turning one's own receipts off does
   not hide the other person's.
5. **Forwarding stores no origin.** Only `forward_hops` is kept; nothing links a copy to its source.
6. **An archived chat returns** with a new message unless it is muted. A chat is either archived
   or pinned.
7. **Five seconds before "offline".** A reload or a short drop is not shown. Someone who hides
   both online and last seen causes no event when they leave.
8. **Blocking is not announced** to the blocked person; their next message is refused. Own
   reactions and pins can still be removed after a block, not added.

## API

All routes need a FULL session, `Origin` on writes, and membership checked in the database;
anything else is `404`, the same for foreign and missing ids. Unknown fields are refused.

| Route (`/api/v1`) | Purpose | Limit per account |
|---|---|---|
| `POST conversations/:id/messages` | now takes `replyToMessageId` | 30 / 10 s |
| `GET conversations/:id/messages?around=` | a window around a message; `hasNewer`, `changeCursor` | |
| `GET conversations/:id/changes?cursor=` | missed edits, deletions, reactions, hidden ids | |
| `GET conversations/:id/pins` | pinned messages the caller can see | |
| `PATCH conversations/:id/preferences` | `mute`, `archived`, `pinned`, `markedUnread` | 60 / min |
| `PUT conversations/:id/draft` | save; empty text removes | 120 / min |
| `POST conversations/:id/clear` | clear for the caller | 60 / min |
| `POST conversations/:id/receipts` | the answer now has `unread` | 240 / min |
| `PUT`, `DELETE messages/:id/reaction` | set, replace, remove | 60 / min |
| `PUT`, `DELETE messages/:id/pin` | pin, unpin | 60 / min |
| `POST messages/forward` | per chat result; safe to repeat | 100 copies / min |
| `POST messages/delete` | up to 100, `me` or `everyone`, all or nothing | 60 / min |
| `POST messenger/search` | one chat or all of one's own | 60 / min |
| `PATCH messenger/settings` | privacy switches | 10 / min |

## Socket events

HTTP stays the only way to write. Outbox rows hold ids and counters, never text; the relay builds
each person's payload from the database, so hidden and cleared messages are never sent.

New: `reaction.changed`, `pins.changed` (both members), `conversation.updated`,
`profile.updated` (the person's own tabs only). Changed: `receipt.updated` gives the reader's own
tabs `unread`, and the other person only the shared cursors. Typing stays in memory and Redis and
is never stored in PostgreSQL.

## Database

Migration `20261212000100_messenger_private_completion`, additive: columns on `profile`,
`conversation`, `message` and `conversation_member`; tables `reaction` and `pinned_message`;
indexes for changes and the search walk. Besides `block`, `mdz_api_messenger` can `DELETE` only
in the two new tables. Applied to the local `meduzellar_dev` and `meduzellar_test` only.

## Web client

- One send queue per chat; a failed send is tried again after 1.5, 4 and 10 s with the same
  `clientMessageId`, and once more when the connection is back, so nothing is stored twice.
- At most 400 messages per chat stay in memory. The message being read keeps its place while
  pages load or are dropped around it.
- The list never hides a hole: a page that answers after its window was replaced is dropped, and
  a message stored past missed ones asks for those first.
- The menus use the browser's top layer; dialogs are native. Reduced motion is respected.

## Measurements

`node apps/api/test/messenger.perf.mjs 5000` after an API build: a conversation of 5000 messages
and 50 chats, rate limits off, local PostgreSQL 17 and Redis, Intel i7-7700HQ, 2026-12-12.
One client at a time, so these are latencies, not capacity.

| Operation | p50 | p95 |
|---|---|---|
| Send | 6.8 ms | 12.5 ms |
| History, newest 50 | 3.6 ms | 5.6 ms |
| Window around the first message | 3.1 ms | 6.8 ms |
| Search, 20 recent matches | 11.3 ms | 13.8 ms |
| Search, no match, 2000 decrypted | 90.1 ms | 98.5 ms |
| Search through all 5000 | 204.1 ms | 211.3 ms |
| Reaction | 7.2 ms | 11.2 ms |
| Conversation list, 50 chats | 12.2 ms | 15.4 ms |
| Outbox relay | 1006 events/s | |

In Chrome with a chat of 600 messages: 400 rows at most, the message being read moved at most
0.5 px while older pages loaded, the slowest key press took 16 ms, and one message took 143 ms
from Enter to "Sent".

## Tests

- `apps/api/test/messenger.integration.test.mjs`: real PostgreSQL and Redis; membership,
  blocking, races, idempotency, privacy and limits.
- `apps/web/e2e/messaging.spec.ts`: the browser, against a mocked API, on desktop and phone, with
  axe checks (WCAG 2.2 AA) and a real long press.
- `apps/web/src/app/chat/live/thread.test.ts`: the client's list rules.
- By hand-run script, not in the repository: three real accounts in separate browsers against the
  real stack (77 checks), a long chat (7), and the voice-call regression (63).

## Known limits

- Voice messages and calls cannot be forwarded.
- Search slows linearly with history, and its decryption runs on the API's own thread.
- Reports are stored; there is no review process yet.
- There are no push notifications, so muting affects only badges and counts.
- An iPhone's keyboard and long press were not tested on a real device.

## Before production

Separate owner authorization; the infrastructure of MA-DEC-025 (Google Cloud KMS and the socket
host), which is prepared in code but has not been deployed or tried; the open retention and legal
review (G-8); and this migration, applied by the owner's approved process before the new API starts.
