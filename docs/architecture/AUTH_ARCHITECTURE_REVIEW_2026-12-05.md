# Authentication architecture and security review — 2026-12-05

**Purpose:** owner approval of the identity architecture before B-01. **Status:** SUBMITTED FOR OWNER APPROVAL. Nothing here authorizes B-01, a migration, a dependency, an external account or a purchase.

## 1. Decisions recorded

| ID | Decision |
| --- | --- |
| MA-DEC-016 | Phone required at registration, E.164, unique across personal identities, verified before full access, also for social flows. |
| MA-DEC-017 | Google sign-in **and** sign-up via OAuth 2.0 / OIDC (Authorization Code + PKCE, `state`, `nonce`, `prompt=select_account`); provider `sub` is the identity key; social-created accounts need no password; email match never links accounts, proof of ownership is required; GitHub and Apple are future providers of the same architecture; social users complete their account on DSG-28. |
| MA-DEC-018 | Email verification by 6-digit, single-use, expiring codes with secure resend, attempt and rate limits; provider-independent email and SMS ports; SMS provider stays open until EV-13 evidence (pricing, security, delivery, coverage). |

## 2. Contract conflicts found and how they were resolved

| # | Conflict (before) | Resolution (now) | Files |
| --- | --- | --- | --- |
| C-1 | Only `startOAuthLink`/`completeOAuthLink` (linking while signed in); no Google sign-in or sign-up | Added `startOAuthSignIn`, `completeOAuthSignIn` (outcomes `signed_in`, `completion_required`, `link_required`) | field contracts, route catalog |
| C-2 | `verifyEmail {challenge}` (link token), no resend | `verifyEmail {code}`, new `resendEmailVerification`; new `Code` type | field contracts, route catalog, events |
| C-3 | `registerAccount` requires a password, so a Google account could not exist | Social accounts are credential-less; `createSession` treats them like a wrong password; recovery can add a password | field contracts, lifecycle |
| C-4 | MA-DEC-016 named Apple; provider enum was `google, github` | `Provider = enum(google,github,apple)`, only configured providers accepted (B-01: Google) | field contracts |
| C-5 | Identity overview said "risk-based phone; Apple future candidate", contradicting MA-DEC-016 | Rewritten; added an explicit identity lifecycle (`PENDING`, `ACTIVE`, `LOCKED`, `SUSPENDED`) | DATA_AND_CONTRACTS |
| C-6 | Authorization qualifier `V` meant "verified email" while full access needs email **and** phone | `V` = verified email, verified phone and current consent | route catalog |
| C-7 | No operation for a social user to supply phone and consent; no page for it | `getAccountStatus`, `completeAccount`; page DSG-28 `/account/complete` | field contracts, PAGE_REGISTRY, new spec |
| C-8 | No contract path for linking after an email match | `startPendingLinkProof`, `confirmPendingLink` (fresh sign-in or email code) | field contracts, route catalog |
| C-9 | Apple's `form_post` callback would violate "callback is GET / Origin check" | Documented as the single cross-site POST exception, protected by one-use `state`/`nonce` | route catalog |
| C-10 | Login spec called Google/GitHub/Apple "unsupported unless approved" | Google approved, GitHub/Apple future, LinkedIn not approved | 03-login spec |
| C-11 | Duplicate `MA-DEC-015` ID (introduced earlier in this work) | Phone decision renumbered MA-DEC-016 everywhere | decision register and references |

New events: `identity.account_activated`, `identity.external_identity_linked`, `identity.credential_changed`. New threat: TH-19 (SMS pumping and code flooding). New traceability rows: R-29 (social sign-in and linking), R-30 (recovery). New security rows: OIDC callback and code verification.

## 3. Security review

| Area | Assessment | Residual risk / condition |
| --- | --- | --- |
| Account takeover via linking (TH-02) | Strong: no email-match linking, `sub` as key, pending link never creates a session, proof by fresh sign-in or email code, security notice on link | Email-code proof is as strong as the mailbox; acceptable and equal to recovery strength |
| OIDC flow | Standard and complete: PKCE S256, `state`, `nonce`, full ID token validation, certified library, no provider tokens stored | Apple's `form_post` and GitHub's non-OIDC email check need their own tests when enabled |
| Credential storage | Argon2id, breached-password check, no password for social accounts | Parameters must be measured on production hardware (gate) |
| Codes (TH-03) | 6 digits with 5 attempts per code gives 5 in 1,000,000 per code; keyed hash, expiry, cooldown and per-destination limits bound total guesses | Limits must hold across IPs (per-account and per-destination counters cover this) |
| Enumeration | Identical responses and timing floors on register, sign-in, recovery and resend | Timing tolerance must be measured in tests |
| Sessions | Opaque server-side tokens, `__Host-` cookie, rotation, idle and absolute expiry, revocation, CSRF Origin + token | Requires same-origin `/api` (gate G-4); otherwise cross-site cookie design must be revisited |
| SMS cost abuse (TH-19) | Country allowlist, Turnstile, cooldowns, per-day and global spend caps, mobile-only numbers | Provider fraud controls unknown until EV-13 |
| Availability | Rate limiter fails closed; missing SMS provider fails closed; log adapter refused in production | Redis becomes a hard dependency of sign-in |
| Data protection | Phone and email absent from events, errors and logs; destinations stored as hashes in challenges | Retention periods need legal review (gate G-8) |

No security invariant in [AGENTS.md](../../AGENTS.md#security-invariants) is weakened, and no exception is needed.

## 4. Repository audit (2026-12-05)

No earlier audit request or audit scope was found in this session's history, so this audit used the following scope: governance validation, format, lint, typecheck, unit and boundary tests, production build, functional/route/accessibility browser tests, dependency vulnerabilities, Markdown links, secrets in tracked files, decision and ADR ID uniqueness, stale statements about retired or now-decided items, and cross-document contract consistency for identity.

| Finding | Severity | Action |
| --- | --- | --- |
| Duplicate decision ID `MA-DEC-015` | Medium | **Fixed** (C-11) |
| Identity contract conflicts C-1–C-10 | High for B-01 | **Fixed** by the owner decisions |
| `ARCHITECTURE_VIEWS_HY.md` said `apps/pre-launch` exists | Low | **Fixed** |
| DSG-03/04 specs said "Phase B remains NOT_GRANTED" and "no rendered implementation" | Low | **Fixed** |
| `apps/web/README.md` routes table lacked `/login` and `/register` | Low | **Fixed** |
| 4 moderate advisories (`glob`, `minimatch`) through Jest test tooling only; production dependencies have none | Low | **Reported**: fixing needs dependency overrides or a Jest upgrade, which is a dependency change requiring approval |
| `.github/dependabot.yml` keeps the npm block commented ("when package.json appears", comment in Russian) although the workspace now has npm dependencies | Low | **Reported**: enabling it changes GitHub automation (opens pull requests), so it needs owner approval |
| `RECONCILIATION_LEDGER_HY.md` and other dated records mention `apps/pre-launch` | None | Historical records, left unchanged |
| 4 unresolved Markdown links in `docs/reference/templates/` | None | Template placeholders by design (already noted as AF-12) |
| Secrets in tracked files | None found | Only documentation placeholders (`USER:PASSWORD@HOST`) |
| Visual regression: 1 pass, 19 fail on this Mac | Known | Unchanged, documented environment blocker; baselines untouched |

Checks run: governance 0 errors / 0 warnings; Prettier clean; ESLint 0 problems; typecheck (api, worker, web) clean; Jest 14/14 and boundary tests 3/3; build of api, worker and web with 0 warnings; Playwright functional, route and accessibility suites 82/82 on system Chrome. Visual suite not re-run in this task (no UI change).

## 5. What the owner is asked to approve

1. The three decisions as recorded (MA-DEC-016/017/018) and the contract changes in §2.
2. The [B-01 implementation plan](B01_IMPLEMENTATION_PLAN_2026-12-05.md) as the basis for B-01.
3. Then, separately and when ready, the gates G-1 to G-11 in that plan. G-1 (authorize B-01), G-2 (dependencies), G-3 (session design) and G-4 (same-origin `/api`) are needed before any code; G-5 (email/SMS providers) before real messages; G-9 (Google Cloud setup) before Google works in development.
