# Network ↔ Messenger ինտեգրացիա. Phase 01–11

Վիճակ. development only։ Migration-ներ՝ outbox lease (`20261230000100`), block revision (`20261231000100`), relationships և restriction (`20261231000200`), կամուրջի խստացում (`20261231000300`), կիսված post (`20261231000400`), Network համաձայնություն և ծանուցումներ (`20261231000500`)։
Decision register-ում համար դեռ չի տրվել (կտրվի merge-ի ժամանակ, որ AI ճյուղի համարների հետ չբախվի)։
§2–5-ը նկարագրում են հիմքը, §6–10-ը՝ կանոնները, §11–16-ը՝ Phase 02.2 + 03 + 05 + 06-ը, §18–22-ը՝ Phase 07–11-ը, §17-ը՝ մնացած աշխատանքը։
Անգլերեն՝ [վերջնական հաշվետվությունը](NETWORK_MESSENGER_FINAL_REPORT_2026-12-31.md) և [handoff-ները](NETWORK_MESSENGER_HANDOFFS_2026-12-31.md)։

## 1. Սեփականատիրոջ որոշում (2026-12-31, Option C)

| Գործողություն     | Ազդում է                         | Չի անում                             |
| ----------------- | -------------------------------- | ------------------------------------ |
| Block user        | ամբողջ հարթակ, երկու ուղղությամբ | —                                    |
| Restrict messages | միայն գրելը                      | Network-ի տեսանելիությունը չի փոխում |
| Mute              | ծանուցումները                    | իրավունք չի փոխում                   |
| Hide posts        | Feed-ի ցուցադրությունը           | գրելը չի փակում                      |
| Unfollow          | կապը հանվում է                   | block չէ                             |

Ոչ մեկը ավտոմատ չի ջնջում հաղորդագրություններ, կապեր կամ տվյալներ։ Unblock-ը նախկին կապերը ինքնաբերաբար չի վերականգնում և չի ենթադրվում, որ վերականգնում է։

## 2. Պայմանագրեր և սեփականություն

- `contracts/identity.ts`. անձը = Identity account։ Office-ը առանձին subject է և չի սպասարկվում։ Viewer-ը ստեղծվում է միայն սերվերում ստուգված account-ից։
- `contracts/blocking.ts`. `BlockingSource` (`blockStates`, `currentRevision`), `checkBlocking` (մինչև 100), `clearedAccounts` (100-ական խմբաքանակներ)։ Թերի, կրկնվող, օտար viewer-ի, ուշացած կամ հին պատասխանը մերժվում է ամբողջությամբ։ `unknown` = `blocked`։ Block-ի ուղղությունը և ցուցակը դուրս չեն գալիս։
- Տվյալի միակ սեփականատերը Messenger-ն է. `messenger.block` և `messenger.block_revision`։ Provider-ը `BlockingModule`-ն է (`messenger/public.ts`), և աշխատում է նույնիսկ անջատված Messenger-ով։
- Կախվածություն. Messenger → contracts ← Feed։ Feed-ը import է անում միայն `BlockingModule`-ի հանրային մուտքը և contract-ը։

## 3. Block revision

- Մեկ հաշվիչ ամեն account-ի համար։ DB trigger-ը block-ի INSERT/UPDATE/DELETE-ի նույն transaction-ում բարձրացնում է **երկու** կողմի հաշվիչը։ Runtime role-ը միայն կարդում է։ Rollback-ը հաշվիչը չի փոխում։
- Հաշվիչը միայն աճում է և չի ջնջվում։ Տող չկա = 0։
- Արժեքը `viewer:n` է, այսինքն մի viewer-ի որոշումը մյուսի համար չի կարող օգտագործվել։
- Որոշումը և revision-ը կարդացվում են մեկ SQL statement-ով։
- Session revision-ները չեն փոխվել։

## 4. Համաչափության երաշխիքներ

- `send`, `edit`, նոր conversation, reaction ավելացնել, pin. block-ը ստուգվում է գրելու transaction-ի ներսում, երկու profile տողը `FOR SHARE` պահելով։ `setBlock`-ը նույն տողերը պահում է `FOR UPDATE`։ Ուստի մինչև գրելը commit եղած block-ը մերժում է գրելը, իսկ ընթացքում եկողը սպասում է։ Նույն զույգի գրողները իրար չեն սպասեցնում։ Գլոբալ lock չկա։
- Block-ից առաջ commit եղած հաղորդագրությունը մնում է և կարող է դեռ առաքվել outbox-ից (պատմությունը պահպանվում է)։
- Զանգ. հրավերից հետո block-ը ստուգվում է նորից, մրցակցության դեպքում զանգը չեղարկվում է մինչև `call.incoming`-ը։
- Զանգի պատմության գրառումը միակ գրությունն է, որ block չի ստուգում (արդեն եղած զանգի փաստ է)։
- Presence. block-ի պահին երկու կողմը ստանում են `presence.changed` offline, unblock-ի պահին՝ նորից հայտարարում։ Payload-ում block-ի մասին տվյալ չկա։ Սա best-effort է. իրավունքը ամեն անգամ հարցվում է սերվերում։
- Feed. block revision-ը մտնում է scope-ի revision-ի մեջ։ Հարցման ընթացքում փոփոխությունը recheck-ին տալիս է `STATE_CONFLICT`։ Recheck-ից հետո եկած block-ը այդ պատասխանի վրա չի ազդում։

## 5. Feed-ի ինտեգրացիա

- `blockedPeople`/`blockedOffices`-ը `AudienceResolver`-ում պարտադիր են։ Նախկին «բացակայություն = block չկա» բացը փակված է, `requireBlockFacts`-ը հանված է։
- `FeedPrivacy`-ն platform block-ը կիրառում է relationship snapshot-ի վրայից։ Անպատասխան դեպքում հարցումը մերժվում է (`DEPENDENCY_UNAVAILABLE`)։
- Իրական DB թեստով ստուգված է. ցուցակ, search, shared original, ուղիղ բացում, media, իրավունքներ, reaction։
- Ծանուցումները անցնում են նույն `privacy.scope`-ով։ Profile listing-ը և poll-ը block-ի HTTP թեստ ունեն (§14)։
- Runtime-ի կապումը նկարագրված է §11-ում։

## 6. Սեփականատիրոջ որոշումները (D01–D05)

- **D01.** Եղած Messenger block-երը համարվում են platform block։ Կրկնօրինակ գրառում չկա։
- **D02.** Block-ը հանում է follow-ները երկու ուղղությամբ, connection-ը և սպասող հարցումները, և արգելում նորերը։ Unblock-ը ոչինչ չի վերականգնում։ Պատմությունը մնում է։
- **D03.** Restrict messages-ը անկախ է. փակում է հաղորդագրությունը, voice-ը, կցորդները, զանգերը և Messenger reaction-ները։ Feed-ը, profile-ը, follow-ն և connection-ը չեն փոխվում։
- **D04.** Block-ից հետո նոր Seen չի առաքվում, նաև հերթում մնացածը։
- **D05.** Office account-ը կարող է block մասնակից լինել։ Office block-ը աշխատակիցներին չի փակում։ Չհաստատված mapping-ը fail closed է։

## 7. Relationships (սեփականատեր՝ `professional_network`)

- Աղյուսակներ. `follow`, `connection`, `connection_request`, `relationship_revision`։ Ավարտված կապերը չեն ջնջվում, նշվում են ավարտի պատճառով։
- Կոդ. `professional-network/relationships.service.ts`, հանրային մուտքը՝ `professional-network/public.ts`։
- API (`/api/v1/network`).
  - `GET relationships?ids=` (մինչև 100), `GET connections`, `GET connection-requests?direction=` (էջը՝ 50)։
  - `POST`/`DELETE relationships/:accountId/follow`։
  - `POST`/`DELETE relationships/:accountId/connection-request`, `POST …/accept`, `POST …/decline`։
  - `DELETE relationships/:accountId/connection`։
- Կանոններ. accept = connection + երկու follow։ Unfollow-ը connection-ը պահում է։ Remove connection-ը follow-ները պահում է։ Հակադարձ հարցումը ավտոմատ չի ընդունվում (`STATE_CONFLICT`)։
- Գրությունները serialized են զույգի advisory lock-ով։ Rate limit՝ 60/րոպե մեկ account-ի համար, Redis-ում (Identity `RateLimits`), ընդհանուր բոլոր instance-ների համար։ Redis-ը անհասանելի լինելիս փոփոխությունը մերժվում է (`DEPENDENCY_UNAVAILABLE`)։
- Ամեն փոփոխություն բարձրացնում է երկու կողմի relationship revision-ը։

## 8. Module-ների միջև DB պայմանագիր (**պահանջում է մարդու security review, ADR-014**)

- `messenger.block`-ի `AFTER INSERT` trigger-ը նույն transaction-ում կանչում է `professional_network.sever_pair`-ը (`SECURITY DEFINER`)։ Ուստի block-ը և կապերի հեռացումը commit կամ rollback են լինում միասին։
- `mdz_owner_messenger`-ը ստանում է `EXECUTE` միայն `lock_pair`/`sever_pair`-ի վրա, `mdz_owner_professional_network`-ը՝ միայն `messenger.pair_blocked`-ի վրա։ Աղյուսակների ուղիղ հասանելիություն չի տրվում։
- `20261231000300`. բոլոր 8 ֆունկցիայի `search_path = pg_catalog, pg_temp`, `sever_pair`-ը ոչինչ չի անում առանց իրական block-ի, trigger-ը աշխատում է նաև block-ի զույգի `UPDATE`-ի վրա։
- Backstop trigger-ը մերժում է ակտիվ follow/connection/request գրելը block եղած զույգի համար։

## 9. Restrict messages

- `messenger.restriction`, API՝ `GET`/`POST messenger/restrictions`, `DELETE messenger/restrictions/:accountId`։
- Փակում է երկու ուղղությամբ նոր conversation-ը, ուղարկելը, edit-ը, կցորդը, voice-ը, զանգը, reaction-ը և typing-ը։ Պատմությունը մնում է։
- Յուրաքանչյուրը հանում է միայն իր restriction-ը։ Global unblock-ը այն չի հանում։
- Read receipt-ները և presence-ը restriction-ից չեն փոխվում։
- Ընթացիկ զանգը ավարտում է controller-ը. ձախողման դեպքում client-ը ստանում է սխալ և պետք է կրկնի (relay retry չկա)։

## 10. Read receipts block-ի ժամանակ

- Private read դիրքը և unread հաշիվը թարմացվում են, shared (Seen) դիրքը՝ ոչ։ Relay-ը առաքման պահին նորից է ստուգում։
- Մինչև block-ը commit եղած Seen-ը մնում է պատմության մեջ։
- Block-ի ընթացքի `delivered` դիրքը recovery-ով դեռ երևում է. ճնշվում է միայն real-time առաքումը։
- Unblock-ից **հետո** կատարված նոր ընթերցումը high-water mark է, այսինքն ծածկում է նաև ավելի հին հաղորդագրությունները։

## 11. Feed-ի runtime կապումը

- `feed/audience.ts` (`NetworkAudience`) → `feed/candidate-provider.ts` (`NetworkCandidateAccess`)։ Իրական Feed հարցումները անցնում են `candidate-access`-ով. ինտեգրացիայի թեստը փչացած պատասխանով ստուգում է, որ ոչինչ չի վերադարձվում։
- Հանրային audience-ը **candidate-առ-candidate** է (`feed/open-audience.ts`)։ 1000 identity-ի սահմանը և «վերջին հեղինակներ» պատուհանը հանված են։
- Մեկ կանչ՝ մինչև 100 account։ Թերի, հին, օտար կամ ձախողված պատասխանը հարցումը մերժում է։ Վերջում viewer-ի access revision-ը վերահաստատվում է։
- Սահմաններ. էջը՝ մինչև 100, search candidate budget՝ 500, մեկ read-ում մինչև 10 candidate խմբաքանակ (հետո շարունակության cursor, էջը կարող է դատարկ լինել), ranking-ը՝ մինչև 10 000 մարդ, cursor՝ 30 րոպե։
- Մեկ viewer-ի որոշումը ուրիշի համար չի cache արվում։
- Offices և memberships դատարկ են։ Poll-ի ընդհանուր հաշիվները block եղածների ձայները հաշվում են անանուն. սեփականատիրոջ որոշմամբ (D11) block-ը հաշիվները չի փոխում (§21)։

## 12. Չափումներ (մեկ local մեքենա, PostgreSQL 17, 5 կրկնությունների median)

SQL statement-ներ / ms, առանց `BEGIN`/`COMMIT`/`SET`։

| Տվյալ                   | Գործողություն | Առաջ          | Հիմա               |
| ----------------------- | ------------- | ------------- | ------------------ |
| 20 սեփական post         | Recommended   | 14 / 25       | 18 / 30            |
| 50 հեղինակ              | Recommended   | 18 / 30       | 28 / 35            |
| 50 follow + 50 connect  | Recommended   | 18 / 43       | 29 / 44            |
| 1500 follow             | Posts էջ      | 49 / 244      | 20 / 25            |
| 1500 follow             | Recommended   | 54 / 268      | 127 / 262          |
| 1500 follow             | Latest        | 50 / 214      | 21 / 27            |
| 3000 follow             | Search        | 50 / 211      | 21 / 55            |
| 1500 (թույլատրելի 1400) | լրիվ անցում   | 1000 հասանելի | 1400, 0 կրկնօրինակ |
| 3000 (թույլատրելի 2800) | լրիվ անցում   | 1000 հասանելի | 2800, 0 կրկնօրինակ |

Փոքր գրաֆներում հարցումների քանակը **աճել է**, մեծ գրաֆում Recommended-ը ավելի շատ statement է անում մոտավորապես նույն ժամանակում։

## 13. Profile, նավիգացիա և identity

- `GET /api/v1/network/people?ids=` (մինչև 100, անուններ) և `GET /api/v1/network/people/:accountId` (profile)։ Սեփականատեր՝ `apps/api/src/people` (կազմում է owner module-ների պատասխանները, սեփական աղյուսակ չունի)։
- `/network/profiles/<UUID>`-ը իրական էջ է, այլ id-ները մնում են sample։
- Message կոճակը `POST conversations` է (idempotent)։ Profile-ը դիտելը conversation չի ստեղծում։
- Messenger-ի person card-ից `View Network profile` հղումը բացում է profile-ը. ուղարկվող ֆայլերի դեպքում՝ նոր tab-ում։
- Professional summary-ն Network-ում երևում է միայն առանձին `shareInNetwork` համաձայնությամբ (D10, §21)։
- Rate limit. `networkLookup` 300/րոպե։

| Նույնացուցիչ    | Ինչ է                                  | Ով է որոշում              | Վիճակ                            |
| --------------- | -------------------------------------- | ------------------------- | -------------------------------- |
| Account         | `identity.account.id`                  | session (միայն սերվերում) | canonical անձը                   |
| User / person   | նույն `accountId`-ն                    | Identity                  | առանձին id չկա                   |
| Active identity | session-ի account-ը                    | Identity                  | acting-as չկա                    |
| Profile         | `messenger.profile` / `professional_*` | `accountId`-ով            | մեկը մեկ                         |
| Participant     | conversation-ի զույգի `accountId`      | Messenger                 | միայն private                    |
| Office (Feed)   | `officeId`                             | —                         | mapping չկա, fail closed         |
| Workspace       | `organizations.workspace.id`           | Organizations             | Feed-ում գործելու permission չկա |
| Organization    | `OFFICE` intent-ով account             | Identity                  | սովորական account                |

Frontend-ի ուղարկած id-ն երբեք իրավունքի ապացույց չէ։

## 14. Ստուգումներ

- `pnpm --filter @meduzellar/api test:integration:network` (38 HTTP թեստ, երկու API instance)։
- Browser. production web build, իրական API, `apps/web/e2e-integration/` (`network.mjs` 31 քայլ, `sharing.mjs` 20 քայլ, desktop/mobile, light/dark/midnight)։
- GStreamer-ի 6 թեստը այս մեքենայում չի անցնում։ Poster-ի raw RGBA կադրը նախկինում կարդացվում էր ֆայլի ուղով, և poster-ը լուռ չէր ստեղծվում։ Ուղղված է, unit թեստ կա (`poster-frame.test.ts`), **GStreamer-ով ամբողջ ուղին ստուգված չէ**։

## 15. Office և organization

- `OFFICE` intent-ով account-ը սովորական account է և block-վում է որպես այդպիսին։
- Workspace-ի permission աղյուսակը (MA-DEC-040) միայն կառավարումն է. Feed-ում office-ի անունից գործելու իրավունք չկա։ Subject-ը մնում է contract-only (`unknown` = `blocked`)։

## 16. Deployment-ի նախապայմաններ

Production-ը փակ է։ Մինչ որևէ deploy՝ migration-ները `20261230000100`, ապա `…0100`–`…0500` հերթով, Redis բոլոր API instance-ների համար, `PROFESSIONAL_PROFILE_ENABLED`, մարդու security review §8-ի վրա, GStreamer ստուգում։

## 17. Մնացած աշխատանք

| Խնդիր                                                         | Ով        | Առաջնահերթություն | Կախվածություն         |
| ------------------------------------------------------------- | --------- | ----------------- | --------------------- |
| `SECURITY DEFINER` և migration-ների մարդու review             | Shared    | Բարձր             | merge-ից առաջ         |
| Feed-ի փոփոխությունների review                                | dev-Artur | Բարձր             | merge-ից առաջ         |
| NM-D10-ի վերջնական համարը և AI ճյուղի հետ համաձայնեցումը      | dev-Rado  | Բարձր             | merge                 |
| Office identity mapping և acting permission                   | Shared    | Միջին             | սեփականատիրոջ որոշում |
| GStreamer-ով media թեստեր և poster                            | dev-Artur | Միջին             | միջավայր              |
| Restriction-ի browser ստուգում (voice, կցորդ, զանգ, reaction) | dev-Rado  | Միջին             | —                     |
| Feed-ի և ծանուցումների push ալիք (հիմա 30 վ polling)          | Shared    | Միջին             | նախագծում             |
| Feed-ի թարգմանության backend                                  | Shared    | Ցածր              | contract կա, API չկա  |
| Discover / My network էջերը մնում են sample                   | dev-Artur | Միջին             | UI                    |
| Server Feed-ը բացվում է առանձին կոճակով                       | dev-Artur | Միջին             | UI որոշում            |
| Փոքր Feed-երում query-ների քանակը                             | dev-Artur | Ցածր              | —                     |
| Մերժված share-ից հետո կարող է մնալ դատարկ conversation        | dev-Rado  | Ցածր              | —                     |

## 18. Post-ի կիսում Messenger-ով (Phase 07–08)

- `POST /api/v1/network/shares` (`apps/api/src/sharing`)։ Մինչև 10 ստացող։ Յուրաքանչյուրի համար առանձին ստուգում և արդյունք (մասնակի ձախողում)։ Սեփական տվյալ չունի։
- Հաղորդագրությունը `POST` տեսակի է և պահում է միայն post-ի հղումն ու ուղարկողի տեքստը, կոդավորված։ Post-ի բովանդակությունը չի պատճենվում։
- Message id-ն ստացվում է ուղարկողից, `shareId`-ից և ստացողից. կրկնությունը մեկ հաղորդագրություն է։
- Preview-ն (`GET network/feed/shared-posts`) ամեն դիտողի համար հաշվարկվում է իր իրավունքներով։ Ջնջվածը և արգելվածը նույն `unavailable`-ն են։ Կիսումը իրավունք չի տալիս։ «Only Me» post-ը չի կիսվում։
- Client-ը preview-ն թարմացնում է focus, online, block-ի իրադարձության, reconnect-ի և 30 վայրկյանի ժամանակ։ Server push չկա։
- Limit՝ 30 share/րոպե, գումարած Messenger-ի ուղարկման limit-ը։

## 19. Մարդկանց որոնում (Phase 09)

- Մեկ SQL (`messenger/people-search.ts`) Messenger-ի, ստացողի ընտրության և Network-ի համար։ Միայն discoverable, block եղածները չեն երևում, էջը՝ 20։
- Network՝ `GET network/people/search` (90/րոպե)։ Ոչ ACTIVE account-ները դուրս են մնում։

## 20. Համաժամեցում և Network ծանուցումներ (Phase 10–11)

- `network_notice`. նոր follower, connection request, ընդունում։ Մեկ գրառում մեկ (ստացող, հեղինակ, տեսակ)։
- Կարդալիս ցուցադրվում է միայն, եթե follow-ն, request-ը կամ connection-ը դեռ ուժի մեջ է և հեղինակը տեսանելի է։ Unblock-ից հետո հին ծանուցում չի վերադառնում։
- Ծանուցման նախընտրություններ և push չկան։

## 21. Սեփականատիրոջ որոշումները (D06–D12)

- **D06.** Block, Restrict, Mute, Hide Posts, Unfollow-ը անկախ են։
- **D07–D08.** Light/dark/midnight. Share-ի պատկերակը թղթե ինքնաթիռ է։
- **D09.** Կիսումը երբեք իրավունք չի տալիս։
- **D10.** Professional summary-ի երկու անկախ համաձայնություն. `share_in_messenger` (MA-DEC-034) և `share_in_network` (default անջատված)։ Մեկը մյուսից չի ստացվում։
- **D11.** Block-ը poll-ի հաշիվները չի փոխում, unblock-ը կրկնակի ձայն չի ավելացնում։
- **D12.** Office-ի անունից գործելը պահանջում է հաստատված mapping. հիմա fail closed։

## 22. Phase 07–11-ի ընթացքում գտնված և ուղղված թերությունները

- Video poster-ը լուռ չէր ստեղծվում (§14)։
- Share dialog-ի Escape-ը փակում էր նաև ետևի post-ը։
- Unblock-ից հետո վերադառնում էր արդեն չեղած request-ի ծանուցումը։
- Share-ի limit-ը գերազանցելիս պատասխանը 500 էր (պետք է 429)։

## 23. Pre-commit ուղղումներ (Phase 11)

| ID | Թերություն | Ուղղում |
| --- | --- | --- |
| F-49 | Ձախողված կիսումից մնում էր դատարկ զրույց | Զրույցը և հաղորդագրությունը գրվում են մեկ transaction-ով |
| F-50 | Block-ից հետո մնացած ծանուցումը կրկին օգտագործվում էր | Նոր migration `20261231000600_block_removes_notices`. block-ը ջնջում է զույգի ծանուցումները |
| F-51 | Ավարտված session-ը ցույց էր տրվում որպես կապի սխալ | Ուղղորդում դեպի sign-in |
| F-52 | Unblock-ից հետո composer-ը չէր վերադառնում առանց reload-ի | Presence event-ից հետո զրույցը միշտ վերընթերցվում է |
| F-53 | Փակ զրույցում զանգի կոճակներն ակտիվ էին | Voice և Video կոճակները հետևում են `canSend`-ին |

Վերջնական ստուգման թվերն ու բաց մնացած կետերը՝ [pre-commit review](NETWORK_MESSENGER_PRECOMMIT_REVIEW_2026-12-31.md)։ GStreamer-ից կախված վիդեո մշակումը ստուգված չէ, մարդկային review դեռ չի եղել։
