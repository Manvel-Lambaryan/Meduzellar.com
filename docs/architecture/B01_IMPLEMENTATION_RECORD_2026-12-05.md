# B-01 Identity — implementation record (2026-12-05)

**Status:** IMPLEMENTED FOR DEVELOPMENT, NOT PRODUCTION-READY. Authorized by the owner on 2026-12-05 ([authorization record](B01_AUTHORIZATION_RECORD_2026-12-05.md) §4). Not committed, not deployed; no production database, provider or external account was touched.

Inputs: [B-01 plan](B01_IMPLEMENTATION_PLAN_2026-12-05.md), [field contracts](P0_API_FIELD_CONTRACTS_HY.md), [route catalog](AUTHORIZATION_AND_API_CONTRACTS_HY.md), MA-DEC-016/017/018, [Stage 0 audit](REPOSITORY_AUDIT_2026-12-05.md).

## 1. What was built

| Stage | Delivered | Where |
| --- | --- | --- |
| 0 Audit | RA-01–RA-03 fixed earlier; RA-04 (typed database errors) and RA-09 (nested log redaction) fixed now | `owner-database.service.ts`, `logger.ts` |
| 1 Database | 11 Identity tables owned by `mdz_owner_identity`, CHECK constraints, runtime role `mdz_api_identity` with SELECT/INSERT/UPDATE only (no DELETE: G-8 not approved); local provisioning for `meduzellar_dev`/`meduzellar_test` | `prisma/schema.prisma`, `prisma/migrations/20261205000100_identity_foundation`, `scripts/local-database.mjs`, `prisma.config.ts` |
| 2 Sessions | Opaque 256-bit tokens, SHA-256 at rest, `__Host-mz_session` (HTTPS) / `mz_session` (local HTTP), HttpOnly, SameSite=Lax; FULL 30 d idle / 90 d absolute, RESTRICTED 1 h / 24 h; rotation on sign-in, activation and linking; list and revoke own sessions | `identity/sessions.ts`, `identity/cookies.ts` |
| 3 Registration | Email + E.164 phone + password + consent; Argon2id (m=19 MiB, t=2, p=1); breached-password range check (G-7); duplicate email answered identically with a decoy session and an email to the owner | `identity/identity.service.ts` |
| 4 Email codes | 6 digits, keyed-hash at rest, 15 min, 5 attempts per code (counted even on failure, under a row lock), resend cooldown 60 s, per-account/destination/IP limits; development email adapter writes private files | `identity.service.ts`, `protection.ts`, `notifications/messaging.ts` |
| 5 Google | OIDC Authorization Code + PKCE S256, `state`, `nonce`, `prompt=select_account`, ID token signature/`iss`/`aud`/`exp`/`nonce` checked; `sub` is the key; new identity → credential-less PENDING account; email match → pending link with no session, proof by fresh sign-in or emailed code (only to a verified email) | `identity/oidc.ts`, `identity/oauth.service.ts` |
| 6 DSG-28 | `/account/complete`: details (phone + consent), email code, phone code, final state; progress with text; sign out on every step | `apps/web/src/app/(auth)/complete-account.tsx` |
| 7 Phone | SMS only after email verification, country allowlist (AM), mobile numbers only, daily per-number and global caps; uniqueness enforced by `verified_phone` primary key; a number verified elsewhere gets the same API answer and a notice SMS without a code (§5); development SMS adapter only, refused in production | `identity.service.ts` |
| 8 Recovery | 6-digit email code bound to the requesting browser (`mz_recovery` cookie), generic answer, all sessions revoked, security notice; Google-only accounts get a password only through this explicit, email-proven flow | `identity.service.ts`, `apps/web/src/app/(auth)/recovery-form.tsx` |
| 9 Frontend | Sign-in, registration, link-required mode, recovery and DSG-28 call the same-origin `/api/v1/auth` (Next.js rewrite to the loopback API); Google enabled only when the API reports it configured; GitHub and Apple visible but unavailable | `apps/web/src/app/(auth)/*`, `next.config.ts` |

API surface (all under `/api/v1/auth`, `Cache-Control: no-store`): `GET providers`, `POST register`, `GET account`, `POST account/completion`, `POST email-verifications`, `POST email-verifications/resend`, `POST phone-verifications`, `POST phone-verifications/confirm`, `POST sessions`, `GET sessions`, `DELETE sessions/current`, `DELETE sessions/{id}`, `POST recovery`, `POST recovery/complete`, `POST oauth/{provider}/start`, `GET oauth/{provider}/callback`, `POST links/pending/proof`, `POST links/pending/confirm`. Identity is off unless `IDENTITY_ENABLED=1`; without it the API keeps its read-only surface.

CSRF: unsafe requests are accepted only under `/api/v1/`, with `Origin` equal to `PLATFORM_PUBLIC_ORIGIN`, as `application/json` (or a body-less DELETE); JSON bodies are limited to 16 KB and validated by strict schemas (unknown fields rejected).

## 2. Deviations and decisions taken during implementation

| Item | Decision | Reason |
| --- | --- | --- |
| `cookie` package | Removed; replaced by `identity/cookies.ts` | ESM-only, cannot load in the CommonJS test toolchain |
| ID token signature | `enableNonRepudiationChecks` on | openid-client relies on TLS only by default; a mock-issuer test proved a forged signature was accepted without it |
| Code entry | One native input drawn as six cells (DSG-28 asks for six inputs behaving as one) | Paste, autofill (`one-time-code`), backspace and screen readers work on a single field |
| DSG-28 ready state | Shows "You're all set" and Sign out; no Continue | No authenticated destination exists yet; nothing is simulated |
| DSG-28 details step | Phone and consent only (names come from Google or registration) | Smallest step that satisfies `completeAccount` |
| `startOAuthLink` (link while signed in) | Deferred | Not needed for B-01 sign-in/sign-up; contract kept |
| Turnstile widget | Built later; see §6 | Bot check is skipped in development without keys |

## 3. Verification

Results are listed in §5 of this record once the local database run completes.

## 4. Not production-ready: remaining gates

- **G-5** email and SMS providers (EV-13); production start-up refuses the development adapters.
- **G-8** retention: nothing is deleted automatically; expired rows are ignored.
- **G-9** Google client: created by the owner ([guide](AUTH_READINESS_PLAN_2026-12-05.md#6-step-by-step-google-cloud-console)); until then the Google button reports "not available yet".
- **G-11** production: hosting, `__Host-` cookies over HTTPS, Turnstile widget and CSP, Argon2id parameters measured on production hardware, Redis with TLS, migration on a production database.
- **RA-05/06/07** owner decisions (Jest advisories, `package-lock.json`, Dependabot).

## 5. Hardening pass after the backend review (2026-12-05)

A review of the `/register` and `/login` backend found the issues below. All changes stay inside the B-01 development authorization; no gate in §4 was opened.

| Issue | Change | Where |
| --- | --- | --- |
| Duplicate-email enumeration: registration returned a different `accountId` than `GET /account` for a decoy session, and a decoy's attempt counter did not reset on resend | The decoy's own `accountId` is returned; a decoy resend restores full attempts, as a real fresh code does | `sessions.ts`, `identity.service.ts` |
| Sessions of a `LOCKED`/`SUSPENDED` account kept working | `Sessions.resolve` rejects them, so suspension applies to every open device | `sessions.ts` (`blockedStates`) |
| One database connection per owner pool; transaction timeouts answered 500 | Optional `MDZ_DATABASE_OWNER_POOL_MAX` (default 1, max 20) counted in the connection budget; Prisma `P2028` maps to `UNAVAILABLE` (503) | `owner-database.service.ts`, `.env.example` |
| A number that can never get an SMS was accepted at registration and refused only after the email step | Registration and completion refuse non-mobile and non-allowlisted numbers (`PHONE_NOT_SUPPORTED`) | `identity.service.ts` |
| A number verified by another account received nothing, so the person waited for a code that never came | **Deviation from row 7:** the API answer is still identical; the phone receives a notice instead of a code, under the same per-number, daily and global limits | `identity.service.ts` |
| A failed email after a committed registration returned 500 without a session, leaving the person stuck; failed sends on the duplicate and recovery paths could answer differently from the normal path | Post-commit sends go through `deliver()`, which logs channel and purpose only; registration, duplicate notice, recovery, link proof and notices never fail on delivery; an explicit resend or SMS start that cannot be delivered answers 503 | `delivery.ts` |
| Correct password on a suspended account answered "incorrect password" | After the password is proven, `FORBIDDEN` with `ACCOUNT_UNAVAILABLE` | `identity.service.ts`, `sign-in-form.tsx` |
| Recovery left a pending account's email unverified and signed nobody in | The recovery code proves the inbox: email marked verified (outbox `identity.email_verified`), activation if ready, and the browser that completed recovery gets a new session (all others stay revoked). `POST /auth/recovery/complete` answers 200 `{ signedIn }` | `identity.service.ts`, `identity.controller.ts`, `recovery-form.tsx` |
| Sign-in lockout keyed only by email: anyone could lock a person out with 5 guesses; successful sign-ins used up a shared IP | **Deviation from plan §10:** 5 per account per IP, 20 per account across IPs, 20 per IP with successful sign-ins given back (`reward`) | `protection.ts`, `identity.service.ts` |
| Terms version hard-coded in the web app; an `ACTIVE` account could never accept a new version | `GET /auth/config` returns `consentVersion` and providers (replaces `GET /auth/providers`); `completeAccount` accepts an `ACTIVE` account for consent and names, while a verified phone still cannot change | `identity.controller.ts`, `api.ts`, `register-form.tsx`, `complete-account.tsx` |
| `localhost` and `127.0.0.1` treated as different origins in development (every POST 403) | Outside production the CSRF guard also trusts the loopback twin of `PLATFORM_PUBLIC_ORIGIN` | `identity.config.ts` (`trustedOrigins`), `security.ts` |
| Malformed or oversized JSON reached Express's HTML error page | `jsonBodyErrors` answers the 400 contract envelope | `security.ts`, `main.ts` |
| Unused `mfaCode` in the sign-in schema; register form ignored name errors | Field removed (strict schema rejects it); name errors shown on the fields | `rules.ts`, `register-form.tsx` |
| `IdentityService` exposed internal helpers to `OAuthService` | Codes (`challenges.ts`) and audit/outbox (`audit.ts`) are separate classes; `OAuthService` no longer depends on `IdentityService` | `identity/*` |
| Local test database could not be created: the early-access migration needs `mdz_web_early_access` | `local-database.mjs` creates that role | `scripts/local-database.mjs` |

Still open and outside this pass: Turnstile widget and CSP (done in §6), hosting topology for the loopback API (G-11), email/SMS providers (G-5), retention of expired rows and unverified accounts (G-8).

**Verification (Windows development machine):** API unit tests 43/43; Identity integration tests 38/38 against a disposable PostgreSQL 16 cluster in WSL (`meduzellar_test`, migrations applied by `local-database.mjs`) with `IT_REDIS=memory`, so cross-instance Redis limits and Redis-failure behavior were **not** exercised; typecheck of api/worker/web; ESLint on the changed apps; web behavior e2e 60/62, and the two failures (Welcome theme carry-over) also fail on the unchanged code.

## 6. Cloudflare Turnstile (owner direction, 2026-12-05)

The owner asked to start the remaining production work with Turnstile. This adds the widget, the server checks and the CSP allowance. Cloudflare's published test keys are used for development, so no external account is created. Real keys come from the owner's Cloudflare account at G-11.

| Part | Behavior | Where |
| --- | --- | --- |
| Configuration | `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` are set together or not at all (start-up fails otherwise); both are format-checked; production still requires them. Without keys, development skips the check as before | `identity.config.ts`, `.env.example`, `run-local.mjs` |
| Site key delivery | `GET /auth/config` returns `turnstileSiteKey` (public), so keys live only in the API configuration and changing them needs no web build | `identity.controller.ts`, `api.ts` |
| Server check | `siteverify` with secret, token and the visitor IP (when it is an IP); tokens over 2048 characters are refused without a call; Cloudflare service errors (`internal-error`, bad secret) answer 503, a failed or spent token answers `BOT_CHECK_FAILED`. In production the token must also carry the public hostname and the form's action (`register`, `recovery`, `phone`) | `protection.ts` (`TurnstileCheck`) |
| Widget | Explicit rendering from Cloudflare's exact `api.js` URL, `appearance: interaction-only` (invisible unless Cloudflare needs an interaction), site theme, one widget per form, tokens reset after every request; a failed check stops the request with "We couldn't confirm you're human. Reload the page and try again." | `apps/web/src/app/(auth)/bot-check.tsx`, `register-form.tsx`, `recovery-form.tsx`, `complete-account.tsx` |
| CSP | `script-src` adds `https://challenges.cloudflare.com` (ignored by CSP3 browsers under `strict-dynamic`, which trusts the script our nonced code inserts; the nonce is passed on); `frame-src` changes from `'none'` to `https://challenges.cloudflare.com` only. Applied to every page because the auth pages are reached by client-side navigation, which keeps the first page's policy | `apps/web/src/proxy.ts` |

Not covered: sign-in has no bot check (rate limits only); adding one after repeated failures is a later decision.

**Verification:** API unit tests 52/52 (Turnstile check with a fake `fetch`: no secret, token length, request body, failed and spent tokens, service errors, production hostname/action); `siteverify` called for real with Cloudflare's test secrets: the passing secret is accepted in development and refused in production mode (it reports `example.com`), the failing and spent-token secrets are refused; the real Cloudflare widget with the visible and invisible test site keys loaded under the page CSP with no violation and delivered the dummy token in `X-Turnstile-Token`; web e2e 100/102 including five Turnstile tests on desktop and mobile (the two failures are the pre-existing Welcome theme test); Identity integration 38/38; typecheck and ESLint clean.


## 7. Local run on the Neon development branch (owner direction, 2026-12-05)

The owner chose to run the whole flow locally before production, with Identity data on the Neon **development** branch (`br-spring-queen-bgwocfcj`). Hosting and email/SMS providers stay unselected until production (G-5, G-11); production is not touched.

| Part | Behavior | Where |
| --- | --- | --- |
| Provisioning | `pnpm --filter @meduzellar/api db:identity` (development only, idempotent): verifies the Neon branch, reads the branch owner credential from the Neon CLI into memory, creates or re-keys `mdz_api_identity` (`LOGIN NOINHERIT`, connection limit 20, `statement_timeout 15s`), applies `prisma migrate deploy` as `mdz_migrator`, then checks the role can SELECT/INSERT/UPDATE all 11 `identity` tables, cannot DELETE or TRUNCATE (G-8) and cannot reach any other owner schema. The pooled URL goes to the ignored `.local/database/development.env` and `.env.local`; no secret is printed | `scripts/identity-database.mjs` |
| Local settings | Identity variables live in the ignored root `.env.local`, which `run-local.mjs` reads after `.env`: Neon pooled URL, generated pepper and data key, file email/SMS adapters, Cloudflare's test Turnstile keys | `.env.local` (not committed) |
| Redis | Redis 7 in WSL Ubuntu (systemd service, loopback only). On Windows, `run-local.mjs` holds one WSL session open while the API runs, because WSL stops its VM when no session is open | `scripts/run-local.mjs` |

**Verification (real Neon development branch, real Redis, real Turnstile test secret):** register without a bot token is refused (403 `BOT_CHECK_FAILED`); register → PENDING → email code → phone code → ACTIVE; sign out; wrong password 401; sign in; list sessions; recovery code → new password → signed in; old password 401, new password signs in. Repeated after 90 s with no other WSL session open. Test accounts `flowcheck-*@example.com` remain on the development branch, because the runtime role has no DELETE (G-8).
