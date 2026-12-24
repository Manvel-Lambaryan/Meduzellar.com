# AI Studio 1.0: test report

2026-12-25. Everything ran on one development computer: local PostgreSQL 17 and Redis, a fake
Gemini (`apps/api/test/fake-gemini.mjs`) and Chrome. No request was sent to Google, so nothing
here says how the real model or real embeddings behave.

## Repository checks

| Check | Result |
|---|---|
| `pnpm lint` | 0 errors, 0 warnings |
| `pnpm format:check`, `pnpm typecheck` | pass |
| `pnpm test` (includes the unit tests in `apps/api/src/ai`) | 43 suites, 314 tests; 7 script tests; all pass |
| `pnpm install --frozen-lockfile` and `pnpm run build`, fresh copy without env files | pass, no warnings |

## API tests against a real database

| Suite | Result |
|---|---|
| Assistant (`ai.test.mjs`, `ai.integration.test.mjs`) | 23 of 23 |
| AI Studio (`ai-studio.integration.test.mjs`) | 34 of 34 |
| Identity | 51 of 51 |
| Professional profile | 10 of 10 |
| Marketplace | 15 of 15 |
| Workspaces | 15 of 15 |
| OIDC | 12 of 12 |
| Messenger KMS | 4 of 4 |
| Messenger | 81 of 82. The failure is one people-search ranking check on a scratch database created with the C locale; it was not re-run on a language locale |

## Browser

- Full Playwright suite, desktop (1440 px) and phone (390 px): 541 passed, 6 skipped (layout
  checks that belong to the other width) and 1 failed. The failure was the theme switcher on the
  phone `/home`, which moved into the Menu sheet with the new Home Page; after the test was
  updated its file passed 20 of 20. The suite includes 9 assistant tests on `/ai`, on both widths.
- Actions against the running API, with AI Studio on and the fake model: all 18 available tools
  were run in Chrome. Pages opened and actions reported success only after they happened;
  `create_meeting` is listed as not available.
- Commands that match approved answers ran without a model: "Take me to Marketplace.",
  "Բացիր իմ պրոֆիլը։", "Միացրու Midnight Theme-ը։", "Բացիր իմ հաղորդագրությունները։".
- `/ai-studio`: its sections in Light, Dark and Midnight at 1440, 820 and 390 px.

## Not tested

- The real Gemini model and embeddings (waits for confirmation that the key is on the Free tier).
- The migration's rollback script.
- Browsers other than Chrome, screen readers, a penetration test, malware scanning.
