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
| 7 Phone | SMS only after email verification, country allowlist (AM), mobile numbers only, daily per-number and global caps; uniqueness enforced by `verified_phone` primary key; a number verified elsewhere gets no SMS and the same answer; development SMS adapter only, refused in production | `identity.service.ts` |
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
| Turnstile widget | Not in the UI | Bot check is skipped in development (no secret); production needs the widget and a CSP change (G-11) |

## 3. Verification

Results are listed in §5 of this record once the local database run completes.

## 4. Not production-ready: remaining gates

- **G-5** email and SMS providers (EV-13); production start-up refuses the development adapters.
- **G-8** retention: nothing is deleted automatically; expired rows are ignored.
- **G-9** Google client: created by the owner ([guide](AUTH_READINESS_PLAN_2026-12-05.md#6-step-by-step-google-cloud-console)); until then the Google button reports "not available yet".
- **G-11** production: hosting, `__Host-` cookies over HTTPS, Turnstile widget and CSP, Argon2id parameters measured on production hardware, Redis with TLS, migration on a production database.
- **RA-05/06/07** owner decisions (Jest advisories, `package-lock.json`, Dependabot).
