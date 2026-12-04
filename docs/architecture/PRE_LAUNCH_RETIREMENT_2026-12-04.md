# Pre-Launch retirement and Platform web consolidation — 2026-12-04

**Authority:** explicit owner directive in the active conversation, 2026-12-04. **Workspace:** `D:\Meduzellar.com`, branch `dev-Mno`, starting commit `8439ea0`.

## Decision

The separate Pre-Launch application concept is retired. `apps/pre-launch` is removed from the repository. The public experience is served by the Platform web application `apps/web`:

| Route | Page | Source |
| --- | --- | --- |
| `/` | Temporary Coming Soon page (default entry for the Vercel and real domains) | `apps/web/src/app/page.tsx`, `apps/web/src/components/coming-soon/` |
| `/barev` | DSG-01 Welcome, reached only by entering the route directly | `apps/web/src/app/barev/` |
| `/workspace/choose` | DSG-02 workspace choice, opened by Welcome's Get Started | `apps/web/src/app/workspace/choose/` |
| any unknown path | Branded 404 | `apps/web/src/app/not-found*.tsx` |

The previous generated-copy mechanism (`apps/web/scripts/sync-welcome.mjs`, `src/generated/*`, preview asset folders and rewrites) is removed. The `apps/web` sources are now canonical.

## What was not carried over

The Pre-Launch waitlist backend was not moved: JSON waitlist service, Vercel Blob storage, Turnstile challenge, Resend delivery, Clerk operator panel, campaign tooling, privacy and token pages, and the Pre-Launch Prisma schema. In the Platform these concerns belong to Identity (SC-01), Notifications (SC-09) and Admin Operations (SC-14). They are delivered only through their own authorized B-slices. Production waitlist storage had never been configured, so the live form always reported registration as unavailable.

**Superseded the same day for early-access registration:** see [EARLY_ACCESS_WAITLIST_2026-12-04](EARLY_ACCESS_WAITLIST_2026-12-04.md).

The Coming Soon page keeps its composition but presents early-access registration as disabled with the status “Early-access registration opens soon.” It collects no personal data and has no consent or privacy flow. Social links render only when `SOCIAL_INSTAGRAM`, `SOCIAL_LINKEDIN`, `SOCIAL_GITHUB`, `SOCIAL_YOUTUBE` or `SOCIAL_TELEGRAM` contain validated HTTPS profile URLs.

## Deployment boundary

The owner directed that no Vercel-specific code be added. The deleted `apps/pre-launch/vercel.json` was the only repository Vercel configuration. The existing `meduzellar` Vercel project must be reconfigured in its dashboard by the owner to build `apps/web` from `main` only. This record does not deploy, provision or change production configuration. Production releases still require the owner's action.

## Preserved records

- Pre-Launch planning and approval history moved to [docs/archive/pre-launch/](../archive/pre-launch/PRE_LAUNCH_PHASE_A_APPROVAL_RECORD.md). Dated records elsewhere keep their original meaning.
- Ignored local evidence previously under `apps/pre-launch/.local` (EV-11, INC-DB-001 and WSL regression evidence) moved unchanged to the ignored root `.local/`.
- Full source history remains in Git. `8439ea0` is the last commit containing `apps/pre-launch`.

## Validation performed

Platform `format:check`, `lint` (including governance validation), `typecheck`, `test` (6 Jest + 3 boundary tests), `boundaries` and `build` passed. A local production server was compared in Chromium against the then-live `meduzellar.vercel.app` at 1440×900 and 390×844 for `/`, `/barev`, `/workspace/choose` and a missing path. All routes returned the expected status without console errors. Differences: the early-access status line on `/`, and the 404 action links, which follow the previously reviewed `apps/web` rendering (no underline, system font) instead of the Pre-Launch global stylesheet.

## Public release hardening (2026-12-04, same directive)

- **CSP:** `apps/web/src/proxy.ts` issues a per-request nonce CSP (`script-src 'self' 'nonce-…' 'strict-dynamic'`, no `unsafe-inline` scripts, `object-src`/`frame-src`/`base-uri` none, `frame-ancestors 'none'`, `upgrade-insecure-requests` in production). The root layout renders at request time so Next.js can attach the nonce; pages are therefore dynamic, not prerendered. `/art` and `/brand` assets get `default-src 'none'; sandbox`.
- **Headers:** `Referrer-Policy: no-referrer`, `Permissions-Policy` denying camera, microphone and geolocation, `Strict-Transport-Security: max-age=63072000` (no `includeSubDomains` or preload until the real domain's subdomains are confirmed), `X-Frame-Options: DENY`, `nosniff`.
- **Indexing:** only `/` is `index, follow`. `/barev`, `/workspace/choose` and the 404 stay `noindex`.
- **404 navigation:** the wordmark, Go to Home and Explore Platform open `/`. No public page links to `/barev`.
- **Verified** in Chrome against a local production build: every Next.js script carried the nonce, no CSP violation or console error occurred, the Welcome theme toggle, Get Started transition and 404 Go to Home worked, and the expected robots values and headers were returned.

## Residual work

- Owner: reconfigure Vercel; remove the retired Pre-Launch environment variables and secrets; delete or retain the Pre-Launch Blob store, Clerk, Resend, Turnstile and Neon resources as appropriate.
- Browser acceptance moved into the Platform: `pnpm test:e2e` runs the Playwright suite in `apps/web/e2e` (routes and security headers, behavior, WCAG A/AA via axe in light and dark, and visual baselines for desktop and mobile). The ad-hoc scripts under the ignored `tmp/` that required Pre-Launch `node_modules` no longer run.
- Phase C, production readiness and B-01–B-12 authorization are unchanged by this record.
