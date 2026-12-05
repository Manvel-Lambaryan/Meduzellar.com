# Meduzellar Platform — լրացուցիչ ճարտարապետական տեսքեր

**ID:** MA-VIEWS-001 · **v1.0** · **Status:** Phase A target diagrams, ոչ deployed state։ Հիմնական context/container/ERD/flow/worker/dependency տեսքերը՝ [Master](MASTER_ARCHITECTURE_HY.md), [Data and Contracts](DATA_AND_CONTRACTS_HY.md), [Roadmap](ROADMAP_AND_VALIDATION_HY.md)։ Ստորևի բոլոր Platform հանգույցները **ապագա** են։ External provider-ները **չվավերացված** են։ Առկա `apps/pre-launch`-ը դուրս է այս պատկերներից։

## Shared Platform և domain boundary

```mermaid
flowchart TB
  SC[Shared Platform — 16 logical modules]
  SC --> S1[SC-01..04 Identity / Organizations / Authorization / Verification]
  SC --> S2[SC-05..07 Billing / Payments / Ledger]
  SC --> S3[SC-08..11 Storage / Notifications / AI Gateway / Search]
  SC --> S4[SC-12..16 Trust / Audit / Admin / Support / Configuration]
  MP[Marketplace] --> SC
  PN[Professional Network] --> SC
  MSG[Messenger] --> SC
  AI[Custom AI] --> SC
  MP -. public contract only .-> MSG
  PN -. public contract only .-> MSG
  MSG -. gateway contract .-> S3
```

## Controlled dependency graph

```mermaid
flowchart LR
  WEB[Web] --> CONTRACT[Versioned API contracts]
  CONTRACT --> APP[Application use cases]
  APP --> DOMAIN[Domain policy]
  APP --> PORT[Ports]
  ADAPTER[Prisma / provider / Redis adapter] --> PORT
  WORKER[Worker composition] --> CONTRACT
  API[API composition] --> CONTRACT
  DOMAIN -. forbidden import .-> ADAPTER
```

## Identity և organization

```mermaid
erDiagram
  IDENTITY ||--|| PERSONAL_WORKSPACE : owns
  IDENTITY ||--o{ MEMBERSHIP : has
  ORGANIZATION ||--|| ORGANIZATION_WORKSPACE : owns
  ORGANIZATION ||--o{ MEMBERSHIP : grants
  MEMBERSHIP }o--o{ ROLE : assigned
  ROLE }o--o{ PERMISSION : contains
```

## Product entitlement և secure storage

```mermaid
flowchart LR
  UP[Seller upload] --> Q[Private quarantine]
  Q --> TYPE[Type / archive checks]
  TYPE --> SCAN[Isolated malware scan]
  SCAN -->|approved| REL[Immutable release]
  SCAN -->|failed or unavailable| REJ[No public delivery]
  PAY[Verified paid order] --> ENT[Entitlement]
  ENT --> AUTH[Server resource authorization]
  AUTH --> URL[Short-lived private delivery grant]
  REL --> URL
```

## Payment reconciliation և ledger

```mermaid
flowchart LR
  EV[Signed provider event] --> IN[Durable inbox + dedupe]
  IN --> STATE[Payment state machine]
  STATE -->|confirmed| PE[Payments verified event]
  PE --> ME[Marketplace inbox: order + entitlement + outbox]
  PE --> J[Ledger inbox: balanced journal]
  STATE -->|unknown| HOLD[Hold; provider status lookup]
  STMT[Provider statement] --> REC[Reconciliation]
  J --> REC
  HOLD --> REC
  REC -->|mismatch| CASE[Finance review case]
```

## Translation revision flow

```mermaid
flowchart LR
  MSG[Durable original message] --> REV[Source revision]
  REV --> LANG[Language detection / equivalence]
  LANG -->|same language| SKIP[Skip translation]
  LANG -->|different| KEY[Deduplicate revision + target]
  KEY --> JOB[Bounded async job]
  JOB --> GW[AI Gateway / provider]
  GW --> RESULT[Separate translation + status + metadata]
  GW -->|outage| ORIGINAL[Original message still available]
```

## AI Gateway և quota

```mermaid
flowchart LR
  C[Custom AI or Messenger] --> AUTH[Identity/workspace/resource authorization]
  AUTH --> MIN[Context minimization + data class]
  MIN --> RES[Atomic quota reserve]
  RES --> G[AI Gateway policy/routing]
  G --> P[Validated provider adapter]
  P --> USAGE[Measure usage]
  USAGE --> SETTLE[Idempotent settle + release unused]
  P -->|unknown| RECON[Reconciliation; no duplicate settlement]
```

## Failure isolation

```mermaid
flowchart TB
  PG[(PostgreSQL)] -->|unavailable| STOP[Durable core writes fail safely]
  CACHE[(Redis cache)] -->|unavailable| SLOW[Degraded presence/cache + load cap]
  QUEUE[(Redis queue)] -->|unavailable| OUT[Durable PG outbox waits and replays]
  AI[AI provider] -->|unavailable| TXT[Original text and commerce continue]
  PAY[Payment provider] -->|unknown| HOLD[No blind retry; reconciliation]
  SCAN[Scanner] -->|unavailable| BLOCK[Upload delivery blocked]
```

## Frontend rendering և locale boundary

```mermaid
flowchart LR
  ROUTE[Next.js route/layout] --> SERVER[Server data and session boundary]
  ROUTE --> CLIENT[Client interactive state]
  SERVER --> API[Versioned backend API]
  CLIENT --> API
  CLIENT --> SSE[Authorized AI stream]
  CLIENT --> WS[Authorized Socket.IO]
  LOC[Static UI localization] --> ROUTE
  TRAN[Dynamic message translation] --> API
```

## Target repository layout

```text
apps/web                 Next.js UI — future
apps/api/src/domains     Marketplace, Network, Messenger, Custom AI — future
apps/api/src/platform    SC-01..SC-16 logical modules — future
apps/api/src/composition API composition root — future
apps/worker              worker composition — future
packages/contracts       versioned shared contracts — future
packages/shared-kernel   small technical primitives — future
packages/ui              design system — future
packages/configuration   validated configuration — future
packages/testing         test utilities — future
infrastructure           executable resources only after separate authorization
```

Target-ը current repository structure չէ։ `apps/pre-launch`-ը 2026-12-04-ին դադարեցվել և հեռացվել է ([retirement record](PRE_LAUNCH_RETIREMENT_2026-12-04.md))։ `apps/web`, `apps/api` և `apps/worker`-ը B-00-ի հաստատված composition root-երն են։
