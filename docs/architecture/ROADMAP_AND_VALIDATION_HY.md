# Roadmap, արտաքին վավերացում և Phase A պատրաստվածություն

**ID:** MA-PLAN-001 · **v1.0** · **Status:** Phase A planning · **Authority:** owner task + SP-DEC-010։ Կանխատեսումները փաստացի ծախս կամ շուկայի պահանջարկ չեն։

## Կախվածությունների roadmap

Ստորևի B.0–B.8 գծապատկերը պատմական բարձր մակարդակի խմբավորումն է։ Իրականացման ընթացիկ կայուն package ID-ները, կախվածություններն ու սահմանները B-00–B-12 են [կանոնական backlog-ում](READINESS_AND_IMPLEMENTATION_HY.md#dependency-driven-future-backlog)։ Գծապատկերը առանձին թույլտվություն կամ այլընտրանքային հերթականություն չի սահմանում։

```mermaid
flowchart LR
  A[Phase A: docs + owner sign-off] --> B0[B.0 repo foundation]
  B0 --> B1[B.1 identity/org/auth/security]
  B1 --> B2[B.2 storage/audit/billing/verification/payments/ledger/AI Gateway foundation]
  B2 --> B3[B.3 Marketplace slice]
  B1 --> B4[B.4 Network slice]
  B1 --> B5[B.5 Messenger core]
  B2 --> B6[B.6 Custom AI slice]
  B5 & B6 --> T[Translation via AI Gateway]
  B3 & B4 & B5 & B6 --> B7[B.7 cross-domain/search/admin]
  B7 --> B8[B.8 stabilization]
  B8 --> C[Phase C: controlled pilot/launch]
  C --> D[Phase D: growth]
  D --> E[Phase E: international]
```

Phase B-ն պահանջում է **առանձին բացահայտ owner authorization**։ B.0-ում միայն այն ժամանակ՝ pnpm monorepo, approved dependencies, local environments, architecture boundary checks։ B.1՝ identity/session/organization/auth։ B.2՝ P0-ի համար պետք եղած shared subset, առանց անօգուտ ամբողջական շերտերի։ B.3՝ payment provider-ի validation-ից հետո իրական commerce, B.4՝ network, B.5՝ durable 1:1 messenger, B.6՝ bounded AI, B.7՝ cross-domain, B.8՝ security/finance/recovery/accessibility/load acceptance։ Phase C-ն էլ առանձին pilot/release approval ունի. D/E-ն նոր որոշումներ են պահանջում։ Pre-Launch-ի առկա աշխատանքը այս roadmap-ի B.0 չէ։

## External/technical validation register

`OPEN` նշանակում է ապացույցը բավարար չէ։ Provider-ի ընտրությունը, գինը կամ աջակցվող երկիրը այստեղ չի հորինվում։ Անհրաժեշտության դեպքում օգտագործել ընթացիկ պաշտոնական փաստաթղթեր և պայմանագրային գրավոր պատասխաններ։

| ID | Ոլորտ / պահանջ | Ընթացիկ ապացույց և պակաս | Վավերացման եղանակ | Ռիսկ / արգելակված scope | Status |
| --- | --- | --- | --- | --- | --- |
| EV-01 | Armenia merchant eligibility | [Stripe-ի պաշտոնական global list](https://stripe.com/global)-ում Armenia-ն նշված չէ (ստուգվել է 2026-11-30); սա չի գնահատում այլ provider-ներ կամ հատուկ պայմանագրեր | այլ provider-ների official terms + գրավոր merchant confirmation | Critical / paid pilot | VALIDATION_REQUIRED |
| EV-02 | International seller payouts/currencies | երկիր/արժույթ matrix բաց | provider contract + sandbox | Critical / payouts, expansion | OPEN |
| EV-03 | KYC/KYB և representative eligibility | provider/հավաքագրման scope բաց | official terms + legal review | High / paid sellers | OPEN |
| EV-04 | Legal entity, tax, VAT, license/refund | իրավական դիրքորոշում չկա | qualified Armenian և target-country review | Critical / public commerce | OPEN |
| EV-05 | Fees, chargebacks, settlement | պաշտոնական quote չկա | provider fee schedule + modeled scenarios | High / pricing/pilot | OPEN |
| EV-06 | AI provider availability/privacy/regions | provider չի ընտրվել | official terms, DPA, pilot benchmark | High / P0 AI/translation | OPEN |
| EV-07 | Armenian/English/Russian translation quality | չափված corpus չկա | blinded human quality/latency tests | High / translation release | OPEN |
| EV-08 | WebSocket + persistent workers hosting | [Vercel-ի 2026-06 beta հայտարարությունը](https://vercel.com/changelog/websocket-support-is-now-in-public-beta) Socket.IO աջակցություն է նշում, սակայն [հին limits էջը](https://vercel.com/docs/limits) հակառակ ձևակերպում ունի. exact plan/duration/pricing և persistent worker support չստուգված են | ընթացիկ պայմանագրային capability + prototype/load test (Phase B) | High / deployment | VALIDATION_REQUIRED |
| EV-09 | Redis queue durability/recovery | config/host չկա | official semantics + loss/replay drill | High / critical jobs | OPEN |
| EV-10 | PostgreSQL backup/PITR/restore | provider/restore drill չկա | official capability + restore test | Critical / production | OPEN |
| EV-11 | Prisma multi-schema/permissions/migration | [Prisma v7 multi-schema docs](https://www.prisma.io/docs/orm/v7/reference/prisma-schema-reference)-ը PostgreSQL աջակցություն է նշում, բայց [ընթացիկ ORM documentation](https://www.prisma.io/docs/orm/fundamentals/writing-data?db=postgresql)-ը նոր API է նկարագրում. target major/permission semantics չորոշված են | version matrix, official docs + authorized spike | Medium / schema design | VALIDATION_REQUIRED |
| EV-12 | Node/Next/Nest/Prisma/pnpm exact compatibility | versions չկան | stable/security/peer matrix + build (Phase B) | High / B.0 | OPEN |
| EV-13 | Email/SMS provider/consent/deliverability | Platform provider որոշված չէ | official terms, sandbox, legal consent | Medium / notifications | OPEN |
| EV-14 | S3-compatible storage + malware scanner | provider/format limits չկան | official docs + adversarial tests | High / commercial release | OPEN |
| EV-15 | Residency/international transfer/privacy terms | jurisdictions չընտրված | legal/DPA review | Critical / country launch | OPEN |
| EV-16 | Financial sustainability | verified cost/demand inputs չկան | unit economics + pilot actuals | High / public launch | OPEN |
| EV-17 | p95/availability/RPO/RTO feasibility | workload/measurements չկան | load + restore + incident drill | High / SLA/public launch | OPEN |
| EV-18 | Operational staffing/moderation/support | owner և capacity չեն նշանակվել | duty roster + scenario exercise | High / public launch | OPEN |
| EV-19 | Accessibility contrast/WCAG | palette candidate է | WCAG AA contrast/manual/axe tests | Medium / UI acceptance | OPEN |
| EV-20 | Armenian search quality | PostgreSQL default-ը չի հաստատվել | relevance corpus + index benchmark | Medium / discovery | OPEN |

Արտաքին provider կարողությունները ժամանակի ընթացքում փոխվում են. այս փուլում ընթացիկ commercial feasibility-ի ստուգում չի կատարվել։ Architecture direction-ը որոշված է, բայց provider/օրենսդրական ապացույցները Phase C-ի և որոշ B.3/B.6 integrations-ի իրական blocker են։

## Unit economics և growth

Հինգ scenario՝ development-only, internal alpha, controlled pilot, initial public, growing platform։ Յուրաքանչյուրում ամսական ծախս = development tools + hosting + DB + Redis + storage/egress + AI + translation + verification + payment fees + email/SMS + monitoring/security + marketing + legal/accounting + support + reserve։ Կարգավորվող մուտքեր՝ active users, AI requests/user, input/output tokens, translation characters, verified sellers, transactions, average order value, refund/chargeback, plan conversion, fee allocation, gross margin, cash reserve։ `AI cost/request = Σ(tokens × provider rate) + overhead`; `contribution margin = recognized revenue − variable provider/fulfillment/support cost`; break-even՝ contribution margin ≥ fixed monthly cost։ Բոլոր rates/volumes առայժմ unverified են։

Marketplace-ի հաստատված ուղղություն՝ սկզբում 0 Meduzellar commission; free allowance-ի ավարտից հետո seller-ը ընտրում է subscription՝ 0 commission կամ commission-based selling։ Առանց ընտրության նոր ազդված վաճառքները կանգնեցնելու առաջարկը `DELEGATED_APPROVED` planning policy է, final commercial/legal validation պահանջում է։ Նախորդ orders/entitlements մնում են ուժի մեջ, fee-երը հետադարձ ուժ չունեն։ Provider fee-ը commission չէ։ Unified Hybrid Freemium-ի Free/Pro/Office/Enterprise/Pay As You Sell/Extra Usage plans-ը candidate packaging են, գին չէ։

Armenia-first pilot-ը չափում է activation, product publication, successful purchase/delivery, job application/response, repeat use/retention, conversion, acquisition cost, contribution margin, support load, fraud և reconciliation accuracy։ Founding Sellers/Offices՝ invite-only onboarding, direct outreach, organic marketing, իրական feedback։ Չհաստատված պահանջարկը փաստ չի համարվում։

## Page inventory և UX journeys

P0 logical pages՝ localized public home, signup/login/recovery, workspace switch, profile/portfolio/CV, organization, catalog/product/release/seller dashboard, checkout/purchase/library/buyer dashboard, jobs/job detail/application/recruiter view, conversation/search/attachments/translation, AI chat/history/file, plan/usage, support/help, notifications, restricted admin verification/moderation/finance/audit/health։ Յուրաքանչյուր հոսքում սահմանել loading, empty, error, offline, pending, denied և degraded state; mobile/tablet/desktop; light/dark; keyboard/screen reader։ Design token palette-ը `#102B50`, `#2456A6`, `#3975C3`, `#DCE9FC`, `#FFFFFF`, `#102039` candidate է՝ contrast ստուգումից հետո semantic token դառնալու պայմանով։

Journey 1՝ professional registration → verified email → profile/portfolio/GitHub consent → publish product or apply job → Messenger contact → optional translation/AI։ Journey 2՝ organization workspace/invitation → verified eligibility → job/product workflow → candidate/customer communication։ Journey 3՝ buyer discovery → eligibility/checkout/payment confirmation → entitlement/download/support/refund։ Journey 4՝ AI chat → quota reserve → streaming → settle/history/cancel։ Լեզուներ՝ հայերեն/անգլերեն/ռուսերեն UI և համապատասխան translation capability, բայց static localization-ը ու dynamic content translation-ը տարբեր են։ UTC timestamps, locale currency/timezone formatting և fallbacks պարտադիր են։

## Quality gates և Phase A readiness

Implementation Definition of Done՝ requirement trace, threat/authorization review, architecture boundary, type/lint/build, unit/integration/contract/E2E ըստ impact-ի, concurrency/idempotency/failure tests, documentation, measured acceptance և known limitations։ Planned CI-ը GitHub Actions է. Phase A-ում executable workflow չի ստեղծվում։ Հատուկ թեստեր՝ duplicate payment webhook, timeout/unknown result, crash after confirmation, outbox failure, out-of-order event, concurrent quota, revoked membership, malware scanner down, AI/Redis/PostgreSQL/worker outage, expired download, prompt injection, cross-tenant context, backup restore և accessibility։

| Area | Readiness | Գործող gate |
| --- | --- | --- |
| Business/Product/Domain/Shared Platform | OWNER_APPROVED_PHASE_A | pilot evidence-ը բաց է |
| Identity/Authorization/Security/Data/API/Financial/AI | DOCUMENTED_WITH_VALIDATION | EV-01–07, 10–12, 14–15, threat/contract tests |
| Infrastructure/Design/Testing/Engineering governance | PLANNED | EV-08–09, 17–19, Phase B authorization |
| Documentation | OWNER_APPROVED_PHASE_A_WITH_SCOPED_OPEN_ITEMS | Pre-Launch պատմական հղումները և affected slice gate-երը մնում են բաց |
| External validation | PARTIALLY_PENDING | EV-01–20 ըստ affected scope-ի |
| Final owner sign-off | OWNER_APPROVED · 2026-11-30 | Baseline v1.0 և PA-01, ոչ Phase B/C |

Phase A-ի ներքին պլանավորումն ու PA-01-ը owner-ի կողմից հաստատված են։ Արտաքին critical blocker-ները մնում են բաց իրենց affected implementation և launch scope-երում. Paid Pilot-ը BLOCKED է, Public Launch-ը NOT_READY, Phase B/C-ը NOT_GRANTED։
