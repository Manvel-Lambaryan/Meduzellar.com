# Meduzellar web (`apps/web`)

Next.js presentation application of the Meduzellar Platform. It has no server persistence. Authentication pages call the Identity API through the same-origin `/api/v1` rewrite (`MEDUZELLAR_API_ORIGIN`, default `http://127.0.0.1:4100`).

## Routes

| Route | Page | Indexing |
| --- | --- | --- |
| `/` | Temporary Coming Soon. Early-access registration is shown as not open yet. | `index, follow` |
| `/barev` | DSG-01 Welcome, reached by entering the route | `noindex` |
| `/workspace/choose` | DSG-02 workspace choice, opened by Welcome's Get Started; Continue as User/Office stores the onboarding preference and opens `/login` | `noindex` |
| `/login` | DSG-03 sign-in; also the Google link-required step | `noindex` |
| `/register` | DSG-04 registration with the international phone picker | `noindex` |
| `/account/complete` | DSG-28: email and phone codes, phone and consent for Google accounts | `noindex` |
| `/account/recovery` | DSG-19: password reset by emailed 6-digit code | `noindex` |
| any other path | Branded 404 | `noindex` |

Design sources: [page registry](../../docs/design/PAGE_REGISTRY.md). Background: [Pre-Launch retirement record](../../docs/architecture/PRE_LAUNCH_RETIREMENT_2026-12-04.md).

## Security

`src/proxy.ts` sets a per-request nonce Content Security Policy for every page. The root layout renders at request time so Next.js can attach the nonce to its scripts. Do not add inline scripts without the nonce. `next.config.ts` adds the remaining security headers and a sandboxed policy for `/art` and `/brand` artwork.

## Commands

Run from the repository root with Node 22 and pnpm 11:

```powershell
pnpm.cmd dev:web                                        # development server (LAN address printed when available)
pnpm.cmd --filter @meduzellar/web dev --local          # loopback-only development
pnpm.cmd --filter @meduzellar/web build                 # production build
pnpm.cmd test:e2e                                       # build, then Playwright browser tests
pnpm.cmd --filter @meduzellar/web test:e2e:update       # build, then accept new visual baselines
```

## Browser tests

`e2e/` contains the Playwright suite. It runs against a local production server on `127.0.0.1:3311`, in a 1440×900 desktop and a 390×844 mobile project:

- `routes.spec.ts`: status, heading, robots directive, nonce CSP and security headers for every route.
- `behavior.spec.ts`: disabled early-access form, theme toggle, Get Started, workspace choices, sign-in, registration, Google linking, DSG-28, recovery and 404 navigation. The Identity API is mocked in the browser (`mockApi` in `fixtures.ts`); no API server runs.
- `accessibility.spec.ts`: axe WCAG 2.2 A/AA scan of every route in light and dark color schemes.
- `visual.spec.ts`: screenshot baselines in `e2e/__screenshots__/`.

Every test fails on a browser console error, uncaught exception or CSP violation. Baselines are Windows Chromium renderings. Update them only after an intended visual change, and review the diff in `.playwright/report` first. If Chromium is missing, run `pnpm.cmd --filter @meduzellar/web exec playwright install chromium`.

**Known environment blocker (macOS 13).** Playwright 1.65 does not support its bundled Chromium on macOS 13 (`playwright install chromium` fails with `Playwright does not support chromium on mac13`), so `test:e2e` and `test:e2e:update` fail at browser launch there and write nothing. Do not regenerate, overwrite or delete baselines on such a machine, and do not change the visual thresholds. Baseline regeneration is deferred to a compatible, standardized environment: the Windows workstation that produced the current baselines, or a future CI runner pinned to the same platform. The functional, route and accessibility suites can still be run locally against an installed Google Chrome with a temporary config that sets `channel: 'chrome'`; their results are valid, but visual results from that browser are not comparable with the committed baselines.
