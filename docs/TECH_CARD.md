# Meduzellar technology card — scoped baselines

## Meduzellar Platform (future application)

**Current 2026-12-02 database decision:** Owner approved [ADR-013](architecture/ADR-013-PLATFORM-PHYSICAL-SCHEMA-OWNERSHIP_HY.md), [ADR-014 Option C](architecture/ADR-014-PLATFORM-DB-ROLES-AND-CROSS-DOMAIN_ENFORCEMENT_HY.md), and [ADR-015](architecture/ADR-015-PLATFORM-MIGRATION-SHADOW-TEST-ISOLATION_HY.md). The previous one-client/pool-per-process requirement is superseded by one lazy bounded pool per active authorized owner scope with an aggregate process/replica/Worker/migration/operations budget. [INC-DB-001](architecture/DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md) still blocks EV-11 and foundation DB work. Prisma 7.10.1 remains a candidate, not an installed or runtime-validated choice.

**2026-12-01 scoped update:** [B-00 implementation is authorized; DSG-01 is conditional](architecture/PHASE_B_AUTHORIZATION_2026-12-01.md). The table below remains the approved direction; exact B-00 pins and evidence are recorded separately in [the version matrix](architecture/B00_VERSION_MATRIX.md). Phase C and production remain unauthorized.

**2026-12-02 scoped development update:** [Neon PostgreSQL integration](architecture/NEON_DEVELOPMENT_INTEGRATION_2026-12-02.md) uses an isolated development branch and a `pg` infrastructure health probe. Platform Prisma schema, migrations, business persistence and production release are still unimplemented and require their own authorization.

The owner separately authorized the [Prisma database foundation package](architecture/DATABASE_FOUNDATION_NEXT_PACKAGE_HY.md) on 2026-12-02. Its [prerequisite audit](architecture/DATABASE_FOUNDATION_AUTHORIZATION_GATE_2026-12-02_HY.md) records unresolved physical ownership and migration/test policy gates; no Prisma package or schema has been installed or applied by that authorization alone.

**Later 2026-12-02 status:** [ADR-013/015](architecture/ADR-013-PLATFORM-PHYSICAL-SCHEMA-OWNERSHIP_HY.md) record delegated physical mapping and migration/test policy. [ADR-014](architecture/ADR-014-PLATFORM-DB-ROLES-AND-CROSS-DOMAIN_ENFORCEMENT_HY.md) needs an owner decision on the one-pool/DB-enforced ownership conflict. [INC-DB-001](architecture/DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md) remains open because the exposed password is still valid on production. Prisma is not installed.

**ID:** MA-TECH-001 · **Version:** 1.0 · **Status:** `OWNER_APPROVED` as part of Architecture Baseline v1.0 Phase A sign-off (2026-11-30); constituent technology selections retain `DELEGATED_APPROVED` provenance; exact versions/providers `VALIDATION_REQUIRED` · **Implementation:** NOT AUTHORIZED.

| Area | Selected direction | Validation still required |
| --- | --- | --- |
| Repository/runtime | pnpm monorepo, TypeScript strict, Node.js | Stable/security/peer version matrix; Pre-Launch retains npm |
| Web | Next.js, React, Tailwind CSS; React Hook Form; Zod where appropriate; TanStack Query where appropriate; Zustand only when justified | server/client rendering, cache/auth, WCAG AA |
| API | NestJS with Express, REST/OpenAPI, Socket.IO, SSE | versioned contracts, auth/CSRF/CORS, websocket hosting |
| Persistence | PostgreSQL authoritative, Prisma; Redis cache and separate production queue, BullMQ | physical schema/permissions, Prisma compatibility, queue durability |
| Files/AI | private S3-compatible object storage; provider-independent AI Gateway | providers, regions, privacy, malware scan, quality and cost |
| Security | Argon2id, revocable secure server sessions, MFA, Cloudflare/Turnstile direction | exact session design, bot/edge provider terms |
| Quality/operations | Jest, Playwright, Pino, OpenTelemetry, Sentry, Docker/Compose, GitHub Actions direction | version compatibility, hosting, observability and restore proof |
| Engineering agent direction | Claude Code as future primary engineering assistant, governed by root `AGENTS.md` and scoped `CLAUDE.md` | no Phase B implementation or tool-specific exception implied |
| Hosting | Cloudflare edge, managed Next-compatible frontend, container API/worker, managed PostgreSQL | quotes, WebSocket/worker support, backups, residency |

No exact dependency versions or vendor availability are approved for the Platform. Conditional candidates: dependency-cruiser, k6, axe-core, LiveKit/WebRTC, pgvector. Deferred initially: Kubernetes, blanket microservices, Kafka/RabbitMQ, service mesh, 2PC, full event sourcing, MongoDB second primary, early Elasticsearch, native Git hosting, foundation-model training, blockchain ledger and active-active multi-region. See [Master Architecture](architecture/MASTER_ARCHITECTURE_HY.md), [validation register](architecture/ROADMAP_AND_VALIDATION_HY.md), and [decisions](architecture/DECISION_REGISTER_HY.md). This section does not change the approved Pre-Launch choices below.

**Selection and validation ledger:** every item in the Platform table is a `DELEGATED_APPROVED` architectural direction, not a validated package pin. Exact validated Platform version: **none**. Compatibility evidence: **not performed**; B-00 must record Node/pnpm/Next/React/Nest/Prisma/Redis/BullMQ peer and security matrix, isolated build, database permission/migration spike and API/WebSocket/worker behavior before affected implementation. Conditional technologies are the named candidates above and require a separate measured need. Deferred items are explicitly outside the v1.0 starting topology. External provider dependency is recorded by EV-01–20; a provider-independent port or adapter design proves neither account eligibility nor service availability. The [P0 traceability](architecture/P0_TRACEABILITY_HY.md) and [Phase A finalization](architecture/PHASE_A_FINALIZATION_HY.md) distinguish architectural readiness from implementation authorization.

## Existing Pre-Launch application (independent approved scope)

# Meduzellar Pre-Launch technology card

**Status** Approved for the Pre-Launch module under the owner amendment to PL-A-2026-11-26.

| Area | Approved scope |
| --- | --- |
| Source and layout | `Manvel-Lambaryan/Meduzellar.com`, `apps/pre-launch/`. Independent application within the repository, with the existing Size A internal layout and module-local dependencies. |
| Runtime and tooling | Node.js 24, strict TypeScript, npm and the module's committed lockfile. The module manifest and lockfile record the audited pins. |
| Web and API | Next.js 16 App Router, React, CSS Modules, Zod and the existing REST route handlers. |
| Waitlist storage and delivery | Private Vercel Blob, authoritative `waitlist.json`, ETag conditional writes, and a separate private JSON rate-counter document. Encrypted addresses, signed verification and unsubscribe, and a committed mail outbox. Local file storage is limited to loopback synthetic testing. Existing Resend integration is the delivery candidate within the approved cost constraints. |
| Other operations | Legacy operator, campaign and privacy infrastructure remains under the existing PostgreSQL, Prisma, and Clerk decision. It is separate from JSON enrollment and must stay inactive for JSON contacts until explicitly integrated. |
| Validation | ESLint, TypeScript, Vitest, Playwright, axe-core and dependency audit. |
| Hosting | Existing `meduzellar` Vercel project for this module only, with Node 24, Next.js, `apps/pre-launch` as Root Directory and `main` as the production branch. Preview validation precedes production deployment. |

The wider Platform remains in Concept & Planning. This card records approvals for the Pre-Launch module only. See the [owner approval record](pre-launch/PRE_LAUNCH_PHASE_A_APPROVAL_RECORD.md) and [architecture](01-ARCHITECTURE.md).
