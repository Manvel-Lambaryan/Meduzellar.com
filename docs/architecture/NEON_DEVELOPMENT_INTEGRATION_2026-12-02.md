# Neon PostgreSQL development ինտեգրում — 2026-12-02

**Լիազորում.** Սեփականատիրոջ 2026-12-02 հրահանգը թույլ է տալիս միայն Meduzellar Platform-ի PostgreSQL development ինտեգրումը և դրա տեղային ստուգումը։ Այս գրառումը չի թույլատրում production deployment կամ migration, B-01–B-12 գործառույթներ, Pre-Launch տվյալների փոփոխություն, commit կամ push։ Նախորդ [B-00 սահմանները](PHASE_B_AUTHORIZATION_2026-12-01.md) մնում են պատմական գրառում. այս հրահանգը միայն ստորև նկարագրված նեղ բացառիկ աշխատանքն է ավելացնում։

## Նախագիծ, ճյուղ և տվյալների սեփականություն

| Տարր | Ստուգված արժեք |
| --- | --- |
| Neon կազմակերպություն | `org-morning-glitter-86737100` |
| Neon նախագիծ | `Meduzellar.com` (`wild-shadow-71256418`), `aws-eu-central-1`, PostgreSQL 18 |
| Production ճյուղ | `production` (`br-rough-block-bg8crst9`), օգտագործվել է միայն metadata-ի ընթերցման և development ճյուղի ծնող լինելու համար |
| Development ճյուղ | `dev-meduzellar-integration-20261202` (`br-spring-queen-bgwocfcj`), production-ից **schema-only** պատճեն |
| Բազա | `neondb`, նույն անունը երկու ճյուղերում |
| Platform տվյալների owner | Դեռ չկա. B-00-ում business schema կամ տվյալներ չեն ավելացվել |

`neon init`-ը պահել է նախագծի և development ճյուղի հղումը անտեսված `.neon` ֆայլում։ `neon.ts`-ը հայտարարում է միայն լռելյայն PostgreSQL-ը և `auth: false`; լրացուցիչ ծառայություն, branch TTL կամ business schema չի սահմանում։ `neon config plan`-ը և development ճյուղին ուղղված `neon deploy`-ը հայտնել են `No changes`; production-ին ոչինչ չի կիրառվել։

## Կապի և անվտանգության պայմանագիր

`neon init` / `neon deploy`-ը անտեսված root `.env`-ում թարմացրել են միայն `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `NEON_BRANCH`, `NEON_BRANCH_ID`, `NEON_FUNCTION_HOST_SUFFIX` արժեքները։ Նախապես պահվել է անտեսված `.env.before-neon-dev-20261202` պատճենը։ Ծրագրային համեմատությունը ցույց է տվել՝ մնացած փոփոխականներից **ոչ մեկը չի փոխվել և չի ավելացվել**։ Միացման գաղտնաբառը source, փաստաթղթեր կամ հրամանների output չի գրվել։

`DATABASE_URL`-ը pooled hostname ունի և նախատեսված է API-ի սովորական հարցումների համար։ `DATABASE_URL_UNPOOLED`-ը նույն բազայի direct hostname-ն է. այն պահվում է ապագա Prisma CLI/migration աշխատանքի համար։ [Neon-ի pooling ուղեցույցը](https://neon.com/docs/connect/connection-pooling) direct կապ է պահանջում migrations-ի և session state օգտագործող գործողությունների համար։ Այս առաջադրանքում migration չի կատարվել։

NestJS API-ի միակ public contract-ը մնում է `GET /health`՝ հաջողության դեպքում `{"status":"ok"}`։ Երբ `DATABASE_URL` կա, health handler-ը server-side `SELECT 1` է կատարում `pg`-ի փոքր pool-ով. անհասանելի բազան տալիս է HTTP 503 և ընդհանուր սխալ՝ առանց credential-ի կամ driver-ի սխալի բացահայտման։ `DATABASE_URL`-ի բացակայության դեպքում B-00 տեղային foundation-ի health-ը շարունակում է աշխատել առանց provider-ի։ Web-ը և worker-ը բազայի credential չեն ստանում code-level import-ով, իսկ Pre-Launch-ի Prisma schema-ն և բազան չեն փոխվել։

## Prisma ճարտարապետության համատեղելիություն

Հաստատված Platform ուղղությունը PostgreSQL + Prisma է, սակայն Platform-ի համար դեռ Prisma schema, migration, ընտրված Prisma major կամ client չկա։ `pg@8.23.1`-ը ներկայում միայն NestJS infrastructure health probe-ի driver-ն է. այն business persistence-ի ORM ընտրություն չի փոխում։ [Prisma-ի պաշտոնական supported databases ցանկը](https://www.prisma.io/docs/orm/reference/supported-databases) ներառում է PostgreSQL 18-ը և Neon-ը։ [Prisma ORM v7-ի PostgreSQL ուղեցույցը](https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/postgresql) long-running Node-ի համար նկարագրում է `@prisma/adapter-pg`-ը և pooled runtime/direct CLI կապերի տարբերությունը։ Այդ ուղեցույցը հիմնավորում է այս միջավայրի տեխնիկական համատեղելիությունը, բայց **Prisma client-ի գործնական փորձարկում չի կատարվել**. դրա համար պետք է առանձին լիազորված schema և version որոշում։ EV-11-ի multi-schema/permissions/migration ապացույցը բաց է մնում։

## Փաստացի ստուգումներ և սահմաններ

| Ստուգում | Արդյունք |
| --- | --- |
| CLI OAuth profile | `DEFAULT`, `auth: oauth`, `scope: account`, `file: ok`; project metadata հարցումը հաջողվել է |
| Development branch | Schema-only ճյուղը ստեղծվել է, `neondb`-ն հաստատվել է CLI-ով |
| Environment | Միայն վերը թվարկված հինգ Neon key-ն է փոխվել/ավելացել |
| PostgreSQL | API workspace-ից read-only `SELECT current_database(), 1` → `neondb`, `1` |
| API, իրական development DB | Տեղային `GET /health` → HTTP 200, `{"status":"ok"}` |
| API, անհասանելի տեղային DB հասցե | Տեղային `GET /health` → HTTP 503, generic `REQUEST_FAILED`; գաղտնիք չի բացվել |
| MCP | Codex-ի համար նախագծով սահմանափակված OAuth URL-ը գրվել է project և user config-ներում. առանձին `codex mcp login Neon`-ը հաջողվել է։ `codex mcp list`-ը դեռ ցուցադրում է `Auth Unknown`, իսկ ընթացիկ tool session-ում Neon MCP query գործիք չի հայտնվել. MCP-ով տվյալների հարցում չի հաստատվել |
| Prisma runtime | Չի փորձարկվել. Platform schema/client դեռ գոյություն չունեն |

Առաջին API startup-ը բախվել է արդեն զբաղված `127.0.0.1:4100` պորտին. ստուգումը հաջողվել է 4101 պորտով, անհասանելի DB-ի փորձը՝ 4102-ով։ Փորձարկման երկու API գործընթացներն էլ կանգնեցվել են։ `pg`-ը զգուշացրել է, որ ապագա major-ում `sslmode=require`-ի semantics-ը կփոխվի. ընթացիկ `pg` տարբերակը այն վերաբերվում է որպես `verify-full`։ Հաջորդ driver major-ի ընդունման ժամանակ TLS hostname/certificate ստուգումը պետք է առանձին վերահաստատել։

## Վերջնական readiness ստուգում և հաջորդ սահման

2026-12-02-ի լրացուցիչ audit-ում `codex mcp login Neon`-ը առանձին OAuth handshake-ով հայտնել է `Successfully logged in to MCP server 'Neon'`։ Սա MCP authentication-ի ապացույցն է. ընթացիկ գործիքների ցանկում MCP query գործիք չի հայտնվել, ուստի MCP-ով տվյալների հարցման հաջողություն չի պնդվում։ CLI account OAuth-ը առանձին ստուգվել է profile և branch metadata հրամաններով։

`DATABASE_URL`-ի branch ID-ն և pooled hostname-ը համընկել են միայն development ճյուղի endpoint-ի հետ։ `DATABASE_URL_UNPOOLED`-ը նույն բազայի direct hostname-ն է։ API-ի նոր `readDatabaseUrl`-ը մերժում է սխալ URL-ը, պահանջում է URL, երբ Neon branch-ը կապակցված է, և Neon hostname-ի համար `sslmode=require`-ը runtime-ում վերածում է `verify-full`-ի՝ առանց `.env`-ի փոփոխության։ TLSv1.3 client socket-ը ստուգվել է որպես encrypted և certificate-authorized։ `pg_stat_ssl`-ը վերադարձրել է `ssl=false`, ուստի այդ PostgreSQL view-ից ներքին proxy→compute հատվածի TLS եզրակացություն չի արվում։

DB URL-ի բացակայությունը production process-ի համար նույնպես startup սխալ է, մինչ B-00-ի առանց provider-ի տեղային smoke-ը շարունակում է թույլատրված մնալ։ Development-ի live endpoint-ը `-pooler` hostname ունի, API-ի `pg.Pool`-ը սահմանափակված է երկու կապով։ Neon compute metadata-ն միաժամանակ հայտնում է `pooler_enabled=false`, թեև pooled hostname-ը տրամադրված է և դրանով հարցումը հաջողվել է. ներքին PgBouncer վիճակը այս ստուգմամբ չի չափվել։

Health ծառայության իրական development query-ից հետո pool-ի `totalCount=1`, `idleCount=1`, իսկ `onModuleDestroy()`-ից հետո `poolClosed=true` էր։ Խստացված կազմաձևով HTTP `/health`-ը վերադարձրել է 200, անհասանելի տեղային DB հասցեով՝ 503 և ընդհանուր `REQUEST_FAILED`։ Սխալ DB URL-ը startup-ում մերժվել է ընդհանուր `Invalid DATABASE_URL` հաղորդագրությամբ։ Վերջնական web build-ի 343 ֆայլերում development DB-ի ամբողջ URL-ը կամ hostname-ը չի գտնվել։ Production branch-ի `updated_at`-ը մնացել է `2026-12-02T07:33:52Z`, `written_data_bytes=0`; Pre-Launch-ի DB/schema հրաման չի կատարվել։

Վերջնական ստուգումները՝ `npm.cmd run format:check`, `lint`, `typecheck`, `boundaries`, `build`՝ անցած; `npm.cmd run test`՝ 2 Jest suite / 6 test և 3 boundary test անցած; `pnpm.cmd audit --prod --audit-level critical`՝ `No known vulnerabilities found`։ `git diff --check` անցել է միայն Windows line-ending զգուշացումներով։

Հաջորդ [Prisma database foundation փաթեթը](DATABASE_FOUNDATION_NEXT_PACKAGE_HY.md) հետագայում առանձին լիազորվել է, սակայն [նախապայմանների ստուգումը](DATABASE_FOUNDATION_AUTHORIZATION_GATE_2026-12-02_HY.md) դեռ արգելափակում է schema/migration/runtime իրականացումը։ Այս զարգացման կապի արձանագրությունը չի հավաստում այդ հետագա իրականացումը։

**Հետագա անվտանգության ուղղում.** Այս գրառման սկզբնական dev `neondb_owner` password-ը հայտնվել է tool output-ում և նույնն է եղել production branch-ի սկզբնական password-ին։ [INC-DB-001](DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md)-ում dev password-ը փոխվել է, local runtime-ը անցել է `mdz_api_runtime` read-only role-ին, սակայն production-ի բացահայտված credential-ը դեռ վավեր է։ Սկզբնական կապի/TLS ապացույցները պատմական են. incident status-ը որոշվում է նոր գրառումով։
