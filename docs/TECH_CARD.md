# Meduzellar technology card — scoped baselines

## Meduzellar Platform (future application)

**Current 2026-12-02 database status:** Prisma CLI, Client and adapter-pg 7.10.1 are pinned and validated for the [Platform development Foundation](architecture/DATABASE_FOUNDATION_NEXT_PACKAGE_HY.md). ADR-013, ADR-014 Option C and ADR-015 govern ownership, lazy bounded owner pools and direct migration with disposable shadow databases. [EV-11](architecture/DATABASE_FOUNDATION_EV11_STATUS_2026-12-02_HY.md) records the test limits.

**2026-12-01 scoped update:** [B-00 implementation is authorized; DSG-01 is conditional](architecture/PHASE_B_AUTHORIZATION_2026-12-01.md). The table below remains the approved direction; exact B-00 pins and evidence are recorded separately in [the version matrix](architecture/B00_VERSION_MATRIX.md). Phase C and production remain unauthorized.

**2026-12-02 scoped development update:** [Neon PostgreSQL integration](architecture/NEON_DEVELOPMENT_INTEGRATION_2026-12-02.md) uses an isolated development branch and a `pg` infrastructure health probe. Platform Prisma schema, migrations, business persistence and production release are still unimplemented and require their own authorization.

The owner separately authorized the [Prisma database foundation package](architecture/DATABASE_FOUNDATION_NEXT_PACKAGE_HY.md) on 2026-12-02. Its [prerequisite audit](architecture/DATABASE_FOUNDATION_AUTHORIZATION_GATE_2026-12-02_HY.md) records unresolved physical ownership and migration/test policy gates; no Prisma package or schema has been installed or applied by that authorization alone.


**ID:** MA-TECH-001 · **Version:** 1.0 · **Status:** `OWNER_APPROVED` as part of Architecture Baseline v1.0 Phase A sign-off (2026-11-30); constituent technology selections retain `DELEGATED_APPROVED` provenance; exact versions/providers `VALIDATION_REQUIRED` · **Implementation:** NOT AUTHORIZED.

| Area | Selected direction | Validation still required |
| --- | --- | --- |
| Repository/runtime | pnpm monorepo, TypeScript strict, Node.js | Stable/security/peer version matrix |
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

## Retired Pre-Launch stack

The separate Pre-Launch application (npm, Node 24, CSS Modules, Vercel Blob waitlist, Clerk, Resend) was [retired on 2026-12-04](architecture/PRE_LAUNCH_RETIREMENT_2026-12-04.md). Its approvals are archived in [archive/pre-launch](archive/pre-launch/PRE_LAUNCH_PHASE_A_APPROVAL_RECORD.md) and do not transfer to the Platform. The public pages now use the Platform web pins above. CSS Modules remain in use for page-scoped styling alongside Tailwind CSS.
