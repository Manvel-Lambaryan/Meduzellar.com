# B-01 Identity — implementation plan (2026-12-05)

**Status:** PLAN FOR OWNER APPROVAL. **B-01 is not authorized.** No backend code, schema, migration, dependency, external account or purchase is made by this document. It applies [MA-DEC-016](DECISION_REGISTER_HY.md), [MA-DEC-017](DECISION_REGISTER_HY.md) and [MA-DEC-018](DECISION_REGISTER_HY.md) to the approved contracts ([field contracts](P0_API_FIELD_CONTRACTS_HY.md), [route catalog](AUTHORIZATION_AND_API_CONTRACTS_HY.md#p0-route-catalog), [events](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md), [identity lifecycle](DATA_AND_CONTRACTS_HY.md#identity-և-authorization), [security](SECURITY_AND_OPERATIONS_HY.md), [threats TH-01/02/03/19](READINESS_AND_IMPLEMENTATION_HY.md), [traceability R-01–03, R-29, R-30](P0_TRACEABILITY_HY.md)). It supersedes the "decisions needed" section of the [readiness plan](AUTH_READINESS_PLAN_2026-12-05.md).

**Data owner:** Identity (`packages/shared-platform/identity`, PostgreSQL schema `identity`, owner role per [ADR-013](ADR-013-PLATFORM-PHYSICAL-SCHEMA-OWNERSHIP_HY.md)/[ADR-014](ADR-014-PLATFORM-DB-ROLES-AND-CROSS-DOMAIN_ENFORCEMENT_HY.md)). Notifications owns message delivery through ports. Authorization reads account state only through the Identity principal contract.

## 1. Scope

**In B-01:** email/password registration; 6-digit email codes with resend; Google sign-in and sign-up (OIDC, account selection); Complete your account (DSG-28); secure linking with proof of ownership; sessions (create, list, revoke, sign-out); password reset; phone verification through a provider-independent port; rate limiting and abuse controls; audit and events; wiring the existing `/login` and `/register` UI.

**Not in B-01:** GitHub and Apple (architecture ready, enabled later by configuration and a small adapter each); MFA enrolment (sessions carry an `mfaAt` field so it can be added without migration); email or phone change in settings (DSG-18); account deletion.

**Phone verification is buildable without a chosen SMS provider:** the port ships with a development adapter that writes codes to the local log only, and production start-up refuses that adapter. Real SMS needs the EV-13 selection (gate G-5).

## 2. Identity and credential models (schema `identity`)

Logical model; physical names follow the Prisma foundation. All IDs are opaque UUIDv7. All times UTC.

| Model | Key fields | Constraints and notes |
| --- | --- | --- |
| `Account` | `id`, `state` (`PENDING`, `ACTIVE`, `LOCKED`, `SUSPENDED`), `emailCanonical`, `emailVerifiedAt?`, `phoneE164?`, `phoneVerifiedAt?`, `consentVersion?`, `consentAt?`, `givenName?`, `familyName?`, `onboardingIntent?` (`USER`/`OFFICE`, preference only), `version`, `createdAt`, `activatedAt?` | unique `emailCanonical`; partial unique `phoneE164` where not null (covers pending and verified, MA-DEC-016); `version` for optimistic concurrency |
| `PasswordCredential` | `accountId` (PK), `hash` (Argon2id PHC string), `changedAt`, `breachCheckedAt` | absent for social-only accounts (MA-DEC-017) |
| `ExternalIdentity` | `id`, `accountId`, `provider` (`google`, `github`, `apple`), `subject`, `emailAtLink?`, `emailVerifiedByProvider`, `linkedAt`, `lastUsedAt?` | unique `(provider, subject)`; unique `(accountId, provider)` |
| `Session` | `id`, `tokenHash` (SHA-256 of the cookie value), `accountId`, `kind` (`RESTRICTED`, `FULL`), `createdAt`, `lastUsedAt`, `idleExpiresAt`, `absoluteExpiresAt`, `authenticatedAt`, `mfaAt?`, `revokedAt?`, `revokeReason?`, `userAgentLabel?`, `ipPrefix?` | unique `tokenHash`; index `(accountId, revokedAt)`; no raw token stored |
| `VerificationChallenge` | `id`, `accountId?`, `purpose` (`EMAIL_VERIFY`, `PHONE_VERIFY`, `RECOVERY`, `LINK_PROOF`), `destinationHash`, `codeHash` (HMAC-SHA-256 with `IDENTITY_CODE_PEPPER`), `expiresAt`, `attempts`, `maxAttempts` (5), `sentAt`, `consumedAt?`, `invalidatedAt?` | at most one live challenge per `(accountId, purpose)`; consumed in the same transaction as the state change |
| `OAuthTransaction` | `id`, `bindingHash` (hash of the browser cookie), `provider`, `state`, `nonce`, `pkceVerifier` (encrypted with `IDENTITY_DATA_KEY`), `returnPath`, `intent?`, `createdAt`, `expiresAt` (≤10 min), `consumedAt?` | single use; deleted by a cleanup job |
| `PendingLink` | `id`, `bindingHash`, `provider`, `subject`, `targetAccountId`, `emailVerifiedByProvider`, `expiresAt` (≤10 min), `consumedAt?` | never creates a session by itself |
| `ConsentRecord` | `id`, `accountId`, `version`, `acceptedAt`, `source` (`register`, `completion`) | append-only evidence |
| `Outbox` | standard envelope (`eventId`, `type`, `version`, `payload`, …) | written in the same transaction as the fact |

`emailCanonical`: trim, NFC, lower-case the whole address for comparison (the original is kept for display), reject addresses over 254 bytes. No provider-specific dot or plus folding, because it is not reliable across domains.

## 3. Registration lifecycle

```text
anonymous ──registerAccount──▶ PENDING (restricted session)
anonymous ──Google, new sub──▶ PENDING (restricted session, no password)
PENDING ──completeAccount / verifyEmail / verifyPhone──▶ requirements shrink
PENDING ──all met──▶ ACTIVE (session rotated to FULL, identity.account_activated)
ACTIVE ──change email or phone, or consent outdated──▶ PENDING until re-verified
any ──security trigger──▶ LOCKED ──recovery──▶ previous state
```

`registerAccount` in one transaction: validate; check uniqueness. On a conflict, return the **same** 201-shaped response and email the existing owner "someone tried to register with your address" (no account created, no session). Otherwise create Account, PasswordCredential, ConsentRecord and email challenge, write `identity.user_registered` to the outbox, and issue a RESTRICTED session. The response time is padded to a constant floor to resist timing enumeration.

Unverified `PENDING` accounts with no activity are deleted after 30 days (policy candidate, gate G-8), freeing the email and phone.

## 4. Email verification (6-digit codes)

- Generate with `crypto.randomInt(0, 1_000_000)`, zero-padded; store only `HMAC-SHA-256(pepper, purpose ‖ accountId ‖ code)`.
- Lifetime 15 min. Five wrong attempts invalidate the challenge. Compare with `timingSafeEqual`.
- `resendEmailVerification`: 60 s cooldown since `sentAt`. Auth rate class (5 per 15 min) per account, per destination hash and per IP. A new code invalidates the old one. When throttled, return 429 with `Retry-After`.
- Email content: the code, its expiry, "if this wasn't you, ignore this email". No links that sign the user in.
- Verified by the provider: if Google returns `email_verified=true` for the same address, `emailVerifiedAt` is set at sign-up and the email step is skipped.

## 5. Google authentication (OIDC)

Library: `openid-client` (certified OIDC relying-party library) behind an `OidcProvider` port in Identity, so GitHub (OAuth 2.0 plus the verified-email API) and Apple (OIDC, `form_post`) become adapters.

1. `POST /auth/oauth/google/start {returnPath, intent?}`: validate `returnPath` against a relative allowlist. Create `OAuthTransaction` (`state`, `nonce`, PKCE S256 verifier), set cookie `__Host-mz_oauth` (HttpOnly, Secure, SameSite=Lax, 10 min) and return the authorization URL with `scope=openid email profile`, `prompt=select_account`, `response_type=code`.
2. `GET /auth/oauth/google/callback?code&state`: load the transaction by `state` and require the cookie binding; mark it consumed. Exchange the code with the PKCE verifier and client secret. Validate the ID token: signature (Google JWKS, cached), `iss`, `aud` = client ID, `exp`, `iat` skew, `nonce`. Use `sub` as the key. Discard provider tokens.
3. Outcomes (303 to the web app, with no identifiers in the URL):
   - `sub` linked → FULL or RESTRICTED session per account state → `signed_in`.
   - Unknown `sub`, no account with that email → create a `PENDING` account with no password and an ExternalIdentity; `emailVerifiedAt` only if `email_verified` → `completion_required` (DSG-28).
   - Unknown `sub`, an account with that email exists → create `PendingLink` and **no session** → `link_required` (§6).
   - `sub` not usable (no verified email, provider error) → generic failure page.
4. Errors from Google (`access_denied`, user cancelled) return to `/login` with a neutral message.

## 6. Account linking

Email match alone never links (MA-DEC-017, TH-02). On `link_required` the web app shows "An account with this email already exists. Prove it's yours to connect Google", with two options:

- **Sign in** with that account's existing method (password and MFA when enabled, or an already linked provider). If a session for `targetAccountId` is created after the PendingLink in the same browser, `confirmPendingLink {}` links it.
- **Email code:** `startPendingLinkProof` sends a `LINK_PROOF` code to the account's verified email; `confirmPendingLink {code}` links it and signs in. Only offered when the existing account's email is verified.

On link: insert ExternalIdentity, consume PendingLink, rotate the session, write `identity.external_identity_linked` and send a security notice. If `(provider, subject)` already belongs to another account → `STATE_CONFLICT`. Linking from settings uses `startOAuthLink`/`completeOAuthLink` with a fresh authentication (≤10 min).

## 7. Session management

| Property | Value (proposal, gate G-3) |
| --- | --- |
| Token | 256-bit random, base64url, cookie `__Host-mz_session`, HttpOnly, Secure, SameSite=Lax, Path=/ |
| Storage | `tokenHash` only; lookup by hash |
| Lifetime | FULL: 30 days idle (sliding, refreshed at most hourly), 90 days absolute. RESTRICTED: 1 hour idle, 24 hours absolute |
| Rotation | new token on sign-in, activation, linking, password change and privilege change; old row revoked |
| CSRF | SameSite=Lax plus a strict `Origin` check on every unsafe method plus `X-CSRF-Token` (double submit) for form posts |
| Revocation | `revokeSession`; recovery and password change revoke all; `LOCKED`/`SUSPENDED` revoke all |
| Topology | Browser calls the API **same-origin** under `/api` (Next.js rewrite locally, edge routing in production), so `__Host-` cookies work and the API keeps credential-less CORS (gate G-4) |

Sign-out deletes the cookie and revokes the row. `listSessions` shows a device label and an approximate time, never IP addresses in full.

## 8. Password reset

`startRecovery {email}` always returns 202 and the same message after a constant floor time. If an account exists and is not `SUSPENDED`, it creates a `RECOVERY` challenge and emails it. `completeRecovery {challenge, newPassword}` applies the password policy, upserts PasswordCredential (this is how a Google-only account adds a password), revokes all sessions, writes `identity.credential_changed` (`password_reset`) and `identity.session_revoked`, and sends a security notice. The contract keeps `challenge` neutral. This plan implements it as a 6-digit code entered on DSG-19 (gate G-6); `startRecovery` sets a short-lived `__Host-mz_recovery` cookie that binds the browser to the challenge (set in every case, including for unknown addresses, so it reveals nothing), so the contract fields stay unchanged and a code cannot be tried against other accounts. Without the cookie (another device), the user starts recovery again. Reset does not verify a phone and does not activate a `PENDING` account by itself.

## 9. Phone verification

- `SmsSender` port in Notifications: `send({to, template, locale, idempotencyKey}) → {providerMessageId, status}`. A provider that manages its own codes (for example a "verify" API) fits a second port, `PhoneVerificationProvider { start, check }`. Identity uses whichever one the configuration selects. Codes generated by Meduzellar follow §4 with a 10 min lifetime.
- Controls before any send: country allowlist (start: Armenia plus launch countries), Turnstile token, 60 s cooldown, at most 5 sends per 15 min per account, per phone hash and per IP, at most 10 per day per phone, global daily spend cap with an alert at 80 %, and number-type check (mobile only, using libphonenumber metadata).
- `verifyPhone` consumes the code. When email is also verified and consent is current, it activates the account.
- No provider until EV-13. Development uses the log adapter; staging and production fail closed (`DEPENDENCY_UNAVAILABLE`) without a configured provider.

## 10. Rate limiting and abuse prevention

| Surface | Limits (initial policy, versioned in Configuration) |
| --- | --- |
| `createSession` | 5 per 15 min per account and per IP; progressive delay; temporary `LOCKED` after 20 failures per day for an account (unlock by recovery) |
| `registerAccount`, `startRecovery`, `startOAuthSignIn` | 5 per 15 min per IP; Turnstile |
| Code sends (email, phone, link proof) | 60 s cooldown; 5 per 15 min per account, destination and IP; phone also per day and global spend cap |
| Code checks | 5 wrong attempts per challenge; 20 per hour per account |
| Everything | 429 with `Retry-After`; responses equal for existing and unknown identifiers |

Counters live in Redis with a sliding window (`rate-limiter-flexible`). If Redis is unavailable, auth endpoints **fail closed** (503) instead of skipping limits (FI-R12). Breached-password check: k-anonymity range query to a public breach corpus, or an offline list (gate G-7). Audit records every sign-in, failure class, lock, link, reset and revoke, with a hashed IP prefix and no secrets.

## 11. Required environment variables

Names are proposals for `apps/api/.env.example` (values never committed; production values in the host's secret manager).

| Variable | Purpose | Needed for |
| --- | --- | --- |
| `PLATFORM_PUBLIC_ORIGIN` | Public web origin used for redirects and the Origin check | all |
| `IDENTITY_CODE_PEPPER` | 32+ random bytes; HMAC key for codes and token hashes | all |
| `IDENTITY_DATA_KEY` | 32 random bytes; encrypts PKCE verifiers at rest | OAuth |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google OIDC client | Google |
| `GOOGLE_REDIRECT_URI` | Exact registered callback URL | Google |
| `AUTH_PROVIDERS_ENABLED` | e.g. `google`; GitHub and Apple stay off | all |
| `TURNSTILE_SITE_KEY` (web), `TURNSTILE_SECRET_KEY` (api) | Bot check | registration, recovery, SMS |
| `REDIS_URL` | Rate limits and counters | all |
| `EMAIL_ADAPTER`, `EMAIL_FROM`, plus the chosen provider's key | Email port | email codes |
| `SMS_ADAPTER` (`log` in development only), provider credentials after EV-13 | SMS port | phone |
| `SMS_COUNTRY_ALLOWLIST`, `SMS_DAILY_SPEND_CAP_MINOR` | Cost controls | phone |
| `DATABASE_URL` (existing, owner-scoped) | Identity owner pool per ADR-014 | all |

Later: `GITHUB_CLIENT_ID/SECRET`, `APPLE_SERVICES_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`.

## 12. Database requirements

- Tables only in schema `identity`, owned by the Identity NOLOGIN owner role; runtime access through the Identity owner pool (ADR-014 Option C). No other module reads or writes them; others use the principal contract.
- Migrations: reviewed SQL through the ADR-015 process, first on a disposable branch with shadow and drift checks, then the development branch. **No production apply** (still blocked).
- Constraints in the database, not only in code: the unique keys in §2, `CHECK` on states and purposes, `NOT NULL` on hashes, foreign keys inside the schema.
- `citext` is not required (canonical columns are pre-normalized).
- Retention: sessions deleted 30 days after expiry or revocation; challenges, OAuth transactions and pending links deleted 24 hours after expiry; consent records kept for the account's life plus the legal period (legal review pending).
- Jobs: a cleanup job (J-ID-CLEANUP, hourly) and the existing outbox dispatcher (J-OUT).

## 13. Security and test acceptance criteria

B-01 is accepted only when all of these pass in CI and are reported with real output.

- **Registration:** valid; each invalid field; duplicate email and duplicate phone return byte-identical bodies and comparable timing; consent required; password policy including breached password; restricted session cannot reach any non-identity route.
- **Codes:** correct; wrong ×5 invalidates; expired; reused; new code invalidates old; cooldown; per-account, per-destination and per-IP limits; constant-time compare; nothing in logs.
- **Google:** happy path with a mocked OIDC provider (local JWKS); `state` missing, reused or cross-browser; `nonce` mismatch; wrong `aud` or `iss`; expired token; `prompt=select_account` present; unverified provider email; provider error and cancel paths; no provider tokens persisted.
- **Linking:** email match produces `link_required` and no session; proof by fresh sign-in; proof by email code; wrong account; expired pending link; subject linked elsewhere → conflict; security notice sent.
- **Completion:** social sign-up cannot reach full access before phone verification and consent; phone uniqueness generic response; activation event emitted exactly once.
- **Sessions:** cookie attributes; rotation on sign-in and activation (fixation test); idle and absolute expiry; revoke one and all; revoked session rejected on the next request; CSRF Origin and token checks; sign-out.
- **Recovery:** identical responses; code limits; all sessions revoked; Google-only account can set a password.
- **Phone:** allowlist, spend cap and Turnstile enforced; production refuses the log adapter; provider failure fails closed.
- **Abuse:** Redis outage fails closed; lockout and unlock; audit entries without PII or secrets.
- **Boundaries:** `pnpm test` boundary checks pass (no cross-module imports); Identity tables unreadable by other owner roles.
- **Browser:** existing Playwright suites stay green; new flows on desktop and mobile, light and dark, with axe.

## 14. Exact implementation dependencies

Versions are the current registry releases on 2026-12-05 and must be re-checked (security advisories, peer matrix with Node 22, Nest 11, Prisma 7) and pinned exactly when B-01 is authorized ([B00 version matrix](B00_VERSION_MATRIX.md) process). Each needs owner approval (gate G-2).

| Package | Version seen | Licence | Purpose |
| --- | --- | --- | --- |
| `openid-client` | 6.9.1 | MIT | OIDC relying party (Google; Apple later) |
| `jose` | 6.2.19 | MIT | JWT/JWK (dependency of the above; direct only if needed) |
| `@node-rs/argon2` (or `argon2` 0.45.2) | 2.2.2 | MIT | Argon2id hashing; prebuilt binaries, no node-gyp |
| `libphonenumber-js` | 1.13.18 | MIT | Server-side phone validation; already approved for the web app |
| `ioredis` | 6.1.1 | MIT | Redis client |
| `rate-limiter-flexible` | 11.6.2 | ISC | Sliding-window limits on Redis |
| `zod` | 4.6.7 | MIT | Request validation (approved direction in TECH_CARD) |
| `cookie-parser` | 1.4.7 | MIT | Cookie parsing in Express |

Not needed: Passport (adds indirection without security benefit here), JWT session libraries (sessions are opaque and server-side).

## 15. Approval gates (in order)

| Gate | Owner action needed | Blocks |
| --- | --- | --- |
| G-1 | Authorize **B-01 Identity** implementation (backend, Identity schema migration on development only) | everything |
| G-2 | Approve the dependency list in §14 (exact pins recorded at start) | everything |
| G-3 | Approve the session design in §7 (TECH_CARD "exact session design" validation) | sessions |
| G-4 | Approve same-origin `/api` routing (web rewrite locally, edge in production) | sessions, Google redirect URIs |
| G-5 | Select email provider and SMS provider (EV-13), with pricing, security, delivery reliability and international coverage evidence | real email and SMS |
| G-6 | Confirm recovery uses a 6-digit code (recommended) rather than a link | recovery |
| G-7 | Approve breached-password source (online range API or offline list) | registration |
| G-8 | Approve retention: unverified accounts 30 days, sessions and challenges as in §12 (legal review pending) | cleanup job |
| G-9 | Owner creates the Google Cloud project and OAuth client ([guide](AUTH_READINESS_PLAN_2026-12-05.md#6-step-by-step-google-cloud-console)) and stores secrets outside the repo | Google in development |
| G-10 | UI grant for DSG-28 and the code-entry states, and for wiring DSG-03/04/19 to the API | user-visible flows |
| G-11 | Production: hosting (EV-08), Redis host, production migration policy, security review | any deployment |

## 16. Work order once G-1/G-2 are granted

1. Identity schema and reviewed migration (development); repository layer with owner pool; unit tests for models and constraints.
2. Crypto utilities (codes, hashes, Argon2id parameters measured on target hardware) and rate limiter with fail-closed behavior.
3. Registration, email codes, resend, account status, sessions, sign-out; API tests.
4. Recovery.
5. Google OIDC adapter, linking, completion; mocked-provider tests.
6. Phone verification with the log adapter; provider adapter after G-5.
7. Web wiring and DSG-28 (after G-10); Playwright and axe.
8. Security review against §13 and the threat register; report to the owner.
