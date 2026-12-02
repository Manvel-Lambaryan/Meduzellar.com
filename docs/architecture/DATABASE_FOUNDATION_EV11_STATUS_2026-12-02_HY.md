# EV-11 և Database Foundation — 2026-12-02 փաստացի վիճակ

**Կարգավիճակ:** `NOT_EXECUTED / BLOCKED_BY_INC-DB-001`։ Սա կատարված փորձարկման հաշվետվություն չէ։ Owner-ը լիազորել է EV-11-ը և Foundation-ի շարունակությունը միայն պարտադիր gate-երից հետո։ [INC-DB-001](DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md)-ի production credential-ը դեռ վավեր է. բոլոր production սպառողներն ու դրանց secret update ուղին չեն հաստատվել։ Հետևաբար disposable branch/database չի ստեղծվել, Prisma փաթեթ չի տեղադրվել, schema/role/migration չի կիրառվել։

## Տարբերակի նախնական ստուգում

2026-12-02-ին npm registry metadata-ի `npm view`-ը հաստատել է `prisma`, `@prisma/client` և `@prisma/adapter-pg` **7.10.1** հրապարակված տարբերակները։ CLI և Client-ի Node engine-ը `^20.19 || ^22.12 || >=24.0` է, Client-ի TypeScript peer-ը՝ `>=5.4.0`, adapter-ը կախված է `pg ^8.16.3`-ից։ Տեղային Node `22.22.2`, TypeScript `5.9.3`, `pg 8.23.1`, pnpm `11.14.0` թվային պահանջները բավարարում են։ [Prisma v7 system requirements](https://www.prisma.io/docs/orm/v7/reference/system-requirements), [multi-schema](https://docs.prisma.io/docs/orm/prisma-schema/data-model/multi-schema), [NestJS v7](https://www.prisma.io/docs/guides/v7/frameworks/nestjs) և [v7 upgrade](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7) փաստաթղթերը աջակցում են ուղղությանը։ [7.10.1 release](https://github.com/prisma/orm/releases) նշում է transaction bug fix և dependency security updates։ Սա **չի հավաստում** installed dependency tree-ի advisory-free լինելը։

Ներկա `apps/api`-ն `tsc`/`NodeNext` է, package-ում `type: module` չկա. Prisma v7-ի ESM generated client-ի և NestJS-ի իրական import/build/runtime համատեղելիությունը դեռ չի ստուգվել։ PostgreSQL 18/Neon pooled runtime, direct migration, TLS և Prisma adapter-ի համատեղ աշխատանքը նույնպես միայն փաստաթղթային թեկնածու է։ Prisma 8 release candidate չի ընտրվել։

## Չկատարված պարտադիր EV-11 մատրիցա

| Խումբ                                                                                                                                                        | Վիճակ        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ |
| 20-schema validate, client generate, NestJS runtime/ESM                                                                                                      | NOT EXECUTED |
| Owner-scoped credentials, lazy/reused pools, concurrent initialization, aggregate budget, timeout/exhaustion/shutdown, actual connection/performance metrics | NOT EXECUTED |
| Pooled runtime, direct migration, TLS certificate verification, isolated disposable test և distinct shadow database                                          | NOT EXECUTED |
| Migration SQL generation/review/replay/history/failure recovery/drift                                                                                        | NOT EXECUTED |
| Owner-local commit/rollback, synthetic fixtures, durable outbox/inbox contract feasibility                                                                   | NOT EXECUTED |
| Unauthorized cross-owner SELECT/INSERT/UPDATE/DELETE, `SET ROLE`, DDL, role membership և default grants                                                      | NOT EXECUTED |
| Connection failure և credential redaction negative tests                                                                                                     | NOT EXECUTED |

**Connection budget:** նախագծային պարտադիր անհավասարությունն է `API replicas × Σ(active owner pool maxima) + Worker processes × Σ(active worker pool maxima) + migration/direct connections + operational reserve ≤ verified Neon usable connection limit`։ Ոչ մի թիվ չի հայտարարվում հաստատված. 1–2 connection/ակտիվ owner-ը միայն tuning թեկնածու է։ Իրական pool creation/reuse/usage և Neon limit չեն չափվել։

**Հաջորդ gate:** վերահսկվող production credential rotation, հնի մերժում, բոլոր verified dependency-ների շարունակականության ստուգում և incident closure, ապա միայն schema-only/disposable non-production EV-11։ EV-11-ի բոլոր պարտադիր չափանիշները հաջող անցնելուց հետո արդեն լիազորված Foundation-ը կարող է շարունակվել առանց նոր routine approval-ի, բայց B-00-ի չանցած պարտադիր gate-ը չի շրջանցվում։ Production migration, business table, B-01, deployment և Pre-Launch փոփոխություն այս փաթեթում չկան։
