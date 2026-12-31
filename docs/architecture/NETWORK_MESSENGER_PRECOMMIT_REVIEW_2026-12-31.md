# Network ↔ Messenger: pre-commit remediation and review

Status: 2026-12-31. Development only. **Nothing is staged, committed, pushed, merged or deployed. Nothing was sent to anyone.**
Branch `feat/network-messenger-integration` (separate worktree), base `c091a5b` (`origin/dev-Art`).
Code digest of the tested state (all files except documentation): `30f7b951826d7c9130645ada4dcbdd4ec46b033c1ae8fa9d2f2f50529f1eee2a`.

Companions: [commit manifest](NETWORK_MESSENGER_COMMIT_MANIFEST_2026-12-31.md), [handoffs](NETWORK_MESSENGER_HANDOFFS_2026-12-31.md), [previous final report](NETWORK_MESSENGER_FINAL_REPORT_2026-12-31.md) (history, not rewritten), [integration record (Armenian)](NETWORK_MESSENGER_INTEGRATION_2026-12-31.md).

## 01. Executive Summary

- The five defects fixed in this assignment: F-49 (failed share left an empty conversation), F-50 (a new request after unblock reused an old, read notice), F-51 (share dialog blamed the connection for an ended session), F-52 (composer did not come back after unblock without a reload), F-53 (call buttons stayed enabled in a closed conversation).
- On the final code: database and node suites 342/342, script tests 7/7, real-backend browser steps 66/66, Jest 720/726, browser suite 545 passed, 1 failed (intermittent, outside this work), 6 skipped.
- The 6 Jest failures are video tests that need GStreamer, which this machine does not have. Video processing is **not verified**.
- No human has reviewed the database bridge, the migrations or the Feed changes.
- Test runs crashed the development Mac (section 21).

**STATUS: PRECOMMIT_REMEDIATION_PARTIAL**

## 02. Initial Integration State

Integration branch at `c091a5b` with all work uncommitted. Original tree on `feat/ai-assistant-production` at `7733751`, with its own uncommitted Messenger work, 17 commits ahead of the merge base `0c4369a`. `origin/dev-Art` is 1 commit ahead of it. Local `main` (`9bd3f37`) is behind `origin/main` (`0c4369a`). No fetch was run, so remote refs may be out of date.

## 03. Previous Reports Reviewed

The final report, handoffs and integration record of 2026-12-31: findings F-01 to F-49, the 75-row matrix and ADR-014's requirement that each `SECURITY DEFINER` bridge is reviewed.

## 04. Historical Finding Verification

Earlier findings were re-checked through the suites that cover them, all rerun on the final code. Table A lists every finding.

### Table A: finding register

`VP` verified pass, `INFV` implemented, not fully verified, `PART` partial, `EXT` external dependency, `HRR` human review required, `OUT` outside approved scope.

| ID   | P   | Previous                        | Root cause                                                            | Correction                                                  | Evidence                          | Now                                 |
| ---- | --- | ------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------- | ----------------------------------- |
| F-01 | 1   | HRR                             | Bridge crosses two owners (`SECURITY DEFINER`)                        | Hardened grants, `search_path`; now also removes notices    | Boundary tests                    | HRR                                 |
| F-02 | 1   | VP                              | Candidate access not connected                                        | Runtime provider                                            | Network suite                     | VP                                  |
| F-03 | 1   | VP                              | Audience cut at 1000                                                  | Per-candidate authorization                                 | 1001–3000 authors                 | VP                                  |
| F-04 | 2   | PART                            | Extra Feed queries                                                    | See F-30                                                    | Table C                           | PART                                |
| F-05 | 1   | VP                              | Profile listing ignored block                                         | Block required in resolver                                  | Network suite                     | VP                                  |
| F-06 | 1   | VP                              | Polls ignored block                                                   | Block applied                                               | Network suite                     | VP                                  |
| F-07 | 3   | OUT                             | No translation backend                                                | Contract only                                               | Contract tests                    | OUT                                 |
| F-08 | 2   | EXT                             | No office mapping decision                                            | Fail closed                                                 | Contract tests                    | EXT                                 |
| F-09 | 1   | VP                              | Sample relationship UI                                                | Real API and buttons                                        | Steps 03–05, J01–J04              | VP                                  |
| F-10 | 2   | VP                              | Restriction untested in browser                                       | Scenarios                                                   | Steps 11, 18b, J06                | VP                                  |
| F-11 | 2   | VP                              | Placeholder author names                                              | People cards                                                | Step 10                           | VP                                  |
| F-12 | 2   | EXT                             | GStreamer absent                                                      | None possible here                                          | 6 Jest failures                   | EXT                                 |
| F-13 | 3   | VP                              | Image lint                                                            | Corrected earlier                                           | Image check                       | VP                                  |
| F-14 | 3   | VP                              | Duplicate grouping logic                                              | One copy, one test reference                                | Jest                              | VP                                  |
| F-15 | 3   | VP                              | Outdated dependency note                                              | Updated                                                     | Read                              | VP                                  |
| F-16 | 2   | VP                              | Per-instance rate limit                                               | Redis limiter                                               | Two-instance tests                | VP                                  |
| F-17 | 1   | VP                              | Build and E2E not run                                                 | Run                                                         | This report                       | VP                                  |
| F-18 | 1   | VP                              | Stale permission after block                                          | Block revision, rechecks                                    | Messenger, network, S06           | VP                                  |
| F-19 | 1   | VP                              | Late notice after revocation                                          | Recheck at delivery and read                                | Suites                            | VP                                  |
| F-20 | 1   | VP                              | Duplicate conversations                                               | Unique pair key                                             | Concurrency tests, J05            | VP                                  |
| F-21 | 1   | VP                              | Cache across accounts                                                 | Cleared per account                                         | Step 19, S15                      | VP                                  |
| F-22 | 1   | VP                              | Search showed unavailable people                                      | Filtering                                                   | Search test                       | VP                                  |
| F-23 | 1   | VP                              | Relationship write racing block                                       | Pair lock, backstop trigger                                 | Race test                         | VP                                  |
| F-24 | 1   | VP                              | Preview after deletion                                                | Reference only                                              | S04                               | VP                                  |
| F-25 | 2   | VP                              | Navigation state lost                                                 | Links, draft kept                                           | Steps 08, 09, 24                  | VP                                  |
| F-26 | 1   | VP                              | Messenger consent reused on Network                                   | Separate consent                                            | Four-combination test             | VP                                  |
| F-27 | 1   | VP                              | No independent Network consent                                        | Column and checkbox                                         | Test, S14                         | VP                                  |
| F-28 | 2   | VP                              | Poll totals policy undecided                                          | D11                                                         | Poll test                         | VP                                  |
| F-29 | 2   | EXT                             | Office action authority                                               | Fail closed                                                 | Contract tests                    | EXT                                 |
| F-30 | 2   | PART                            | Account state read twice per batch                                    | Second read removed                                         | Table C                           | PART                                |
| F-31 | 2   | VP                              | Unmocked call; two slow journeys                                      | Mock kept; `test.slow()` removed                            | Section 20                        | VP                                  |
| F-32 | 3   | VP                              | Skips unexplained                                                     | Viewport conditions                                         | Section 37                        | VP                                  |
| F-33 | 2   | VP                              | E2E only in scratch                                                   | In repository                                               | Rerun from repository             | VP; not in CI                       |
| F-34 | 2   | PART                            | Restriction coverage                                                  | Voice, upload, media, calls covered                         | Messenger suite, J06              | PART: reactions covered by API only |
| F-35 | 2   | INFV                            | Identity switching                                                    | Account switching tested                                    | Step 19, S15                      | INFV: no acting-as exists           |
| F-36 | 1   | INFV                            | Video poster silently missing                                         | Read into memory                                            | Unit test                         | INFV                                |
| F-37 | 2   | PART                            | Sample Network pages                                                  | Not in integration scope                                    | Section 08                        | PART                                |
| F-38 | 3   | PART                            | No profile for some authors                                           | Neutral labels, by design                                   | Section 09                        | PART                                |
| F-39 | 2   | VP                              | Limits across instances                                               | Redis limiter                                               | Two-instance tests                | VP                                  |
| F-40 | 3   | VP                              | No Messenger timings                                                  | Measured                                                    | Section 26                        | VP (baseline)                       |
| F-41 | 1   | HRR                             | Database architecture review                                          | Package in section 25                                       | none                              | HRR                                 |
| F-42 | 3   | VP                              | Translation boundary                                                  | Not implemented                                             | Contract tests                    | VP                                  |
| F-43 | 2   | PART                            | Schema drift from before                                              | Unchanged                                                   | Section 24                        | PART                                |
| F-44 | 3   | PART                            | Temporary artifacts                                                   | Section 32                                                  | —                                 | PART                                |
| F-45 | 2   | VP                              | Handoff missing                                                       | Written, not sent                                           | Handoffs                          | VP                                  |
| F-46 | 2   | VP                              | Escape closed the post too                                            | Stopped at dialog                                           | S01, J12                          | VP                                  |
| F-47 | 1   | VP                              | Old notice after unblock                                              | Read filtering; rows now deleted (F-50)                     | Notice tests                      | VP                                  |
| F-48 | 2   | VP                              | Over limit answered 500                                               | 429 with retry time                                         | Test                              | VP                                  |
| F-49 | 3   | PART                            | Conversation created before the send was limited or written           | Conversation and message in one transaction                 | 9 tests, J13                      | VP                                  |
| F-50 | 2   | new                             | A notice that survived a block was reused by a new request            | Migration `…0600` deletes the pair's notices with the block | Test failed before, passes        | VP (bridge: HRR)                    |
| F-51 | 3   | new                             | 401 shown as a connection error                                       | Redirect to sign-in                                         | J15                               | VP                                  |
| F-52 | 2   | new (also in the original tree) | Presence event did not reread a closed conversation                   | Always reread                                               | J08                               | VP                                  |
| F-53 | 3   | new                             | Call controls ignored `canSend`                                       | Disabled; follow the flag live                              | J06, J07, 4 browser tests         | VP                                  |
| F-54 | 3   | new                             | Password-recovery test asserts a passing URL                          | Not changed (authentication, outside scope)                 | 1 failure in shard, 1 in 6 reruns | PART, open                          |
| F-55 | 2   | new (environment)               | Kernel panic in the macOS graphics driver during headless Chrome runs | GPU off, 2 workers, shards                                  | Panic report                      | PART                                |

Historical Messenger audit findings are a separate namespace (MSG-F-11 bounded list walks and session revocation, MSG-F-12 recovery, replay and block behaviour); their tests are part of the Jest and Messenger suites and passed.

## 05. F-49 Empty Conversation Resolution

Reproduced on the old code: send limit, message insert failure and outbox failure each left a conversation behind. Now `MessengerService.sharePost` writes the new conversation, its members, its outbox event and the message in one transaction. A lost race falls back to the winning conversation. Tests cover: limit and retry, injected message and outbox failures, existing conversation kept, every refusal, deleted post, limit part way through several recipients, a block committing during the write, and concurrent shares plus a first message.

A normal "Message" action still creates an empty conversation; that is intended. In a lost race the loser uses two send tokens.

## 06. F-46, F-47 and F-48 Regression Verification

All hold: Escape closes only the share dialog (S01, J12 repeated on mobile); no old notice returns after unblock and a new request is new (network suite); over-limit shares answer the request limit with 429 and a retry time, and the message limit per recipient as `rate_limited` in a 200 response.

## 07. Feed Performance Optimization

One safe duplicate removed: account states were read twice per batch. Blocking answers `not-blocked` only for active accounts, so its answer now carries the state (documented in `contracts/blocking.ts`; suspended author and suspended viewer tests added). Result: 1 statement fewer on most reads, 10 fewer on large Recommended pages. Latency change is within a few percent; **no meaningful speed-up**. Revision checks and 100-per-batch limits are unchanged. 1001–3000 authors: every permitted post reachable, no duplicates.

## 08. Network Surface Compatibility

Real: profile page, relationship buttons, member search, notices, share, server Feed. Still sample: most of Discover and My Network. These are Network product work for dev-Artur, not integration gaps.

## 09. Author Presentation

Post, comment, reply, search result and shared preview use one component and a batched card request (no per-author query). Offices show "Office", a person without a visible card shows "Meduzellar member". A real office or placeholder identity needs platform support.

## 10. Independent Professional Consent

`share_in_messenger` and `share_in_network` are separate, both off by default; the new one was not copied from the old one. All four combinations and each withdrawal are tested. The server never answers with withdrawn data. An already open view updates when it refetches; there is no push event for consent changes.

## 11. Poll Aggregate Verification

A block changes no totals; unblocking adds no vote (D11). A blocked person cannot open the poll. A shared poll preview shows the question (J14), not voters.

## 12. Office Identity Readiness

The repository has no authoritative office-to-account mapping, so acting for an office stays refused. Needed later: who owns the mapping, which workspace permissions grant acting (owner, or an explicit delegated permission, never membership alone), and revocation rules. A future contract belongs in `apps/api/src/contracts/identity.ts`.

## 13. Feed Post Sharing

A message stores the post id and the sender's words, nothing of the post. Previews are resolved per viewer on each load: edit, delete, "Only Me", blocks either way and lost access are tested (S03–S06, API tests). Sharing grants no access. A post message cannot be forwarded.

## 14. Multi-Recipient Sharing

Up to 10, deduplicated, judged and written one at a time; a failure does not take back others; a retry reuses the id and stores once (S02, S07, concurrency tests). Every refusal reason about a person looks the same. A server restart in the middle of a batch was not simulated; the idempotent id makes a client retry safe.

## 15. People Search

Network search, Messenger search and the share recipient list keep separate rules; blocked people appear in none; restricted people are left out of sharing. Scripts and paging are tested. Recipient search p50 grows with the directory (about 1 ms at 20–100 accounts, 53 ms at 3000) with one statement.

## 16. Real-time Synchronization

Messenger events go through the outbox and Socket.IO with rechecks; reconnect, offline delivery, two gateways, duplicate delivery and session revocation are covered by the Messenger suite and J08, J09, S13. Feed and Network notices have no push; they refetch. A Redis outage was tested for the limiter (fails closed), not for every event path.

## 17. Notifications

Follow, request and acceptance are told once, only to the right person, never across a block or suspension; reading rechecks; clicking opens the profile (J10). No push, email or preferences.

## 18. Historical Messenger Regression

Messenger suite 127/127 (send, edit, delete, reactions, voice, attachments, calls, recovery, outbox claims, retry and deduplication, unread and cleared history, presence, typing, receipts, sessions, search) plus web unit tests in Jest. Groups and channels are samples; video calls do not exist. Real call audio was not exercised.

## 19. GStreamer and Media Verification

`gst-launch-1.0`, `ffmpeg`, `prlimit` and Docker are absent. The six transcoding tests fail with `spawnSync /usr/bin/gst-launch-1.0 ENOENT`; they are **not** passes. The poster fix has a unit test only. To verify: on Linux with GStreamer at `/usr/bin` and `prlimit`, run `pnpm test`, upload a real video, and check the poster and playback.

## 20. Marketplace Scope Separation

The two `test.slow()` lines added earlier to `apps/web/e2e/seller.spec.ts` were removed; the file is unchanged against the base. Those two journeys pass at 9–19 s with 2 workers (limit 30 s). Under heavier load they reached 20–27 s with 4 workers and timed out in the run that crashed, so they can be slow on a busy machine. That is Marketplace work. The one shared-fixture change (a mock for the notices call) is required by the notifications page.

## 21. Browser Stability

| Run (full suite)                                | Code        | Result                                                                                        |
| ----------------------------------------------- | ----------- | --------------------------------------------------------------------------------------------- |
| Combined copy, 4 workers                        | before F-53 | 589 passed, 9 skipped                                                                         |
| Final integration, 4 workers                    | before F-53 | crashed (`Illegal instruction`) after about 400 tests, 4 failures under load average above 80 |
| Rerun                                           | before F-53 | lost: the Mac restarted                                                                       |
| Final integration, 2 workers, 4 shards, GPU off | **final**   | 545 passed, 1 failed, 6 skipped                                                               |

The Mac restarted twice during this assignment. The report left by the second restart is a kernel page fault in the graphics driver (`IOSurface`) on a Google Chrome thread. The cause of the first restart is not confirmed. No retries are configured.

## 22. Real Backend E2E Results

`apps/web/e2e-integration/`: `network.mjs` 31/31, `sharing.mjs` 20/20, `journeys.mjs` 15/15, no page errors, two API instances, real PostgreSQL and Redis. Coverage of the 50 required journeys:

| Journey                      | Where         | Journey                         | Where                                            |
| ---------------------------- | ------------- | ------------------------------- | ------------------------------------------------ |
| 1 discovery                  | S10           | 26 call restriction             | J06, API                                         |
| 2 open profile               | 01            | 27 reaction restriction         | **API only**                                     |
| 3–4 follow, unfollow         | 03, J01       | 28 receipt privacy              | 15                                               |
| 5–6 request, accept          | 04, 05        | 29 people search                | S10                                              |
| 7–9 decline, cancel, remove  | J03, J02, J04 | 30–32 recipients, sharing       | S01, S02, S08                                    |
| 10–11 navigation both ways   | 06, 09        | 33–34 failed first share, retry | J13, S07                                         |
| 12–13 reuse, concurrent open | 08, J05       | 35–36 preview, open post        | S03                                              |
| 14–15 send, recovery         | 07, J09       | 37–39 edit, delete, revoke      | S04, S05, S06                                    |
| 16–18 block, reverse, mutual | 13, J08, 17   | 40–42 notice, click, recovery   | S11, J10                                         |
| 19–20 unblock, cleanup       | 18, 13        | 43–44 consent, account switch   | S14, J11, 19, S15                                |
| 21–23 restriction            | 11, 18b, J07  | 45 identity switch              | **not applicable** (no acting-as)                |
| 24–25 voice, attachment      | J06, API      | 46 expired session              | J15, 20                                          |
| 49–50 reconnect, multi-tab   | J09, S13, J08 | 47–48 deleted, suspended        | 25 (unknown and suspended; **deletion not run**) |

Themes light, dark and midnight, desktop and mobile: steps 23 and S12. Scripts are not in CI.

## 23. UI and Theme Verification

Screenshots of profile, card, dialog and restricted chat were inspected in a sample of themes and sizes; nothing broken seen. Automated accessibility scans run in the mocked suite, including the restricted conversation; the share dialog and real profile page have keyboard steps but no full audit. Long names and professional titles were not specifically tested. Disabled call buttons are dimmed, with a title that says why.

## 24. Database Migration Replay

All migrations replay on an empty database of a new disposable cluster. `prisma validate` passes.

### Table E: migrations of this work

| Migration                                      | Purpose                                                 | Depends on           | Replay | Review        |
| ---------------------------------------------- | ------------------------------------------------------- | -------------------- | ------ | ------------- |
| `20261230000100_messenger_outbox_claim`        | outbox lease (same file as original tree)               | messenger base       | pass   | yes           |
| `20261231000100_messenger_block_revision`      | block revision counter and trigger                      | messenger.block      | pass   | yes           |
| `20261231000200_network_relationships`         | follow, connection, request, restriction, bridge        | 0100, Feed tables    | pass   | yes (ADR-014) |
| `20261231000300_relationship_bridge_hardening` | `search_path`, real block required, pair-update trigger | 0200                 | pass   | yes           |
| `20261231000400_messenger_shared_post`         | `POST` kind, partial index rebuilt                      | messenger.message    | pass   | yes (lock)    |
| `20261231000500_network_consent_and_notices`   | `share_in_network`, `network_notice`                    | professional profile | pass   | yes           |
| `20261231000600_block_removes_notices`         | block deletes the pair's notices                        | 0300, 0500           | pass   | yes (bridge)  |

### Schema drift

| Difference                                             | Before this work | New | Note                    |
| ------------------------------------------------------ | ---------------- | --- | ----------------------- |
| `early_access_signup` table not in Prisma              | yes              | no  | manual object           |
| `answer_question` embedding index                      | yes              | no  | expected manual index   |
| `attachment` index                                     | yes              | no  | expected manual index   |
| `chunk` embedding and search indexes, `search` default | yes              | no  | expected manual objects |
| `workspace_audit_event` index                          | yes              | no  | manual index            |

No unexpected drift was introduced; no correction applied.

## 25. Database Architecture Review Package

**Not reviewed by a person.** Owners: `mdz_owner_messenger`, `mdz_owner_professional_network`; of the bridge functions, the runtime role `mdz_api_professional_network` can execute only `pair_open` and `lock_pair`; `mdz_api_messenger` can execute none.

| Function or trigger                                                                   | Purpose                                                                      | Reads                                | Writes                                                         | Runs as / who may execute                    |
| ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------- | -------------------------------------------- |
| `messenger.raise_block_revision` + `block_raise_revision`                             | staleness counter                                                            | `block`                              | `block_revision`                                               | definer; trigger only                        |
| `messenger.sever_blocked_pair` + `block_sever_relationships` (insert and pair update) | calls the removal in the block's transaction                                 | `block`                              | via bridge                                                     | definer; trigger only                        |
| `professional_network.lock_pair`                                                      | one advisory lock per pair                                                   | —                                    | —                                                              | invoker; messenger owner and Network runtime |
| `professional_network.sever_pair`                                                     | ends follows, connection, requests; deletes notices; only for a blocked pair | `messenger.block` via `pair_blocked` | `follow`, `connection`, `connection_request`, `network_notice` | definer; messenger owner                     |
| `messenger.pair_blocked`                                                              | one boolean                                                                  | `block`                              | —                                                              | definer; professional network owner          |
| `professional_network.pair_open`                                                      | asked before a relationship write                                            | via `pair_blocked`                   | —                                                              | definer; professional network                |
| `professional_network.refuse_blocked_relationship` (three triggers)                   | backstop: no active row beside a block                                       | via `pair_blocked`                   | —                                                              | definer; triggers                            |
| `professional_network.raise_relationship_revision` (three triggers)                   | staleness counter                                                            | —                                    | `relationship_revision`                                        | definer; triggers                            |

Guarantees: block, removal and revision commit together or not at all; block and relationship writers share the lock. All definer functions set `search_path = pg_catalog, pg_temp`. Evidence: network suite boundary tests (PUBLIC closed, runtime roles refused, unblocked pair untouched, pair update), race tests.

Deployment: `…0400` blocks writes to `messenger.message` while its index builds; plan a concurrent rebuild or quiet window. No down migrations; older code does not know `POST` rows.

Open questions: is a definer bridge acceptable under ADR-014, or should cleanup move to an application contract with an outbox; is deleting notices on block the wanted retention; who approves index rebuilds.

## 26. Performance Measurements

One local machine, synthetic data; no targets are agreed. Feed figures: 20 runs each, taken on the current Feed source (it has not changed since). Raw files were lost in a restart; these are the recorded figures.

### Table C: performance

| Operation            | Dataset                    | Queries before → final | p50 ms before → final |
| -------------------- | -------------------------- | ---------------------- | --------------------- |
| Recommended          | 20 own posts               | 18 → 18                | 24.2 → 23.4           |
| Recommended          | 50 authors                 | 28 → 27                | 30.4 → 29.6           |
| Recommended          | 100 authors                | 29 → 28                | 36.8 → 35.7           |
| Recommended          | 50 followed + 50 connected | 29 → 28                | 37.0 → 35.7           |
| Recommended          | 1001                       | 127 → 117              | 237.7 → 229.4         |
| Recommended          | 1500                       | 127 → 117              | 222.0 → 214.4         |
| Recommended          | 3000                       | 127 → 117              | 195.0 → 187.1         |
| Latest               | 3000                       | 21 → 20                | 20.8 → 20.1           |
| Following            | 3000                       | 21 → 20                | 22.2 → 21.1           |
| Search               | 3000                       | 21 → 20                | 49.7 → 47.9           |
| Profile listing      | 3000                       | 20 → 19                | 14.3 → 14.5           |
| Shared previews (50) | 3000                       | 21 → 20                | 16.9 → 16.2           |
| Share permission     | 3000                       | 19 → 18                | 10.5 → 10.0           |
| Recipient search     | 3000                       | 1 → 1                  | 52.4 → 53.1           |
| Full traversal       | 2800 posts                 | 5600 → 5320            | 5140 → 4998           |
| Notices query        | 50 notices                 | 1 → 1                  | about 1               |

Projects view answers "not available" and was not measured.

Messenger on the final code (5000-message conversation, p50/p95 ms): send 6.9/9.0; newest history 3.7/5.0; search recent 4.7/7.1; search without match 46.5/49.5; all pages to oldest 118.9/124.4; reaction 7.3/9.5; 50-chat list 10.4/12.7; outbox relay 1471 events/s.

## 27. Build and Dependency Validation

Pass on the final code: lint, format check, module boundaries, governance, image formats, `git diff --check`, `prisma generate` and `validate`, typecheck of API, web and worker, API and worker build, web production build. No dependency or lockfile change. No dependency audit was run (it would send data outside).

## 28. Original Branch Compatibility

Compared without any Git merge: original committed and uncommitted files, integration files and the merge base. 27 files are changed by both, 67 only by the original (AI Assistant).

A disposable **combined copy** (not a Git merge; conflicts resolved toward the integration version) passed every database suite and the browser suite (589 passed, 9 skipped) before F-53. After F-53 it was rebuilt: API and web typecheck pass and 240/240 web unit tests pass; the full suites were not repeated on it.

### Table D: compatibility

| File                                              | Original changes        | Integration changes       | Risk                   | Resolution                                                  | Owner    |
| ------------------------------------------------- | ----------------------- | ------------------------- | ---------------------- | ----------------------------------------------------------- | -------- |
| `apps/api/prisma/schema.prisma`                   | AI models, outbox lease | new models                | low: 1 whitespace hunk | keep both                                                   | dev-Rado |
| `messenger/messenger.service.ts`                  | reliability fixes       | blocking, sharing         | medium: 5 hunks        | integration version; search SQL moved to `people-search.ts` | dev-Rado |
| `messenger/realtime.ts`, `realtime.test.ts`       | fencing                 | revision rechecks         | medium: 1 and 4 hunks  | integration version                                         | dev-Rado |
| `test/messenger.integration.test.mjs`             | tests                   | more tests                | low: 1 hunk            | integration version                                         | dev-Rado |
| `chat/live/messenger-state.tsx`                   | recovery                | block state, F-52         | medium: 4 hunks        | integration version                                         | dev-Rado |
| `chat/live/thread.ts`, `thread.test.ts`           | recovery                | block state               | medium: 1 hunk each    | integration version (one condition removed on purpose)      | dev-Rado |
| `DECISION_REGISTER_HY.md`                         | AI decision rows        | row NM-D10                | low                    | keep both rows; assign a number                             | owner    |
| `apps/api/package.json`, `identity/protection.ts` | AI script and limits    | Network script and limits | low: clean             | keep both                                                   | dev-Rado |
| 16 further Messenger files                        | local changes           | already contained         | none                   | nothing to do                                               | —        |

## 29. Missing or Overlapping Messenger Changes

Every line the original tree added in Messenger files is present in the integration, except nine replaced on purpose (search SQL moved, one share condition under D04, a test index shifted by an added lock, the F-52 lines, one recovery condition). No Messenger improvement is missing. Not carried over, unrelated: root `DECISION_REGISTER_HY.md`, `(auth)/api.ts` and its test, `docs/knowledge-base/`. Migration names do not collide; the outbox-lease migration is the identical file in both trees.

## 30. Proposed Git Integration Strategy

For a person to run later, after reviews. Nothing here was executed.

1. In the integration worktree: stage the manifest's files by name, commit, push the feature branch.
2. The original tree's owner saves or commits their AI work. Their uncommitted Messenger changes are already in the integration commit and should not be committed a second time without comparing.
3. In a new worktree, fetch, start a trial branch from the up-to-date target, merge the integration branch and then the AI branch; resolve per Table D.
4. Run the full suites on that result before any merge to `main` (which deploys production).

## 31. Proposed Commit Manifest

[138 files](NETWORK_MESSENGER_COMMIT_MANIFEST_2026-12-31.md) with category, inclusion, hunk selection, reason and validation per file (Table F).

## 32. Temporary Resource Inventory

At the start: 1.2 GB of scratch from earlier assignments. Two operating-system restarts cleared the temporary directory, including it; nothing was deleted by the assignment. Now: about 2.4 GB apparent size, all created after the last restart (disposable PostgreSQL and Redis data, application copies with cloned dependencies, builds); left in the system temporary directory, which the next restart clears. All test servers are stopped and their ports free. The test harness, logs and screenshots (about 5 MB) are kept outside the repository as evidence.

## 33. Independent Code Review

A self-review of this assignment's diff (not a second person): one misplaced comment fixed in `messenger.service.ts`; the F-52 change costs one conversation read per presence event of that peer. A sample voice-call surface (`conversation-view.tsx`) serves fixtures only and was left as is.

## 34. Newly Discovered Defects

F-50, F-51, F-52, F-53, F-54, F-55 (Table A).

## 35. Corrected Defects

F-49, F-50, F-51, F-52, F-53; F-30 partly.

## 36. Remaining Defects

No open P0 or P1 code defect known. Open verification: F-01 and F-41 (human review), F-36 (video). Open P2/P3: F-04/F-30, F-34, F-37, F-38, F-43, F-44, F-54, F-55. This is what testing found, not proof that nothing else is wrong.

## 37. Complete Final Regression Results

### Table B: tests on the final code

| Suite                       | Total | Passed | Failed | Skipped | Unexecuted      | Final code |
| --------------------------- | ----- | ------ | ------ | ------- | --------------- | ---------- |
| Jest (API, web units)       | 726   | 720    | 6      | 0       | video behaviour | yes        |
| Script tests                | 7     | 7      | 0      | 0       |                 | yes        |
| identity                    | 52    | 52     | 0      | 0       |                 | yes        |
| messenger                   | 127   | 127    | 0      | 0       |                 | yes        |
| network                     | 49    | 49     | 0      | 0       |                 | yes        |
| professional profile        | 10    | 10     | 0      | 0       |                 | yes        |
| marketplace                 | 15    | 15     | 0      | 0       |                 | yes        |
| workspaces                  | 15    | 15     | 0      | 0       |                 | yes        |
| AI and AI studio (database) | 44    | 44     | 0      | 0       |                 | yes        |
| KMS, OIDC, AI (node)        | 30    | 30     | 0      | 0       |                 | yes        |
| Browser suite               | 552   | 545    | 1      | 6       |                 | yes        |
| Real-backend steps          | 66    | 66     | 0      | 0       |                 | yes        |

The six skips depend on viewport (a desktop-only test in the mobile project and the reverse): `chat.spec.ts:266, :286`, `home.spec.ts:249, :290, :308`, `messaging.spec.ts:397`. The browser failure is `behavior.spec.ts:959` on mobile (F-54). The new assertions for F-53 were not run against the old code.

## 38. Updated 90-Item Acceptance Matrix

### Table H

Status codes as in section 04. "Runtime" is connected for every VP and INFV row.

| ID  | Requirement                           | Previous | Now  | Evidence              | Limitation                           |
| --- | ------------------------------------- | -------- | ---- | --------------------- | ------------------------------------ |
| 01  | Account identity resolution           | VP       | VP   | suites                |                                      |
| 02  | Personal profile authorization        | VP       | VP   | network suite         |                                      |
| 03  | Office acting authority               | EXT      | EXT  | refused               | no mapping                           |
| 04  | Messenger professional consent        | VP       | VP   | four combinations     |                                      |
| 05  | Network professional consent          | VP       | VP   | test, S14             |                                      |
| 06  | Follow and unfollow                   | VP       | VP   | 03, J01               |                                      |
| 07  | Connection requests                   | VP       | VP   | 04                    |                                      |
| 08  | Acceptance                            | VP       | VP   | 05                    |                                      |
| 09  | Decline                               | INFV     | VP   | J03                   |                                      |
| 10  | Cancellation                          | INFV     | VP   | J02                   |                                      |
| 11  | Removal                               | INFV     | VP   | J04                   |                                      |
| 12  | Global block                          | VP       | VP   | 13–17                 |                                      |
| 13  | Global unblock                        | VP       | VP   | 18                    |                                      |
| 14  | Bidirectional blocking                | VP       | VP   | 17, J08               |                                      |
| 15  | Relationship cleanup                  | VP       | VP   | boundary tests        | bridge unreviewed                    |
| 16  | Message restriction                   | VP       | VP   | 11, J06               |                                      |
| 17  | Restriction removal                   | VP       | VP   | 18b, J07              |                                      |
| 18  | Mute independence                     | INFV     | INFV | separate preference   | not tested against others            |
| 19  | Hide Posts independence               | INFV     | INFV | unchanged             | not retested                         |
| 20  | Read receipt suppression              | VP       | VP   | 15                    |                                      |
| 21  | Presence eligibility                  | VP       | VP   | messenger suite       |                                      |
| 22  | Typing eligibility                    | VP       | VP   | messenger suite       |                                      |
| 23  | Direct messaging                      | VP       | VP   | 07                    |                                      |
| 24  | Direct audio calls                    | INFV     | INFV | API tests, J06        | no real audio                        |
| 25  | Direct video calls                    | OUT      | OUT  | not authorized        |                                      |
| 26  | Messenger reactions                   | VP       | VP   | messenger suite       |                                      |
| 27  | Profile to Messenger                  | VP       | VP   | 06, 08                |                                      |
| 28  | Messenger to profile                  | VP       | VP   | 09                    |                                      |
| 29  | Conversation uniqueness               | VP       | VP   | J05, tests            |                                      |
| 30  | Navigation state                      | VP       | VP   | 08, 09                |                                      |
| 31  | Network people search                 | VP       | VP   | S10                   |                                      |
| 32  | Messenger people search               | VP       | VP   | suite                 |                                      |
| 33  | Share recipient search                | VP       | VP   | S01, S08              |                                      |
| 34  | Single-recipient sharing              | VP       | VP   | S07                   |                                      |
| 35  | Multiple-recipient sharing            | VP       | VP   | S02, S07              |                                      |
| 36  | Accompanying message                  | VP       | VP   | S02, S03              |                                      |
| 37  | Preview                               | VP       | VP   | S03                   |                                      |
| 38  | Preview navigation                    | VP       | VP   | S03                   |                                      |
| 39  | Editing behavior                      | VP       | VP   | S04                   |                                      |
| 40  | Deletion behavior                     | VP       | VP   | S04                   |                                      |
| 41  | Revocation                            | VP       | VP   | S06                   |                                      |
| 42  | Image post sharing                    | INFV     | INFV | API preview test      | image card not browser tested        |
| 43  | Video post sharing                    | EXT      | EXT  | —                     | GStreamer                            |
| 44  | Poll post sharing                     | INFV     | VP   | J14                   |                                      |
| 45  | Poll aggregate preservation           | VP       | VP   | D11 test              |                                      |
| 46  | Feed author identities                | PART     | PART | section 09            | offices, private people              |
| 47  | Candidate-access runtime              | VP       | VP   | fault injection       |                                      |
| 48  | Large graph completeness              | VP       | VP   | 3000 authors          |                                      |
| 49  | Feed pagination                       | VP       | VP   | tests                 |                                      |
| 50  | Feed search                           | VP       | VP   | tests                 |                                      |
| 51  | Feed media authorization              | INFV     | INFV | tests                 | video path                           |
| 52  | Notification creation                 | VP       | VP   | notice tests          |                                      |
| 53  | Notification delivery                 | PART     | PART | on load               | no push                              |
| 54  | Notification navigation               | INFV     | VP   | J10                   |                                      |
| 55  | Notification deduplication            | VP       | VP   | unique key            |                                      |
| 56  | Real-time invalidation                | PART     | PART | Messenger events      | Feed refetches                       |
| 57  | Reconnection                          | VP       | VP   | J09, S13              |                                      |
| 58  | Multi-tab consistency                 | INFV     | INFV | J08                   | not post cards                       |
| 59  | Multi-device consistency              | INFV     | INFV | two gateways          | not post cards                       |
| 60  | Session expiration                    | INFV     | VP   | J15, 20               |                                      |
| 61  | Account switching                     | VP       | VP   | 19, S15               |                                      |
| 62  | Active identity switching             | OUT      | OUT  | no acting-as          |                                      |
| 63  | Migration replay                      | VP       | VP   | empty database        |                                      |
| 64  | Database permissions                  | HRR      | HRR  | role tests            | review                               |
| 65  | Distributed rate limiting             | VP       | VP   | two instances         |                                      |
| 66  | Performance                           | PART     | PART | section 26            | no targets                           |
| 67  | Light theme                           | VP       | VP   | 23, S12               |                                      |
| 68  | Dark theme                            | VP       | VP   | 23, S12               |                                      |
| 69  | Midnight theme                        | VP       | VP   | 23, S12               |                                      |
| 70  | Mobile                                | VP       | VP   | 23, 24                |                                      |
| 71  | Desktop                               | VP       | VP   | 23                    |                                      |
| 72  | Accessibility and keyboard            | INFV     | INFV | keyboard steps, scans | no full audit                        |
| 73  | Production build                      | VP       | VP   | disposable copy       |                                      |
| 74  | Regression suites                     | PART     | PART | Table B               | 6 video, 1 intermittent              |
| 75  | Original work preserved               | VP       | VP   | section 43            |                                      |
| 76  | Failed first share, no conversation   | —        | VP   | tests, J13            |                                      |
| 77  | Failed share, no outbox entry         | —        | VP   | injected failure      |                                      |
| 78  | Concurrent message and share          | —        | VP   | concurrency test      |                                      |
| 79  | No obsolete notices after unblock     | —        | VP   | F-50 test             |                                      |
| 80  | Rate-limited share contract           | —        | VP   | 429 test, J13         | per-recipient limit is in a 200 body |
| 81  | Consent revocation removes stale data | —        | VP   | API matrix, J11       | open views refetch, no push          |
| 82  | Marketplace changes separated         | —        | VP   | section 20            |                                      |
| 83  | Regression matches final code         | —        | VP   | digest above          | combined copy partly earlier         |
| 84  | Original Messenger improvements kept  | —        | VP   | section 29            |                                      |
| 85  | Manifest includes untracked files     | —        | VP   | built from Git status |                                      |
| 86  | No unrelated AI work in manifest      | —        | VP   | manifest              |                                      |
| 87  | No duplicate migrations               | —        | VP   | names                 |                                      |
| 88  | Original tree unchanged               | —        | VP   | section 43            |                                      |
| 89  | Human review documented               | —        | VP   | sections 25, 42       | not performed                        |
| 90  | Artur handoff complete                | —        | VP   | handoffs              | not sent                             |

## 39. Documentation Changes

New: this review and the manifest. Updated: handoffs; integration record (F-49 to F-53, migration `…0600`); `apps/web/e2e-integration/README.md`. The previous final report is unchanged.

## 40. dev-Artur Handoff

See [handoffs, Handoff A](NETWORK_MESSENGER_HANDOFFS_2026-12-31.md#handoff-a-dev-artur-network).

## 41. dev-Rado Handoff

See [handoffs, Handoff B](NETWORK_MESSENGER_HANDOFFS_2026-12-31.md#handoff-b-dev-rado-messenger).

## 42. Remaining Human Review Requirements

Database bridge and seven migrations (section 25); security view of the sharing, search and consent routes; dev-Artur's review of every change under `apps/api/src/feed/`; a decision number for NM-D10.

### Table G: remaining dependencies

| Dependency                            | Owner          | P   | Before commit | Before push | Before merge | Before deploy |
| ------------------------------------- | -------------- | --- | ------------- | ----------- | ------------ | ------------- |
| Database and bridge review            | human reviewer | 1   | no            | no          | yes          | yes           |
| Feed review                           | dev-Artur      | 1   | no            | no          | yes          | yes           |
| Reconcile with AI branch              | dev-Rado       | 1   | no            | no          | yes          | yes           |
| Full suites on the merged result      | dev-Rado       | 1   | no            | no          | yes          | yes           |
| GStreamer video check                 | dev-Artur      | 2   | no            | no          | recommended  | yes           |
| Decision number NM-D10                | owner          | 3   | no            | no          | yes          | yes           |
| Index rebuild plan (`…0400`)          | reviewer       | 2   | no            | no          | no           | yes           |
| KMS, socket host, media storage, G-11 | owner          | 1   | no            | no          | no           | yes           |

### Table I: responsibilities

| Remaining task                    | dev-Rado | dev-Artur | Shared | P   | Dependency           |
| --------------------------------- | -------- | --------- | ------ | --- | -------------------- |
| Migration and bridge review       |          |           | x      | 1   | reviewer             |
| Feed change review                |          | x         |        | 1   | —                    |
| Branch reconciliation             | x        |           |        | 1   | commit               |
| Video verification                |          | x         |        | 2   | Linux with GStreamer |
| Sample Network pages              |          | x         |        | 2   | —                    |
| Feed query count                  |          | x         |        | 3   | —                    |
| Recovery test timing (F-54)       |          |           | x      | 3   | auth owner           |
| Office mapping                    |          |           | x      | 3   | owner decision       |
| Push for Feed changes and notices |          |           | x      | 3   | design               |
| Run integration scripts in CI     |          |           | x      | 2   | CI authorization     |

## 43. Original Tree Preservation

The original tree's diff (`31185bbf…`) and Git index (`ddf19bf0…`) hashes equal the values recorded before the previous assignment. `git status` and all 24 refs equal the recorded lists. No untracked file there has been modified since 2026-12-30 14:03.

Confirmations: no environment file or credential was opened, listed or checked; only disposable PostgreSQL and Redis instances were connected to; no real message, email, SMS or third-party request was sent; no staging, commit, push, merge or deployment. A personal PostgreSQL instance was running on its default port and was not touched.

## 44. Final Readiness Classification

### Table J

| Area                          | Status                            | Evidence                          | Remaining               |
| ----------------------------- | --------------------------------- | --------------------------------- | ----------------------- |
| Personal accounts             | READY_WITH_DOCUMENTED_LIMITATIONS | suites, 66 steps                  | reviews                 |
| Office integration            | NOT_READY                         | refused by design                 | mapping                 |
| Messenger                     | READY_WITH_DOCUMENTED_LIMITATIONS | 127 tests                         | real call audio         |
| Network integration           | PARTIAL                           | 49 tests                          | samples, video          |
| Feed sharing                  | READY_WITH_DOCUMENTED_LIMITATIONS | S01–S09                           | image and video cards   |
| People search                 | READY_WITH_DOCUMENTED_LIMITATIONS | tests                             | timing grows with size  |
| Notifications                 | PARTIAL                           | tests, J10                        | no push                 |
| Real-time                     | READY_WITH_DOCUMENTED_LIMITATIONS | suites                            | Feed refetches          |
| Database migrations           | HUMAN_REVIEW_REQUIRED             | replay                            | review                  |
| Automated regression          | PARTIAL                           | Table B                           | video, F-54             |
| Human architecture review     | HUMAN_REVIEW_REQUIRED             | package                           | a reviewer              |
| Original branch compatibility | PARTIAL                           | section 28                        | 9 conflicting files     |
| Commit manifest               | READY                             | 138 files                         | recheck before staging  |
| Local checkpoint commit       | READY_WITH_DOCUMENTED_LIMITATIONS | tests                             | owner's request         |
| Feature branch push           | READY_WITH_DOCUMENTED_LIMITATIONS | non-`main` branches do not deploy | owner's request         |
| Main merge                    | NOT_READY                         | —                                 | reviews, reconciliation |
| Production                    | NOT_READY                         | not authorized                    | gates                   |
| dev-Artur handoff             | READY                             | written                           | not sent                |

### Required answers

1. F-49 reproduced? Yes, three ways, by failing tests.
2. Corrected? Yes.
3. Can a failed share leave an empty conversation? Not through the share path; tested failure points roll everything back.
4. Can a concurrent message be lost? Not in the tested race.
5. Duplicate shares prevented? Yes, by the derived message id.
6. Existing conversations preserved on failure? Yes.
7. F-46, F-47, F-48 still fixed? Yes.
8. Recommended Feed faster? Fewer queries; latency essentially the same.
9. Access beyond 1000 identities? Yes, tested to 3000.
10. Privacy settings independent? Yes.
11. Poll totals preserved? Yes.
12. Office actions safe? Disabled.
13. Profile to Messenger? Yes.
14. Messenger to profile? Yes.
15. Sharing end to end? Yes, for text and poll posts in a browser; image by API; video unverified.
16. Multi-recipient? Yes.
17. Search in the required contexts? Yes; there are no real groups.
18. Blocked identities handled? Yes.
19. Restrictions enforced? Yes, on the server; the UI now closes calls too.
20. Notification and real-time permissions current? Rechecked on delivery and read; consent has no push.
21. Delayed and duplicate events? Covered by the Messenger suite.
22. Reconnection keeps authorization? Yes.
23. GStreamer tests verified? No.
24. Marketplace separated? Yes.
25. All suites after the last functional change? Yes, on the integration copy; not on the combined copy.
26. Builds successful? Yes.
27. Original tree unchanged? Yes.
28. Missing original Messenger improvements? No.
29. AI changes included? No.
30. Untracked files missing from manifest? No.
31. Duplicated migrations? No.
32. Textual conflicts? Yes, nine files.
33. Semantic conflicts? None found on the combined copy.
34. Reconciliation still required? Yes.
35. Human security review? The definer bridge, grants, the notice deletion, sharing and search routes.
36. Artur review? The Feed changes and the notice and profile web code.
37. Feature branch preparable for review? Yes.
38. Blocking a reviewed commit? No reviewer has looked yet.
39. Blocking a push? Only the owner's request; known limits are documented.
40. Blocking a `main` merge? Reviews, reconciliation, suites on the result; `main` deploys production.
41. Blocking production? Authorization, KMS, socket host, media storage, reviews.
42. Can Artur continue independently? Yes, from the committed branch.
43. Can Rado continue Messenger work independently? Yes.
44. Actionable now? Reviews; video check on a Linux machine; F-54; sample pages.
45. Best next step? Commit the manifest's files on the feature branch and push it, so the two reviews can start.

## 45. Recommended Next Step

Ask for a checkpoint commit of the manifest on `feat/network-messenger-integration` and a push of that branch. It does not deploy, and it puts the work where a reviewer can see it and where a restart cannot threaten it.
