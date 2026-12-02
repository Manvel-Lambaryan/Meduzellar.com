# B-00 stabilization and DSG-01 readiness — 2026-12-01

## 2026-12-02 evidence reconciliation

**Current B-00 verdict: COMPLETE.** The mandatory Platform checks and Pre-Launch lint, typecheck and build passed in the stabilization run below. The Pre-Launch regression requirement is now supported by the following WSL execution results. The Windows Application Control failure remains historical.

| Pre-Launch check | Verified result |
| --- | --- |
| WSL Vitest without a database or provider credentials | **PASS:** 5 suites, 19/19 tests. |
| WSL full Vitest against isolated loopback PostgreSQL | **PASS:** 7 suites, 25/25 tests. This includes the 19 tests above. |
| WSL Chromium public and challenge specs | **PASS:** 15/15 tests. |
| WSL Chromium enrollment E2E | **PASS:** 1/1, exit 0, 20.2 seconds. Using official Turnstile test keys and local encrypted mail capture, the existing test verified enrollment, explicit email confirmation, scanner-safe GET, one-click POST and browser unsubscribe. |

The first three results were recovered from successful tool execution outputs in the 2026-12-01 local session transcript (lines 1587–1588, 1736–1737 and 1854–1855). The WSL source copy matched the tracked application source, tests, Prisma files, public assets, package manifests and configuration at Git checkpoint `8c2ab26`. The original enrollment attempt failed with `ENOENT` because the environment file name passed to Playwright ended in a carriage return. Only the outstanding enrollment case needed a fresh acceptance result. Its successful run used a clean loopback JSON directory and a new environment file with synthetic local fixtures. The ignored evidence is under `apps/pre-launch/.local/prelaunch-wsl-test/enrollment-results.TgOEmeM2` in `playwright.txt` and `artifacts/.last-run.json`.

The three moderate development dependency advisories below remain recorded. DSG-01 remains gated by official brand originals and approved design tokens. [INC-DB-001](DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md) independently gates [EV-11 and Database Foundation](DATABASE_FOUNDATION_EV11_STATUS_2026-12-02_HY.md).

## Original stabilization record

**Authority:** owner's narrow B-00 stabilization instruction after [Phase B authorization](PHASE_B_AUTHORIZATION_2026-12-01.md). No B-01 or DSG-01 implementation, migration, production change, commit, push or deployment was performed. This record updates the historical [initial B-00 validation](B00_VALIDATION_2026-12-01.md) without erasing its original failure.

## Pre-Launch regression

Both `react-hooks/rules-of-hooks` findings came from the plain asynchronous waitlist service function named `useWaitlistToken`. The rule interprets a `use*` call in a route callback as a React Hook call. The function is a server-side token mutation and contains no React Hook. It was renamed to `consumeWaitlistToken` in its service, two API routes and the existing test imports/calls. The function body, request handling, validation, rate limits, response codes and token semantics were not changed. No ESLint rule was disabled.

After the rename, `fnm exec --using=24.22.3 -- npm.cmd run lint`, `typecheck` and `build` passed in `apps/pre-launch`. The build generated its ignored Prisma client and compiled both affected routes. The waitlist unit test was updated but **did not execute**: a direct Vitest run failed while loading rolldown's native Windows binding with `An Application Control policy has blocked this file`. The installed binding package and binary exist; the host policy blocks loading it. The full `npm test` command also requires a missing `.env.local`. No credentials were invented and no host security policy was bypassed. Therefore behavioral test regression coverage remains **BLOCKED**, even though static and build checks pass.

## Lockfile advisory review

`pnpm audit --prod --audit-level critical` reported **no known runtime vulnerabilities**. The full audit reported **three moderate** development-only findings, zero high and zero critical. `pnpm why glob minimatch --depth 10` traced them to Jest `30.5.2` in the actual workspace lockfile:

| Advisory | Installed affected path | Exploit condition and fix | Decision |
| --- | --- | --- | --- |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | `jest` → `@jest/transform` → `babel-plugin-istanbul@8.0.0` → `test-exclude@7.0.2` → `glob@10.5.0` → `minimatch@9.0.9`; `glob@13.0.7` also uses `minimatch@10.2.6` | Attacker-controlled glob patterns can amplify CPU/memory; fixed in `minimatch@11.0.1`. | No compatible transitive patch within the current 9/10 major constraints. |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) | Above `test-exclude` path → `glob@10.5.0` | Aborted async traversal can continue; patched in `glob@13.0.7` and `14.0.2`. | `test-exclude@7` requires glob `^10`; forcing major override is outside scope. |
| [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) | `jest` → `@jest/reporters`, `jest-config`, `jest-runtime` → `glob@13.0.7` | Attacker-controlled ignore pattern can cause excessive work; patched in `glob@14.0.6`. | Jest's current transitive constraint is glob `^13`; forcing major override is outside scope. |

The practical exposure in this repository is development/CI processing of repository-owned test and coverage patterns. No production request path imports these packages. Untrusted test/config patterns in a future CI workflow would increase exposure; keep CI inputs trusted and re-audit when the upstream chain permits compatible patched versions. No lockfile override, suppression or major upgrade was applied. This is residual risk, not a claim that the advisories are fixed.

## Executed quality gates

| Check | Status | Evidence |
| --- | --- | --- |
| Frozen lockfile install | **PASSED** | `pnpm.cmd install --frozen-lockfile`; 29 workspace projects, no lock change. |
| Format | **PASSED** | `pnpm.cmd format:check`. |
| Platform lint and governance | **PASSED** | `pnpm.cmd lint`; agent config: 0 errors, 0 warnings. |
| TypeScript | **PASSED** | `pnpm.cmd typecheck` for API, worker and web. |
| Unit and boundary tests | **PASSED** | `pnpm.cmd test`: 3 Jest tests and 3 Node boundary tests. |
| Module boundaries | **PASSED** | `pnpm.cmd boundaries`. |
| Production build | **PASSED** | `pnpm.cmd build`; API, worker and Next web compiled. |
| Runtime audit | **PASSED** | `pnpm.cmd audit --prod --audit-level critical`: no known vulnerabilities. |
| Full audit | **PASSED with residual findings** | `pnpm.cmd audit --audit-level critical`: exit 0, 3 moderate development advisories. |
| API startup/security smoke | **PASSED** | Local `node apps/api/dist/main.js`: `/health` 200 with request ID, untrusted Origin POST 403, unknown route 404. Process stopped afterward. |
| Web startup smoke | **PASSED** | Local Next production start: `/` 200 with `X-Frame-Options: DENY`, `/welcome` 404. Process stopped afterward. |
| Worker startup | **PASSED** | `node apps/worker/dist/main.js` exited 0 in idle state, no jobs registered. |
| Pre-Launch lint/typecheck/build | **PASSED** | `fnm exec --using=24.22.3 -- npm.cmd run lint`, `typecheck`, `build`. |
| Pre-Launch test execution | **BLOCKED** | Targeted Vitest failed at native binding load due Windows Application Control; full `npm test` needs absent `.env.local`. No waitlist runtime assertion passed in this run. |
| Pre-Launch browser/data-service tests | **NOT_EXECUTED** | No test credentials or local services supplied; no external state altered. |
| Git diff validation | **PASSED** | `git diff --check` exit 0; only line-ending notices. Targeted Pre-Launch diff contains the rename only. |
| Welcome visual comparison | **NOT_EXECUTED** | DSG-01 is unimplemented and official art is absent. Four reference crops were visually inspected for prerequisite planning. |

**Gate disposition:** Platform B-00 source/build checks are green, and the original Pre-Launch lint blocker is resolved. The mandatory Pre-Launch behavioral regression test is still blocked, so this record does **not** claim an unqualified overall B-00 gate pass. DSG-01 also lacks official MR logo, wordmark, Meduza art and environment sources, and its semantic tokens remain proposals. See the [asset manifest](../design/pages/01-welcome/ASSET_REQUIREMENTS.md) and [proposed tokens](../design/pages/01-welcome/PROPOSED_SEMANTIC_TOKENS.md). Keep DSG-01 closed until the mandatory prerequisites and acceptance evidence are available.
