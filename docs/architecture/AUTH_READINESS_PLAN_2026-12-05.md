# Authentication readiness plan — 2026-12-05

**Status:** PLAN ONLY. **B-01 Identity is not authorized.** This document describes the intended implementation and the owner's preparation work. It is not a grant, not a contract change, and not implemented behavior. Prices are indicative, checked on 2026-12-05 from public pages, and are not approved quotes ([PROVIDER_EVIDENCE](PROVIDER_EVIDENCE_HY.md), EV-13).

Sources: [P0 field contracts](P0_API_FIELD_CONTRACTS_HY.md), [route catalog and A-ID actions](AUTHORIZATION_AND_API_CONTRACTS_HY.md), [threat register TH-01/02/03](READINESS_AND_IMPLEMENTATION_HY.md), [security and operations](SECURITY_AND_OPERATIONS_HY.md), [TECH_CARD security row](../TECH_CARD.md), [MA-DEC-016](DECISION_REGISTER_HY.md), [auth UI record](AUTH_UI_AUTHORIZATION_2026-12-04.md).

## 1. Owner decisions needed before B-01 starts

> **Resolved 2026-12-05.** The owner decided G-1–G-5 in [MA-DEC-017 and MA-DEC-018](DECISION_REGISTER_HY.md) and the contracts were updated. G-6 (recovery code) and G-7 (session design) remain open as gates G-6 and G-3 in the [B-01 implementation plan](B01_IMPLEMENTATION_PLAN_2026-12-05.md), which supersedes §2–§3 and §5 below.

The approved contracts do not yet cover everything the owner has asked for. Each item below changes a contract or adds a page, so it needs an owner decision and a contract update before code. Recommendations are given; none is decided.

| # | Gap in the approved contract | Recommendation |
| --- | --- | --- |
| G-1 | Only `startOAuthLink`/`completeOAuthLink` exist: they link a provider to an account that is **already signed in**. There is no "Continue with Google" sign-in or sign-up operation. | Add `startOAuthSignIn {provider, returnPath, intent?}` and `completeOAuthSignIn` (callback), with the same state, nonce and PKCE rules. |
| G-2 | `verifyEmail` takes a `challenge` (link token). The owner wants one-time **codes**, and there is no resend operation. | Change to `verifyEmail {code}` for the signed-in pending account, and add `resendEmailVerification {}` with a cooldown, mirroring `startPhoneVerification`. |
| G-3 | `registerAccount` requires a password. A Google sign-up has no password. | Allow a credential-less account created by `completeOAuthSignIn`; a password can be added later through recovery or settings. |
| G-4 | MA-DEC-016 names Google, GitHub **and Apple**; the provider enum is `google, github`. | Keep Google first. Add `apple` to the enum only when Apple sign-in is scheduled (it needs a paid Apple Developer account). |
| G-5 | A Google sign-up must still supply and verify a unique phone (MA-DEC-016), and accept consent. No page exists for that step. | Add a "Complete your account" page (phone picker, consent, account type) to PAGE_REGISTRY as a DSG item. |
| G-6 | Recovery uses a `challenge`, which may be a link or a code. | Use a 6-digit code entered on a reset page, matching the email verification experience. Links are also acceptable; pick one. |
| G-7 | "Exact session design" is listed as validation required in the TECH_CARD. | Adopt §3.4 below as the session design and record it as a decision. |

## 2. What "done" looks like for B-01 (scope proposal)

1. Email + password registration with phone, consent and account type.
2. Email verification by 6-digit code, with resend.
3. Phone verification by SMS code (after an SMS provider is selected, EV-13).
4. Sign-in, sign-out, list and revoke sessions.
5. Password reset by email code.
6. Google sign-in and sign-up with account selection, and secure linking to an existing account.
7. Rate limits, bot protection, audit events, and the acceptance tests listed in §5.

GitHub and Apple, MFA enrolment and step-up MFA are follow-on slices. The contracts already mention MFA for risky actions; B-01 should ship the session model so MFA can be added without schema changes.

## 3. Design

Data owner: **Identity** (records Account, Credential, Session, ExternalIdentity, plus challenge rows). Nothing else writes them. The API is the NestJS app at `/api/v1`; the web app calls it only from the browser with cookies, never with tokens in JavaScript.

### 3.1 Registration (`registerAccount`)

- Server normalizes email (trim, lower-case the domain; keep the local part as typed, compare case-insensitively) and phone (libphonenumber with **server-pinned metadata** → E.164, reject invalid). The browser's check is convenience only.
- Uniqueness: a unique index on canonical email and on verified-or-pending personal phone. A collision returns the **same response** as success ("Check your email") and sends a "someone tried to register with your address" email instead, so the form cannot be used to discover accounts.
- Password: 12+ characters, ≤128 bytes, checked against a breached-password list (k-anonymity range query or a local list), hashed with **Argon2id** (memory ≥19 MiB, iterations ≥2, parallelism 1 as a floor; tune to about 250 ms on the production CPU).
- The account is created in `PENDING_VERIFICATION`. A limited session is issued so the user can enter codes, but it grants nothing else (`V` verified-email requirement in A-ID rules).
- Emits `identity.user_registered`; sends email code; phone code is started from the next screen.

### 3.2 One-time codes (email, phone, reset)

| Property | Value |
| --- | --- |
| Format | 6 digits from a CSPRNG |
| Storage | HMAC-SHA-256 of the code with a server key, never the code itself |
| Lifetime | email 15 min, phone 10 min, reset 15 min |
| Attempts | 5 wrong entries invalidate the code; a new one must be requested |
| Resend | 60 s cooldown, at most 5 per hour per account and per destination, plus per-IP limits |
| Use | single use, bound to account and purpose; consumed in the same transaction that changes state |
| Comparison | constant time |
| Responses | generic; never reveal whether an email or phone exists |

A new code invalidates the previous one. Phone codes need an extra **cost guard** against SMS pumping: per-country allowlist (start with Armenia and the launch countries), daily spend cap, and Turnstile before sending.

### 3.3 Google sign-in with account selection

Authorization Code flow with **PKCE**, server-side (confidential client):

1. Browser calls `startOAuthSignIn {provider:"google", returnPath}`. The API creates a short-lived (10 min) single-use record holding `state`, `nonce`, PKCE verifier, return path and workspace intent, and sets an HttpOnly cookie binding it to this browser.
2. Redirect to Google with `response_type=code`, `scope=openid email profile`, `code_challenge_method=S256`, `state`, `nonce` and **`prompt=select_account`**, which makes Google show its account chooser every time (the user can pick another Google account).
3. Google redirects to the API callback. The API checks `state` against the cookie, exchanges the code, validates the ID token (signature from Google's JWKS, `iss`, `aud` = our client ID, `exp`, `nonce`), and uses **`sub`** as the identity key. Email is a contact attribute, never the key.
4. Outcome:
   - `sub` already linked → sign in (new session).
   - No link, no local account with that email → create a credential-less account (G-3). Mark email verified only if Google says `email_verified=true`. Then send the user to "Complete your account" (phone, consent, account type).
   - No link, but a local account has that email → **do not link automatically** (TH-02). Show "An account with this email exists. Sign in with your password to connect Google." After the password sign-in (or an email code to that address), link the `sub`. This is the "secure account linking" rule.
   - `sub` linked to a different account → `STATE_CONFLICT`, no sign-in.
5. Google tokens are discarded after validation; nothing from Google is stored except `sub`, email, and the link time.

### 3.4 Sessions

- Opaque random session ID (≥128 bits) in a cookie named `__Host-mz_session`: `HttpOnly; Secure; SameSite=Lax; Path=/`. Only a hash of the ID is stored server-side.
- Idle timeout 30 days with sliding refresh, absolute lifetime 90 days; restricted (pending) sessions 1 hour.
- Rotate the ID on sign-in, privilege change and verification, which prevents session fixation.
- CSRF: SameSite plus an Origin check on every unsafe method, and a double-submit token for form posts.
- `listSessions` and `revokeSession` per the contract; recovery and password change revoke all sessions (`identity.session_revoked`).
- Same-site deployment (`app.` and `api.` under one registrable domain) is required for these cookies; that is part of the hosting decision (EV-08).

### 3.5 Password reset (`startRecovery` / `completeRecovery`)

`startRecovery {email}` always returns 202 with the same message. If the account exists, send a reset code (§3.2). `completeRecovery {email, code, newPassword}` checks the code, enforces password policy, replaces the hash, revokes all sessions and emails a "your password was changed" notice. A Google-only account can use this to add a password.

### 3.6 Phone verification

As contracted (`startPhoneVerification`, `verifyPhone`, `identity.phone_verified`). Until both email and phone are verified, the account can only reach verification, profile completion and sign-out. Changing the phone later requires re-verification and fresh authentication.

## 4. What the owner must set up manually

Nothing here should be pasted into chat, commits or issues. Secrets go into the hosting provider's secret store, and locally into an untracked `.env` (the repo ignores `.env.*` except `.env.example`).

| Item | Why | Credentials produced | Indicative cost |
| --- | --- | --- | --- |
| Domain with DNS control (e.g. `meduzellar.com`) | Email sending (SPF, DKIM, DMARC), Google branding, same-site cookies | none | ~$10–20 per year if not owned |
| Google Cloud project + Google Auth Platform client | Google sign-in | Client ID (public), Client secret | **Free** for `openid email profile`; these are non-sensitive scopes, so no paid security assessment |
| Google Search Console domain verification | Authorized domain and brand verification | DNS TXT record | Free; brand review typically 2–3 business days |
| Transactional email provider (choose one, EV-13) | Verification, reset and security emails | API key, verified sending domain | Amazon SES ≈ $0.10 per 1,000 emails à la carte (new accounts start on a plan; check the page); Resend free 3,000/month (100/day), Pro from $20/month for 50,000 |
| SMS verification provider (choose one, EV-13) | Phone codes | Account SID or API key, secret, sender ID or service ID | Twilio Verify: $0.05 per successful verification **plus** the per-country SMS fee; Twilio's Armenia SMS rate is listed at $0.2996 per segment, so roughly **$0.35 per Armenian verification**. Third-party Armenia rates range about $0.11–0.27. Get quotes from at least one regional provider. |
| Cloudflare Turnstile | Bot check on register, reset and SMS send | Site key (public), secret key | Free |
| Redis (rate limits, short-lived OAuth state) | Counters and expiries | Connection URL | Already in the approved direction; managed free or low tiers exist |
| Server secrets you generate | Code HMAC key, cookie signing key | random 32-byte values | Free |
| Apple Developer Program (later, only for Apple sign-in) | Required by Apple | Services ID, key | $99 per year |

Example budget at 1,000 new Armenian users per month: email well under $5; SMS about $350–400 including resends; everything else free. **SMS is the dominant cost**, which is why the country allowlist, spend cap and Turnstile matter.

## 5. Acceptance tests B-01 must ship

- Register: success; duplicate email or phone gives the identical response; invalid phone per country; password policy; consent required.
- Codes: correct, wrong ×5 locks, expired, reused, resend cooldown, previous code invalidated, rate limit per account, destination and IP.
- Google: `state` mismatch rejected; `nonce` mismatch rejected; wrong `aud` rejected; `prompt=select_account` present; existing-email path requires local re-authentication before linking; `sub` linked elsewhere gives conflict; no provider token persisted; Google sign-up cannot reach the platform before phone verification.
- Sessions: cookie flags; ID rotates on sign-in; revoked session cannot be used; reset revokes all sessions; CSRF Origin check.
- Enumeration: register, sign-in, reset and resend responses are indistinguishable for existing and unknown accounts (content and timing within tolerance).
- Browser: the existing Playwright suites plus the new flows, light and dark, desktop and mobile, with axe.

## 6. Step-by-step: Google Cloud Console

Do this twice: once for development and once for production, as separate projects, so production secrets never sit on a laptop.

1. Open [console.cloud.google.com](https://console.cloud.google.com) with the account that will own Meduzellar's Google integration (prefer an organization account over a personal one, and add a second owner).
2. **Create the project.** Project picker → **New project** → name `meduzellar-dev` (later `meduzellar-prod`) → **Create**, then select it.
3. **Open Google Auth Platform.** Menu → **APIs & Services → OAuth consent screen** (now titled **Google Auth Platform**) → **Get started**.
4. **App information.** App name `Meduzellar`; user support email: a team mailbox. **Audience: External.** Contact email: the team mailbox. Accept the policy → **Create**.
5. **Branding** (left menu):
   - Upload the logo: square, 120×120 px, PNG or JPG, under 1 MB.
   - Application home page: `https://meduzellar.com`.
   - Privacy policy and Terms of service URLs: they must be live public pages before production.
   - **Authorized domains:** add `meduzellar.com`. Google requires the domain to be verified in [Search Console](https://search.google.com/search-console) (add a Domain property and its DNS TXT record).
6. **Data access → Add or remove scopes:** select only `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile` → **Update** → **Save**. Do not add other scopes: anything sensitive triggers a longer review.
7. **Audience:** leave **Publishing status: Testing** for development and add the Google accounts that may sign in as **Test users** (up to 100).
8. **Clients → Create client:**
   - Application type: **Web application**; name `meduzellar-web-dev`.
   - **Authorized JavaScript origins:** `http://localhost:3000` (dev) or `https://meduzellar.com` (prod). Google does not accept `127.0.0.1` in some fields, so use `localhost` consistently in development.
   - **Authorized redirect URIs:** with the recommended same-origin `/api` routing (B-01 gate G-4): `http://localhost:3000/api/v1/auth/oauth/google/callback` (dev) and `https://meduzellar.com/api/v1/auth/oauth/google/callback` (prod). If G-4 is not approved, use the API origin instead (dev `http://localhost:4100/...`). The path must match exactly, including the trailing slash or its absence.
   - **Create.**
9. **Store the credentials.** The dialog shows the **Client ID** and **Client secret**. Download the JSON or copy both right away: the secret may not be shown again. Put them in your password manager and, when B-01 starts, in the untracked `apps/api/.env` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (names to be confirmed in B-01's `.env.example`). Never commit them or send them in chat.
10. **Production only:** after the privacy and terms pages are live and the domain is verified, open **Audience → Publish app**, then **Branding → Submit for verification** if Google asks (brand check, about 2–3 business days). With only basic scopes, no security assessment and no fee apply.
11. **Hygiene:** enable 2-step verification on every owner account; if a secret leaks, use **Clients → (client) → Add secret**, deploy the new one, then delete the old one.

## 7. Order of work once B-01 is authorized

1. Record the G-1…G-7 decisions and update the contracts.
2. Identity schema and migration (ADR-013/014/015 rules apply), Argon2id, session store.
3. Registration, email code, resend, sign-in, sessions, reset, with tests.
4. Google sign-in and linking.
5. SMS provider integration and phone verification, behind the cost guards.
6. Wire the existing `/login` and `/register` UI (currently "not available yet") and add the "Complete your account" and code-entry pages.
