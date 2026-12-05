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

## 8. Real email in development through Resend (owner direction, 2026-12-05)

The owner asked for real verification emails during local work at no cost. Resend's free tier is used through its HTTP API, with no new dependency. This is a development choice only: production start-up still refuses every email adapter until G-5 is decided.

| Part | Behavior | Where |
| --- | --- | --- |
| Adapter | `EMAIL_ADAPTER=resend` with `RESEND_API_KEY` (`re_…`, format-checked). It sends plain text with an `Idempotency-Key` and a 10 s timeout. Refusals are reported only as the status and Resend's fixed error name, because Resend's error message can quote the recipient | `notifications/resend.ts` |
| Sender | `EMAIL_FROM` is optional and defaults to Resend's test sender `onboarding@resend.dev`. Without a verified domain, that sender delivers only to the Resend account's own address. A custom sender is format-checked: no line breaks, quotes or stray angle brackets, so the header cannot be split | `identity.config.ts` |
| Branded HTML | Every Identity email has a subject, a plain-text version and branded HTML, all defined in one module. The layout is table-based with inline styles and loads nothing external: no images, links or scripts. The wordmark is text, because Gmail drops SVG and Outlook drops WebP. Colors are the Sapphire light values from DESIGN_TOKENS (still PROPOSED there). The one-time code is shown large; notices carry no code. All text is escaped, codes must be exactly 6 digits, and links must be http(s) on the public origin. The local mailbox keeps an `.html` file beside each `.json` for preview | `notifications/email-template.ts`, `identity/emails.ts` |
| Local copy | Every email is first written to the local mailbox. If Resend refuses it (for example, a recipient other than the account owner), the API logs only the purpose and reason, and the request still succeeds. SMS keeps the file adapter | `notifications/messaging.ts` (`LocalCopySender`), `identity.module.ts` |

**Verification:**
- API unit tests 68/68, including 7 for the template: escaping, code and link checks, no external resources, codes only in code emails.
- The end-to-end flow passed again on Neon. The HTML was rendered at 800 px and 390 px widths and checked visually.
- Earlier pass, before the HTML template: API unit tests 61/61. Nine are new: request shape, refusal without the provider message, network failure, SMS refused, the local copy kept on refusal, failure when the copy cannot be written, configuration defaults, malformed key and sender, refused in production.
- One real test email was sent to the owner's Resend account address and accepted.

## 9. Real providers: Gmail SMTP and Twilio SMS (owner direction, 2026-12-05)

The owner wants people to register on the Vercel address, with no own domain, and receive codes by email and SMS. For SMS the owner chose a paid provider (option A), keeping the phone requirement of MA-DEC-016. For email, Gmail SMTP with an app password is used, because it reaches any address without an own domain. This decides the providers of G-5. **G-11 (production) is still closed:** this pass adds and tests the adapters and deploys nothing.

| Part | Behavior | Where |
| --- | --- | --- |
| Email over SMTP | `EMAIL_ADAPTER=smtp`, `SMTP_USER`, `SMTP_PASSWORD` (spaces in Gmail's app password are ignored). Host defaults to `smtp.gmail.com`, port to 465. Only ports 465 (TLS) and 587 (STARTTLS) are accepted; TLS 1.2+ with a verified certificate is required on both. A pool of 2 connections and timeouts of 10/10/20 s apply. Failures keep only the nodemailer code and the SMTP reply code | `notifications/smtp.ts`, `nodemailer` 10.6.1 (exact pin, no dependencies) |
| SMS over Twilio | `SMS_ADAPTER=twilio`, `TWILIO_ACCOUNT_SID` (`AC…`), `TWILIO_AUTH_TOKEN`, and exactly one sender: `TWILIO_FROM` (an E.164 number, or an alphanumeric ID of up to 11 characters with a letter) or `TWILIO_MESSAGING_SERVICE_SID` (`MG…`). REST call with basic auth and a 10 s timeout. Failures keep only the HTTP status and Twilio's numeric code | `notifications/twilio.ts` |
| Production | `file` and `memory` are still refused in production. `smtp`, `twilio`, and `resend` with an `EMAIL_FROM` on a verified domain are accepted. Production sends directly, and failures reach `deliver()`. Outside production every message is also kept in the local mailbox | `identity.config.ts`, `identity.module.ts` |

**Verification:**
- API unit tests 78/78. Ten are new for SMTP, Twilio and production adapter rules.
- A TLS connection to `smtp.gmail.com:465` was made with throwaway credentials. Gmail answered `EAUTH 535`, which shows that the connection, TLS and login path work up to authentication.

**Still needed before people can register on the Vercel address (G-11):**
- An owner-approved production authorization.
- API hosting, and Redis with TLS.
- Identity provisioning on the Neon production branch.
- A Turnstile widget for the Vercel hostname.
- A Gmail app password, and a Twilio account with a sender allowed for Armenia.
- Terms of Service and Privacy Policy pages. The registration form asks for consent to them, but no such pages exist.
- A retention decision (G-8).

## 10. Phone optional, email-only sign-up (owner decision, 2026-12-05; changes MA-DEC-016)

Twilio trials are unavailable in Armenia, and the owner wants sign-up to cost nothing. The owner therefore chose **email only, phone optional** (option B). This replaces the phone requirement of MA-DEC-016, and the change also applies to the social flow of MA-DEC-017. §9 stays valid for the SMTP adapter. The Twilio adapter is kept but is not needed.

| Part | Behavior | Where |
| --- | --- | --- |
| Switch | `SMS_ADAPTER=none` sets `phoneVerification: false`, which `GET /auth/config` also reports. Every SMS send is refused, and production accepts `none` | `identity.config.ts`, `identity.module.ts`, `identity.controller.ts` |
| Registration | `phone` is optional. If a phone is sent while `phoneVerification` is off, the answer is `PHONE_NOT_SUPPORTED`. A phone that is invalid or cannot receive SMS still gets the existing field errors | `rules.ts`, `identity.service.ts` |
| Requirements | `email_verification` and `consent` only. `phone_verification` is asked only when SMS is on and a phone is stored, and only after the email is verified. `phone` / `PHONE_REQUIRED` are never asked | `identity.service.ts` |
| Database | Migration `20261205000200_identity_phone_optional`: an ACTIVE account needs a verified email and accepted terms. `account_phone_verified_has_phone` is unchanged. The migration runs as `mdz_owner_identity`. It has been applied to the local test database and to the Neon development branch | `prisma/migrations/` |
| Web | The phone field appears on the register form only when `phoneVerification` is on, and is then marked optional. The finished step reads "Your account is verified." | `register-form.tsx`, `phone-field.tsx`, `api.ts`, `complete-account.tsx` |

**Verification:**
- Root unit tests 119/119.
- Identity integration tests 39/39 against local Postgres 16. One new test covers registration without a phone, which activates with the email code alone and stores `phone_e164` as null.
- API and web typecheck and lint pass.

**Anti-enumeration still applies:** registering again with an address that already has an account sends that owner a "Someone tried to create a Meduzellar account" notice, not a code. The form shows the same answer either way. To finish such an account, sign in and request a new code on the next step.

## 11. Hosting on Vercel (G-11, owner authorization 2026-12-05)

See the [G-11 authorization record](G11_PRODUCTION_AUTHORIZATION_2026-12-05.md). Render's free plan was not used because its free web services cannot send on SMTP ports 465 and 587.

| Part | Behavior | Where |
| --- | --- | --- |
| Vercel entry | `pnpm build` compiles with tsc, which emits the decorator metadata Nest needs. `api/index.mjs` creates the app once per instance and passes each request to Express. `vercel.json` sets framework none, region `fra1`, `maxDuration` 30 s, rewrites every path to the function, and serves a `public/robots.txt` that disallows crawling | `apps/api/api/index.mjs`, `apps/api/vercel.json`, `src/server.ts` (`createApi`), `src/main.ts` (local listen) |
| Proxy trust | When `MDZ_PROXY_SECRET` is set, and always in production, `/api/v1` answers 404 unless the request carries the secret (compared with constant-time comparison of SHA-256 digests). The visitor IP for rate limits is taken only from the proxy's `x-mdz-client-ip`, and only when it is a valid IP. `/health` stays open | `src/web-proxy.ts`, `identity.controller.ts` |
| Web proxy | `src/proxy.ts` rewrites `/api/v1/*` to `MEDUZELLAR_API_ORIGIN`. It removes any `x-mdz-*` headers the browser sent, then adds the secret and Vercel's `x-real-ip`. `next.config.ts` fails the build when the API origin is HTTPS and no secret is set. The old `rewrites()` entry was removed | `apps/web/src/proxy.ts`, `apps/web/next.config.ts` |
| Database | `db:identity production` targets the production branch and writes only `.local/database/production.env`. Production also needs `DATABASE_URL` for `/health`; the identity URL is used for it | `scripts/identity-database.mjs` |

**Verification:**
- Unit tests 123/123. Four tests are new, for proxy trust.
- The Vercel entry was served locally on a plain HTTP server, with the built web app (`next start`) in front of it. A registration without a phone passed 8/8 checks through the proxy:
  - A direct call with no secret, or with a wrong secret, returned 404.
  - Forged `x-mdz-*` headers sent by the browser were replaced.
  - The session cookie came back through the proxy.
  - The email code was accepted, and the account became ACTIVE.
