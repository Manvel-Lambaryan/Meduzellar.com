# B-00 engineering foundation — implementation notes

**Scope:** local Platform skeleton only under the [dated owner grant](PHASE_B_AUTHORIZATION_2026-12-01.md). No product data, schema, business API, provider integration, CI activation, public deployment or Welcome UI is included.

**2026-12-02 addendum:** the owner separately authorized the isolated [Neon PostgreSQL development integration and readiness audit](NEON_DEVELOPMENT_INTEGRATION_2026-12-02.md). Its optional local health probe and provider configuration are a later, narrowly authorized addition; they do not retroactively expand the original B-00 scope, close its remaining gates, or authorize Prisma schema/migrations, B-01–B-12, Pre-Launch DB changes, or production deployment.

**Later 2026-12-02 authorization:** the owner separately authorized the [Database Foundation package](DATABASE_FOUNDATION_NEXT_PACKAGE_HY.md). Its [mandatory prerequisite audit](DATABASE_FOUNDATION_AUTHORIZATION_GATE_2026-12-02_HY.md) currently blocks Prisma runtime/schema/migration implementation. The original B-00 acceptance gates remain unchanged.

**Later incident status:** [INC-DB-001](DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md) records a rotated development owner password and a dedicated read-only API role; the exposed production password remains valid. [ADR-014](ADR-014-PLATFORM-DB-ROLES-AND-CROSS-DOMAIN_ENFORCEMENT_HY.md) also requires an owner decision. Neither change closes or bypasses B-00 gates.

## Ownership and package map

- `apps/web`: Next.js presentation root. It exposes a non-indexed foundation placeholder, not a product page. It has no server persistence import.
- `apps/api`: NestJS HTTP composition root. It owns request admission and will call public owner contracts when future slices are authorized. The only current public contract is anonymous `GET /health`, returning `{"status":"ok"}`; other routes are absent or denied.
- `apps/worker`: NestJS application context with no registered jobs. Future handlers must call owner public commands and durable job contracts.
- `packages/contracts`, `shared-kernel`, `ui`, `configuration`, `testing`: public package shells without behavior.
- `packages/domains/*`: four product-domain shells. `packages/shared-platform/*`: sixteen named logical Shared Platform shells. Empty `index.mjs` exports do not assert implemented services or data stores.
- `scripts/check-boundaries.mjs`: rejects deep package and relative cross-package imports, web-to-server and worker-to-API imports, and shared-to-domain imports. Negative tests exercise those rules.

The data owner in B-00 is **none**. PostgreSQL/Prisma and Redis are architectural directions, but there is no physical schema, connection, query or migration. The public API contract contains only the infrastructure health response.

## Local commands

Use Node `22.22.2` or a newer compatible 22.x patch and pnpm `11.14.0`. From the repository root:

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd format:check
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd boundaries
pnpm.cmd build
pnpm.cmd audit
pnpm.cmd dev:web
pnpm.cmd dev:api
pnpm.cmd dev:worker
```

Web binds to `127.0.0.1:3000` by default. API binds to `127.0.0.1:4100`; set the names shown in `apps/api/.env.example` in the local process environment only if changing defaults. There is no implicit dotenv loading. The API validates its port and only accepts loopback HTTP web origins. Worker logs its idle state and exits because no job handler or queue exists. These are local foundation commands, not production configuration.

## Security and operations

The API uses an explicit loopback CORS origin without credentials, blocks every unsafe HTTP method at the foundation boundary, and has a global deny-by-default guard for future routes. This leaves no cookie mutation or CSRF-capable endpoint in B-00; B-01 must implement session-bound CSRF and per-resource authorization before protected behavior. Security headers, random request IDs, generic error bodies and structured redacted logs are installed. No credentials, payment flow, personal data, outbound integration or business write exists. The Next root has security headers and a no-index marker; CSP is a foundation baseline that must be hardened and tested with actual Welcome assets before any release.

The pnpm workspace explicitly excludes `apps/pre-launch`. The optional native `@parcel/watcher` install script is denied; strict dependency-build policy stays enabled. The installed lockfile is subject to audit. Three moderate advisories in Jest development transitives are recorded in the final validation report; none are critical and no exception or suppression was added.

## Open work

DSG-01 cannot begin until B-00 gates pass and [official brand assets](../design/brand/README.md) are present and verified. The Welcome spec also needs final copy and destinations for real controls. Future B-01 and later slices require their own owner authorization. Deployment, provider selection, database provisioning, privacy/legal review and recovery targets remain outside B-00.
