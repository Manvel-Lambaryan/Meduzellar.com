# Early-access waitlist storage — 2026-12-04

**Authority:** explicit owner directive in the active conversation, 2026-12-04. The owner chose: a Next.js route in `apps/web`, migration on both the development and production Neon branches, and a consent notice under the form. Rate limiting, Turnstile and double opt-in were offered and not selected.

This supersedes the "registration disabled" part of the [Pre-Launch retirement record](PRE_LAUNCH_RETIREMENT_2026-12-04.md) and MA-DEC-015 for this one capability only. Identity (SC-01), Notifications delivery (SC-09) and Admin Operations (SC-14) remain unauthorized. Nothing is emailed yet, and no one can read the list through the application.

## Contract

| Item | Value |
| --- | --- |
| Endpoint | `POST /api/early-access` (`apps/web/src/app/api/early-access/route.ts`), body `{ "email": string, "consent": true }` |
| Success | `202 {"status":"ok"}` for a new or an already listed address (no enumeration) |
| Errors | `403 forbidden` (Origin ≠ host), `415`, `413` (> 1 KiB), `400 invalid_request / invalid_email / consent_required`, `503 unavailable` (unconfigured or database error, no detail) |
| Data owner | `notifications` namespace, table `notifications.early_access_signup` (`id`, `email` unique lower-case, `consented_at`, `created_at`) |
| Migration | `apps/api/prisma/migrations/20261204000100_early_access_signup` |
| Runtime role | `mdz_web_early_access`: `INSERT (email, consented_at)` only, no SELECT/UPDATE/DELETE, `NOINHERIT`, connection limit 20, `statement_timeout 5s` |
| Runtime config | `EARLY_ACCESS_DATABASE_URL`, accepted only for the pooled Neon host, that role, `/neondb` and `sslmode=verify-full` |
| Bot control | Hidden honeypot field; a filled value returns 202 and stores nothing |

The web process holds only this insert-only credential. This is a deliberate exception to the earlier "web receives no database credential" boundary, limited to this table.

## Provisioning

`pnpm --filter @meduzellar/api db:early-access development|production` (`apps/api/scripts/early-access-database.mjs`) is idempotent. It verifies the Neon endpoint, reads the branch owner credential from the Neon CLI into memory, ensures `mdz_migrator`, the 20 owner roles and the web role, applies `prisma migrate deploy` as `mdz_migrator`, then verifies the web role's privileges and runs the route's INSERT in a rolled-back transaction. Generated credentials go to the ignored `.local/database/<target>.env` (development also to `apps/web/.env.local`). No secret is printed.

## Executed on 2026-12-04

- **Development** (`br-spring-queen-bgwocfcj`): migration applied. A local production server accepted a real signup, stored one normalized row, rejected invalid, consent-less, cross-origin and oversized requests, and stored nothing for the honeypot. The test row was deleted.
- **Production** (`br-rough-block-bg8crst9`): previously only `public` with no tables and only `neondb_owner`. Now has `mdz_migrator`, 20 owner roles and empty namespaces (`20261202000100_owner_namespaces`), `mdz_web_early_access` and the empty `notifications.early_access_signup` (`20261204000100_early_access_signup`). `CONNECT`/`TEMPORARY` on `neondb` were revoked from `PUBLIC`, as on development.
- Checks: format, lint with governance, typecheck, Jest (35), boundaries, build, `pnpm audit --prod` (no known vulnerabilities), Playwright (66, including the new form and endpoint tests and existing visual baselines).

## Owner actions still required

1. **Done 2026-12-05.** The owner added `EARLY_ACCESS_DATABASE_URL` for Production in the Vercel project from `.local/database/production.env` (only that key) and redeployed. The owner then submitted the live form and confirmed it succeeds. Before that, the live form showed the error message and the endpoint returned 503.
2. Before collecting real addresses, confirm a privacy notice and retention period with legal review. The current consent notice is a single sentence.
3. Consider rate limiting at the edge (Vercel Firewall) if abuse appears; it was not selected for this change.
