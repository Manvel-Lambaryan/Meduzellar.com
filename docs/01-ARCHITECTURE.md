# Meduzellar architecture — scoped entry point

## Future Meduzellar Platform

**Current 2026-12-02 database decision:** Owner approved [ADR-013](architecture/ADR-013-PLATFORM-PHYSICAL-SCHEMA-OWNERSHIP_HY.md) (20 schemas and NOLOGIN owners), [ADR-014](architecture/ADR-014-PLATFORM-DB-ROLES-AND-CROSS-DOMAIN_ENFORCEMENT_HY.md) (Option C: centrally managed lazy, bounded owner-scoped pools) and [ADR-015](architecture/ADR-015-PLATFORM-MIGRATION-SHADOW-TEST-ISOLATION_HY.md) (isolated direct migration/shadow/test workflow). This explicitly supersedes the former single-client/pool-per-process constraint. [INC-DB-001](architecture/DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md) remains open because production credential consumers and their secret update path are unverified; EV-11 execution and Database Foundation implementation remain gated. No production migration, B-01 or deployment is authorized.

**ID:** MA-ARCH-001 · **Version:** 1.0 · **Status:** OWNER_APPROVED Phase A planning baseline (2026-11-30); constituent decision provenance retained · **Phase:** A only. Phase B/C: NOT_GRANTED.

**2026-12-01 scoped implementation update:** the owner has [authorized B-00 and conditionally DSG-01](architecture/PHASE_B_AUTHORIZATION_2026-12-01.md). Historical Phase A statements below retain their original-date meaning. Phase C and production remain unauthorized.

**2026-12-02 scoped development update:** the owner authorized the isolated [Neon PostgreSQL development integration](architecture/NEON_DEVELOPMENT_INTEGRATION_2026-12-02.md). Production deployment/migrations and Pre-Launch database changes remain outside this scope.

**2026-12-02 database foundation authorization:** the owner separately authorized the [Prisma foundation package](architecture/DATABASE_FOUNDATION_NEXT_PACKAGE_HY.md). Its [prerequisite audit](architecture/DATABASE_FOUNDATION_AUTHORIZATION_GATE_2026-12-02_HY.md) blocks physical schema, migration and runtime work until the ownership/permissions ADR and isolated migration/test policy are approved. This does not authorize B-01–B-12 or production work.

**Later 2026-12-02 incident and ADR update:** [INC-DB-001](architecture/DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md) records development credential rotation and the still-valid exposed production credential. [ADR-013–015](architecture/ADR-013-PLATFORM-PHYSICAL-SCHEMA-OWNERSHIP_HY.md) record the 20-schema mapping, material single-pool isolation conflict, and migration/test policy. EV-11 and Prisma implementation remain blocked by the incident and ADR-014 owner decision.

Target: selective Shared Core + Pragmatic Strategic DDD + modular monolith + isolated workers. Four product modules, sixteen shared logical modules, single authoritative PostgreSQL with strict ownership, production cache/queue separation, private object storage, hybrid sync/event/job communication and transactional outbox/inbox. The future pnpm monorepo has `apps/web`, `apps/api`, `apps/worker`, `packages/contracts`, `packages/shared-kernel`, `packages/ui`, `packages/configuration`, `packages/testing`, and `infrastructure` after separate Phase B authorization. These paths are a target model, not directories to scaffold now.

Canonical planning views: [Master Architecture](architecture/MASTER_ARCHITECTURE_HY.md), [Data and Contracts](architecture/DATA_AND_CONTRACTS_HY.md), [Security and Operations](architecture/SECURITY_AND_OPERATIONS_HY.md), [Architecture Views](architecture/ARCHITECTURE_VIEWS_HY.md), [Decisions](architecture/DECISION_REGISTER_HY.md), [Authorization and API contracts](architecture/AUTHORIZATION_AND_API_CONTRACTS_HY.md), [P0 API field contracts](architecture/P0_API_FIELD_CONTRACTS_HY.md), [Events and finance](architecture/EVENTS_AND_FINANCIAL_CONTRACTS_HY.md), [Readiness and implementation backlog](architecture/READINESS_AND_IMPLEMENTATION_HY.md), [Provider evidence](architecture/PROVIDER_EVIDENCE_HY.md), [Phase A finalization](architecture/PHASE_A_FINALIZATION_HY.md), [Roadmap and validation](architecture/ROADMAP_AND_VALIDATION_HY.md), [Reconciliation ledger](architecture/RECONCILIATION_LEDGER_HY.md). [TECH_CARD](TECH_CARD.md) separates Platform direction from the approved Pre-Launch stack. No deployment, schema or app code is authorized by this entry point.

The [Phase A closure and owner sign-off record](architecture/PHASE_A_CLOSURE_AUDIT.md) records the explicit owner approval of this frozen v1.0 planning baseline, PA-01 completion, remaining external gates, and the separate implementation authorization verdict.

The future Platform's [visual design documentation](design/README.md) contains the [Master Visual Design Protocol](design/DESIGN_MASTER.md), [proposed tokens](design/DESIGN_TOKENS.md), [page registry](design/PAGE_REGISTRY.md), page specifications, and an inventory of missing official brand assets. These are Phase A design planning records and do not change implementation authorization, domain ownership, API contracts, or the separate Pre-Launch application.

## Existing Pre-Launch application

# Meduzellar Pre-Launch integration architecture

**Status** Approved for the Pre-Launch module under PL-A-2026-11-26, as amended.

```text
Meduzellar.com/
  apps/pre-launch/
    src/                 App Router pages, components and server modules
    public/              Approved application artwork
    prisma/              Existing schema and migrations
    scripts/             Local tooling
    tests/               Existing application tests
    package-lock.json    Module-local npm dependency lock
    vercel.json          Module-specific build configuration
  docs/
    TECH_CARD.md         Module-specific approved stack
    pre-launch/          Owner decision and frozen Phase A snapshot
```

The application owns Coming Soon rendering, subscriber consent, verification and unsubscribe, and the internal delivery and operator boundaries. Public waitlist mutation routes delegate state changes to the JSON waitlist service. A private `waitlist.json` object holds encrypted records, consent history, token digests, and the mail outbox. A separate private JSON object holds expiring keyed rate counters. Writes use current ETags and bounded conflict retries, including create-if-absent for initial files. Malformed documents fail closed. The same format can be exercised with atomic file replacement in an isolated loopback directory.

Preview and Production use separate private stores and credentials. Existing database-backed campaign and operator tooling remains isolated. Releasing JSON enrollment requires a verified mail path, an approved privacy notice and a JSON erasure/recovery process. The root repository's pnpm validation remains its own task.

Vercel builds from `apps/pre-launch` in the existing `meduzellar` project. GitHub feature branches receive protected Previews. After a verified Preview and completion of any GitHub merge gates, `main` builds update the existing HTTPS alias. The current production deployment serves traffic until the replacement succeeds. Preview credentials and subscriber data remain isolated from production. The module ignores a build only when Git confirms its tree is unchanged since the branch's last successful deployment. An initial deployment or unavailable comparison proceeds with a build.

See the [historical module design](pre-launch/phase-a/docs/01-ARCHITECTURE.md) for existing runtime boundaries and the [owner amendment](pre-launch/PRE_LAUNCH_PHASE_A_APPROVAL_RECORD.md#official-repository-integration-amendment) for scope.
