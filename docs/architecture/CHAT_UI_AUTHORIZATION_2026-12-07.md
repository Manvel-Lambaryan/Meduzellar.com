# DSG-12 Chat UI preview and authenticated navigation — 2026-12-07

> **Superseded in part on 2026-12-09** by [MA-DEC-023](HOME_PAGE_PROTOTYPE_AUTHORIZATION_2026-12-09.md): the destination after sign-in is now `/home`, not `/chat`; Home in the Chat rail opens `/home`.
>
> **Superseded in part on 2026-12-08** by [MA-DEC-022](MESSENGER_PRIVATE_MVP_AUTHORIZATION_2026-12-08.md): private conversations in `/chat` are now real (Messenger API and Socket.IO, development only) and the private fixtures are removed. Groups, channels and the AI assistant remain the fixtures-only preview described here, labeled "Sample" in the list.

**Authority:** explicit owner directive in the active conversation, 2026-12-07 ("Communication System, Chat UI & Message Retention Architecture"), with four approved dark references. **Branch:** `dev-Rado`, starting commit `d9157ec`. Recorded as [MA-DEC-021](DECISION_REGISTER_HY.md).

## Granted

- A **frontend-only** Chat preview at `/chat` and `/chat/[conversationId]` in `apps/web`: global header, navigation rail, conversation sidebar, and one shared conversation view for private, group, channel and AI conversations, in light and dark, on desktop, tablet and phone.
- **Development fixtures** for conversations (`apps/web/src/app/chat/fixtures.ts`), clearly labeled in code and on screen ("Preview · sample conversations"; locally written messages show "Not sent · preview").
- **Authenticated navigation:** `/chat` is temporarily the default destination after sign-in, registration and provider sign-in, once the account is ACTIVE with no remaining requirements.
- The [Message Retention and Compliance planning set](message-retention/README.md): documents only.

## Not granted

- Messaging backend: schemas, migrations, message storage, real-time delivery, WebSocket, search, notifications.
- Evidence vault, legal hold or retention infrastructure; calls and meetings; AI provider integration; translation.
- Production: on Vercel production (`VERCEL_ENV=production`) `/chat` answers 404 and account completion keeps the "You're all set" screen. Production availability needs a separate owner authorization.
- Changes to the Identity API. None were made.

## Scope reconciliation

| Source                                                                           | Says                                                                                   | Resolution                                                                                                                                              |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [PAGE_REGISTRY](../design/PAGE_REGISTRY.md) DSG-12                               | Route `/messages` (proposed), implementation NOT_AUTHORIZED                            | Owner directive names `/chat`; the registry row is updated. `/messages` is not created                                                                  |
| [Messenger spec](../design/pages/12-messenger/SPECIFICATION.md), CT architecture | P0 is 1:1 text; groups and calls are P1; channels not in P0                            | The preview shows all four kinds as UI states with fixtures, by owner direction. This does not change product priority; backend scope stays as recorded |
| [AUTH_UI_AUTHORIZATION](AUTH_UI_AUTHORIZATION_2026-12-04.md), B-01 records       | After activation the account page says the workspace "will open here when it launches" | Kept for production; elsewhere the account page continues to `/chat`                                                                                    |

## Implementation

- **Guard:** `apps/web/src/app/chat/layout.tsx` calls `src/server/session.ts`, which asks the Identity API `GET /api/v1/auth/account` with the visitor's own cookie (same origin and proxy secret as `src/proxy.ts`). The API alone judges the session. Signed out → `/login`; pending or new Terms to accept → `/account/complete`; API unreachable → an error screen with no chat content (fail closed).
- **Shared rule:** `src/components/account-access.ts` (`isActive`: state ACTIVE and no requirements) is used by both the guard and `/account/complete`, so the two pages cannot redirect to each other.
- **Sign-out:** the account menu calls the existing `DELETE /api/v1/auth/sessions/current`.
- **Permissions:** `src/app/chat/model.ts` decides header actions and composer per conversation kind and viewer role. It mirrors future server rules; the server remains the authority once a backend exists.
- **Assets:** original wordmark (`/brand/welcome/wordmark.webp`), existing wave backgrounds, inline SVG icons. No new image assets; avatars are initials or icons (no photos). The channel post's media is the original wordmark over a CSS-drawn horizon. No dependency was added.
- **References:** the four supplied images are stored as WebP in [`docs/design/pages/12-messenger/approved-2026-12-07/`](../design/pages/12-messenger/approved-2026-12-07/). Light mode and phone layouts are derived (no reference).

## Known limitations

- No real conversations, sending, receipts, presence, calls, attachments, translation, AI answers, reactions or notifications. Those controls say they are not available yet.
- The account menu cannot show the person's name or email: `GET /auth/account` does not return them, and the Identity contract was not changed.
- Non-chat rail destinations (Home, Marketplace, Jobs, Calls, Meetings, Settings) are not built; they announce "coming soon".
- On narrow screens, group settings and AI history/settings are folded away until a More menu exists.
- No visual baselines for `/chat` (consistent with the 2026-12-05 baseline decision).

## Account menu: future Identity contract (proposal, not implemented)

> **2026-12-10, [MA-DEC-028](DECISION_REGISTER_HY.md):** implemented as option 1, without `emailMasked` (the menu does not need the email). The response is `{ givenName, familyName, displayName, accountType }`; signed out 401, pending, restricted, decoy and suspended 403. The text below is the original proposal.

Today the menu shows only "Signed in", the theme switcher, Settings and Sign out. `GET /api/v1/auth/account` returns state and requirements only ([P0_API_FIELD_CONTRACTS_HY.md](P0_API_FIELD_CONTRACTS_HY.md)); `identity.account` holds `givenName`, `familyName` and `emailDisplay`, but no endpoint returns them. Showing a name needs an owner-approved Identity contract change, one of:

1. **Preferred:** a new `GET /api/v1/auth/account/profile` returning `{ displayName, givenName, familyName, emailMasked }` (for example `m•••r@gmail.com`), for the caller's own account only, with a full ACTIVE session, `Cache-Control: no-store`, never another account's data.
2. Extending `GET /auth/account` with the same fields. Simpler, but it adds personal data to a response that is also read by the guard on every `/chat` request.

Either option needs: contract update in `P0_API_FIELD_CONTRACTS_HY.md`, API and web tests (own account only, signed-out 401, pending account gets no profile), and no logging of the values. Phone is never returned.

## Sign-in provider testing (what was and was not tested)

| Path                         | Real provider                                                                                                                                                         | Mock / automated                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Email + password, email code | Not with real Resend in this task                                                                                                                                     | API integration tests; E2E against `e2e/mock-identity-api.mjs` |
| Google                       | **Not tested** with real Google on this version                                                                                                                       | API integration tests against a local mock OIDC issuer         |
| GitHub                       | Owner signed in with a real GitHub OAuth App (development) on 2026-12-06, **before** the loading state and the `/chat` redirect existed; not repeated on this version | API integration tests against a mock GitHub                    |

The `/chat` redirect after provider sign-in is covered by the shared `isActive` rule and E2E with the mock API, not by a real provider run. A manual real-provider check (Google and GitHub, development) remains before production is considered.

## Audit 2026-12-07 (before commit)

- Controls per kind verified against `model.ts`, unit tests and E2E: private (video, voice, more; no Add participant); group (calls; Add participant and settings for owner/admin, or members when invites are allowed); channel (Subscribe bar for subscribers, Publish for owner/admin, Comment when discussion is on); AI (new conversation, history, settings, more; no calls or participants).
- Screenshots of all four kinds, desktop and phone (390px and 320px), light and dark, checked for overflow and console errors. Fixed during the audit: the Preview badge hidden below 352px, the sample note missing on phone conversations, and truncated phone header titles.
- Differences from the references, accepted for the preview: initials instead of photos, no Help button, no call card (calls not authorized), rail destinations follow the task, AI composer shows an attachment button.
- Visual regression suite: failures are missing login/register baselines, the intentional workspace wave change (awaiting baseline approval) and font-rendering differences. None comes from this branch; no baseline was updated.
