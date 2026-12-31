# Network ↔ Messenger integration: final report (Phases 07–11 and remediation)

Date: 2026-12-31. Development only. Nothing is committed, staged, pushed, merged or deployed.

**STATUS: NETWORK_MESSENGER_INTEGRATION_PARTIAL**
**COMMIT_READINESS: NOT_READY**
**PUSH_READINESS: NOT_READY**
**ARTUR_HANDOFF_READINESS: PARTIAL**

Related: [handoffs and contracts](NETWORK_MESSENGER_HANDOFFS_2026-12-31.md), [integration record (Armenian)](NETWORK_MESSENGER_INTEGRATION_2026-12-31.md).

## 01. Executive Summary

Feed post sharing through Messenger, people search, Network notices and permission recovery are implemented and run against the real API. The approved decisions D01–D12 are implemented or, for office authority, refused by default as D12 requires.

It is partial because:

- The video path (transcoding and poster) has not run: GStreamer is not installed here. 6 Jest tests fail for that reason.
- No human has reviewed the `SECURITY DEFINER` bridge, the migrations or the Feed changes.
- Feed changes and notices have no server push; clients poll and refresh.
- Browser coverage is thin for restriction beyond text, for picture and poll previews, and for video.
- Office acting authority has no verified mapping.

The review and tests in this assignment found and fixed real defects, including a video poster that was never produced, an old notice reappearing after unblock, and an over-limit share answering 500.

## 02. Initial Repository and Integration State

- Original tree: branch `feat/ai-assistant-production`, HEAD `7733751`, with uncommitted work of its own.
- Integration worktree: branch `feat/network-messenger-integration`, HEAD `c091a5b`, all work uncommitted (57 modified and 38 untracked files at the start of this assignment).
- A snapshot (hashes and archive) was taken before changes.

## 03. Historical Implementation Review

Earlier phases delivered: shared identity and blocking contracts, one global block owned by Messenger, relationships with transactional cleanup, restriction, Seen suppression, candidate access for Feed reads, a real profile page and the links between profile and chat. Their description is §1–16 of the integration record.

## 04. Verification of Previous Phase Claims

Claims were checked by reading the code they concern and rerunning the suites, not by replaying each earlier report line by line. See Table A.

### Table A: historical phase verification

| Phase                                         | Previously claimed                                                        | Actual state | Corrections                                                              | Verification                           | Final status                    |
| --------------------------------------------- | ------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------ | -------------------------------------- | ------------------------------- |
| 01, Messenger reliability and contracts       | Shared contracts, outbox lease                                            | Present      | None in this assignment                                                  | Messenger 126/126, contract Jest tests | Verified by tests               |
| 02 + 10.1, database and global block          | One block source, revision, Feed applies it                               | Present      | None                                                                     | Messenger and network suites           | Verified; human review pending  |
| 02.1 + 04, block completion and relationships | Atomic cleanup, restriction, Seen                                         | Present      | Race now tested; notices added after the bridge needed a read-time check | Network 38/38                          | Verified; bridge review pending |
| 02.2 + 03 + 05 + 06, hardening and profile    | Candidate access, >1000 audiences, profile, 23 HTTP tests, partial status | Present      | Video poster never worked; Network reused the Messenger consent          | Network suite, `network.mjs` 31/31     | Partial: GStreamer, review      |

## 05. Previous Findings and Resolutions

All earlier findings F-01 to F-25 and the addendum findings F-26 to F-45 are reassessed in §33 (Table C).

## 06. Feed Post Sharing Architecture

`apps/api/src/sharing` composes two public contracts and owns no data. Feed answers whether the sender may pass the post on (`shareable`); Messenger answers whether each person may be written to and stores the message. Both are asked at each send. Previews are served by Feed (`sharedPosts`) with the reader's own access.

## 07. Shared Post Message Model

Message kind `POST`. The sealed content is `{v:1, ref:{module:'network.feed', type:'post', id}, text}`, encrypted like text. No post text, media, author or visibility is copied. The message id is derived from sender, `shareId` and recipient. The accompanying text is searchable; post messages cannot be forwarded.

## 08. Recipient Selection and Eligibility

The dialog uses the Messenger people search with `for=share`: discoverable people, nobody blocked or restricted either way, nobody closed to new chats without an existing conversation. The server decides again at send time.

## 09. Multi-Recipient Sharing

1 to 10 recipients, deduplicated, not oneself. Each is judged and written separately; one refusal does not undo the others. The response lists each result and the client retries only the failed ones. 30 requests a minute per account.

## 10. Shared Post Preview

Author, up to 200 characters, edited mark, first media thumbnail with count, poll question, "Open post". Ids are batched (50). Nothing is cached after the last card leaves the screen; stale responses are dropped.

## 11. Shared Resource Authorization

Sharing grants nothing (D09). A reader without access gets `unavailable`. An "Only Me" post cannot be shared. Media loads through the existing authorized media route.

## 12. Shared Resource Deletion and Revocation

Edits show the current text. Deletion, visibility loss and blocking turn the card into `unavailable`. The client refreshes on focus, online, visibility, `block.changed`, reconnect and every 30 seconds; so without one of those events a shown preview can stay up to 30 seconds. The server refuses immediately.

## 13. People Search Architecture

One SQL query in Messenger (`people-search.ts`) serves Messenger search, the recipient picker and Network discovery. Network adds the account type and, with consent, a professional title.

## 14. People Search Implementation

Name or username, Latin, Armenian and Cyrillic (ICU case mapping), ranked, 20 a page with a keyset cursor from three characters. UI: Messenger search and a "Meduzellar members" section on Discover, apart from the sample content.

## 15. Search Eligibility and Privacy

Only discoverable profiles; never oneself; blocked pairs are excluded in the query on every page. Network drops accounts that are not `ACTIVE`, so a page can hold fewer than 20. 90 requests a minute.

## 16. Real-time Synchronization

Messages, calls, presence, typing and block changes use the existing outbox and Socket.IO. A block change or reconnect also tells open post cards to recheck. Feed edits, visibility changes and notices are not pushed.

## 17. Multi-Session and Multi-Device Recovery

Messenger recovery was verified by its integration suite over two gateways. A post card catches up after a lost connection (`sharing.mjs` S13) and a second account in the same browser sees nothing of the first (S15). Post cards on two devices at once were not tested.

## 18. Notifications

Network notices: new follower, connection request, request accepted; one per recipient, actor and kind; written in the relationship transaction. A shared post notifies through Messenger unread only. There are no preferences and no push for notices. Existing Feed interaction notifications have no in-app list.

## 19. Notification Authorization and Navigation

At read time a notice needs a visible, active, unblocked actor **and** a follow, request or connection that still exists. The unread count includes only what is shown. Each notice links to the actor's profile (link present in code; the click was not browser tested).

## 20. Identity and Profile Integration

The person is the Identity account; ids from the client prove nothing. Profile ↔ conversation links work both ways. Network shows professional details only with its own consent (D10); all four combinations and withdrawal are tested.

## 21. Global Blocking

One Messenger-owned block applies across Network, Feed, search, sharing, notices, messaging and calls (D01). It removes follows both ways, the connection and pending requests; unblocking restores nothing; history stays (D02). Poll totals do not change and no duplicate vote appears after unblock (D11). Office blocks do not block employees (D05).

## 22. Relationships and Restrictions

Follow, request, accept, decline, cancel, remove. Restriction is independent (D03): it stops messages, edits, reactions, calls and sharing by message, and leaves Feed, profile and relationships alone. Block, Restrict, Mute, Hide and Unfollow are separate (D06).

## 23. Read Receipt Protection

After a block no new Seen is disclosed, including queued events (D04). Seen sent before the block stays. A read after unblock is a high-water mark and covers older messages. The `delivered` position can still appear through recovery.

## 24. Office Identity Support

An `OFFICE`-intent account is an ordinary account. There is no verified mapping from a Feed `officeId` to an acting account, so acting for an office is refused (D12). Office authors show as "Office".

## 25. Database and Migration Review

Six migrations (table and review points in the handoffs document). All replay from an empty PostgreSQL 17 database. `prisma validate` passes. Drift is the same five pre-existing objects: the `early_access_signup` table, the AI answer-question embedding index, the attachment index, the chunk embedding and search indexes with a default, and the workspace audit event index. `…0400` rebuilds a search index inside its transaction, which would block writes on a large table. There are no down migrations.

## 26. SECURITY DEFINER Review

The block trigger calls `sever_pair` across schemas. `search_path` is pinned, `PUBLIC` cannot execute, runtime roles can neither run the bridge nor read the other schema, and `sever_pair` does nothing without a real block; tests cover these. **This is not a human approval**, which ADR-014 requires.

## 27. Transactional Consistency

Block and relationship removal commit or roll back together. Sends check block and restriction inside the writing transaction. Notices are written with the relationship change.

## 28. Concurrency Validation

Tested: concurrent first shares make one conversation and one message; many profile clicks on two instances make one conversation; sends racing block and unblock; a send waiting for a restriction; and, new, eight rounds of follow and accept racing two blocks, after which no follow, connection or pending request remains.

## 29. Performance Measurements

### Table E: performance

Feed, one local machine; statements exclude `BEGIN`/`COMMIT`/`SET`; "before" is the code with the 1000-identity cap, before candidate access replaced it; "after" is the current behaviour.

| Operation       | Dataset size           | Before queries | After queries | Before duration     | After duration    |
| --------------- | ---------------------- | -------------- | ------------- | ------------------- | ----------------- |
| Single post GET | 20 own posts           | 9              | 10            | not recorded here   | not recorded here |
| Recommended     | 20 own posts           | 14             | 18            | 25 ms               | 30 ms             |
| Latest          | 20 own posts           | 10             | 11            | not recorded here   | not recorded here |
| Recommended     | 50 authors             | 18             | 28            | 30 ms               | 35 ms             |
| Following       | 50 authors             | 11             | 7             | not recorded here   | not recorded here |
| Recommended     | 50 follow + 50 connect | 18             | 29            | 43 ms               | 44 ms             |
| Posts page      | 1001 to 3000 authors   | 49             | 20            | about 200 to 240 ms | about 25 ms       |
| Recommended     | 1001 to 3000 authors   | 54             | 127           | about 255 ms        | about 260 ms      |
| Latest          | 1001 to 3000 authors   | 50             | 21            | not recorded here   | not recorded here |

Complete traversal returned 934/934, 1400/1400 and 2800/2800 permitted posts with no duplicates. The extra statements authorize each batch of 100. Removing the final revision check was tried and reverted because it broke a tested stale-data guarantee.

Messenger (`messenger.perf.mjs`, 5,000 messages, p50/p95 ms): send 7.0/8.9; newest history 3.5/5.0; middle 3.4/4.7; around first 2.9/4.5; search recent 4.7/7.2; no match 45.9/49.7; all pages 117.7/121.9; reaction 7.4/10.8; changes 2.5/3.8; conversation list 10.9/14.0; outbox relay 10,398 events at 1,434/s. No targets are agreed. Sharing, people search and notices were not load tested.

## 30. Frontend and Theme Validation

Production web build passes on an isolated copy. Share card and dialog were run in light, dark and midnight on desktop and mobile, and the profile likewise; screenshots were reviewed. Keyboard: follow and block on the profile, Escape and focus return in the share dialog. No screen reader or contrast audit was done.

## 31. Browser and End-to-End Journeys

Real browser (Chrome), production build, two API instances, temporary PostgreSQL and Redis, synthetic accounts. Scripts are in `apps/web/e2e-integration/`; they are not wired into CI. Both were rerun on the final code.

### Table F: end-to-end journeys

| Journey                                  | Expected                                          | Actual      | Environment      | Evidence              | Status       |
| ---------------------------------------- | ------------------------------------------------- | ----------- | ---------------- | --------------------- | ------------ |
| Profile, follow, connect, accept         | Real state on both sides                          | As expected | Local real stack | `network.mjs` 01–05   | Pass         |
| Profile ↔ chat, Back, refresh, draft     | One conversation, state kept                      | As expected | same             | 06–09, 24             | Pass         |
| Restriction                              | Composer closes and reopens live; Network visible | As expected | same             | 11, 12, 18b           | Pass         |
| Block and unblock                        | Cleanup, unavailable, nothing restored            | As expected | same             | 13–18                 | Pass         |
| Share to two people                      | Sent once, live preview                           | As expected | same             | `sharing.mjs` S01–S03 | Pass         |
| Edit, delete, block after sharing        | Preview follows                                   | As expected | same             | S04–S06               | Pass         |
| Partial failure, restricted, Only Me     | Per-person result; not offered                    | As expected | same             | S07–S09               | Pass         |
| Discover search and notices              | Real member found; notice marked read             | As expected | same             | S10, S11              | Pass         |
| Themes, offline, consent, account switch | Fits, recovers, separate                          | As expected | same             | S12–S15               | Pass         |
| Video post shared and played             | Poster and playback                               | Not run     | needs GStreamer  | none                  | Not executed |

## 32. Complete Historical Regression Results

### Table D: test results

| Suite                              | Total | Passed | Failed | Skipped | Not executed | Reason                             |
| ---------------------------------- | ----- | ------ | ------ | ------- | ------------ | ---------------------------------- |
| Integration: identity              | 52    | 52     | 0      | 0       | 0            |                                    |
| Integration: messenger             | 126   | 126    | 0      | 0       | 0            |                                    |
| Integration: professional profile  | 10    | 10     | 0      | 0       | 0            |                                    |
| Integration: marketplace           | 15    | 15     | 0      | 0       | 0            |                                    |
| Integration: workspaces            | 15    | 15     | 0      | 0       | 0            |                                    |
| Integration: AI                    | 10    | 10     | 0      | 0       | 0            |                                    |
| Integration: AI Studio             | 34    | 34     | 0      | 0       | 0            |                                    |
| Integration: network               | 38    | 38     | 0      | 0       | 0            |                                    |
| Messenger KMS, OIDC, AI node tests | 30    | 30     | 0      | 0       | 0            |                                    |
| Jest                               | 726   | 720    | 6      | 0       | 0            | GStreamer absent                   |
| Repository script tests            | 7     | 7      | 0      | 0       | 0            |                                    |
| Playwright (mocked API, 4 workers) | 548   | 542    | 0      | 6       | 0            | Viewport conditions                |
| Real backend `network.mjs`         | 31    | 31     | 0      | 0       | 0            |                                    |
| Real backend `sharing.mjs`         | 20    | 20     | 0      | 0       | 0            |                                    |
| `pnpm audit`                       | n/a   | n/a    | n/a    | n/a     | yes          | Would send dependency metadata out |

The eight integration suites total 300. The last two API fixes (share error mapping, notice query) touch only those paths; after them the network suite, both real-backend scripts, Jest, typecheck, lint, format, boundaries and governance were rerun. The other integration suites and Playwright ran before those two fixes; no web source changed after the Playwright run.

Skipped Playwright tests run only at other viewport sizes: `chat.spec.ts` lines 270 and 287, `home.spec.ts` 253, 294 and 309, `messaging.spec.ts` 401.

## 33. All Discovered Defects

### Table C: finding register

Priority: P0 data exposure or loss now, P1 security or core function, P2 important, P3 minor. "Dev" is who carries what remains.

| ID   | Pri | Finding                                            | Root cause                                                     | Correction                                              | Validation                         | Status                                                                 |
| ---- | --- | -------------------------------------------------- | -------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------------- |
| F-01 | P1  | Cross-schema cleanup uses `SECURITY DEFINER`       | Block and relationships have different owners                  | Hardened grants and `search_path`                       | Boundary tests                     | HUMAN_REVIEW_REQUIRED                                                  |
| F-02 | P1  | Candidate access not connected                     | No runtime provider                                            | `candidate-provider.ts`                                 | Network suite                      | VERIFIED_PASS                                                          |
| F-03 | P1  | Audience cut at 1000                               | Identity cap                                                   | Per-candidate authorization                             | 1001 to 3000 authors               | VERIFIED_PASS                                                          |
| F-04 | P2  | Excessive Feed queries                             | Per-read authorization                                         | Batching; large graphs faster                           | Table E                            | PARTIAL                                                                |
| F-05 | P1  | Profile listing and block                          | Missing block facts                                            | Block required in resolver                              | Network suite                      | VERIFIED_PASS                                                          |
| F-06 | P1  | Poll visibility, voting, totals                    | Block not covered                                              | Block applied to polls                                  | Network suite                      | VERIFIED_PASS                                                          |
| F-07 | P3  | Translation authorization                          | No translation backend                                         | None; contract only                                     | Contract tests                     | OUTSIDE_APPROVED_SCOPE                                                 |
| F-08 | P2  | Office ↔ workspace mapping                         | No product decision                                            | Fail closed                                             | Contract tests                     | EXTERNAL_DEPENDENCY                                                    |
| F-09 | P1  | Relationship actions not real                      | Sample UI                                                      | Real API and buttons                                    | 03–05, 13, 18                      | VERIFIED_PASS                                                          |
| F-10 | P2  | Restriction not browser tested                     | No scenario                                                    | Scenario added                                          | 11, 12, 18b                        | VERIFIED_PASS for text (rest: F-34)                                    |
| F-11 | P2  | Feed authors and profile links                     | Placeholder names                                              | People cards                                            | Step 10                            | VERIFIED_PASS                                                          |
| F-12 | P2  | Media validation needs GStreamer                   | Not installed                                                  | None possible here                                      | 6 Jest failures                    | EXTERNAL_DEPENDENCY                                                    |
| F-13 | P3  | Image lint on `/poster.png`                        | Recorded earlier                                               | Already corrected                                       | Lint and image format check pass   | VERIFIED_PASS                                                          |
| F-14 | P3  | Duplicate notice grouping logic                    | Two copies                                                     | Reference copy kept only under `test/`                  | Jest                               | VERIFIED_PASS                                                          |
| F-15 | P3  | Outdated shared dependency document                | Not updated                                                    | Updated                                                 | Read                               | VERIFIED_PASS                                                          |
| F-16 | P2  | Rate limit per instance only                       | In-memory limiter                                              | Redis limiter                                           | Two-instance test                  | VERIFIED_PASS                                                          |
| F-17 | P1  | Build and browser E2E not validated                | Not run                                                        | Run                                                     | Build, both scripts                | VERIFIED_PASS                                                          |
| F-18 | P1  | Stale permission after block                       | Cached decisions                                               | Block revision, rechecks                                | Messenger, network, S06            | VERIFIED_PASS                                                          |
| F-19 | P1  | Late notification after revocation                 | Queued delivery                                                | Recheck at delivery and at read                         | Messenger and notice tests         | VERIFIED_PASS                                                          |
| F-20 | P1  | Duplicate conversations                            | Concurrent create                                              | Unique pair key                                         | Concurrency tests                  | VERIFIED_PASS                                                          |
| F-21 | P1  | Identity cached across accounts                    | Client cache                                                   | Cleared per account                                     | Step 19, S15, unit test            | VERIFIED_PASS                                                          |
| F-22 | P1  | Search shows unavailable profiles                  | Eligibility                                                    | Filtering in query and service                          | Search test                        | VERIFIED_PASS                                                          |
| F-23 | P1  | Relationship change races block                    | Concurrency                                                    | Pair lock and backstop trigger existed; race test added | New test                           | VERIFIED_PASS                                                          |
| F-24 | P1  | Preview after deletion                             | Copied content risk                                            | Reference only, resolved per view                       | S04, API test                      | VERIFIED_PASS                                                          |
| F-25 | P2  | Navigation state lost                              | Routing                                                        | Links and draft keeping                                 | 08, 09, 24                         | VERIFIED_PASS                                                          |
| F-26 | P1  | Messenger consent reused on Network                | One flag for two surfaces                                      | Surface-specific consent                                | Four-combination test              | VERIFIED_PASS                                                          |
| F-27 | P1  | No independent Network consent                     | Missing column and UI                                          | `share_in_network`, checkbox                            | Test, S14                          | VERIFIED_PASS                                                          |
| F-28 | P2  | Poll preservation undecided                        | No decision                                                    | D11 implemented                                         | Poll test                          | VERIFIED_PASS                                                          |
| F-29 | P2  | Office action authority                            | No mapping                                                     | Fail closed, documented                                 | Contract tests                     | EXTERNAL_DEPENDENCY                                                    |
| F-30 | P2  | Recommended query count up                         | Batch authorization replaced the cap                           | No safe reduction found                                 | Table E                            | PARTIAL                                                                |
| F-31 | P2  | Parallel Playwright failures                       | Unmocked new call; two long journeys over the timeout          | Fixture mock; `test.slow()` on those two only           | 542 passed at 4 workers            | VERIFIED_PASS; three earlier flaky tests passed without a specific fix |
| F-32 | P3  | Six skipped tests unexplained                      | Viewport conditions                                            | Explained                                               | Listed in §32                      | VERIFIED_PASS                                                          |
| F-33 | P2  | E2E only in scratch                                | Not in repository                                              | Moved in, with launcher and README                      | Run from repository                | VERIFIED_PASS; not in CI                                               |
| F-34 | P2  | Restriction browser coverage                       | Few scenarios                                                  | Text and recipient picker covered                       | API covers reactions, calls, edits | PARTIAL; voice and attachments not tested directly                     |
| F-35 | P2  | Account and identity switching                     | Not validated                                                  | Account switching tested                                | 19, S15                            | IMPLEMENTED_NOT_FULLY_VERIFIED; no identity switching exists           |
| F-36 | P1  | Video poster never produced                        | `sharp` cannot read raw pixels from a path; failure was silent | Read into memory, size check                            | New unit test                      | IMPLEMENTED_NOT_FULLY_VERIFIED                                         |
| F-37 | P2  | Network surfaces incomplete                        | Sample pages                                                   | Member search, notices, share                           | S10, S11                           | PARTIAL                                                                |
| F-38 | P3  | Author presentation without a profile              | Offices and private people                                     | Plain labels "Office", "Meduzellar member"              | Code                               | PARTIAL                                                                |
| F-39 | P2  | Distributed limits for new operations              | New routes                                                     | Same Redis limiter                                      | Two-instance tests for 30 and 90   | VERIFIED_PASS                                                          |
| F-40 | P3  | Messenger performance not run                      | Skipped earlier                                                | Run on temporary services                               | §29                                | VERIFIED_PASS as a baseline                                            |
| F-41 | P1  | Database architecture review                       | Needs a person                                                 | Summary prepared                                        | none                               | HUMAN_REVIEW_REQUIRED                                                  |
| F-42 | P3  | Translation boundary                               | Must not be blurred                                            | Not implemented, not changed                            | Contract tests                     | VERIFIED_PASS                                                          |
| F-43 | P2  | Schema drift                                       | Pre-existing                                                   | Rechecked, unchanged                                    | Diff                               | PARTIAL; five objects remain, outside this work                        |
| F-44 | P3  | Temporary artifacts                                | Test stacks                                                    | Services stopped; folders left                          | §36                                | PARTIAL                                                                |
| F-45 | P2  | Handoff completeness                               | Not written                                                    | Written, not sent                                       | Handoffs document                  | VERIFIED_PASS                                                          |
| F-46 | P2  | Escape in share dialog also closed the post behind | Event propagation                                              | Stopped at the dialog                                   | S01                                | VERIFIED_PASS                                                          |
| F-47 | P1  | Old notice returned after unblock                  | Bridge removes relationships, not notices                      | Notice shown only while the relationship exists         | New test, failed before            | VERIFIED_PASS                                                          |
| F-48 | P2  | Share over the limit answered 500                  | Identity error under the Messenger filter                      | Translated to 429 with retry time                       | New test, failed before            | VERIFIED_PASS                                                          |
| F-49 | P3  | Empty conversation can remain after a failed share | Conversation opens before the send is limited                  | Not fixed                                               | Code reading                       | PARTIAL                                                                |

Per-finding source files, limitations and owner:

| Findings                                     | Main source files                                                      | Remaining limitation               | Dev    |
| -------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------- | ------ |
| F-01, F-23, F-41, F-43                       | `prisma/migrations/20261231*`                                          | Human review; index rebuild; drift | Shared |
| F-02 to F-06, F-28, F-30                     | `api/src/feed/`, `contracts/`                                          | Query count on small Feeds         | Artur  |
| F-07, F-42                                   | `contracts/`                                                           | No translation API                 | Shared |
| F-08, F-29                                   | `contracts/identity.ts`, `feed/service.ts`                             | Owner decision                     | Shared |
| F-09 to F-11, F-25, F-35, F-37, F-38         | `web/.../network/`, `api/src/people/`                                  | Sample pages, plain author labels  | Artur  |
| F-10, F-34, F-49                             | `messenger/`, `sharing/`                                               | Coverage; empty conversation       | Rado   |
| F-12, F-36                                   | `feed/media-processing.ts`                                             | GStreamer run                      | Artur  |
| F-13 to F-17, F-31 to F-33, F-39, F-44, F-45 | `web/e2e*`, `identity/protection.ts`, `docs/`                          | Scripts not in CI                  | Shared |
| F-18 to F-22, F-24, F-26, F-27, F-46 to F-48 | `messenger/`, `sharing/`, `professional-network/`, `web/.../_sharing/` | As above                           | Rado   |
| F-40                                         | `test/messenger.perf.mjs`                                              | No targets                         | Rado   |

## 34. All Implemented Corrections

In this assignment: F-26, F-27, F-28 (decision applied and tested), F-31, F-33, F-36, F-46, F-47, F-48, tests for F-23 and F-39, and the documentation for F-15 and F-45. The features in §06–19 are new.

## 35. Remaining Defects

No open P0. No known open P1 code defect. P1 verification still open: F-01 and F-41 (human review), F-36 (video path). Open P2 and P3: F-04/F-30, F-34, F-35, F-37, F-38, F-43, F-44, F-49. This is what testing and review found; it is not a claim that there are no other defects.

## 36. Environment Limitations

- No GStreamer. Procedure: on Linux with `/usr/bin/gst-launch-1.0` and `prlimit`, run Jest for `media.test`, then upload a video in a development stack and check the poster.
- One local machine; no production or staging.
- `pnpm audit` not run.
- Temporary folders remain under the session scratch directory (about 1.2 GB, including synthetic test data and the stopped temporary database). They were not deleted.

## 37. Complete Created and Modified File List

### Table I: file inventory

"Previous" means changed by earlier phases; "Current" means changed in this assignment.

132 files.

| File                                                                                    | Change   | Purpose                   | Previous | Current | Validation                   |
| --------------------------------------------------------------------------------------- | -------- | ------------------------- | -------- | ------- | ---------------------------- |
| `apps/api/package.json`                                                                 | modified | Configuration             | yes      |         | Typecheck, Jest, integration |
| `apps/api/prisma/schema.prisma`                                                         | modified | Data model                | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/app.module.ts`                                                            | modified | Wiring                    | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/feed/SHARED_DEPENDENCIES_HY.md`                                           | modified | Documentation             | yes      | yes     | Format check or read         |
| `apps/api/src/feed/authorization.test.ts`                                               | modified | Tests                     | yes      |         | Run                          |
| `apps/api/src/feed/candidate-access.test.ts`                                            | modified | Tests                     | yes      |         | Run                          |
| `apps/api/src/feed/candidate-access.ts`                                                 | modified | Feed                      | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/contracts.ts`                                                        | modified | Feed                      | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/discovery.test.ts`                                                   | modified | Tests                     | yes      |         | Run                          |
| `apps/api/src/feed/discovery.ts`                                                        | modified | Feed                      | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/draft.test.ts`                                                       | modified | Tests                     | yes      |         | Run                          |
| `apps/api/src/feed/feed.module.ts`                                                      | modified | Feed                      | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/feed/feed.test.ts`                                                        | modified | Tests                     | yes      |         | Run                          |
| `apps/api/src/feed/media-processing.ts`                                                 | modified | Feed                      | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/feed/media.test.ts`                                                       | modified | Tests                     | yes      |         | Run                          |
| `apps/api/src/feed/notification-thread.ts`                                              | modified | Feed                      | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/notifications.test.ts`                                               | modified | Tests                     | yes      |         | Run                          |
| `apps/api/src/feed/notifications.ts`                                                    | modified | Feed                      | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/privacy.test.ts`                                                     | modified | Tests                     | yes      |         | Run                          |
| `apps/api/src/feed/privacy.ts`                                                          | modified | Feed                      | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/repository.ts`                                                       | modified | Feed                      | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/service.ts`                                                          | modified | Feed                      | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/identity/protection.ts`                                                   | modified | Rate limits               | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/messenger/calls.ts`                                                       | modified | Messenger                 | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/messenger/interactions.ts`                                                | modified | Messenger                 | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/messenger/media.ts`                                                       | modified | Messenger                 | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/messenger/messenger.controller.ts`                                        | modified | Messenger                 | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/messenger/messenger.module.ts`                                            | modified | Messenger                 |          | yes     | Typecheck, Jest, integration |
| `apps/api/src/messenger/messenger.service.ts`                                           | modified | Messenger                 | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/messenger/realtime.ts`                                                    | modified | Messenger                 | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/messenger/relay.ts`                                                       | modified | Messenger                 | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/messenger/rules.ts`                                                       | modified | Messenger                 | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/professional-network/profile.service.ts`                                  | modified | Relationships and profile |          | yes     | Typecheck, Jest, integration |
| `apps/api/src/professional-network/public.ts`                                           | modified | Relationships and profile | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/professional-network/rules.ts`                                            | modified | Relationships and profile |          | yes     | Typecheck, Jest, integration |
| `apps/api/test/identity.integration.test.mjs`                                           | modified | Tests                     | yes      |         | Run                          |
| `apps/api/test/marketplace.integration.test.mjs`                                        | modified | Tests                     | yes      |         | Run                          |
| `apps/api/test/messenger.integration.test.mjs`                                          | modified | Tests                     | yes      |         | Run                          |
| `apps/api/test/professional-profile.integration.test.mjs`                               | modified | Tests                     | yes      |         | Run                          |
| `apps/api/test/workspaces.integration.test.mjs`                                         | modified | Tests                     | yes      |         | Run                          |
| `apps/web/e2e/fixtures.ts`                                                              | modified | Browser tests             |          | yes     | Run                          |
| `apps/web/e2e/seller.spec.ts`                                                           | modified | Browser tests             |          | yes     | Run                          |
| `apps/web/src/app/(app)/network/_feed/api.ts`                                           | modified | Feed UI                   | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_feed/feed.test.ts`                                     | modified | Tests                     | yes      |         | Run                          |
| `apps/web/src/app/(app)/network/_feed/integration.ts`                                   | modified | Feed UI                   | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_feed/protected-post.tsx`                               | modified | Feed UI                   | yes      | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_feed/server-feed.tsx`                                  | modified | Feed UI                   | yes      | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/discover.tsx`                                           | modified | Network UI                |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/profiles/[id]/page.tsx`                                 | modified | Network UI                | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/notifications/notifications.tsx`                                | modified | Notices UI                |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/chat/chat-layout.tsx`                                                 | modified | Messenger UI              | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/chat/chat.module.css`                                                 | modified | Messenger UI              | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/chat/conversation-sidebar.tsx`                                        | modified | Messenger UI              | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/api.ts`                                                     | modified | Messenger UI              | yes      | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/conversation-menu.tsx`                                      | modified | Messenger UI              | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/gallery.tsx`                                                | modified | Messenger UI              | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/live-conversation.tsx`                                      | modified | Messenger UI              | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/message-dialogs.tsx`                                        | modified | Messenger UI              |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/message-list.tsx`                                           | modified | Messenger UI              |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/messenger-state.tsx`                                        | modified | Messenger UI              | yes      | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/people.tsx`                                                 | modified | Messenger UI              | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/person-profile.tsx`                                         | modified | Messenger UI              | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/thread.test.ts`                                             | modified | Tests                     | yes      |         | Run                          |
| `apps/web/src/app/chat/live/thread.ts`                                                  | modified | Messenger UI              | yes      | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/use-message-search.ts`                                      | modified | Messenger UI              | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/onboarding/onboarding.tsx`                                            | modified | Consent UI                |          | yes     | Typecheck, build, Playwright |
| `docs/architecture/DECISION_REGISTER_HY.md`                                             | modified | Documentation             |          | yes     | Format check or read         |
| `tsconfig.test.json`                                                                    | modified | Configuration             | yes      |         | Typecheck                    |
| `apps/api/prisma/migrations/20261230000100_messenger_outbox_claim/migration.sql`        | created  | Migration                 | yes      |         | Replay; integration          |
| `apps/api/prisma/migrations/20261231000100_messenger_block_revision/migration.sql`      | created  | Migration                 | yes      |         | Replay; integration          |
| `apps/api/prisma/migrations/20261231000200_network_relationships/migration.sql`         | created  | Migration                 | yes      |         | Replay; integration          |
| `apps/api/prisma/migrations/20261231000300_relationship_bridge_hardening/migration.sql` | created  | Migration                 | yes      |         | Replay; integration          |
| `apps/api/prisma/migrations/20261231000400_messenger_shared_post/migration.sql`         | created  | Migration                 |          | yes     | Replay; integration          |
| `apps/api/prisma/migrations/20261231000500_network_consent_and_notices/migration.sql`   | created  | Migration                 |          | yes     | Replay; integration          |
| `apps/api/src/contracts/blocking.test.ts`                                               | created  | Tests                     | yes      |         | Run                          |
| `apps/api/src/contracts/blocking.ts`                                                    | created  | Shared contracts          | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/contracts/feed-compat.test.ts`                                            | created  | Tests                     | yes      |         | Run                          |
| `apps/api/src/contracts/identity.ts`                                                    | created  | Shared contracts          | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/contracts/module-boundaries.test.ts`                                      | created  | Tests                     | yes      |         | Run                          |
| `apps/api/src/contracts/restrictions.ts`                                                | created  | Shared contracts          | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/audience.ts`                                                         | created  | Feed                      | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/candidate-provider.ts`                                               | created  | Feed                      | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/open-audience.ts`                                                    | created  | Feed                      | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/feed/poster-frame.test.ts`                                                | created  | Tests                     |          | yes     | Run                          |
| `apps/api/src/feed/public.ts`                                                           | created  | Feed                      |          | yes     | Typecheck, Jest, integration |
| `apps/api/src/feed/shared-posts.controller.ts`                                          | created  | Feed                      |          | yes     | Typecheck, Jest, integration |
| `apps/api/src/feed/shared-posts.ts`                                                     | created  | Feed                      |          | yes     | Typecheck, Jest, integration |
| `apps/api/src/messenger/blocking-source.test.ts`                                        | created  | Tests                     | yes      |         | Run                          |
| `apps/api/src/messenger/blocking-source.ts`                                             | created  | Messenger                 | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/messenger/blocking.module.ts`                                             | created  | Messenger                 | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/messenger/directory.module.ts`                                            | created  | Messenger                 | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/messenger/directory.ts`                                                   | created  | Messenger                 | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/messenger/people-search.ts`                                               | created  | Messenger                 |          | yes     | Typecheck, Jest, integration |
| `apps/api/src/messenger/post-reference.ts`                                              | created  | Messenger                 |          | yes     | Typecheck, Jest, integration |
| `apps/api/src/messenger/public.ts`                                                      | created  | Messenger                 | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/messenger/realtime.test.ts`                                               | created  | Tests                     | yes      |         | Run                          |
| `apps/api/src/people/people.controller.ts`                                              | created  | People composition        | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/people/people.module.ts`                                                  | created  | People composition        | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/people/people.service.ts`                                                 | created  | People composition        | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/professional-network/relationships.controller.ts`                         | created  | Relationships and profile | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/professional-network/relationships.module.ts`                             | created  | Relationships and profile | yes      |         | Typecheck, Jest, integration |
| `apps/api/src/professional-network/relationships.service.ts`                            | created  | Relationships and profile | yes      | yes     | Typecheck, Jest, integration |
| `apps/api/src/sharing/share.controller.ts`                                              | created  | Post sharing              |          | yes     | Typecheck, Jest, integration |
| `apps/api/src/sharing/share.service.ts`                                                 | created  | Post sharing              |          | yes     | Typecheck, Jest, integration |
| `apps/api/src/sharing/sharing.module.ts`                                                | created  | Post sharing              |          | yes     | Typecheck, Jest, integration |
| `apps/api/test/e2e-server.mjs`                                                          | created  | Browser tests             |          | yes     | Run                          |
| `apps/api/test/feed/notice-grouping-reference.ts`                                       | created  | Tests                     | yes      |         | Run                          |
| `apps/api/test/network.integration.test.mjs`                                            | created  | Tests                     | yes      | yes     | Run                          |
| `apps/web/e2e-integration/README.md`                                                    | created  | Documentation             |          | yes     | Format check or read         |
| `apps/web/e2e-integration/lib.mjs`                                                      | created  | Browser tests             |          | yes     | Run                          |
| `apps/web/e2e-integration/network.mjs`                                                  | created  | Browser tests             |          | yes     | Run                          |
| `apps/web/e2e-integration/sharing.mjs`                                                  | created  | Browser tests             |          | yes     | Run                          |
| `apps/web/src/app/(app)/network/_people/api.ts`                                         | created  | People UI                 | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_people/author.module.css`                              | created  | People UI                 | yes      | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_people/author.tsx`                                     | created  | People UI                 | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_people/member-search.tsx`                              | created  | People UI                 |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_people/notices.tsx`                                    | created  | People UI                 |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_people/real-profile.module.css`                        | created  | People UI                 | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_people/real-profile.tsx`                               | created  | People UI                 | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_relationships/api.test.ts`                             | created  | Tests                     | yes      |         | Run                          |
| `apps/web/src/app/(app)/network/_relationships/api.ts`                                  | created  | Relationships client      | yes      |         | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_sharing/api.ts`                                        | created  | Post sharing UI           |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_sharing/post-store.test.ts`                            | created  | Tests                     |          | yes     | Run                          |
| `apps/web/src/app/(app)/network/_sharing/post-store.ts`                                 | created  | Post sharing UI           |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_sharing/share-button.tsx`                              | created  | Post sharing UI           |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_sharing/shared-post-card.tsx`                          | created  | Post sharing UI           |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/(app)/network/_sharing/sharing.module.css`                            | created  | Post sharing UI           |          | yes     | Typecheck, build, Playwright |
| `apps/web/src/app/chat/live/people-search.test.ts`                                      | created  | Tests                     | yes      |         | Run                          |
| `apps/web/src/app/chat/live/people-search.ts`                                           | created  | Messenger UI              | yes      |         | Typecheck, build, Playwright |
| `docs/architecture/NETWORK_MESSENGER_FINAL_REPORT_2026-12-31.md`                        | created  | Documentation             |          | yes     | Format check or read         |
| `docs/architecture/NETWORK_MESSENGER_HANDOFFS_2026-12-31.md`                            | created  | Documentation             |          | yes     | Format check or read         |
| `docs/architecture/NETWORK_MESSENGER_INTEGRATION_2026-12-31.md`                         | created  | Documentation             | yes      | yes     | Format check or read         |

## 38. Architecture and Contract Documentation

Contracts, ownership, compatibility rules and the database review summary are in the [handoffs document](NETWORK_MESSENGER_HANDOFFS_2026-12-31.md). The integration record has new §18–22 and an updated §17. The decision register has one new row, NM-D10, whose number is to be assigned at merge. `SHARED_DEPENDENCIES_HY.md` describes the two Feed methods.

## 39. Developer Responsibility Matrix

### Table G: developer responsibilities

| Remaining task                                | dev-Rado | dev-Artur | Shared | Priority | Dependency            |
| --------------------------------------------- | -------- | --------- | ------ | -------- | --------------------- |
| Human bridge and migration review             |          |           | x      | High     | A reviewer            |
| Feed change review                            |          | x         |        | High     | Access to the changes |
| Merge order, NM-D10 number, AI branch overlap | x        |           |        | High     | Owner                 |
| GStreamer media run                           |          | x         |        | Medium   | Linux with GStreamer  |
| Restriction browser coverage                  | x        |           |        | Medium   | none                  |
| Office mapping and permission                 |          |           | x      | Medium   | Owner decision        |
| Push for Feed changes and notices             |          |           | x      | Medium   | Design                |
| Discover, My Network, Feed entry              |          | x         |        | Medium   | UI decision           |
| Feed query count                              |          | x         |        | Low      | none                  |
| Empty conversation after failed share         | x        |           |        | Low      | none                  |
| Translation backend                           |          |           | x      | Low      | API does not exist    |

### Table H: deployment and integration dependencies

| Dependency                                      | Required   | Available | Verified      | Remaining action                 |
| ----------------------------------------------- | ---------- | --------- | ------------- | -------------------------------- |
| PostgreSQL 17, six migrations                   | yes        | local     | replay        | Human review, index rebuild plan |
| Redis shared by API instances                   | yes        | local     | two instances | Provision                        |
| `PROFESSIONAL_PROFILE_ENABLED` and Messenger on | yes        | tests     | yes           | Configure per environment        |
| GStreamer                                       | for video  | no        | no            | Install and run                  |
| Messenger KMS key management (MR-B1)            | production | no        | no            | Separate decision                |
| Socket host (MR-B2)                             | production | no        | no            | Separate decision                |
| Private object storage for voice and media      | production | no        | no            | Separate decision                |
| Production authorization                        | yes        | no        | n/a           | Owner                            |

### Table B: feature completion

| Feature                      | Backend           | Frontend   | Runtime | Database tested | Browser tested     | Remaining                       |
| ---------------------------- | ----------------- | ---------- | ------- | --------------- | ------------------ | ------------------------------- |
| Post sharing                 | done              | done       | yes     | yes             | yes, text posts    | Picture, poll, video in browser |
| People search                | done              | done       | yes     | yes             | yes                | Load test                       |
| Notices                      | done              | done       | yes     | yes             | list and mark read | Push, preferences, click        |
| Permission refresh           | done              | done       | yes     | yes             | yes                | Push for Feed                   |
| Profile and relationships    | done              | done       | yes     | yes             | yes                | Sample pages                    |
| Global block and restriction | done              | done       | yes     | yes             | mostly             | Restriction beyond text         |
| Office acting                | refused by design | label only | n/a     | contract        | no                 | Decision                        |

### Table J: product decision verification

| Decision | Requirement                             | Implementation          | Runtime evidence | Test evidence               | Status                                      |
| -------- | --------------------------------------- | ----------------------- | ---------------- | --------------------------- | ------------------------------------------- |
| D01      | Messenger block is global               | One source              | 13–17            | Network, messenger          | Pass                                        |
| D02      | Removes relationships, restores nothing | Bridge; notice check    | 13, 18           | Cleanup, race, notice tests | Pass, review pending                        |
| D03      | Restriction independent                 | `messenger.restriction` | 11, 18, S08      | Messenger restriction tests | Pass; voice and attachments indirect        |
| D04      | No new Seen                             | Relay recheck           | 15               | Messenger                   | Pass                                        |
| D05      | Office block spares employees           | No propagation          | none             | Contract tests              | Pass at contract level                      |
| D06      | Controls independent                    | Separate records        | 18               | Restriction tests           | Partly: Mute and Hide not retested together |
| D07      | Three themes                            | Shared tokens           | 23, S12          | Playwright                  | Pass                                        |
| D08      | Paper-airplane share                    | Share button            | S01              | browser                     | Pass                                        |
| D09      | Sharing grants nothing                  | Per-reader resolve      | S05              | API                         | Pass                                        |
| D10      | Two independent consents                | `share_in_network`      | S14              | Four combinations           | Pass                                        |
| D11      | Poll totals unchanged                   | No vote changes         | none             | Poll test                   | Pass                                        |
| D12      | Office needs verified mapping           | Refused                 | none             | Contract tests              | Pass (fail closed)                          |

## 40. Technical Handoff for dev-Artur

Handoff A in the [handoffs document](NETWORK_MESSENGER_HANDOFFS_2026-12-31.md); Handoff B for dev-Rado is beside it. Neither was sent.

## 41. Original Working Tree Preservation

Compared with the start snapshot, excluding environment files: status, diff against HEAD, untracked file hashes, index hash and refs are all identical.

## 42. Security and Isolation Confirmation

- Original working tree preserved; earlier integration changes preserved.
- No environment file or existing credential was accessed.
- No production service was contacted; no developer database was modified (temporary PostgreSQL on 55432 and Redis on 56379 only).
- Temporary PostgreSQL, Redis and application instances are stopped. Their data folders remain on disk.
- No external notification or real user message was sent; all accounts were synthetic.
- No commit, push, merge or staging.

## 43. Integration Readiness Assessment

| Area                         | Readiness                                            |
| ---------------------------- | ---------------------------------------------------- |
| Personal-account integration | Functionally complete in development; review pending |
| Office-account integration   | Not available beyond ordinary accounts               |
| Feed integration             | Working; video unverified; review pending            |
| Messenger integration        | Working; restriction coverage partial                |
| Automated verification       | Passing except 6 GStreamer tests                     |
| Human review                 | Not started                                          |
| Commit                       | Not ready                                            |
| Push                         | Not ready                                            |
| Production deployment        | Not ready and not authorized                         |

### Acceptance matrix

VP = VERIFIED_PASS, INFV = IMPLEMENTED_NOT_FULLY_VERIFIED, PART = PARTIAL, EXT = EXTERNAL_DEPENDENCY, HRR = HUMAN_REVIEW_REQUIRED, OUT = OUTSIDE_APPROVED_SCOPE.

| #   | Item                           | Status | Evidence or explanation                                 |
| --- | ------------------------------ | ------ | ------------------------------------------------------- |
| 01  | Account identity resolution    | VP     | Server-verified session only; suites                    |
| 02  | Personal profile authorization | VP     | Private, suspended, blocking all "not found"            |
| 03  | Office acting authority        | EXT    | No mapping; refused                                     |
| 04  | Messenger professional consent | VP     | Four-combination test                                   |
| 05  | Network professional consent   | VP     | Same, S14                                               |
| 06  | Follow and unfollow            | VP     | Network suite, step 03                                  |
| 07  | Connection requests            | VP     | Step 04                                                 |
| 08  | Acceptance                     | VP     | Step 05                                                 |
| 09  | Decline                        | INFV   | API implemented; no browser step                        |
| 10  | Cancellation                   | INFV   | Notice test; no browser step                            |
| 11  | Removal                        | INFV   | API implemented; no browser step                        |
| 12  | Global block                   | VP     | Steps 13–17                                             |
| 13  | Global unblock                 | VP     | Step 18                                                 |
| 14  | Bidirectional blocking         | VP     | Step 17, suites                                         |
| 15  | Relationship cleanup           | VP     | Boundary and race tests                                 |
| 16  | Message restriction            | VP     | Steps 11, 18b; restriction test                         |
| 17  | Restriction removal            | VP     | Step 18b                                                |
| 18  | Mute independence              | INFV   | Separate preference; not retested against the others    |
| 19  | Hide Posts independence        | INFV   | Per-post Feed feedback, unchanged; not retested         |
| 20  | Read receipt suppression       | VP     | Step 15, messenger suite                                |
| 21  | Presence eligibility           | VP     | Messenger suite                                         |
| 22  | Typing eligibility             | VP     | Messenger suite                                         |
| 23  | Direct messaging               | VP     | Messenger suite, step 07                                |
| 24  | Direct audio calls             | INFV   | API tests; no real media in this assignment             |
| 25  | Direct video calls             | OUT    | Not authorized                                          |
| 26  | Messenger reactions            | VP     | Messenger suite                                         |
| 27  | Profile to Messenger           | VP     | Steps 06, 08                                            |
| 28  | Messenger to profile           | VP     | Step 09                                                 |
| 29  | Conversation uniqueness        | VP     | Concurrency tests                                       |
| 30  | Navigation state               | VP     | Steps 08, 09                                            |
| 31  | Network people search          | VP     | Test, S10                                               |
| 32  | Messenger people search        | VP     | Messenger suite                                         |
| 33  | Share recipient search         | VP     | S01, S08                                                |
| 34  | Single-recipient sharing       | VP     | API, S07 retry                                          |
| 35  | Multiple-recipient sharing     | VP     | S02, S07                                                |
| 36  | Accompanying message           | VP     | S02, S03                                                |
| 37  | Preview                        | VP     | S03 (text posts)                                        |
| 38  | Preview navigation             | VP     | S03                                                     |
| 39  | Editing behavior               | VP     | S04                                                     |
| 40  | Deletion behavior              | VP     | S04                                                     |
| 41  | Revocation                     | VP     | S06, API test                                           |
| 42  | Image post sharing             | INFV   | API preview test; card image not browser tested         |
| 43  | Video post sharing             | EXT    | Needs GStreamer                                         |
| 44  | Poll post sharing              | INFV   | API preview test; not browser tested                    |
| 45  | Poll aggregate preservation    | VP     | D11 test                                                |
| 46  | Feed author identities         | PART   | People yes; offices and private people get plain labels |
| 47  | Candidate-access runtime       | VP     | Fault-injection tests                                   |
| 48  | Large graph completeness       | VP     | Up to 3000 authors                                      |
| 49  | Feed pagination                | VP     | Continuation and block-during-paging tests              |
| 50  | Feed search                    | VP     | Feed tests and benchmark                                |
| 51  | Feed media authorization       | INFV   | Existing tests; video path not run                      |
| 52  | Notification creation          | VP     | Notice tests                                            |
| 53  | Notification delivery          | PART   | Shown on load; no push                                  |
| 54  | Notification navigation        | INFV   | Link present; click untested                            |
| 55  | Notification deduplication     | VP     | Unique key and test                                     |
| 56  | Real-time invalidation         | PART   | Messenger events yes; Feed by polling                   |
| 57  | Reconnection                   | VP     | Messenger suite, S13                                    |
| 58  | Multi-tab consistency          | INFV   | Mocked browser tests; not for post cards                |
| 59  | Multi-device consistency       | INFV   | Two-gateway tests; not for post cards                   |
| 60  | Session expiration             | INFV   | Identity tests, step 20; not mid-dialog                 |
| 61  | Account switching              | VP     | Step 19, S15                                            |
| 62  | Active identity switching      | OUT    | The product has no acting-as                            |
| 63  | Migration replay               | VP     | Empty database                                          |
| 64  | Database permissions           | HRR    | Role tests pass; review required                        |
| 65  | Distributed rate limiting      | VP     | Two-instance tests                                      |
| 66  | Performance                    | PART   | Measured; no targets; query count up                    |
| 67  | Light theme                    | VP     | Step 23, S12                                            |
| 68  | Dark theme                     | VP     | Same                                                    |
| 69  | Midnight theme                 | VP     | Same                                                    |
| 70  | Mobile                         | VP     | Same, step 24                                           |
| 71  | Desktop                        | VP     | Same                                                    |
| 72  | Accessibility and keyboard     | INFV   | Keyboard steps; no audit                                |
| 73  | Production build               | VP     | Isolated copy                                           |
| 74  | Regression suites              | PART   | 6 GStreamer failures                                    |
| 75  | Original work preserved        | VP     | Snapshot comparison                                     |

### Required questions

1. **Can a signed-in user find another eligible user?** Yes, in Messenger and on Discover.
2. **Can Network open the correct conversation?** Yes.
3. **Can Messenger open the correct profile?** Yes.
4. **Follow and unfollow?** Yes.
5. **Create and manage connections?** Yes; request and accept in the browser, decline, cancel and remove at API level.
6. **Is global blocking consistent?** Yes on the tested surfaces.
7. **Removed atomically on block?** Yes, same transaction.
8. **No automatic restoration?** Correct; a stale notice that broke this was fixed.
9. **Restriction independent?** Yes.
10. **Seen protected after block?** Yes for new Seen; earlier Seen stays, and `delivered` can still appear through recovery.
11. **Calls protected after block?** Yes, by API tests.
12. **Presence revalidated?** Yes; the live update is best effort, the server checks each time.
13. **Typing revalidated?** Yes.
14. **Share a Feed post through Messenger?** Yes.
15. **Multiple recipients?** Yes, up to 10.
16. **Duplicates prevented?** Yes, per sender, share and recipient.
17. **Can recipients open the original?** Yes, if Feed allows them.
18. **After an edit?** The preview shows the current text and an edited mark.
19. **After deletion?** "Unavailable".
20. **After revocation?** "Unavailable"; the server refuses at once.
21. **Are shown previews removed?** Yes, at the next event or within about 30 seconds.
22. **Is search privacy-aware?** Yes.
23. **Are notifications authorized at delivery?** Yes: Messenger at relay, notices at read.
24. **Does reconnect restore current authorization?** Yes.
25. **Multi-device sync?** For messaging by tests; post cards not tested on two devices.
26. **Candidate access on real requests?** Yes.
27. **Beyond 1000 identities?** Yes.
28. **Feed query counts measured?** Yes, Table E.
29. **Office and workspace separated?** Yes; acting for an office is refused.
30. **Migrations replay?** Yes, from an empty database.
31. **Production web build in isolation?** Yes.
32. **Light, dark, midnight?** Yes on the tested screens.
33. **Previous findings reassessed?** Yes, F-01 to F-45.
34. **Critical and major defects corrected?** The known code defects, yes; verification of F-01, F-36 and F-41 is open.
35. **What is incomplete?** Video path, human review, office mapping, push, some browser coverage, sample pages.
36. **Can dev-Artur continue independently?** On Network work in general, yes. On these changes, not until they are committed and shared.
37. **Can dev-Rado continue independently?** Yes, in this worktree.
38. **Shared implementation dependency missing?** None for personal accounts. Office mapping, push and translation are future shared work.
39. **Ready for a reviewed commit?** No.
40. **Ready for a reviewed push?** No.

## 44. Remaining Requirements Before Commit and Push

Commit: (1) your explicit request; (2) human review of the bridge and migrations, and dev-Artur's review of the Feed changes, or your decision to commit to the feature branch as an unreviewed checkpoint; (3) a check of the file list in Table I before staging.

Push, additionally: (4) a GStreamer run; (5) reconciliation with `feat/ai-assistant-production` (both touch Messenger files; NM-D10 number).

Production deployment is blocked separately by authorization, MR-B1, MR-B2, private storage, the index rebuild plan and the items above.

## 45. Final Conclusion

1. **Agreed personal-account integration complete?** Implemented; not fully verified (video, review).
2. **Can dev-Artur continue Network independently?** Yes for independent work; he needs these changes shared to build on them.
3. **Can dev-Rado continue Messenger independently?** Yes.
4. **Shared dependencies remaining?** Reviews, merge order, later office mapping, push and translation.
5. **Defects still requiring implementation?** F-49; improvements F-30, F-37, F-38.
6. **Checks needing external tooling?** GStreamer media tests; a dependency audit.
7. **Decisions needing human architecture review?** The `SECURITY DEFINER` bridge, the index rebuild, office authority.
8. **What prevents a safe reviewed commit?** The reviews have not happened.
9. **What prevents a safe reviewed push?** The same, plus the unrun video path and the unreconciled AI branch.
10. **What prevents production?** No authorization, MR-B1, MR-B2, storage, review and GStreamer.

**STATUS: NETWORK_MESSENGER_INTEGRATION_PARTIAL**
**COMMIT_READINESS: NOT_READY**
**PUSH_READINESS: NOT_READY**
**ARTUR_HANDOFF_READINESS: PARTIAL**
