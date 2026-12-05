# Repository audit — 2026-12-05 (Stage 0 before B-01)

**Scope:** all tracked code and configuration in `apps/web`, `apps/api`, `apps/worker`, `packages/`, `scripts/`, root configuration, the identity documentation set, dependencies (`pnpm audit`), tests, and the uncommitted working tree. Vendor skill reference folders (`apps/api/.agents|.claude|.windsurf/skills`) were scanned for secrets only. The local `.env` was inspected by **key names only**; no value was read or printed.

**Severity:** P0 exploitable now or data loss · P1 blocks B-01 correctness or security · P2 real defect or contract deviation · P3 hygiene, informational, or low-risk.

**Result:** no P0 or P1 issue. Four P2 items: three fixed, one routed to B-01 Stage 1. P3 items reported; those that need an owner decision are marked.

## Findings

| ID | Sev | Finding | Evidence | Status |
| --- | --- | --- | --- | --- |
| RA-01 | P2 | With browser storage blocked, `readWorkspaceIntent` always returned `null`, so Registration could never show "Organization (Office)" as selected | `apps/web/src/components/workspace-intent.ts`; new test fails 2/3 on the old code | **Fixed**: in-memory fallback for the page session; `workspace-intent.test.ts` (3 tests) |
| RA-02 | P2 | API errors were `{code,message,requestId}` with non-contract codes (`REQUEST_FAILED`, `METHOD_NOT_AVAILABLE`); MA-CONTRACT-002 requires `{error:{code,message,correlationId}}` and a fixed code list | `apps/api/src/safe-exception.filter.ts`, `security.ts` | **Fixed**: contract envelope and codes, unknown statuses hidden as 500; `safe-exception.filter.test.ts` (3 tests); live smoke test of `/health`, 404 and POST |
| RA-03 | P2 | Jest could not resolve the API's ESM `./file.js` imports, so any API module importing a sibling was untestable | `jest.config.cjs` | **Fixed**: `moduleNameMapper` for relative `.js` |
| RA-04 | P2 | `OwnerDatabaseService.withOwner` replaces every error with a generic one, so callers cannot tell a unique-constraint violation (duplicate email/phone) or a serialization failure from an outage | `apps/api/src/owner-database.service.ts` | **Open → B-01 Stage 1**: pass through a typed, detail-free error class (`CONFLICT`, `RETRYABLE`, `UNAVAILABLE`) |
| RA-05 | P3 | Four moderate advisories (`glob` 10.5.0/13.0.7, `minimatch` 9.0.9/10.2.6) reach the repo only through Jest 30.5.2 (latest). Patched versions are new majors outside Jest's declared ranges (`glob ^13`, `minimatch ^10`) | `pnpm audit`; `pnpm audit --prod` reports none | **Open, no compatible fix**: overrides would be out-of-range upgrades; the advisories need attacker-controlled glob patterns, and Jest only receives repository patterns. Re-check on the next Jest release |
| RA-06 | P3 | An npm `package-lock.json` (6,338 lines) sits beside `pnpm-lock.yaml` in a workspace pinned to pnpm 11 | root; added in 687a510, regenerated in 3ed33fb | **Owner decision**: remove it, or keep it for a documented reason. Not changed (a teammate's file) |
| RA-07 | P3 | `.github/dependabot.yml` keeps the npm block commented "until package.json exists" | `.github/dependabot.yml` | **Owner decision** (do not enable automatically) |
| RA-08 | P3 | The local `.env` is a generic template whose names (`SESSION_SECRET`, `CORS_*`, …) are not read by the code (`PLATFORM_*`, `MDZ_*`); harmless because `run-local.mjs` passes an exact allowlist | key names only | **Owner action (optional)**: trim it when B-01 adds its `.env.example` |
| RA-09 | P3 | API logger redacts only top-level keys (`password`, `token`, `email`); nested fields such as `body.code` would not be redacted | `apps/api/src/logger.ts` | **Open → B-01**: wildcard paths (`*.password`, `*.code`, `*.phone`, `*.email`, `*.token`) and a test |
| RA-10 | P3 | No PostgreSQL, Redis or Docker on this Mac; database constraint, concurrency and rate-limit tests cannot run locally today | `which` checks | **Owner decision** (see the B-01 authorization record) |
| RA-11 | P3 | `next dev` binds `0.0.0.0` when a private LAN address exists (intended LAN preview, `allowedDevOrigins` restricted); `--local` keeps it on localhost | `apps/web/scripts/dev.mjs` | Informational |
| RA-12 | P3 | `transition-coordinator.tsx` starts with a UTF-8 BOM | file bytes | Cosmetic, left unchanged |
| RA-13 | P3 | `prisma.config.ts` hard-codes the development Neon endpoint host as a guard | `apps/api/prisma.config.ts` | Informational; a hostname, not a credential |
| RA-14 | — | Duplicate decision ID, identity contract conflicts, stale Pre-Launch and Phase B statements, README routes | [architecture review](AUTH_ARCHITECTURE_REVIEW_2026-12-05.md) §4 | Fixed earlier on 2026-12-05 |

## Areas checked with no defect found

- **Security headers and CSP:** per-request nonce, `strict-dynamic`, `frame-ancestors 'none'`, `object-src 'none'`, sandboxed artwork, HSTS; asserted by `routes.spec.ts` on every route.
- **Client-side trust:** workspace intent is a preference only (documented and enforced: nothing server-side reads it); forms send nothing.
- **API:** deny-by-default guard, unsafe methods rejected before routing, credential-less loopback CORS, `x-powered-by` off, loopback-only bind, strict config parsing.
- **Database access:** owner-scoped URLs validated (`mdz_api_<owner>`, pooler host, `verify-full`), bounded lazy pools, generic errors, no credentials in errors.
- **Secrets:** no credentials in tracked files (only documentation placeholders).
- **Routes:** all six routes return the expected status, heading and robots directive.
- **Accessibility:** axe WCAG 2.2 A/AA: 0 violations on every route, light and dark, desktop and mobile; picker open: 0.
- **Animations:** the auth switch, Back/Forward and theme-before-hydration behavior are covered by browser tests.
- **Memory and timers:** auth shell and transition coordinator clear timers, listeners and view transitions on unmount.

## Checks (2026-12-05, after fixes)

| Check | Result |
| --- | --- |
| Prettier | pass |
| ESLint + governance | 0 errors, 0 warnings |
| Typecheck api/worker/web | pass |
| Jest | 20/20 (was 14; +3 intent, +3 error envelope) |
| Boundary tests | 3/3 |
| Build api/worker/web | pass, 0 warnings |
| API smoke test (no database) | `/health` 200; unknown route 404 and POST 403 in the contract envelope |
| Playwright functional/route/accessibility (system Chrome) | 82/82 |
| Playwright visual | not run: known macOS 13 environment blocker, baselines untouched |
| `pnpm audit --prod` | 0 vulnerabilities; dev tooling: RA-05 |
