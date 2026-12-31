# Network ↔ Messenger integration: developer handoffs

Status: written 2026-12-31, **not sent**. Development only. Nothing is committed, staged, pushed or merged.
Branch `feat/network-messenger-integration` (worktree), base commit `c091a5b`.

Updated after the pre-commit remediation: [review](NETWORK_MESSENGER_PRECOMMIT_REVIEW_2026-12-31.md), [commit manifest](NETWORK_MESSENGER_COMMIT_MANIFEST_2026-12-31.md).

Related: [final report](NETWORK_MESSENGER_FINAL_REPORT_2026-12-31.md), [integration record (Armenian)](NETWORK_MESSENGER_INTEGRATION_2026-12-31.md).

## Contracts and ownership

| Area                                                                                  | Owner                   | Public entry                              | Stored data                           |
| ------------------------------------------------------------------------------------- | ----------------------- | ----------------------------------------- | ------------------------------------- |
| Account identity, sessions, rate limits                                               | Identity                | `identity/access.ts`, `identity/actor.ts` | `identity.*`                          |
| Global block, restriction, conversations, messages                                    | Messenger               | `messenger/public.ts`                     | `messenger.*`                         |
| Follow, connection, requests, Network notices, professional profile and both consents | Professional Network    | `professional-network/public.ts`          | `professional_network.*`              |
| Posts, audience, media, polls, "may share", post previews                             | Feed                    | `feed/public.ts`                          | Feed tables in `professional_network` |
| People cards, profile, Network search, notice presentation                            | `people` (composition)  | `/api/v1/network/people*`                 | none                                  |
| Post sharing                                                                          | `sharing` (composition) | `POST /api/v1/network/shares`             | none                                  |

Real-time events belong to Messenger (outbox and Socket.IO). Feed and Network notices have no push channel.
A composition module asks owners through their public entry and owns no table.

### HTTP contracts added

All need a session, answer `Cache-Control: no-store`, and are rate limited per account across instances (Redis; Redis failure answers 503).

- `POST /api/v1/network/shares` `{shareId, postId, recipients[1..10], text?}` → `{results:[{accountId, status:'sent', conversationId} | {accountId, status:'failed', reason}]}`.
  `reason` is `post_unavailable`, `unavailable`, `rate_limited` or `retry`. `unavailable` deliberately covers blocked, restricted, closed to new chats, inactive and unknown.
  A retry reuses `shareId` with the same content; the message id is derived from sender, `shareId` and recipient, so it is stored once. Limit 30 requests a minute; each message also counts against Messenger's send limit.
- `GET /api/v1/network/feed/shared-posts?ids=` (1..50) → `{items:[{id, state:'available', author, kind, excerpt, truncated, edited, createdAt, version, media, pollQuestion} | {id, state:'unavailable'}]}`. Deleted and not-permitted look the same.
- `GET /api/v1/network/people/search?q=&cursor=` → `{items, nextCursor}`, 20 a page, 90 a minute.
- Messenger people search also accepts `for=share` (leaves out restricted people and those closed to new chats with no conversation).
- `GET /api/v1/network/people/notices` → `{items, unread}` (latest page); `POST …/notices/read` `{through}` → 204.
- Messenger message: `kind: 'post'` with `post: {id}`. A post message cannot be forwarded.
- Professional profile: `shareInNetwork` (new, default `false`) beside `shareInMessenger`.
- Relationships: `GET /api/v1/network/relationships`, `…/connections`, `…/connection-requests`; under `/api/v1/network/relationships/:accountId`: `POST|DELETE follow`, `POST|DELETE connection-request`, `POST connection-request/accept|decline`, `DELETE connection`.
- People: `GET /api/v1/network/people`, `…/people/:accountId`.
- Block and restriction (Messenger-owned): `GET|POST /api/v1/messenger/blocks`, `DELETE …/blocks/:accountId`; the same shape under `/api/v1/messenger/restrictions`.

### Compatibility rules for later changes

- Add fields; do not rename or repurpose them. Any change to a `public.ts` export, a message `kind`, the sealed post reference (`v: 1`) or a bridge function needs both developers.
- `message_kind` and `message_search_text_idx` are changed together.
- Nobody reads another module's tables. The only cross-schema path is the reviewed bridge (below).

## Database review summary (for the human reviewer)

**No human review has happened.** Migrations, in order:

| Migration                                      | Owner role           | Change                                                                     |
| ---------------------------------------------- | -------------------- | -------------------------------------------------------------------------- |
| `20261230000100_messenger_outbox_claim`        | Messenger            | outbox lease                                                               |
| `20261231000100_messenger_block_revision`      | Messenger            | block revision counter and trigger                                         |
| `20261231000200_network_relationships`         | both                 | follow, connection, request, restriction, `SECURITY DEFINER` bridge        |
| `20261231000300_relationship_bridge_hardening` | both                 | pinned `search_path`, `sever_pair` needs a real block, pair-update trigger |
| `20261231000400_messenger_shared_post`         | Messenger            | `POST` message kind; search index recreated                                |
| `20261231000500_network_consent_and_notices`   | Professional Network | `share_in_network`; `network_notice`                                       |
| `20261231000600_block_removes_notices`         | Professional Network | `sever_pair` also deletes the pair's notices                               |

Review points:

1. The bridge (ADR-014): `messenger.block` trigger calls `professional_network.sever_pair` in the same transaction; `EXECUTE` is granted per function and owner role; runtime roles can run neither.
2. `20261231000400` drops and recreates a partial index inside its transaction. On a large `message` table this blocks writes while it builds. Plan a concurrent rebuild or a quiet window before any production use.
3. `network_notice` holds ids and times only; the runtime role may update only `created_at` and `read_at`.
4. No down migrations. Rolling back the application after `…0400` leaves `POST` rows that older code does not know.
5. All migrations replay from an empty database. `prisma migrate diff` reports the same five objects that differed before this work (`early_access_signup` table, AI answer-question embedding index, attachment index, chunk embedding and search indexes with a default, workspace audit event index). None is from this integration.

## Handoff A: dev-Artur (Network)

**Done for Network.** Relationships API and real buttons; real profile page and author names; member search on Discover; "Your network" notices on `/notifications`; Share on server Feed posts; independent Network consent; block cleanup; candidate access for Feed reads with no 1000-identity cap.

**Feed behaviour to know.** Public audiences are authorized candidate by candidate, at most 100 per call, and anything partial or stale refuses the whole request. Polls: a block changes no totals, and unblocking adds no vote (owner decision D11). New Feed methods `shareable` and `sharedPosts` are the only thing Messenger sharing asks Feed.

**Please review:** every change under `apps/api/src/feed/`, including `media-processing.ts` (the video poster was silently never produced; it now reads the raw frame into memory) and `candidate-provider.ts` (account states now come from the block answer; see the contract note in `apps/api/src/contracts/blocking.ts`). Also `apps/web/src/app/(app)/network/_feed/`, `_people/`, `_relationships/`, `_sharing/`.

**Contracts you depend on:** `apps/api/src/contracts/` (identity, blocking, restrictions), `apps/api/src/messenger/public.ts`, `apps/api/src/professional-network/public.ts`, `apps/api/src/feed/public.ts`. Real-time events are Messenger's; Feed and notices have none.

**You can continue without waiting for dev-Rado:**

- Discover and My Network are still sample pages apart from member search.
- Server Feed is still opened by a button; deciding it as the default entry is yours.
- Author presentation: offices show "Office"; a person without a public profile shows "Meduzellar member".
- Profile page refreshes on return to the tab, not by push.
- In-app list and preferences for Feed interaction notifications and Network notices.
- Query count went down by one duplicate read (review §26); latency is about the same. Any further reduction must keep the stale-revision refusal.
- Restriction applies to messaging and calls only; it never hides Network content. Block applies everywhere.
- Two long Marketplace journeys (`apps/web/e2e/seller.spec.ts`, unchanged by this work) can exceed 30 s on a busy machine.
- Run `media.test` on Linux with GStreamer at `/usr/bin/gst-launch-1.0` and `prlimit`, and check a real video poster.

**Needs both developers or the owner:** office identity mapping and acting permission (today refused), a push channel for Feed changes, translation of shared posts.

## Handoff B: dev-Rado (Messenger)

**Done for Messenger.** Block and restriction as platform and Messenger rules; Seen suppression after a block; presence and typing rechecks; `POST` messages with live previews; recipient picker and people search; links to Network profiles.

**Fixed since the previous handoff:** a failed share leaves no conversation (`sharePost` in `messenger.service.ts`); a block removes notices; the composer returns after unblock without a reload; an ended session in the share dialog goes to sign-in; Voice and Video call controls follow `canSend` (`chat/live/live-conversation.tsx`, `chat/information/conversation-information.tsx`).

**Carried over from your original tree:** your uncommitted Messenger reliability work (outbox lease migration `20261230000100`, realtime fencing and its test, people search helpers, recovery changes) is contained in the integration. Compare before committing it a second time.

**Performance** (one local machine, 5,000-message conversation, ms p50/p95): send 6.9/9.0; newest history 3.7/5.0; search recent 4.7/7.1; search with no match 46.5/49.5; conversation list 10.4/12.7; outbox relay 1,471 events a second. No target is agreed, so these are a baseline, not a pass.

**Remaining Messenger work, independent:** browser coverage of restriction for reactions (API-covered); real call audio; the presence event now rereads the peer's conversation each time; a restriction that fails to end a running call has no relay retry; group sharing waits for groups to exist; production is still blocked by the KMS and socket host items (MR-B1, MR-B2) and voice and attachment storage.

**Separate from this integration:** AI Assistant phases (their own branch and gates); translation backend (no API exists); production infrastructure.

**Safe Git sequence (for a person, after the owner asks):** stage the manifest's files by name and commit on the feature branch; push that branch (it does not deploy); after reviews, make a trial merge with the AI branch in a new worktree using Table D of the review; run all suites on it; only then consider `main`.

**Next Messenger-native work once published:** reaction-restriction browser scenario, call audio check, relay retry for ending restricted calls. AI Assistant phases stay separate.

## Required shared work before merge

1. Human review of the bridge and the migrations.
2. dev-Artur's review of the Feed changes.
3. An owner decision on the intermittent password-recovery browser test (`apps/web/e2e/behavior.spec.ts`), outside this work.
4. A decision register number for NM-D10.
5. Reconciliation with `feat/ai-assistant-production`, which also touches Messenger files and has uncommitted work.
