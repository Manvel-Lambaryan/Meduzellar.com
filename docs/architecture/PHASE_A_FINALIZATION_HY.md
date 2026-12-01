# Phase A ավարտական պատրաստվածության արձանագրություն

**ID:** MA-FINAL-001 · **v1.1** · **Status:** OWNER_APPROVED_PHASE_A_BASELINE_V1.0 · **Authority:** 2026-11-30 owner-ի բացահայտ Phase A sign-off։ Այս արձանագրությունը Phase B թույլտվություն չէ։ Առանձին `DELEGATED_APPROVED` որոշումները պահում են իրենց ծագումը՝ հաստատված ընդհանուր baseline-ի ներսում։

## Կատարված

- Ստեղծվել են ինվենտար և հաշտեցման մատյան՝ սկզբնական clean working tree, branch և առկա Pre-Launch-ի մեկուսացումը գրանցելով։
- Սահմանվել են 4 product domain, 16 shared logical module, single Identity + organization workspace, PostgreSQL ownership, contracts/events, transaction/outbox/inbox, quota/ledger և failure policy։
- Root TECH_CARD/01-ARCHITECTURE-ը դարձել են երկու scoped baseline-ի մուտքեր՝ առանց Pre-Launch-ի հաստատումը հետ վերցնելու։
- Domain ADR-009–012-ը պահվել են. domain alignment notes-ը կապվել է նոր platform baseline-ին։ BRIEF/PLATFORM_SPECIFICATION-ի պատմական հակասությունները բացահայտ նշվել են։
- Կազմվել են threat model, logical ERD, MVP priority/roadmap, validation register, target diagrams, glossary և machine-readable phase status։

## 2026-11-30 խորքային finalization-ի արդյունք

- [Action/resource և P0 API logical contract](AUTHORIZATION_AND_API_CONTRACTS_HY.md)՝ 16 Shared Core-ի և 4 domain-ի owner/permission boundary, revocation/race և 92 named P0 operations; [field-level Markdown contract](P0_API_FIELD_CONTRACTS_HY.md) լրացնում է անհատական schema/validation-ը։ Չորս լրացուցիչ գործողությունները Network-ի portfolio create/list/update և application withdrawal հոսքերն են։ Machine-readable OpenAPI և executable tests դեռ չկան։
- [Event/job և ֆինանսական contract](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md)՝ versioned catalog, durable outbox/inbox, 13 job, 12 state machine և balanced ledger կանոններ. provider-specific semantics և հաշվապահական treatment չեն հաստատվել։
- [Threat/privacy/operations/performance/backlog](READINESS_AND_IMPLEMENTATION_HY.md)՝ 18 threat, տվյալների խմբեր, founder-operated gates, measurable test plan և B-00–12 dependency sequence. controls չեն իրականացվել, load/restore test չի արվել։
- [Provider evidence](PROVIDER_EVIDENCE_HY.md)՝ official read-only աղբյուրների մասնակի ստուգում. commercial eligibility, quote և sandbox proof չեն ձեռք բերվել։

## Architecture audit findings

| ID · severity | Աղբյուր և գտածո | Լուծում / մնացած evidence և blocking scope |
| --- | --- | --- |
| AF-01 · HIGH | [DATA_AND_CONTRACTS_HY.md](DATA_AND_CONTRACTS_HY.md) §Identity-ում դերերը candidate են, action/resource matrix չկար | [MA-CONTRACT-002](AUTHORIZATION_AND_API_CONTRACTS_HY.md) սահմանում է deny-default և per-action scope. implementation-ի affected endpoint-ները պահանջում են executable auth tests |
| AF-02 · HIGH | նույն §API/event-ը candidate table էր, payload/job և error semantics թերի | [MA-CONTRACT-002](AUTHORIZATION_AND_API_CONTRACTS_HY.md), [MA-FIN-002](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md) logical contracts. machine-valid OpenAPI/JSON Schema և contract tests՝ B-01–11 gate |
| AF-03 · CRITICAL | [ROADMAP_AND_VALIDATION_HY.md](ROADMAP_AND_VALIDATION_HY.md) EV-01–05՝ merchant/payout ապացույց չկա | [MA-EV-002](PROVIDER_EVIDENCE_HY.md) Stripe Armenia list-ի բացակայություն և Adyen չհաստատված. B-07/08 իրական payment, paid pilot blocked, non-financial planning/build after authorization unaffected |
| AF-04 · HIGH | [SECURITY_AND_OPERATIONS_HY.md](SECURITY_AND_OPERATIONS_HY.md) threat-ը boundary-level էր, privacy/ops test չափանիշը թերի | [MA-READY-002](READINESS_AND_IMPLEMENTATION_HY.md) 18 scenario և gates. security test/restore proof դեռ required for affected pilot |
| AF-05 · HIGH | [DATA_AND_CONTRACTS_HY.md](DATA_AND_CONTRACTS_HY.md) ERD `ORDER ||--|| ENTITLEMENT`-ը P0 single-offer պատկեր է, ապագա order-line cardinality-ը բաց | Նույն ֆայլի հաջորդ նախադասությունը caveat է. B-07 physical schema ընտրությունը պահանջում է order-line որոշում, բայց ներկա P0-ին հակասություն չի ներկայացնում |
| AF-06 · MEDIUM | [DECISION_REGISTER_HY.md](DECISION_REGISTER_HY.md) SP-DEC-001–006 `OWNER_APPROVED`-ը owner-ի պատմական պնդմամբ է, սկզբնական ADR չկա | Status-ը պահպանված է իր բացատրությամբ. նախնական ստորագրված արձանագրություն գտնելիս համեմատել. Phase A final sign-off չի ենթադրվում |
| AF-07 · MEDIUM | [ROADMAP_AND_VALIDATION_HY.md](ROADMAP_AND_VALIDATION_HY.md) EV-08 WebSocket hosting աղբյուրները պայմանական են | Container API/worker hosting-ը [MA-EV-002](PROVIDER_EVIDENCE_HY.md)-ում բաց է. B-04 deployment gate, architecture choice չի փոխվում |
| AF-08 · MEDIUM | [PHASE_A_FINALIZATION_HY.md](PHASE_A_FINALIZATION_HY.md) նախկին open ցանկը logical planning-ի և external evidence-ի blockers-ը միասին էր հաշվում | Ստորև առանձին ledger/gates. owner-ի և provider-ի արգելքները տարանջատված են |
| AF-09 · LOW | [RECONCILIATION_LEDGER_HY.md](RECONCILIATION_LEDGER_HY.md) սկզբնական `clean working tree`-ը պատմական snapshot է, ընթացիկ working tree-ը փոփոխված է | Snapshot-ը չի վերագրվում ընթացիկ վիճակին. final validation-ը օգտագործում է ներկա Git status/diff |
| AF-10 · INFORMATIONAL | Domain ADR-009–012 և Pre-Launch ADR-001–003 տարբեր scopes են, նոր SP-DEC/MA-DEC ID-ները այլ namespace են | Թվային ADR կրկնություն նույն scope-ում չի հայտնաբերվել; Pre-Launch isolated, ownership/status preserved |
| AF-11 · MEDIUM | [API catalog](AUTHORIZATION_AND_API_CONTRACTS_HY.md)-ի նախկին CamelCase side-effect labels-ը [event catalog](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md)-ի canonical snake_case անուններին չէին համընկնում | Route labels-ը հաշտեցվել են. յուրաքանչյուր referenced integration event catalog-ում կա; audit-only գործողությունները առանձնացված են |
| AF-12 · LOW | Նախորդ Markdown/rule scan-ը նշել էր 4 unresolved link միայն `docs/reference/templates/ADR_TEMPLATE.md` և `PROGRESS_TEMPLATE.md` ֆայլերում։ [Նոր closure scan-ը](PHASE_A_CLOSURE_AUDIT.md) գտել է նաև 9 պատմական `phase-a/...` հղում `apps/pre-launch/docs/PRE_LAUNCH_PHASE_A_APPROVAL_RECORD.md`-ում | 4-ը `ADR-XXX.md`/`URL` template placeholder են։ 9-ը առանձին Pre-Launch փաստաթղթի նախկին snapshot path են. դրա հաստատման ապացույցը Platform Phase A-ի շրջանակում չի վերագրվում կամ լուռ փոխվում։ Platform contract blocker չեն, բայց Pre-Launch documentation repair են պահանջում իր scope-ում |
| AF-13 · MEDIUM | [P0 route catalog](AUTHORIZATION_AND_API_CONTRACTS_HY.md)-ի grouped operations-ը չունեին յուրաքանչյուր method-ի field-level schema | [92 operation-ի Markdown contract](P0_API_FIELD_CONTRACTS_HY.md) լրացնում է request/response/validation/error/acceptance-ը; provider-dependent checkout shape-ը մնում է B-07-ի blocker |
| AF-14 · HIGH | [`.cursor/rules/01-architecture.mdc`](../../.cursor/rules/01-architecture.mdc)-ը ասում էր «The wider Platform has no approved size or layout» և realtime translation-ը ներկայացնում էր որպես առանձին domain; [AGENTS.md](../../AGENTS.md)-ի Platform Phase A baseline-ն ու [Master Architecture](MASTER_ARCHITECTURE_HY.md)-ը սահմանում են delegated target layout և Messenger-ի translation capability | Երկու governance/architecture նկարագրությունների status drift-ը լուծվել է ներկա owner directive-ի հստակ շրջանակով. Cursor rule-ը ուղղվել է՝ 4 domain, 16 shared logical module և Phase B `NOT_GRANTED`; scaffold gate չի թուլացվել |
| AF-15 · MEDIUM | [API catalog](AUTHORIZATION_AND_API_CONTRACTS_HY.md)-ը OAuth provider callback-ը POST էր նշում, իսկ GET-ի ընդհանուր read-only կանոնը չէր բացառում one-use callback mutation-ը | Callback-ը նկարագրվել է որպես GET հատուկ բացառություն՝ state/PKCE/session binding/no-store և Identity ACID boundary-ով. provider-specific response mode-ը B-01 contract test է |
| AF-16 · HIGH | [Marketplace ADR-009](../marketplace/ADR-009-MARKETPLACE-PLANNING-SIGN-OFF_HY.md) PA-05/06-ը պահանջում է իրական երկրորդ capture-ի առանձին հաշվառում առանց երկրորդ grant-ի. նախորդ [finance contract](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md)-ը միայն duplicate event-ին էր անդրադառնում | Ավելացվել է `UNEXPECTED_CAPTURE` investigation, suspense journal, authorized refund/reconciliation և one-entitlement invariant; sandbox evidence-ը B-07/08 blocker է |
| AF-17 · MEDIUM | [Network ADR-011](../professional-network/ADR-011-PROFESSIONAL-NETWORK-PLANNING-SIGN-OFF_HY.md)-ի verified employer/no-pay-to-apply և [AI ADR-012](../custom-ai/ADR-012-CUSTOM-AI-PLANNING-SIGN-OFF_HY.md)-ի durable cancel/history սահմանները API contract-ում ամբողջությամբ չէին երևում | [P0 field contract](P0_API_FIELD_CONTRACTS_HY.md)-ում job/apply gate-ը, AI history/cancel-ը լրացվել են; provider/consent իրական test-ը հետագա gate է |
| AF-18 · HIGH | [Marketplace handoff](../marketplace/MARKETPLACE_SHARED_PLATFORM_DEPENDENCY_HANDOFF_HY.md)-ը Seller Account-ի և domain Settlement-ի ownership է նշում, իսկ [Platform data table](DATA_AND_CONTRACTS_HY.md)-ը SellerAccount չէր թվարկում և Ledger/Payments-ի հետ mapping չէր տալիս | [Data ownership](DATA_AND_CONTRACTS_HY.md)-ում SellerAccount/admission-ը Marketplace-ին է տրված, journal/reconciliation-ը Ledger-ին, provider payout/reference-ը Payments-ին; SellerAccount API և event contract-ները լրացված են; physical mapping B-07 gate |
| AF-19 · HIGH | [CT-SP-03/06](../custom-telegram/CUSTOM_TELEGRAM_SHARED_PLATFORM_DEPENDENCY_HANDOFF_HY.md)-ը translation-ի առանձին owner էր առաջարկում, [AI-SP-05](../custom-ai/CUSTOM_AI_SHARED_PLATFORM_DEPENDENCY_HANDOFF_HY.md)-ը AI spend ledger էր նշում, մինչ canonical 4-domain/SC-05/07/10 ownership-ը դրանք այլ կերպ է բաժանում | [Data crosswalk](DATA_AND_CONTRACTS_HY.md)-ում Messenger output, AI Gateway provider usage, Billing quota և Ledger money journal առանձնացված են; մեկ operation ID, no double reservation/charge; physical evidence B-09 gate |
| AF-20 · HIGH | [CT-SP-12](../custom-telegram/CUSTOM_TELEGRAM_SHARED_PLATFORM_DEPENDENCY_HANDOFF_HY.md)-ի Messenger RTO≤2h-ը ավելի խիստ է, քան [Platform baseline](MASTER_ARCHITECTURE_HY.md)-ի ընդհանուր ≤4h, իսկ shared DB-ն ընդհանուր failure domain է | [Recovery tier plan](READINESS_AND_IMPLEMENTATION_HY.md)-ում Messenger և իր DB critical path ≤2h, մնացած Platform ≤4h; restore drill չանցնելիս Messenger pilot/production NOT_READY, թիրախը չի թուլացվել |
| AF-21 · HIGH | Always-applied [`.cursor/rules/02-product.mdc`](../../.cursor/rules/02-product.mdc)-ը ասում էր «One platform, five domains» և stack ընտրությունն ամբողջությամբ արգելում էր, մինչ [AGENTS.md](../../AGENTS.md)-ի baseline-ն ու ներկա owner task-ը սահմանում են 4 product domain և delegated technology direction | Rule-ը ուղղվել է՝ translation-ը Messenger capability, Custom AI-ը Platform domain, ընտրված stack-ը միայն scoped TECH_CARD-ով; vendor setup/scaffold/Phase B gate-ը պահպանվել է |
| AF-22 · MEDIUM | [`.cursor/rules/06-database.mdc`](../../.cursor/rules/06-database.mdc)-ը PostgreSQL/Prisma-ն միայն template default էր անվանում, [`.cursor/rules/04-react-nextjs.mdc`](../../.cursor/rules/04-react-nextjs.mdc)-ի նկարագրությունը React 19 exact version էր ենթադրում, մինչ [Platform TECH_CARD](../TECH_CARD.md)-ը technology direction ընտրել է, բայց exact version-ը բաց է | Կանոնները ճշտվել են ըստ scoped Platform/Pre-Launch քարտերի. schema/migration Phase A-ում չի ստեղծվում, version validation-ը բաց է |
| AF-23 · MEDIUM | Always-applied [`.cursor/rules/00-core.mdc`](../../.cursor/rules/00-core.mdc)-ի «Adaptive (ask before picking values)» և «wait for confirmation» ընդհանուր հրահանգները չէին տարբերում ներկա owner-ի պատվիրակված Phase A planning ընտրությունը իրական runtime փոփոխությունից | Կանոնը ճշտվել է՝ փաստագրված candidate/validation gate Phase A-ում, runtime/configuration/Phase B-ին առանձին թույլտվություն; security invariant և approval gate չեն թուլացվել |
| AF-24 · MEDIUM | [API route catalog](AUTHORIZATION_AND_API_CONTRACTS_HY.md)-ի public plan/job/organization read և seller-owned draft/payment-attempt read հոսքերը [authorization matrix](AUTHORIZATION_AND_API_CONTRACTS_HY.md)-ում սկզբում բացահայտ principal grant չունեին | A-ORG-01, A-MKT-02, A-PAY-01, A-BIL-01, A-NET-02-ը հաշտեցվել են per-resource պայմաններով; no blanket role grant |

Աուդիտը գնահատել է ինվենտարի բոլոր 255 ուղիները։ 92 առաջին կողմի կիրառելի ուղի բովանդակային վերանայվել է, 5-ը ստուգվել է սահմանափակ նշանակության համապատասխան հատվածներով, իսկ 158-ը ստացել է պատճառաբանված բացառման կարգավիճակ։ Մանրամասն դասակարգումը և սահմանները [MA-AUDIT-001](PHASE_A_CLOSURE_AUDIT.md)-ում են։ Սա արտաքին պայմանագրերի իրավական կամ գործարկվող կոդի աուդիտ չէ։

## Open-item continuation ledger

| ID · previous→current | Աշխատանք և evidence | Մնացած կախվածություն · risk · պատասխանատու · blocking scope |
| --- | --- | --- |
| PA-01 · OPEN→COMPLETE | 255 ուղու disposition, 92 ամբողջական և 5 նպատակային semantic review, 158 հիմնավորված բացառություն, զրո relevant `REVIEW_REQUIRED`; [inventory](REPOSITORY_INVENTORY.csv) և [closure audit](PHASE_A_CLOSURE_AUDIT.md) | Նոր ապացույցի դեպքում affected path-ի վերանայում. ընթացիկ ներքին semantic blocker չկա |
| PA-02 · OPEN→MARKDOWN_CONTRACT_SPECIFIED | [permission/API](AUTHORIZATION_AND_API_CONTRACTS_HY.md), [92 field contracts](P0_API_FIELD_CONTRACTS_HY.md), [events](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md), [P0 traceability](P0_TRACEABILITY_HY.md) | machine OpenAPI optional ըստ `.cursor/rules/11-documentation.mdc`; executable contract tests և provider checkout adapter · HIGH · future implementation owner · affected B-01–11 endpoint readiness |
| PA-03 · OPEN→LOGICALLY_SPECIFIED | [finance](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md) states/ledger example | provider contract, fee quote, accountant, sandbox · CRITICAL · owner+provider+qualified accountant · B-07/08/paid pilot |
| PA-04 · OPEN→POLICY_PROPOSED | [privacy](READINESS_AND_IMPLEMENTATION_HY.md) inventory/export/deletion/processor fields | country-specific periods, DPA, counsel · HIGH · owner+qualified counsel · affected personal-data external integration/pilot |
| PA-05 · OPEN→LOGICAL_UX_AND_TEST_PLAN | founder operations, page-state matrix, candidate contrast calculation, Armenian corpus/benchmark method [MA-READY-002](READINESS_AND_IMPLEMENTATION_HY.md) | actual rendered UI/contrast, corpus/results, real duty capacity · MEDIUM/HIGH · product owner/UX/operator · corresponding UI/AI/pilot gates |
| PA-06 · OPEN→EVIDENCE_PARTIAL | official sources [MA-EV-002](PROVIDER_EVIDENCE_HY.md), [EV-01–20](ROADMAP_AND_VALIDATION_HY.md) | quotes/eligibility, exact versions, Prisma spike, sandbox/load/restore · HIGH/CRITICAL · owner+providers+future engineers · B-00, B-04, B-07–09, pilot by affected dependency |

### Readiness classes

| Class | Status | Required next evidence |
| --- | --- | --- |
| Planning completion | OWNER_APPROVED_WITH_SCOPED_EXTERNAL_BLOCKERS | Owner-ի Phase A sign-off-ը գրանցված է; provider-dependent fields-ը մնում են affected slice gates |
| Technical validation | NOT_PERFORMED | authorized Phase B tests, version matrix, Prisma/queue/restore/load proofs |
| External commercial validation | PARTIAL_READ_ONLY, NOT_APPROVED | merchant/seller contracts, quotes, sandbox |
| Legal/accounting validation | NOT_PERFORMED | qualified jurisdiction/finance review |
| Implementation readiness | CONDITIONAL_BY_SLICE, authorization NOT_GRANTED | B-00 version/security matrix; each slice's evidence |
| Internal Alpha readiness | NOT_READY | B-01 onward implementation and gate evidence |
| Paid Pilot readiness | BLOCKED | EV-01–05, finance/security/restore/policies/operations |
| Production readiness | NOT_READY | measured targets, all launch gates, Phase C authorization |

## Անցման դարպասներ

| Անցում | Պայման | Այսօրվա վիճակ |
| --- | --- | --- |
| Phase A owner sign-off | owner-ը հաստատել է canonical Baseline v1.0-ը, ներքին reconciliation-ը և PA-01-ը՝ պահպանելով բաց evidence gate-երը | OWNER_APPROVED · 2026-11-30 |
| Phase B initialization | առանձին explicit owner authorization, signed scope/card/architecture, blocker resolution ըստ affected task-ի | NOT_GRANTED |
| Real payment integration | merchant/payout/KYC/legal/tax և sandbox confirmation | BLOCKED by EV-01–05 |
| Public/Paid pilot | security, privacy, finance, support, backup/restore, provider և launch approvals | NOT_READY |
| Phase C release | առանձին explicit owner authorization | NOT_GRANTED |

Այս փաթեթի ներքին իմաստային վերանայումն ավարտված և owner-ի կողմից հաստատված է։ Արտաքին provider, իրավական, հաշվապահական ու գործարկվող ապացույցները դեռ բաց են՝ իրենց ազդեցության սահմաններում։

## 2026-11-30 փակման հավելում. սահմանված freeze և հետագծելիություն

**Արդյունք՝ `OWNER_APPROVED_WITH_SCOPED_EXTERNAL_BLOCKERS`։** Meduzellar Architecture Baseline v1.0-ը owner-ի կողմից հաստատված պլանավորման հիմք է, ոչ իրականացված համակարգ։ Կանոնական մուտքը [01-ARCHITECTURE](../01-ARCHITECTURE.md)-ն է, տեխնոլոգիաների մակարդակը՝ [TECH_CARD](../TECH_CARD.md), ընտրությունների անհատական կարգավիճակը՝ [decision register](DECISION_REGISTER_HY.md), P0 կապերը՝ [MA-TRACE-001](P0_TRACEABILITY_HY.md)։ Domain ADR-009–012-ի սահմանները և առանձին Pre-Launch հաստատումը պահպանված են։ Նախորդ հինգ-domain նկարագրությունը փոխարինված է MA-DEC-001-ով՝ 4 domain և translation՝ Messenger capability։ Սա business model-ի փոփոխություն չէ։

API-ի ընթացիկ audit-ը 92 եզակի method/path/operation և 92 field row է։ 37 event-ը եզակի է։ `A-*` permission action-ները 27 են։ Route/field ID set-երը համընկնում են, նույն method/path կրկնություն չի գտնվել։ Portfolio create/list/update և application withdrawal-ը P0 պայմանագրերում լրացված են։ Billing reserve/settle, Payment capture, entitlement grant և payout execution-ը ներքին owner command-ներ են. B-06–09-ը պետք է ճշտի դրանց input/output, idempotency և owner tests-ը մինչև այդ հոսքերի իրականացումը։ Կատալոգի 92 անվանված boundary գործողությունները չեն հավակնում նկարագրել P0 UI-ի յուրաքանչյուր մանր գործողություն. դրանց հաստատումը համապատասխան B փաթեթի contract gate է։ Provider-specific checkout-ը B-07 gate է։ [MA-TRACE-001](P0_TRACEABILITY_HY.md)-ի 28 տողը կապում է քննադատական հոսքերը future acceptance-ի հետ։

Event envelope-ը սահմանում է version, producer, aggregate/workspace, classification, correlation/causation, owner outbox և consumer inbox։ Արտոնված consumer-ը պետք է ստուգի ընթացիկ resource/membership policy-ն, event-ի actor snapshot-ը թույլտվություն չէ։ At-least-once delivery է՝ bounded retry, durable failed state և replay. exactly-once խոստում չկա։ Financial `UNKNOWN`-ը պահում է արտաքին որոշման անորոշությունը մինչև status/reconciliation, իսկ երկրորդ իրական capture-ը առանձին provider fact/suspense journal է՝ ոչ duplicate webhook։ Սա նախագծային պայմանագիր է, sandbox կամ հաշվապահական վավերացում չէ։

| Բաղադրիչ / ապագա փաթեթ | Ճարտարապետական պատրաստվածություն · ճշգրիտ սահման |
| --- | --- |
| Identity, Organizations, Authorization / B-01 | READY_FOR_AUTHORIZATION · session, MFA, account recovery, member-version race և tenant denial-ի executable tests՝ Phase B-ում |
| Audit, Configuration / B-02 | READY_FOR_AUTHORIZATION · immutable audit/redaction, policy version և privilege tests՝ Phase B-ում |
| Storage, Notifications / B-02 | CONDITIONALLY_READY · private quarantine/scan և delivery provider EV-13/14՝ արտաքին գործարկումից առաջ |
| Professional Network / B-03 | CONDITIONALLY_READY · profile/job/application և portfolio/withdrawal logical contracts-ը սահմանված են; CV privacy, employer verification և հավելյալ UI գործողությունների executable contract review՝ համապատասխան ենթափաթեթի համար |
| Messenger text / B-04 | CONDITIONALLY_READY · participant/reconnect/durable fanout պայմանագիրը սահմանված է; EV-08/09 և ≤2h recovery ապացույց՝ pilot-ից առաջ |
| Marketplace seller draft/catalog / B-05 | CONDITIONALLY_READY · seller admission, moderation, clean release; scanner և seller eligibility անհրաժեշտ են հրապարակման համար; draft հիմքը կարող է առանձին սկսվել Phase B թույլտվությամբ |
| Billing free quota / B-06 | READY_FOR_AUTHORIZATION · atomic reserve/settle և սահմանաչափի թեստեր; paid subscription-ը BLOCKED_BY_EXTERNAL_PROVIDER և BLOCKED_BY_LEGAL |
| Payments և Ledger / B-07 | CONDITIONALLY_READY provider-independent contract-ի նախագծման համար; իրական գումարը BLOCKED_BY_EXTERNAL_PROVIDER և BLOCKED_BY_LEGAL՝ EV-01–05, accountant և sandbox ապացույցից առաջ |
| Commerce entitlement/refund/payout / B-08 | CONDITIONALLY_READY simulated contract աշխատանքի համար միայն առանձին Phase B scope-ով; real checkout/refund/payout BLOCKED_BY_EXTERNAL_PROVIDER, BLOCKED_BY_LEGAL |
| Custom AI և Messenger translation / B-09 | CONDITIONALLY_READY · Gateway/tenant/quota/consent պայմանագիրը սահմանված է; live provider-ը EV-06/07, privacy/DPA և չափումներ է պահանջում |
| Support, Trust & Safety, Admin / B-10 | CONDITIONALLY_READY · `closeTicket` contract-ը լրացված է; operator assignment, appeal և իրավական moderation policy պետք է հաստատել մինչև affected workflow |
| Search / B-11 | CONDITIONALLY_READY · owner recheck և rebuild պայմանագիր կա; հայկական որոնման EV-20 benchmark-ը բաց է |
| B-00 foundation | READY_FOR_AUTHORIZATION · սա ամենափոքր անվտանգ Phase B մեկնարկն է միայն explicit owner grant-ից հետո՝ version/security compatibility matrix, isolated workspace, boundary lint և no-money scope |
| B-12 validation | DEFERRED մինչև համապատասխան code և environment. load, restore, penetration/security review և accessibility արդյունք դեռ չկա |

**Freeze փոփոխության կարգը.** Նոր պահանջը կամ հակասող ապացույցը գրանցել որոշման/ADR փոփոխությամբ՝ խնդիր, աղբյուր և ամսաթիվ, առաջարկվող փոփոխություն, տուժող domain/module և API/event, security, financial, data migration, compatibility, test և rollback ազդեցություն, decision ID, լիազորության դաս և owner review-ի անհրաժեշտություն։ Նախկին որոշումը նշել `SUPERSEDED_BY`, հղել նորին և թարմացնել traceability/TECH_CARD/validation ledger-ը նույն փոփոխության մեջ։ Security invariant-ի բացառություն այս կարգով չի ստեղծվում։ Հաստատված planning freeze-ը չի բացում Phase B կամ Phase C։

**Փակման տարբերակումը.** Architecture Freeze՝ OWNER_APPROVED; Phase A internal planning և PA-01՝ OWNER_APPROVED / COMPLETE; external validation՝ PARTIALLY_PENDING; non-financial implementation readiness՝ SCOPED_READY_FOR_AUTHORIZATION, բայց Phase B NOT_GRANTED; financial implementation readiness՝ provider-independent design CONDITIONAL, իրական գումար BLOCKED; Paid Pilot՝ BLOCKED, Public Launch՝ NOT_READY; Phase C՝ NOT_GRANTED։

**Վերջնական security design review.** [Security/operations](SECURITY_AND_OPERATIONS_HY.md), [threat register](READINESS_AND_IMPLEMENTATION_HY.md) և [authorization contract](AUTHORIZATION_AND_API_CONTRACTS_HY.md) նկարագրում են authentication, OAuth state/PKCE linking, session revoke, recovery և MFA; CORS/CSRF/XSS/SQL injection պաշտպանություն; tenant/resource և WebSocket authorization; quarantine/malware scan/private download; signed webhook; prompt injection/tool allowlist/cross-tenant AI; secrets, scoped admin, audit, backup և supply-chain gates։ Սրանք փաստաթղթային պահանջներ են։ Ոչ մի կիրառված control, penetration test, load test կամ restore drill այս աուդիտով չի վավերացվել։ Յուրաքանչյուր B փաթեթի acceptance-ը պետք է ներառի դրան համապատասխան դրական, մերժման, race և failure թեստերը։

| 16 Shared module | Scoped planning readiness / blocker |
| --- | --- |
| SC-01 Identity | READY_FOR_AUTHORIZATION · B-01 session/recovery/MFA tests |
| SC-02 Organizations | READY_FOR_AUTHORIZATION · B-01 membership/version tests |
| SC-03 Authorization | READY_FOR_AUTHORIZATION · B-01 deny-default/race tests |
| SC-04 Verification | CONDITIONALLY_READY · provider KYC/KYB և privacy/legal scope՝ EV-03/15 |
| SC-05 Billing | CONDITIONALLY_READY · free quota ready for authorization, paid plan EV-01–05/legal blocked |
| SC-06 Payments | BLOCKED_BY_EXTERNAL_PROVIDER՝ իրական acceptance/refund/payout; adapter planning conditional |
| SC-07 Financial Ledger | CONDITIONALLY_READY · logical balanced journal; qualified accounting և sandbox mapping բաց |
| SC-08 Storage | CONDITIONALLY_READY · EV-14 scanner/cutoff և privacy terms |
| SC-09 Notifications | CONDITIONALLY_READY · EV-13 provider/consent |
| SC-10 AI Gateway | CONDITIONALLY_READY · EV-06/07, DPA/benchmark մինչև live use |
| SC-11 Search | CONDITIONALLY_READY · EV-20 relevance և ACL replay test |
| SC-12 Trust & Safety | CONDITIONALLY_READY · appeal/moderation policy և operator capacity |
| SC-13 Audit | READY_FOR_AUTHORIZATION · B-02 integrity/redaction tests |
| SC-14 Admin Operations | CONDITIONALLY_READY · operator assignment, maker/checker և MFA tests |
| SC-15 Support | READY_FOR_AUTHORIZATION · `closeTicket` ներառված, B-10 case-scope tests |
| SC-16 Platform Configuration | READY_FOR_AUTHORIZATION · B-02 version/review/rollback tests |

**Inventory-ի ապացուցողական սահման.** [REPOSITORY_INVENTORY.csv](REPOSITORY_INVENTORY.csv)-ն պահում է յուրաքանչյուր path-ի authority/relevance/conflict/action/inspection և `review_evidence`-ը։ 255 գրանցված ուղուց 92-ը `CONTENT_REVIEWED`, 5-ը `SEARCH_REVIEWED`, 61-ը `REFERENCE_ONLY`, 94-ը `PRE_LAUNCH_ISOLATED`, 2-ը `GENERATED_EXCLUDED`, 1-ը `BINARY_EXCLUDED` են։ `REVIEW_REQUIRED` չկա։ Pre-Launch implementation/snapshot-ը առանձին scope է. reference գրառումները չեն դառնում Platform authority։ Այս թվերը վերաբերում են ինվենտարի վերահսկվող ֆայլերին, ոչ անտեսվող build/cache/dependency ելքերին։
