# ADR-013 — Platform PostgreSQL-ի ֆիզիկական schema ownership

**Որոշում:** `MA-DEC-012` · **Կարգավիճակ:** `OWNER_APPROVED / IMPLEMENTATION_BLOCKED_BY_INC-DB-001` · **Ամսաթիվ:** 2026-12-02 · **Հիմք:** owner-ի 2026-12-02 վերջնական թույլտվությունը, [SP-DEC-003 և DO-R01–12](DECISION_REGISTER_HY.md), [կանոնական owner inventory](DATA_AND_CONTRACTS_HY.md)։ Մեկ PostgreSQL բազայում 20 ֆիզիկական schema, յուրաքանչյուրը առանձին `NOLOGIN` սեփականատեր role-ով, հաստատված ճարտարապետություն է։ Սա production migration-ի կամ business model-ի թույլտվություն չէ։

## Որոշում

Մեկ Platform PostgreSQL database-ի ներսում յուրաքանչյուր հաստատված տրամաբանական owner ստանում է մեկ նույնանուն կամ հստակ համարժեք ֆիզիկական schema։ Schema-ն namespace և grant սահման է, ոչ ինքնուրույն database կամ service։ Entity-ի authoritative owner-ը մնում է կանոնական փաստաթղթի owner-ը. schema-ն չի փոխում public contract-ը, server authorization-ը կամ transaction ownership-ը։ Առանձին Pre-Launch PostgreSQL/Prisma-ն այս քարտեզի մաս չէ։

| Տրամաբանական owner   | Ֆիզիկական schema       | Պատասխանատու module                         | Սահման և թույլատրված փոխազդեցություն                                                                                                                |
| -------------------- | ---------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Marketplace          | `marketplace`          | `packages/domains/marketplace`              | Seller commerce/order/entitlement write միայն owner-ի command-ով. Identity, Verification, Payments և Ledger փաստերը՝ public contract/projection-ով։ |
| Professional Network | `professional_network` | `packages/domains/professional-network`     | Profile/CV/job/application write միայն owner-ի command-ով. private CV-ն ուրիշ module-ի ուղիղ query չէ։                                              |
| Messenger            | `messenger`            | `packages/domains/messenger`                | Conversation/message/translation state write միայն owner-ի command-ով. AI usage-ը AI Gateway-ինն է։                                                 |
| Custom AI            | `custom_ai`            | `packages/domains/custom-ai`                | AI conversation/run/message write միայն owner-ի command-ով. provider usage/cost-ը AI Gateway-ինն է։                                                 |
| Identity             | `identity`             | `packages/shared-platform/identity`         | Account/credential/session write միայն Identity-ով. մյուսները օգտագործում են authenticated principal contract։                                      |
| Organizations        | `organizations`        | `packages/shared-platform/organizations`    | Workspace/membership/invitation write միայն owner-ով. մյուսները ստուգում են membership contract-ը։                                                  |
| Authorization        | `authorization`        | `packages/shared-platform/authorization`    | Role/policy/assignment write միայն owner-ով. API/worker-ը օգտագործում է resource decision contract։                                                 |
| Verification         | `verification`         | `packages/shared-platform/verification`     | Eligibility/case write միայն owner-ով. Marketplace/Payments-ը ստանում են scoped status։                                                             |
| Billing              | `billing`              | `packages/shared-platform/billing`          | Plan/quota/reservation write միայն owner-ով. admission/settlement՝ public contract-ով։                                                              |
| Payments             | `payments`             | `packages/shared-platform/payments`         | Provider attempt/refund/payout write միայն owner-ով. այլ domain-ը ստանում է verified state։                                                         |
| Ledger               | `financial_ledger`     | `packages/shared-platform/ledger`           | Journal/entry/reconciliation write միայն Ledger-ով, balanced append/correction contract-ով։                                                         |
| Storage              | `storage`              | `packages/shared-platform/storage`          | File/scan/grant write միայն owner-ով. հասանելիությունը՝ authorized delivery contract-ով։                                                            |
| Notifications        | `notifications`        | `packages/shared-platform/notifications`    | Preference/delivery write միայն owner-ով. domain event-ը command-ի փոխարինիչ չէ։                                                                    |
| AI Gateway           | `ai_gateway`           | `packages/shared-platform/ai-gateway`       | Provider request/usage/cost write միայն owner-ով. Messenger/Custom AI-ն ստանում են metered result։                                                  |
| Search               | `search`               | `packages/shared-platform/search`           | Միայն rebuildable projection/index state. աղբյուր domain-ի authoritative row չի փոխում։                                                             |
| Trust & Safety       | `trust_safety`         | `packages/shared-platform/trust-safety`     | Report/moderation/appeal write միայն owner-ով. domain action՝ public contract-ով։                                                                   |
| Audit                | `audit`                | `packages/shared-platform/audit`            | Append-only evidence. application-ին destructive write չի տրվում։                                                                                   |
| Admin Operations     | `admin_operations`     | `packages/shared-platform/admin-operations` | Scoped task/approval write. ընդհանուր admin access չի ենթադրվում։                                                                                   |
| Support              | `support`              | `packages/shared-platform/support`          | Ticket/escalation write. ուրիշ owner-ի private records՝ scoped contract-ով։                                                                         |
| Configuration        | `platform_config`      | `packages/shared-platform/configuration`    | Versioned flag/capability policy write միայն owner-ով։                                                                                              |

## Այլընտրանքներ և հետևանքներ

- Մեկ `public` schema՝ մերժված. grant/owner audit-ը խառնում է և namespace սահման չի տալիս։
- 4 domain schema + մեկ shared schema՝ մերժված. 16 տարբեր shared authoritative owner-ների privilege separation-ը կորում է։
- 20 schema ընտրությունը **owner-ի բացահայտ ուղղությունից և կանոնական 20 owner inventory-ից է**, ոչ ավտոմատ եզրակացություն։ Ավելի շատ migration/grant աշխատանք և Prisma `schemas`/`@@schema` mapping է պահանջում։

Schema ownership-ը տրվում է առանձին `NOLOGIN` role-ի յուրաքանչյուր schema-ի համար (`mdz_owner_<schema>`), ոչ application runtime-ին։ Անունները վերջնականացվում են [ADR-014](ADR-014-PLATFORM-DB-ROLES-AND-CROSS-DOMAIN_ENFORCEMENT_HY.md)-ում։ Runtime access-ը **չի** բխում schema անունից. այն պահանջում է ստուգված GRANT և owner-ի public contract։ Cross-schema foreign key-ը կամ ուղիղ write-ը լռելյայն չի թույլատրվում. անհրաժեշտության դեպքում առանձին owner review/ADR է պահանջվում։ `search_path`-ը չի ներառում անվստահելի schema, իսկ query/migration-ը schema-qualified է։

## Ընդունում և արգելակ

EV-11-ը պետք է ապացուցի Prisma 7.10.1-ի 20-schema datasource validation/client generation-ը, առնվազն երկու դատարկ synthetic schema-ով migration/permission replay-ը, ownership catalog-ը և cross-owner denial-ը։ Ոչ մի business table չի ստեղծվում։ Այս ADR-ը **ֆիզիկական schema ստեղծելու հրահանգ չէ**։ [ADR-014-ի Option C-ն](ADR-014-PLATFORM-DB-ROLES-AND-CROSS-DOMAIN_ENFORCEMENT_HY.md) հաստատված է, իսկ բաց production credential incident-ը դեռ արգելակում է DB implementation-ը։
