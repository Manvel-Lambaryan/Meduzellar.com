# B-01 Identity — authorization record (2026-12-05)

**Status:** B-01 AUTHORIZED FOR DEVELOPMENT by the owner on 2026-12-05 (§4). Before that decision B-01 was **not authorized** ([AGENTS.md](../../AGENTS.md): a workflow gate yields only to an explicit owner authorization of that specific action; precedent: [B-00 grant](PHASE_B_AUTHORIZATION_2026-12-01.md)).

Inputs: [B-01 plan](B01_IMPLEMENTATION_PLAN_2026-12-05.md) §15 gates, [architecture review](AUTH_ARCHITECTURE_REVIEW_2026-12-05.md), [Stage 0 audit](REPOSITORY_AUDIT_2026-12-05.md), owner direction of 2026-12-05 (architecture direction approved; NestJS, PostgreSQL, Prisma, Redis, Argon2id, OAuth 2.0/OIDC, server-side sessions, HttpOnly cookies, same-origin `/api`; GitHub/Apple deferred; no production, purchases or external accounts).

## 1. Gate review

| Gate | Status | Basis |
| --- | --- | --- |
| G-1 Authorize B-01 | **OPEN** | The owner direction approves the architecture and asks for controlled progression, and states it is not blanket authorization |
| G-2 Dependencies | **OPEN** (reviewed, see §2) | New runtime dependencies need explicit approval |
| G-3 Session design | **SATISFIED** | Owner direction names server-side sessions with HttpOnly cookies, same-origin `/api`; plan §7 reviewed against TH-01, OWASP session guidance and the existing CSP/CORS invariants: opaque 256-bit token, hash at rest, `__Host-` cookie, Lax, rotation, idle 30 d/absolute 90 d, restricted session 1 h/24 h, Origin + token CSRF. No invariant weakened |
| G-4 Same-origin `/api` | **SATISFIED for development** | Owner direction. Locally a Next.js rewrite `/api/*` → `127.0.0.1:4100`; the API keeps credential-less, loopback CORS. Production routing depends on hosting (EV-08) and stays under G-11 |
| G-5 Email/SMS providers | **NOT BLOCKING** development | Owner keeps them unselected; B-01 ships ports, a development/test email adapter and a development-only SMS adapter that production start-up refuses |
| G-6 Recovery method | **OPEN** | Not decided by the owner |
| G-7 Breached-password source | **OPEN** | Not decided; one option sends a 5-character hash prefix to an external service |
| G-8 Retention | **OPEN** | Not decided; legal review pending in the baseline |
| G-9 Google Cloud setup | **NOT BLOCKING** until real Google sign-in | Google flow is built and tested against a local mock OIDC issuer; the owner creates the client later using the [guide](AUTH_READINESS_PLAN_2026-12-05.md#6-step-by-step-google-cloud-console) |
| G-10 UI grant (DSG-28, code states, DSG-03/04/19 wiring) | **OPEN** (folded into G-1) | Current UI grant is UI-only for DSG-03/04 |
| G-11 Production | **CLOSED** | Not requested; no deployment, production migration or production provider |
| Infra (new) | **OPEN** | No PostgreSQL, Redis or Docker on this Mac (RA-10); constraint, concurrency and rate-limit tests need them |

## 2. Dependency review (G-2)

| Package | Pin | Licence | Needed for | Assessment |
| --- | --- | --- | --- | --- |
| `openid-client` | 6.9.1 | MIT | Google OIDC (Authorization Code + PKCE, ID token validation) | Certified relying-party library, active (2026-11), deps `jose`, `oauth4webapi` (same maintainer). Approve |
| `@node-rs/argon2` | 2.2.2 | MIT | Argon2id | **Recommended over `argon2`**: prebuilt N-API binaries, no install script and no dependencies, so the pnpm `allowBuilds` policy stays unchanged. `argon2` 0.45.2 runs `node-gyp-build` on install |
| `zod` | 4.6.7 | MIT | Request validation | Approved direction (TECH_CARD); one validation library for API bodies |
| `libphonenumber-js` | 1.13.18 | MIT | Server phone validation | Already approved for the web app. Move `phone.ts` rules to a shared package so web and API use one implementation (no duplicated validation) |
| `cookie` | 2.0.2 | MIT | Parse/serialize the session cookies | **Recommended instead of `cookie-parser`** (last release 2024, adds signing the design does not use); `cookie` is maintained (2026-11) and has no dependencies |
| `rate-limiter-flexible` | 11.6.2 | ISC | Rate limits | No dependencies; supports Redis and PostgreSQL stores |
| `ioredis` | 6.1.1 | MIT | Redis client | Only if Redis is used (see infra decision) |

All are free; none adds a postinstall script. Each is pinned exactly and recorded in the [B-00 version matrix](B00_VERSION_MATRIX.md) process at install.

## 3. Decisions requested from the owner

1. **G-1/G-10:** authorize B-01 in the development environment: Identity backend in `apps/api` and `packages/shared-platform/identity`; reviewed Identity migrations on **development/disposable databases only**; DSG-28 and the code-entry states; wiring DSG-03/04 and the recovery form to the API. Excludes: production, GitHub, Apple, paid services, external account configuration.
2. **G-2:** approve the dependency set in §2.
3. **Infra:** how to run PostgreSQL and Redis for development and tests.
4. **G-6/G-7/G-8:** recovery by 6-digit code; breached-password check method; retention defaults.

## 4. Owner decisions (2026-12-05, explicit answers in the active conversation)

| Item | Decision |
| --- | --- |
| G-1/G-10 | **AUTHORIZED** as described in §3.1: B-01 Identity in development, dev/disposable-database migrations only, DSG-28 and code-entry states, wiring of DSG-03/04 and recovery. Production, GitHub, Apple, paid services and external account configuration remain excluded |
| G-2 | **APPROVED**: `openid-client` 6.9.1, `@node-rs/argon2` 2.2.2, `zod` 4.6.7, `libphonenumber-js` 1.13.18, `cookie` 2.0.2, `rate-limiter-flexible` 11.6.2, `ioredis` 6.1.1 |
| Infra | **APPROVED**: Homebrew PostgreSQL 17 and Redis on the development Mac, loopback only |
| G-6 | **APPROVED**: recovery by 6-digit email code bound to the browser |
| G-7 | **APPROVED**: breached-password check by k-anonymity range query (first 5 hex characters of SHA-1 only) |
| G-8 | **NOT APPROVED**: no automatic deletion of accounts, sessions or challenges; expired records are only ignored. Remains open |
| G-5, G-9 | unchanged: providers unselected; Google client created by the owner later |
| G-5 (later, 2026-12-05) | **Email provider SELECTED: Resend**, free tier, account and domain managed by the owner (no purchase, no paid plan). SMS provider stays unselected (EV-13). Activation changed to email-code activation ([MA-DEC-019](DECISION_REGISTER_HY.md)); this is the owner's explicit decision and does not open production (G-11) |
| G-11 | unchanged: CLOSED |

**Implementation notes (2026-12-05):** `cookie` 2.0.2 was approved but **not kept**: it is ESM-only and the CommonJS test toolchain cannot load it, so a 30-line helper for identity's fixed cookie names (`apps/api/src/identity/cookies.ts`, tested against attribute injection) replaced it and the dependency was removed. Homebrew Redis now builds Rust and LLVM from source on macOS 13 (several hours); PostgreSQL 17 was installed first and Redis was queued after it. A source build of Redis was not performed.

## Addendum (2026-12-06): GitHub in development

The owner authorized GitHub sign-in and sign-up for the development environment ([MA-DEC-020](DECISION_REGISTER_HY.md)), with an OAuth App the owner registered and configured locally. This lifts the GitHub exclusion of §3.1 and §4 for development only. Production, Apple, paid services and every other exclusion stay as recorded. Implementation and verification: [B-01 record §14](B01_IMPLEMENTATION_RECORD_2026-12-05.md).
