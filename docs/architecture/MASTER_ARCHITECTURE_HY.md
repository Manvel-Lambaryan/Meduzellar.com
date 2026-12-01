# Meduzellar Platform — Master Architecture v1.0

**ID:** MA-001 · **Տարբերակ:** 1.0 · **Կարգավիճակ:** OWNER_APPROVED Phase A պլանավորման baseline (2026-11-30), արտաքին վավերացումները բաց; բաղադրիչ որոշումների DELEGATED_APPROVED ծագումը պահպանված է · **Իրավասություն:** 2026-11-30 owner sign-off · **Փուլ:** A։ Սա կառուցված կամ տեղակայված համակարգի նկարագրություն չէ։

## Նպատակ, սահման և առաջնահերթություն

Meduzellar-ը Armenia-first վավերացվող միջազգային մասնագիտական էկոհամակարգ է՝ Marketplace, Professional Network, Custom Telegram + AI և Custom AI չորս արտադրանքային դոմեններով։ Մեկ Identity և Organization workspace-ները սպասարկում են ամբողջ հարթակը։ Realtime translation-ը Messenger-ի կարողություն է՝ AI Gateway-ի ծառայությամբ, առանձին օգտատիրական հաշիվ կամ ինքնուրույն արտադրանք չէ։ Balanced Ecosystem MVP-ն ներառում է յուրաքանչյուր դոմենի օգտակար P0 ուղղահայաց հոսքը։ P1-ը աճն է, P2-ը՝ առաջադեմ ընդլայնումը։ Դրանք չեն նշանակում իրականացման թույլտվություն։ Slogan՝ **Engineering the Future**։ Նախորդ tagline-ը պատմական positioning է։

Հիմք՝ [README](../../README.md), դոմենային [Marketplace](../marketplace/MEDUZELLAR_MARKETPLACE_MASTER_ARCHITECTURE_HY.md), [Network](../professional-network/MEDUZELLAR_PROFESSIONAL_NETWORK_MASTER_ARCHITECTURE_HY.md), [Messenger](../custom-telegram/MEDUZELLAR_CUSTOM_TELEGRAM_MASTER_ARCHITECTURE_HY.md), [AI](../custom-ai/MEDUZELLAR_CUSTOM_AI_MASTER_ARCHITECTURE_HY.md), և [որոշումների մատյան](DECISION_REGISTER_HY.md)։ Արտաքին provider, իրավական պայման, ֆիզիկական schema և ճշգրիտ version-ներ դեռ չեն հաստատվում։

## Համակարգային սահմաններ

```mermaid
flowchart LR
  P[Մասնագետ / գնորդ] --> W[Meduzellar Web — target]
  O[Կազմակերպություն] --> W
  A[Օպերատոր] --> W
  W --> API[Modular Monolith API — target]
  API --> M[Marketplace]
  API --> N[Professional Network]
  API --> C[Messenger]
  API --> I[Custom AI]
  M & N & C & I --> S[Selective Shared Platform]
  API --> DB[(PostgreSQL — target)]
  API --> R[(Redis cache / queue — target)]
  API --> OBJ[(Private object storage — target)]
  API --> X[Payment / KYC / AI / Email providers — unvalidated]
  Q[Isolated workers — target] --> DB & R & OBJ
```

`apps/pre-launch`-ը արդեն առկա անկախ գործարկվող հավելված է. diagram-ի Web/API/Worker հանգույցները ապագա Platform-ն են։ Pre-Launch-ի սեփական npm/Next/Vercel որոշումները չեն փոխանցվում Platform-ին։

## Դոմենային P0/P1/P2

| Դոմեն | P0՝ առաջին գործող թողարկում | P1 | P2 |
| --- | --- | --- | --- |
| Marketplace | Draft, typed catalog (Frontend/UI, Backend Modules, Developer Tools), moderation, immutable release, single-seller/single-offer/single-currency checkout, verified payment, entitlement, secure delivery, dashboards, support/refund/reconciliation, eligible sellers | Verified reviews, controlled expansion | Լայն catalog և առաջադեմ վաճառքի գործիքներ |
| Network | Profile, skills/experience/education, portfolio/private CV, authorized GitHub, organization, jobs, applications, discovery, interview invites | Feed, connections, verified skills, career/CV AI, recruiter tools | Enterprise recruitment, collaboration, native Git միայն առանձին հիմնավորմամբ |
| Messenger | 1:1 durable text, history/revision/receipt, presence/typing, reconnect/cursor sync, safe attachment, search, report/block, հայերեն/անգլերեն/ռուսերեն text translation | Groups/channels, voice/video մինչև 5, transcript, AI summaries | Ընդլայնված հաղորդակցություն՝ validation-ից հետո |
| Custom AI | Chat/history/streaming, սահմանափակ file analysis, multilingual usage/quota/global budget | Domain assistance, authorized actions, opt-in memory, routing | Agents, RAG, enterprise knowledge, own-model research միայն առանձին գնահատմամբ |

Marketplace-ի Complete Projects և Plugins/Extensions-ը վերահսկվող pilot կատեգորիաներ են։ Reviews-ը P1 է։ Channel-ի պատմական 3–5 User / 1 Office անվճար հրապարակումները pricing hypothesis են։ P0 իրական վճարումը սպասում է merchant, payout, հարկային և իրավական վավերացման։ Առանց դրա վճարովի առևտուրը launch-ready չէ։

## Տրամաբանական կառուցվածք և պատասխանատվություն

```mermaid
flowchart TB
  Web[Next.js Web] --> API[NestJS / Express API]
  API --> DM[Domain modules: Marketplace | Network | Messenger | Custom AI]
  API --> SC[Shared Platform SC-01..SC-16]
  DM --> PUB[Այլ մոդուլի public contract]
  PUB --> SC
  DM --> OWN[(Սեփական authoritative tables)]
  SC --> OWN2[(Սեփական authoritative tables)]
  API --> OUT[(Transactional outbox)]
  OUT --> WORK[Worker groups]
  WORK --> PUB
  WORK --> EXT[External adapters]
```

Complex module-ը կարող է բաժանվել presentation/application/domain/infrastructure շերտերի։ Պարզ մոդուլում դատարկ շերտեր չեն ստեղծվում։ Domain logic-ը չի ներմուծում Prisma, Redis, BullMQ, HTTP կամ provider SDK։ API/Worker code-sharing-ը պետք է լուծվի հրապարակային contracts և approved composition-ով մինչ Phase B. worker-ը API private implementation չի ներմուծում։ Internal HTTP-ը և microservice-ները նախնական տարբերակ չեն։ Dependency inversion-ը, public contracts-ը և domain-owned write-ը պարտադիր են։

| ID | Shared module | Տիրապետվող վիճակ |
| --- | --- | --- |
| SC-01 | Identity | identity, credential, external connection, session, lifecycle |
| SC-02 | Organizations | workspace, membership, invitation, ownership |
| SC-03 | Authorization | role, permission, policy, resource enforcement contract |
| SC-04 | Verification | case, status, provider reference, eligibility |
| SC-05 | Billing | plan, subscription, quota, reservation, pricing version |
| SC-06 | Payments | attempt, confirmation, refund, payout, provider reference |
| SC-07 | Financial Ledger | balanced journal, adjustment, reconciliation |
| SC-08 | Storage | file metadata, quarantine/scan state, delivery authorization |
| SC-09 | Notifications | record, preferences, delivery status |
| SC-10 | AI Gateway | provider contracts, routing, usage, cost, budgets |
| SC-11 | Search | projections, read models, indexing state; source data ուրիշ մոդուլում |
| SC-12 | Trust & Safety | report, moderation, enforcement, appeal |
| SC-13 | Audit | security/admin/critical business audit events |
| SC-14 | Admin Operations | internal coordination and restricted interfaces |
| SC-15 | Support | ticket, communication, escalation |
| SC-16 | Platform Configuration | controlled configuration, flags, versioned policies |

Սրանք 16 logical module են, առանձին deploy-ներ չեն։ Նրանց required P0 subset-ը սահմանվում է ուղղահայաց հոսքերի իրական պահանջով։ [Տվյալների ownership-ը](DATA_AND_CONTRACTS_HY.md) և [անվտանգությունը](SECURITY_AND_OPERATIONS_HY.md) լրացնում են այս սահմանները։

## Հոսքեր և կախվածություններ

```mermaid
flowchart LR
  ID[Identity + Organization + Authorization] --> MP[Marketplace]
  ID --> PN[Network]
  ID --> MSG[Messenger]
  ID --> AI[Custom AI]
  ST[Storage + Scan] --> MP & PN & MSG & AI
  PAY[Verification + Payments + Ledger + Billing] --> MP
  GW[AI Gateway + Quota] --> AI & TR[Translation]
  MSG --> TR
  MP & PN --> SEARCH[Search projections]
  MP & PN & MSG & AI --> AUD[Audit + Trust + Support]
```

Marketplace purchase՝ quote/order snapshot → provider attempt → verified callback/status → transactionally confirmed payment and entitlement + outbox → secure release access → ledger/reconciliation։ Անորոշ payment-ի դեպքում նոր գանձում չի սկսվում, մինչև provider state-ը պարզ չէ։ Product listing-ի փոփոխումը չի ոչնչացնում գնված entitlement-ը։ Բոլոր commercial upload-ները quarantine → type/archive validation → malware scan → immutable release → authorized short-lived delivery անցում ունեն։ Scan failure-ը fail-closed է։

Messenger delivery՝ authorized participant → idempotent send → PostgreSQL transaction (message, sequence, outbox) → durable acknowledgment → Socket.IO dispatch → receipt/reconnect cursor։ Redis presence/typing-ը ephemeral է։ Translation-ը պահպանում է բնօրինակը և պահում առանձին result ըստ message revision/language/provider metadata. AI outage-ը չի խանգարում բնօրինակ հաղորդագրությանը։

AI run՝ scoped authorization → atomic quota reservation → provider call սահմանափակ context-ով → measured usage → idempotent settlement կամ uncertain reconciliation → stream/history։ Prompt, retrieved data և արտաքին AI response-ը untrusted են։ AI-ը չի հաստատում վճարում, աշխատանքի ընդունում կամ բարձր ազդեցության admin գործողություն։

## Տեղակայում և խափանում

```mermaid
flowchart TB
  CF[Cloudflare edge — candidate] --> FE[Managed Next.js hosting — candidate]
  FE --> BE[Container API replicas — target]
  BE --> PG[(Managed PostgreSQL)]
  BE --> RC[(Redis cache)]
  BE --> RQ[(Separate Redis queue)]
  BE --> OS[(Private S3-compatible storage)]
  RQ --> WF[Financial workers]
  RQ --> WA[AI / translation workers]
  RQ --> WS[File security workers]
  RQ --> WN[Notification / maintenance workers]
  WF & WA & WS & WN --> PG
```

PostgreSQL shared failure-ը կազդի հիմնական գրառումների վրա. Redis queue կորուստից critical work-ը վերականգնվում է durable PostgreSQL outbox/process state-ից։ Cache կորուստը կարող է նվազեցնել արագությունը, բայց չի դառնում authorization-ի աղբյուր։ Payment/KYC/scan/budget check-ի բացակայության դեպքում համապատասխան գործողությունը fail-closed է։ Email/translation/analytics/AI ձախողումները չեն արգելափակում անկախ core flow-երը։ Circuit breaker, timeout, bounded retry+jitter, bulkhead, backpressure և reconciliation կիրառվում են ըստ criticality-ի։ Worker-ի առանձին queue name-ը բավարար մեկուսացում չէ. անհրաժեշտ են resource/concurrency սահմաններ։

## Սահմանափակումներ և ընդունման պայմաններ

Մեկ PostgreSQL-ը transaction-ների առավելություն է տալիս, սակայն shared failure domain է։ Prisma-ի physical schema/permission սահմանները, exact versions, provider prices և կարգավորիչ թույլտվությունները դեռ validation են պահանջում։ P0 API p95≤300ms, durable message p95≤500ms, search p95≤500ms, availability 99.9%, RPO≤15min, RTO≤4h՝ նախագծային թիրախներ են, ոչ չափված SLA։ Չափման workload-ը, hosting-ը և restore drill-ը պետք է հաստատեն դրանք։

**Acceptance:** յուրաքանչյուր P0 vertical slice-ը ունի owner, contract, authorization matrix, failure semantics, threat test, observable state և բյուջետային սահման։ Phase A sign-off-ը չի թույլատրում scaffold/CI/deployment։ Բաց հարցերի և phase gate-երի աղբյուրը [roadmap/register](ROADMAP_AND_VALIDATION_HY.md) է։
