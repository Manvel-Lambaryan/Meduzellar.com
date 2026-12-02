# B-00 validation record — 2026-12-01

**Current disposition (2026-12-02): B-00 COMPLETE.** The [WSL evidence reconciliation](B00_STABILIZATION_2026-12-01.md#2026-12-02-evidence-reconciliation) records the recovered Pre-Launch Vitest and Chromium results and the successful enrollment E2E rerun. This record preserves the original execution results below.

**Scope:** [controlled authorization](PHASE_B_AUTHORIZATION_2026-12-01.md), [implementation map](B00_IMPLEMENTATION.md). **Verdict:** B-00 foundation code is implemented and its own checks pass; the **mandatory overall B-00 gate is not fully passed** because the independently scoped Pre-Launch lint regression failed. DSG-01 has not started. No production deployment, commit or push occurred.

| Check | Result | Evidence and limit |
| --- | --- | --- |
| Dependency installation | PASS | `pnpm.cmd install`, then `pnpm.cmd install --frozen-lockfile` passed for 29 Platform workspace projects; Pre-Launch excluded. Initial sandbox registry request was denied, then authorized registry access succeeded. |
| Format | PASS | `pnpm.cmd format:check`. |
| Lint and governance | PASS | `pnpm.cmd lint`; `node scripts/validate-agent-config.mjs` reported 0 errors and 0 warnings. |
| TypeScript | PASS | `pnpm.cmd typecheck` for API, worker and web. |
| Unit and negative boundary tests | PASS | `pnpm.cmd test`: 3 Jest assertions and 3 Node boundary tests passed. |
| Module import check | PASS | `pnpm.cmd boundaries`. No deep or forbidden imports in current source. |
| Build | PASS | `pnpm.cmd build`: API and worker TypeScript builds; Next production build generated local foundation route and 404. No Welcome route. |
| Runtime dependency audit | PASS | `pnpm.cmd audit --prod --audit-level critical`: no known runtime advisories. Full `pnpm.cmd audit --audit-level critical` returned exit 0 with 3 moderate, 0 high, 0 critical. |
| Advisory review | OPEN | Full audit JSON identifies development-only Jest transitive advisories: `GHSA-g3hv-75wg-m249` (minimatch), `GHSA-3g3m-2fjr-6pw4` and `GHSA-qxr8-q827-836c` (glob). No suppression or security exception was added. Review on toolchain update before release. |
| API startup and integration smoke | PASS | `node apps/api/dist/main.js`; `GET /health` → 200 and safe headers/request ID; unknown GET → generic 404; POST from untrusted Origin → 403. |
| Web startup | PASS | `pnpm.cmd --filter @meduzellar/web start`; root → 200 and noindex/security headers; `/welcome` → 404, confirming DSG-01 absent. |
| Worker startup | PASS | `node apps/worker/dist/main.js` logged idle/no jobs and exited 0. No queue or provider was invoked. |
| Secret scan | PASS within scope | `rg` over new Platform code for quoted credential-like assignments returned no matches. This is a targeted static scan, not a full secret scanner. |
| Git diff check | PASS | `git diff --check` exit 0; only Windows line-ending notices. `git diff -- apps/pre-launch` empty. |
| Pre-Launch build | PASS | With separately installed Node 24.22.3: `fnm exec --using=24.22.3 -- npm.cmd run build` passed and generated its ignored Prisma client. No source changes. |
| Pre-Launch typecheck | PASS | With Node 24.22.3 after normal Prisma generation: `fnm exec --using=24.22.3 -- npm.cmd run typecheck` passed. Initial typecheck before client generation failed; rerun evidence supersedes that prerequisite failure. |
| Pre-Launch lint | **FAIL — gate blocker** | With Node 24.22.3: `fnm exec --using=24.22.3 -- npm.cmd run lint` found two `react-hooks/rules-of-hooks` errors in existing `src/app/api/v1/waitlist/[action]/route.ts:101` and `one-click/[token]/route.ts:47`. No Pre-Launch source was edited under this B-00 scope. |
| Pre-Launch data tests/browser tests | NOT RUN | `.env.local` is absent. The module's tests use that file and isolated local services. No real subscriber credentials or test data were invented. |
| Browser visual/a11y test | NOT APPLICABLE to B-00 | The root web route is a non-product foundation placeholder. DSG-01 remains gated and unimplemented. |

**Welcome prerequisite inspection:** all four canonical desktop/mobile light/dark references were opened and visually inspected. They are low-resolution presentation crops with inconsistent mobile/desktop wording and embedded art. `docs/design/brand/` contains only its README: no official MR logo, wordmark, Meduza source, background source or approved numeric token set. The Welcome UI must not use mockup crops as runtime assets.

**Gate disposition:** the owner directive requires all mandatory B-00 checks before DSG-01. Pre-Launch lint is a failed required regression check, so the transition is stopped. Official design assets are an independent DSG-01 blocker. Correcting Pre-Launch source requires a separately authorized change in its own module; a future recheck must not mark the error as passed without execution. No decision on final Welcome copy, CTA destination or production release is implied.

## Stabilization recheck — 2026-12-01

The owner subsequently authorized the narrow Pre-Launch lint fix and B-00 revalidation. The earlier table records the original B-00 run; its Pre-Launch lint failure is historical, not the current result. The current executed results, advisory paths, and remaining blockers are in [B-00 stabilization record](B00_STABILIZATION_2026-12-01.md). Pre-Launch lint, typecheck and build now pass. Its Vitest execution is blocked by Windows Application Control, and its full test command also requires an absent `.env.local`. Official Welcome assets and final semantic tokens remain unverified; DSG-01 has not started.
