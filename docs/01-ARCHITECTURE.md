# Meduzellar architecture — scoped entry point

## Future Meduzellar Platform

**Current 2026-12-02 database status:** Owner-approved ADR-013, ADR-014 Option C and ADR-015 are implemented in the authorized development scope. [INC-DB-001](architecture/DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md) is closed, [EV-11](architecture/DATABASE_FOUNDATION_EV11_STATUS_2026-12-02_HY.md) passed, and the [Database Foundation](architecture/DATABASE_FOUNDATION_NEXT_PACKAGE_HY.md) has 20 empty owner schemas and a separate migrator role. Production migration, deployment and B-01 remain outside the authorization.

**ID:** MA-ARCH-001 · **Version:** 1.0 · **Status:** OWNER_APPROVED Phase A planning baseline (2026-11-30); constituent decision provenance retained · **Phase:** A only. Phase B/C: NOT_GRANTED.

**2026-12-01 scoped implementation update:** the owner has [authorized B-00 and conditionally DSG-01](architecture/PHASE_B_AUTHORIZATION_2026-12-01.md). Historical Phase A statements below retain their original-date meaning. Phase C and production remain unauthorized.

**2026-12-02 scoped development update:** the owner authorized the isolated [Neon PostgreSQL development integration](architecture/NEON_DEVELOPMENT_INTEGRATION_2026-12-02.md). Production deployment/migrations and Pre-Launch database changes remain outside this scope.

**2026-12-02 database foundation authorization:** the owner separately authorized the [Prisma foundation package](architecture/DATABASE_FOUNDATION_NEXT_PACKAGE_HY.md). Its [prerequisite audit](architecture/DATABASE_FOUNDATION_AUTHORIZATION_GATE_2026-12-02_HY.md) blocks physical schema, migration and runtime work until the ownership/permissions ADR and isolated migration/test policy are approved. This does not authorize B-01–B-12 or production work.


Target: selective Shared Core + Pragmatic Strategic DDD + modular monolith + isolated workers. Four product modules, sixteen shared logical modules, single authoritative PostgreSQL with strict ownership, production cache/queue separation, private object storage, hybrid sync/event/job communication and transactional outbox/inbox. The future pnpm monorepo has `apps/web`, `apps/api`, `apps/worker`, `packages/contracts`, `packages/shared-kernel`, `packages/ui`, `packages/configuration`, `packages/testing`, and `infrastructure` after separate Phase B authorization. These paths are a target model, not directories to scaffold now.

Canonical planning views: [Master Architecture](architecture/MASTER_ARCHITECTURE_HY.md), [Data and Contracts](architecture/DATA_AND_CONTRACTS_HY.md), [Security and Operations](architecture/SECURITY_AND_OPERATIONS_HY.md), [Architecture Views](architecture/ARCHITECTURE_VIEWS_HY.md), [Decisions](architecture/DECISION_REGISTER_HY.md), [Authorization and API contracts](architecture/AUTHORIZATION_AND_API_CONTRACTS_HY.md), [P0 API field contracts](architecture/P0_API_FIELD_CONTRACTS_HY.md), [Events and finance](architecture/EVENTS_AND_FINANCIAL_CONTRACTS_HY.md), [Readiness and implementation backlog](architecture/READINESS_AND_IMPLEMENTATION_HY.md), [Provider evidence](architecture/PROVIDER_EVIDENCE_HY.md), [Phase A finalization](architecture/PHASE_A_FINALIZATION_HY.md), [Roadmap and validation](architecture/ROADMAP_AND_VALIDATION_HY.md), [Reconciliation ledger](architecture/RECONCILIATION_LEDGER_HY.md). [TECH_CARD](TECH_CARD.md) records the Platform technology direction. No deployment, schema or app code is authorized by this entry point.

The [Phase A closure and owner sign-off record](architecture/PHASE_A_CLOSURE_AUDIT.md) records the explicit owner approval of this frozen v1.0 planning baseline, PA-01 completion, remaining external gates, and the separate implementation authorization verdict.

The future Platform's [visual design documentation](design/README.md) contains the [Master Visual Design Protocol](design/DESIGN_MASTER.md), [proposed tokens](design/DESIGN_TOKENS.md), [page registry](design/PAGE_REGISTRY.md), page specifications, and an inventory of missing official brand assets. These are Phase A design planning records and do not change implementation authorization, domain ownership, API contracts, or the separate Pre-Launch application.

## Public web entry (2026-12-04)

The separate Pre-Launch application was [retired on 2026-12-04](architecture/PRE_LAUNCH_RETIREMENT_2026-12-04.md). The Platform web application `apps/web` is the only web front end:

```text
apps/web/
  src/app/page.tsx                 /                  temporary Coming Soon (registration not open)
  src/app/barev/                   /barev             DSG-01 Welcome
  src/app/workspace/choose/        /workspace/choose  DSG-02 workspace choice
  src/app/not-found*.tsx           unknown paths      branded 404
  src/components/coming-soon/      Coming Soon presentation components
  public/art, public/brand/        optimized runtime artwork
```

These pages are presentation only. They have no session, persistence or API call. Registration, notifications and operator tooling arrive only through their authorized B-slices. Deployment configuration lives in the hosting dashboard, not in the repository; see the retirement record for the owner-managed Vercel settings. The Pre-Launch planning history is in [archive/pre-launch](archive/pre-launch/PRE_LAUNCH_PHASE_A_APPROVAL_RECORD.md).
