# Ճարտարապետական հաշտեցման մատյան

**ID:** MA-LEDGER-001 · **Տարբերակ:** 1.0 · **Կարգավիճակ:** Phase A աշխատանքային ապացույց · **Իրավասություն:** պատվիրակված պլանավորում · **Ամսաթիվ:** 2026-11-30

## Հայտնաբերում

Repository root՝ `D:/Meduzellar.com`։ Branch՝ `feat/pre-launch-json-waitlist`։ Սկզբնական `git status --short`՝ դատարկ։ `rg --files --hidden`-ով հաշվառվել է 236 ուղի՝ ներառյալ հավելվածի կոդը, թեստերը, lockfile-ները և օրինակային environment ֆայլերը։ `.git/`, `node_modules/`, binary assets և cache-երը բովանդակությամբ չեն ուսումնասիրվել։ Գաղտնի միջավայրերի արժեքներ չեն կարդացվել։ Առկա են root և `apps/pre-launch` առանձին npm lockfile-ներ, root pnpm lockfile, `.github` template/Dependabot, `.cursor` 18 կանոն, `.agents` skill/catalog/system, և արդեն կառուցված Pre-Launch հավելված։ Այն Meduzellar Platform-ի Phase B իրականացում չէ։

Ինվենտարի նշումները տարբերում են 15 ֆայլի բովանդակային ընթերցումը (`CONTENT`), 17 domain ֆայլի որոնողական վերանայումը (`SEARCHED`) և մնացածների ուղի/տեսակով հաշվառումը (`INDEXED`)։ Սա ամբողջ 236 սկզբնական ֆայլերի տող առ տող աուդիտ չէ. չստուգված բովանդակությունը մնում է բաց Phase A խորքային վերանայման աշխատանք։

Ստուգվել են root governance-ը, README/BRIEF/PLATFORM_SPECIFICATION, root TECH_CARD/01-ARCHITECTURE, բոլոր չորս դոմենների master/finalization/handoff/alignment/sign-off փաստաթղթերի անվանումներն ու որոշման տողերը, Pre-Launch հաստատման գրառումը և Agent-system որոշումները։ Յուրաքանչյուր ուղու առանձին հաշվառումը պահվում է [ինվենտարում](REPOSITORY_INVENTORY.csv)։ Բովանդակության մանրամասն վերանայման աստիճանը նշված է այնտեղ. `INDEXED` չի նշանակում ամբողջական տող առ տող ընթերցում։

## Հակասություններ և լուծումներ

| ID | Աղբյուրներ և բառացի հակադրություն | Դաս / որոշում | Գործողություն և ազդեցություն |
| --- | --- | --- | --- |
| RC-01 | `docs/PLATFORM_SPECIFICATION.md` §3՝ «Ընդհանուր AI չատը սկզբնական թողարկման մեջ» դուրս; `docs/custom-ai/ADR-012...`՝ domain text-first P0, platform placement բաց; այս հանձնարարություն §12՝ AI conversations P0 | Նախկին աշխատանքային բնութագիր՝ դաս 5-ից ցածր, domain owner sign-off՝ դաս 5, ներկա բացահայտ owner task՝ դաս 3 | Նոր platform baseline-ում AI chat P0։ Նախկին բնութագիրը պատմական աշխատանքային աղբյուր է. չի խմբագրվում որպես իբր նախկինում հաստատված։ AI provider/privacy ապացույցը առանձին gate է։ |
| RC-02 | `docs/PLATFORM_SPECIFICATION.md` §5՝ «Office կամ User» որպես գրանցման հաշվի տեսակ; այս հանձնարարություն §17՝ «Single Identity + Personal and Organization Workspaces» | Աշխատանքային փաստաթուղթ ընդդեմ owner task | Մեկ անձնական identity, Office = organization workspace։ Հին onboarding UI-ի ճշգրիտ ձևը փոխարինված է։ |
| RC-03 | `docs/BRIEF.md` §4՝ stack/լեզուներ չորոշված; այս հանձնարարություն §30/34՝ տեխնոլոգիական և երեք լեզուների ուղղություն | Հին working brief ընդդեմ owner task | Stack ուղղությունը `DELEGATED_APPROVED`, version/provider feasibility՝ `VALIDATION_REQUIRED`։ BRIEF-ը շարունակում է մնալ պատմական աշխատանքային նկարագրություն։ |
| RC-04 | `docs/TECH_CARD.md` և `docs/01-ARCHITECTURE.md` վերնագրերը Pre-Launch-ինն են, մինչ domain handoff-երը սպասում են ընդհանուր Platform քարտի | Pre-Launch-ի հաստատված դաս 4, Platform-ի նոր պատվիրակված scope | Root ֆայլերում հստակ բաժանել երկու անկախ baseline. Pre-Launch-ը չի վերագրվում, Platform-ը ավելացվում է Phase A որոշմամբ։ |
| RC-05 | Marketplace/Network/Messenger/AI handoff-երում Redis/BullMQ, ownership և topology `pending`; նոր §13–26-ում logical որոշումները ընտրված են | Domain proposals ընդդեմ owner task | Handoff-երը պահպանվում են պատմական dependency record։ Նոր shared որոշումների մատյանը լուծում է logical մակարդակը, vendor/capacity/physical schema-ն մնում է բաց։ |
| RC-06 | `README.md` tagline՝ “Connecting People, Technology & Opportunities”, նոր brand slogan՝ “Engineering the Future” | Երկուսն էլ owner scope; ներկա հանձնարարությունն ավելի նոր բացահայտ որոշում է | README-ում նշել նոր երկարաժամկետ slogan-ը, պահպանել նախորդ tagline-ը որպես պատմական positioning։ |
| RC-07 | `.agents/system/PHASE_STATUS.md` նշում է ավարտված Agent-system Phase 3C; Platform-ը `Concept & Planning` | Տարբեր շրջանակներ, իրական հակասություն չկա | Չփոխել Agent-system պատմությունը. Platform Phase A-ը պահել առանձին status-ում։ |

Անվտանգության կոնֆլիկտ չի լուծվել անվտանգության պահանջը թուլացնելով։ Հաստատված Pre-Launch, Marketplace ADR-009, Messenger ADR-010, Network ADR-011 և AI ADR-012 որոշումները մնում են իրենց սկզբնական շրջանակում։ Նոր որոշումները չեն ձևացնում, թե բոլոր նախկին domain վերջնականացման փաստաթղթերը հետադարձ ուժով հաստատվել են։

## Ֆայլային գործողությունների մատրիցա

| Ուղի / խումբ | Գործողություն | Պատճառ | Որոշում | Ռիսկ |
| --- | --- | --- | --- | --- |
| `README.md`, `docs/README.md`, `AGENTS.md` | UPDATE | scope, քարտեզ և փուլերի հստակեցում | MA-DEC-001 | Միջին |
| `docs/TECH_CARD.md`, `docs/01-ARCHITECTURE.md` | UPDATE | Platform baseline՝ Pre-Launch սահմանը պահելով | MA-DEC-002 | Բարձր |
| `docs/architecture/*` | CREATE | միակ միասնական architecture, data/security/contracts/roadmap/validation | SP-DEC-001–010 | Միջին |
| `CLAUDE.md` | CREATE | գործիքից անկախ governance-ին հղվող Claude հրահանգ | MA-DEC-003 | Ցածր |
| Չորս domain-ի master/ADR/finalization/handoff | KEEP | հաստատված պատմություն և մանրամասներ | ADR-009–012 | Ցածր |
| `docs/PLATFORM_SPECIFICATION.md`, `docs/BRIEF.md` | SUPERSEDE (հղումով, առանց ջնջման) | հակասող աշխատանքային կետերը | RC-01–03 | Միջին |
| `apps/pre-launch/**`, `docs/pre-launch/**` | KEEP | անկախ հաստատված իրականացում | PL-A-2026-11-26 | Բարձր՝ փոփոխելու դեպքում |
| `docs/reference/**`, `.agents/**`, `.cursor/**` | KEEP/REVIEWED_OR_REFERENCE | ակտիվ governance-ը իմաստային ստուգված է, templates և inactive library-ն պատճառաբանված reference են. ապագա tool lifecycle-ը առանձին է | D-001–008, MA-AUDIT-001 | Ցածր |

`ARCHIVE` և `MERGE` ֆիզիկական գործողություններ չեն ընտրվել. պատմական նյութերը մնում են հասանելի։ [PA-01 ինվենտարը](REPOSITORY_INVENTORY.csv) այլևս relevant `REVIEW_REQUIRED` ուղի չունի. ապագա tool lifecycle-ի ստուգումը Phase B-ի առանձին աշխատանք է։
