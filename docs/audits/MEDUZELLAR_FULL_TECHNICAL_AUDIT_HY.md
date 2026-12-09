# MEDUZELLAR — ամբողջական տեխնիկական, ճարտարապետական և անվտանգության audit

| Դաշտ | Արժեք |
| --- | --- |
| Ամսաթիվ | 2026-12-09 |
| Branch | `dev-Rado` (`312090d`, origin-ից 1 commit առաջ, push չի արվել) |
| Աշխատանքային ծառ | 5 փոփոխված ֆայլ + 4 untracked ուղի (Home Page աշխատանքը, commit չի արվել) |
| Տեսակ | Միայն audit. կոդ, թեստ, կոնֆիգուրացիա, baseline, DB schema չեն փոխվել |
| Միջավայր | macOS, Node 22, PostgreSQL 17 (Postgres.app), Redis (`~/.local/redis`), տեղադրված Chrome |
| Runtime ստուգման DB | Միայն `meduzellar_test` (նախագծի test DB) և Redis db 14/15։ `meduzellar_dev`-ին և production-ին չեմ դիպել |

> Այս փաստաթուղթը audit-ի արդյունք է, ոչ թե որոշում կամ թույլտվություն։ Այն չի փոխում [AGENTS.md](../../AGENTS.md)-ի gate-երը և [decision register](../architecture/DECISION_REGISTER_HY.md)-ը։

---

## 1. Executive Summary

MEDUZELLAR-ն այսօր **development-ում աշխատող երկու իրական backend մոդուլ ունի՝ Identity (B-01) և 1-to-1 Private Messenger (MA-DEC-022)**, և դրանց շուրջ Next.js frontend։ Դրանք լավ են նախագծված և ապացուցված են իրական runtime թեստերով.

- 64/64 API integration թեստ իրական PostgreSQL-ով և Redis-ով
- 12/12 OIDC թեստ
- 174 Jest և 7 node unit թեստ
- 228/228 ոչ-վիզուալ E2E թեստ (2 worker)
- իրական երկու օգտատիրոջ browser թեստ՝ 24/25 քայլ։ Միակ ձախողումը audit-ի թեստի գրանցման խնդիր էր և առանձին ստուգմամբ հաստատվեց որպես PASS։

**P0 (կրիտիկական) խոցելիություն չի գտնվել։** Ակտիվ probe-երը մերժվեցին ճիշտ ձևով. CSRF, mass assignment, մեծ body, open redirect, socket long-polling, forged cookie, cross-user access։

Հիմնական խնդիրները ճարտարապետական և production-ի հետ կապված են, ոչ թե կոդի որակի.

1. **Home Page-ը (`/home`) visual prototype է, ոչ թե production interface։** Ամբողջ UI-ը MP4 վիդեոյի պիքսելներ են։ 12 տեսանելի կառավարման տարրից միայն 2-ն են աշխատում (թափանցիկ link-եր)։ Եթե վիդեոն չբեռնվի, էկրանը **ամբողջովին դատարկ** է (ապացուցված է screenshot-ով)։
2. **Production-ը փակ է նախագծված կերպով։** `/home` և `/chat` Vercel production-ում 404 են տալիս միտումնավոր (`chatPreviewEnabled()`), Messenger-ը production-ում հրաժարվում է գործարկվել (MR-B1 KMS, MR-B2 socket host)։ Սա պաշտպանիչ սահմանափակում է, ոչ թե defect։
3. **CI չկա։** `.github/workflows` չկա, բոլոր ստուգումները ձեռքով են։
4. **Governance drift.** `/home`-ը և redirect-ի փոփոխությունը գրանցված չեն decision register-ում և PAGE_REGISTRY-ում։ MA-DEC-021-ը դեռ ասում է, որ մուտքից հետո բացվում է `/chat`։
5. **Լրացուցիչ մաքրության և պահպանման խնդիրներ.**
   - session-ները, կոդերը, OAuth transaction-ները և outbox-ը աճում են անվերջ (worker-ը դատարկ է)
   - տեղական գաղտնիքները world-readable ֆայլերում են
   - repo-ում կան պատահական ֆայլեր

**Գնահատական.** Authentication-ը և Chat-ի private մասը **հուսալի են development-ի համար և լավ հիմք են հետագա աշխատանքի համար**։ Home Page-ը տեխնիկապես ավարտված չէ։ Նախագիծը production-ի պատրաստ չէ (և չի էլ հավակնում լինել)։

---

## 2. Actual Project Status

| Շերտ | Իրական վիճակ |
| --- | --- |
| Փուլ | Phase A-ն approved է։ Phase B-ն թույլատրված է միայն scoped կերպով (B-00, DSG-01/03/04, B-01 dev, G-11 Identity-ն Vercel-ում, MA-DEC-020/021/022 dev)։ Phase C և production-ը **թույլատրված չեն** |
| Աշխատող backend | Identity (`apps/api/src/identity`) և Messenger (`apps/api/src/messenger`), notifications adapter-ներ (Resend, SMTP, Twilio, file/memory) |
| Աշխատող frontend | `/` Coming Soon, `/barev`, `/workspace/choose`, `/login`, `/register`, `/account/complete`, `/account/recovery`, `/home`, `/chat`, `/chat/[id]`, 404, `/api/early-access` |
| Sample (fixture) | Chat-ի groups, channels, AI assistant, calls, reactions, attachments, translation |
| Գոյություն չունի | Marketplace, Jobs, Professional Network, Office/Organization entity, calls/WebRTC, AI provider, notifications center, global search, file upload |
| `apps/worker` | Stub է. «no jobs registered» |
| `packages/*` | 25 package, յուրաքանչյուրում մեկ տողանոց `index.mjs` (placeholder-ներ) |

---

## 3. Repository Structure

```text
Meduzaller.com/
├── apps/
│   ├── api/      NestJS 11.2.12 + Prisma 7.10.1 (pg adapter) + Socket.IO 4.8.3 + ioredis 6
│   │   ├── src/identity/       Identity bounded context (~3.4k տող)
│   │   ├── src/messenger/      Messenger bounded context (~1.9k տող)
│   │   ├── src/notifications/  email/SMS adapter-ներ
│   │   ├── prisma/             schema.prisma + 5 migration
│   │   ├── test/               integration (node:test), mock OIDC/GitHub
│   │   ├── api/index.cjs       Vercel Function entry
│   │   └── .agents/ .claude/ .windsurf/   նույն Prisma skill-երի 3 պատճեն (228 ֆայլ)
│   ├── web/      Next.js 16.4.6, React 19.3.1, Playwright E2E
│   └── worker/   NestJS application context, առանց job-երի
├── packages/     25 placeholder package (contracts, shared-kernel, ui, domains/*, shared-platform/*)
├── docs/         ճարտարապետություն, դիզայն, որոշումներ (հիմնականում հայերեն)
├── scripts/      boundaries, image-format, governance validator
├── public/       ⚠ untracked. Home վիդեոյի բնօրինակը (`home-animation.mp4.mp4`) + `.DS_Store`
├── neon.ts, list.md, install.cmd, package-lock.json   ⚠ tracked, տես §18
└── vercel.json   web + api services, `fra1`
```

Կոդի ծավալը (ըստ `wc -l`, առանց generated ֆայլերի).

| Մաս | Տողեր |
| --- | --- |
| `apps/api/src` | ~8.5k |
| `apps/api/test` | ~2.2k |
| `apps/api/scripts` | ~1.0k |
| `apps/web/src` | ~16.7k (որից ~6k CSS) |
| `apps/web/e2e` | ~1.4k (առանց PNG-ների) |

---

## 4. Audit Coverage Inventory

| Ֆայլ / թղթապանակ | Նպատակը | Ստուգման վիճակ | Գտածոներ |
| --- | --- | --- | --- |
| `AGENTS.md`, `CLAUDE.md`, `README.md` | Governance | Կարդացված ամբողջությամբ (AGENTS, CLAUDE), README-ն՝ մասնակի | F-05 |
| `docs/architecture/DECISION_REGISTER_HY.md` | Որոշումներ | MA-DEC-016…022 տողերը | F-05 |
| `docs/architecture/MESSENGER_PRIVATE_MVP_AUTHORIZATION_2026-12-08.md` | Messenger scope | Blocker-ների բաժինը (MR-B1–B4) | F-04 |
| `docs/architecture/DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md` | Միջադեպ | Վերնագիր և փակման կարգավիճակ | CLOSED |
| `docs/01-ARCHITECTURE.md` | Target ճարտարապետություն | Modular monolith-ի հատվածը | §5 |
| `docs/design/*`, `docs/reference/*`, `docs/archive/*` | Դիզայն, reference, archive | **Չի ստուգվել** (audit-ի scope-ից դուրս. visual fidelity-ն չի ստուգվել) | — |
| `.cursor/rules`, `.agents/` | Agent rule-եր | Չի ստուգվել (agent configuration, ոչ runtime) | — |
| `apps/api/src/main.ts`, `server.ts`, `app.module.ts`, `security.ts`, `web-proxy.ts` | Bootstrap, CSRF, headers, guard | Կարդացված ամբողջությամբ | ✓ |
| `apps/api/src/identity/{sessions,cookies,crypto,challenges,access,activation}.ts` | Session, cookie, crypto, OTP | Կարդացված ամբողջությամբ | F-08, F-11 |
| `apps/api/src/identity/identity.service.ts` | Registration, verification, sign-in, recovery | Կարդացված ամբողջությամբ | F-07, F-14 |
| `apps/api/src/identity/identity.controller.ts` | REST `/auth/*` | Կարդացված ամբողջությամբ | F-11 |
| `apps/api/src/identity/oauth.service.ts`, `oidc.ts`, `github.ts` | OAuth | State/PKCE/nonce/returnPath հատվածները | ✓ |
| `apps/api/src/identity/identity.config.ts`, `protection.ts`, `rules.ts` | Config, rate limit, Turnstile, HIBP | Production guard-երը, limit-երը, schema-ները | F-14 |
| `apps/api/src/messenger/realtime.ts`, `messenger.config.ts`, `limits.ts` | Socket.IO, presence, ticket | Կարդացված ամբողջությամբ | F-11, F-12 |
| `apps/api/src/messenger/messenger.service.ts` | Բիզնես տրամաբանություն | Search, membership, send, edit, delete, receipts, block (~60%) | F-12 |
| `apps/api/src/messenger/relay.ts` | Outbox relay | Concurrency-ի հատվածը | Risk R-3 |
| `apps/api/src/messenger/{content,store,errors,rules,messenger.controller,messenger.module}.ts` | Encryption, DTO, routes | Route inventory-ն, մնացածը integration թեստերով | — |
| `apps/api/src/notifications/*` | Email/SMS adapter-ներ | Միայն unit թեստերով (իրական provider-ով չի ստուգվել) | Unverified |
| `apps/api/src/owner-database.service.ts`, `database-config.ts` | Pool, timeout-ներ | Pool-ի կարգավորումները | ✓ |
| `apps/api/prisma/schema.prisma`, 5 migration | Schema, grant, constraint | Key, index, FK, grant, CHECK | F-09 |
| `apps/api/test/*.mjs` | Integration | Գործարկված, անունները ստուգված | ✓ |
| `apps/worker/src/main.ts` | Worker | Կարդացված | F-09 |
| `apps/web/src/proxy.ts`, `server/session.ts`, `components/account-access.ts`, `server/chat-preview.ts` | CSP, API proxy, guard | Կարդացված ամբողջությամբ | F-13 |
| `apps/web/src/app/home/*` | Home Page | Կարդացված ամբողջությամբ | F-01, F-02, F-10, F-17 |
| `apps/web/src/app/(auth)/*` | Auth UI | Redirect-ների ուղիները, phone/intent դաշտերը | §8 |
| `apps/web/src/app/chat/*` | Chat UI | Navigation, inert control-ներ, guard (live/*-ը նախորդ աշխատանքից) | F-06 |
| `apps/web/scripts/dev.mjs`, `next.config.ts`, `playwright.config.ts` | Dev, header-ներ, թեստ | Կարդացված | F-18 |
| `apps/web/e2e/*` | E2E | Գործարկված | F-15 |
| `apps/web/src/app/barev`, `workspace`, `components/coming-soon`, `not-found*` | Marketing էջեր | **Միայն E2E-ով** (կոդը առանձին չի review արվել) | — |
| `packages/*` | Placeholder | Ֆայլերի ցուցակ | F-20 |
| `vercel.json`, `.github/` | Deploy, CI | Կարդացված | F-03 |
| `.env`, `api.env`, `.env.local` | Տեղական config | **Միայն փոփոխականների անունները և permission-ները** (արժեքները չեն կարդացվել) | F-07 |
| `public/videos/*`, `apps/web/public/videos/*` | Վիդեո | Metadata, SHA-256, MP4 box-եր | F-10 |
| Git (status, branch, stash, history-ում `.env` ֆայլեր, secret pattern-ներ) | Hygiene | Ստուգված | F-16, F-19 |
| `node_modules`, `.next`, `dist`, `src/generated` | Generated | Դուրս է թողնված (build artifact) | — |

**Coverage-ի սահմանը.** Կոդի ամբողջական line-by-line review արվել է security-critical ուղիների համար (bootstrap, CSRF, session, OTP, sign-in, recovery, socket, membership)։ UI-ի CSS-ը, marketing էջերը, `docs/design`-ը և `.agents/`-ը review չեն արվել։ Դրանց վարքը ստուգվել է միայն E2E-ով։ Visual fidelity-ն դիզայնի reference-ների հետ **չի ստուգվել**։

---

## 5. Architecture Assessment

**Ինչը համապատասխանում է approved ճարտարապետությանը.**

- **Modular monolith.** Identity-ն և Messenger-ը առանձին Nest module-ներ են նույն `apps/api`-ում։ Messenger-ը միանում է միայն `IDENTITY_ENABLED=1` և `MESSENGER_ENABLED=1` դեպքում ([app.module.ts](../../apps/api/src/app.module.ts))։
- **Data ownership (ADR-014).**
  - Յուրաքանչյուր domain ունի իր PostgreSQL schema-ն և runtime role-ը (`mdz_api_identity`, `mdz_api_messenger`)։
  - Runtime role-ները չունեն `DELETE` (բացի `messenger.block`-ից) և DDL։ Integration թեստը «the runtime role cannot delete, change the schema or read other schemas» անցնում է։
- **Cross-module contract.** Messenger-ը Identity-ի table-ները չի կարդում։ Այն օգտագործում է `IdentityAccess` contract-ը ([access.ts](../../apps/api/src/identity/access.ts)), որը email կամ phone չի վերադարձնում։
- **Transactional outbox.** Կա և Identity-ում, և Messenger-ում։ Relay-ը աշխատում է `FOR UPDATE SKIP LOCKED`-ով։
- **Deny-by-default guard.** `DenyByDefaultGuard`-ը թողնում է միայն `@PublicInfrastructure`, `@IdentityRoute` և `@MessengerRoute` route-երը։

**Խնդիրներ.**

| ID | Խնդիր | Վիճակ |
| --- | --- | --- |
| F-05 | `/home`-ը և redirect-ի փոփոխությունը գրանցված չեն որոշումներում (MA-DEC-021-ը դեռ ասում է `/chat`) | Confirmed |
| F-20 | 25 դատարկ package։ Target model-ը (`packages/contracts`, `shared-kernel`) օգտագործված չէ։ Messenger-ը import է անում Identity-ի ներքին `crypto.ts` helper-ները (`b64`, `sha256`, `newToken`, `uuidv7`) | Confirmed, P3 |
| — | Outbox relay-ը աշխատում է API process-ում, ոչ թե worker-ում (ճարտարապետությունը նախատեսում է «isolated workers») | Risk |
| — | Մեծ ֆայլեր. `messenger.service.ts` 827 տող, `identity.service.ts` 813, `messenger-state.tsx` 814, `chat.module.css` 1866 | Maintainability risk, ոչ defect |

**Over-engineering.** Կոդն ինքնին չափավոր է։ Over-engineering-ը repo-ի շուրջ է. 25 placeholder package, 3 պատճեն agent skill-եր, `.env`-ում ~270 փոփոխական, որոնց մեծ մասը կոդը չի կարդում (F-19)։

---

## 6. Frontend Assessment

- **Routing և guard.** `/home`-ը և `/chat`-ը server component guard են ([home/page.tsx](../../apps/web/src/app/home/page.tsx), [chat/layout.tsx](../../apps/web/src/app/chat/layout.tsx))։ Session-ը ստուգվում է API-ով ամեն request-ի ժամանակ (`GET /auth/account`, `cache: 'no-store'`)։ Cookie-ի արժեքին frontend-ը չի վստահում։ API-ի անհասանելիության դեպքում guard-ը fail closed է անում։
- **CSP.** Per-request nonce, `strict-dynamic`, `connect-src`-ում միայն `'self'` և realtime origin-ը, `frame-ancestors 'none'`։ Development-ում ավելանում է `'unsafe-eval'`։ `style-src 'unsafe-inline'`-ը թուլություն է (CSS-in-JS չկա, բայց Next.js-ը inline style է օգտագործում)։
- **Server/client սահման.** Ճիշտ է։ `isLiveId`-ը տեղափոխված է plain module, React #441-ից խուսափելու համար։
- **Mock-ը ներկայացված որպես իրական.** Chat-ի sample խոսակցությունները նշված են «Sample» tag-ով։ Header-ում կա «Preview · groups, channels and AI» badge։ Inert կոճակները հայտարարում են «… is coming soon»։ **Ապակողմնորոշիչ UI չի գտնվել Chat-ում։** Home-ում 10 inert կոճակ ոչ մի ազդանշան չեն տալիս (F-02)։
- **Accessibility.** Axe (WCAG A/AA) թեստերն անցնում են բոլոր էջերում, ներառյալ `/home`-ը։ Home-ի hotspot-ներն ունեն focus outline և forced-colors աջակցություն։
- **Bundle.** Client JS-ը `.next/static/chunks`-ում 1.2 MB raw է։ Ամենամեծ chunk-ը 229 KB raw / 72 KB gzip է։ Socket.IO client-ը 80 KB raw է։ Չափելի problem չկա։
- **Chat → Home navigation-ը բացակայում է** (F-06)։

---

## 7. Backend Assessment

### 7.1 API endpoint inventory

Prefix-ը `/api/v1` է (բացի `/health`-ից)։ Բոլոր unsafe method-երը անցնում են `guardUnsafeMethods`-ով. պետք է exact Origin և JSON body։

| Method | Path | Auth | Authorization |
| --- | --- | --- | --- |
| GET | `/health` | — | Public infrastructure |
| GET | `/auth/config` | — | Public (Terms version, provider-ներ) |
| POST | `/auth/register` | — | Rate limit IP, Turnstile, HIBP |
| GET | `/auth/account` | Session (ցանկացած) | Սեփական account (decoy-ը նույն ձևն ունի) |
| POST | `/auth/account/completion` | Session | Սեփական account, account lock |
| POST | `/auth/email-verifications` | Session | Սեփական challenge, attempt limit |
| POST | `/auth/email-verifications/resend` | Session | Cooldown, send limit-եր |
| POST | `/auth/phone-verifications` | Session, verified email | SMS limit-եր (SMS-ը անջատված է) |
| POST | `/auth/phone-verifications/confirm` | Real session | Attempt limit, unique verified phone |
| POST | `/auth/sessions` | — | Sign-in, 3 rate limit |
| GET | `/auth/sessions` | Real session | Միայն սեփական session-ները |
| DELETE | `/auth/sessions/current` | Session | Սեփական |
| DELETE | `/auth/sessions/:id` | Session | Միայն սեփականը (`accountId` filter)։ ⚠ F-11 |
| POST | `/auth/recovery` | — | Միշտ 202, binding cookie |
| POST | `/auth/recovery/complete` | Binding cookie | Code + binding |
| POST | `/auth/oauth/:provider/start` | — | `returnPath` allowlist |
| GET | `/auth/oauth/:provider/callback` | `mz_oauth` binding | State (one-use), PKCE, nonce |
| POST | `/auth/links/pending/proof` | `mz_link` binding | — |
| POST | `/auth/links/pending/confirm` | `mz_link` + code | — |
| GET/PUT | `/messenger/profile` | FULL session | Սեփական |
| GET | `/messenger/people` | FULL | ≥3 նիշ, 30/րոպե, block filter |
| POST | `/messenger/socket-tickets` | FULL | 60 վրկ, single-use |
| POST / DELETE | `/messenger/blocks`, `/messenger/blocks/:accountId` | FULL | Սեփական |
| POST | `/messenger/reports` | FULL | Membership |
| GET / POST | `/conversations` | FULL | Սեփական / ACTIVE peer, profile |
| GET | `/conversations/:id`, `/conversations/:id/messages` | FULL | Membership (404 ոչ-անդամին) |
| POST | `/conversations/:id/messages`, `/conversations/:id/receipts` | FULL | Membership, block, idempotency |
| PATCH / DELETE | `/messages/:id` | FULL | Membership + sender (everyone/edit) |
| WS | `/api/v1/messenger/socket` | Ticket | Exact Origin, միայն WebSocket, server-ի ընտրած room-եր |

**Չպաշտպանված endpoint չի գտնվել։** `GET /admin` → 404 envelope։

### 7.2 Որակ

- **Validation.** Zod `strict` schema-ներ։ Անհայտ դաշտը մերժվում է `UNKNOWN_FIELD`-ով (probe. `"state":"ACTIVE"` → 400)։ Body-ի սահմանը 16 KB է (probe. 20 KB → 400)։
- **Errors.** Միասնական envelope `{error:{code,message,correlationId}}`։ Stack trace կամ ներքին տվյալ չի արտահոսում։
- **Transactions.** Account lock (`lockAccount`) բոլոր state փոփոխությունների համար։ Message sequence-ը սերիալիզացվում է conversation row lock-ով։ Idempotency-ն աշխատում է `clientMessageId`-ով և request hash-ով։
- **Concurrency.** Integration թեստերն ապացուցում են.
  - parallel կոդերը չեն գերազանցում attempt limit-ը
  - նույն կոդը միաժամանակ ընդունվում է մեկ անգամ
  - մեկ conversation մեկ զույգի համար
  - gap-free sequence-ներ
  - verified phone-ի race-ում հաղթում է մեկը
- **Logging.** `SafeLogger`/pino redact (`email`, `phone`, token-ներ)։
- **Shutdown.** `enableShutdownHooks`. relay-ը և sweep-ը մաքրվում են `onModuleDestroy`-ով։

---

## 8. Authentication and Identity Assessment

| Մաս | Վիճակ | Ապացույց |
| --- | --- | --- |
| Password hashing | Argon2id (m=19 MiB, t=2, p=1), dummy hash անհայտ email-ի համար | Կոդ, sign-in-ի timing-ը. իրական 26–44 ms, անհայտ 21–23 ms |
| Session token | 256-bit random, DB-ում միայն SHA-256 | Integration «stored only as 32-byte hashes» |
| Cookie | `HttpOnly`, `SameSite=Lax`, `Path=/`։ `Secure` և `__Host-` prefix-ը միանում են `IDENTITY_COOKIE_SECURE`-ով (production-ում պարտադիր) | [cookies.ts](../../apps/api/src/identity/cookies.ts), [identity.controller.ts](../../apps/api/src/identity/identity.controller.ts) |
| Lifetime | FULL. idle 30 օր, absolute 90 օր։ RESTRICTED. 1 ժամ / 1 օր։ Sliding update-ը ժամը մեկ | [sessions.ts](../../apps/api/src/identity/sessions.ts) |
| Rotation / fixation | Sign-in-ը, activation-ը և recovery-ն revoke են անում ներկայացված session-ը | Integration «rotates the presented one» |
| Revocation | Sign-out, `DELETE /sessions/:id`, recovery-ն (բոլորը), LOCKED/SUSPENDED-ը ակնթարթորեն | Integration + browser 19, 21, 22, 23 |
| Brute force | 5/15 րոպե (email+IP), 20/15 րոպե (email), 20/15 րոպե (IP) | Integration թեստեր |
| Enumeration | Կրկնվող email → decoy session Redis-ում, նույն պատասխանը։ Recovery-ն միշտ 202 է | Integration «duplicate email gets … a decoy session» |
| CSRF | Exact Origin + JSON | Probe-եր. foreign origin, առանց origin, `text/plain` → 403 |

**Գնահատական.** Authentication-ը **հուսալի է development-ի համար**։ Կոդը OWASP ASVS L2-ի սկզբունքներին մոտ է։ Թույլ կետերը (F-07, F-11, F-14) P2/P3 են։

---

## 9. Registration Assessment

| Պահանջ | Վիճակ |
| --- | --- |
| Email validation, canonical form, uniqueness | ✓ VERIFIED (DB unique + decoy) |
| Phone. E.164 normalization (`libphonenumber-js/max`), country picker | ✓ VERIFIED (unit + E2E) |
| Phone ownership verification | ⛔ **BLOCKED**. SMS-ը անջատված է (MA-DEC-019), phone-ը պահվում է **unverified** |
| Phone uniqueness | Միայն **verified** phone-ն է unique (`identity.verified_phone`)։ Unverified phone-ը կարող է կրկնվել տարբեր account-ներում, սա ըստ դիզայնի է (F-08) |
| Password policy | ≥12 նիշ, ≤128 byte, HIBP k-anonymity ստուգում (fail-open, owner-approved G-7) |
| Email verification | 6 նիշ (CSPRNG), 15 րոպե, 5 փորձ, 20 ստուգում/ժամ, resend cooldown 60 վրկ, single-use, HMAC + pepper |
| Turnstile | Կա։ Development-ում առանց secret-ի ամեն ինչ անցնում է, production-ում secret-ը պարտադիր է |
| User/Office | ⚠ **PARTIAL**. միայն `onboardingIntent` (`USER`/`OFFICE`) դաշտ։ Office/Organization entity, անդամներ, իրավունքներ **չկան** (`organizations` schema-ն դատարկ է) |
| Professional direction | ✗ **NOT IMPLEMENTED** (կոդում չկա) |
| Incomplete account recovery | ✓ `/account/complete`, recovery-ն ապացուցում է email-ը (integration թեստ) |
| Registration → verification → `/home` | ✓ VERIFIED իրական browser-ում (քայլ 1–2) |

---

## 10. OAuth Assessment

| Ստուգում | Արդյունք |
| --- | --- |
| Google (OIDC) | State (one-use, DB), PKCE verifier (AES-GCM-ով գաղտնագրված), nonce, browser binding cookie `mz_oauth`։ Email-ի համընկնման դեպքում ավտոմատ linking **չկա** (MA-DEC-017), պետք է proof կոդով |
| GitHub | Development only. API-ն հրաժարվում է `NODE_ENV=production`-ում |
| Redirect | `returnPath`-ը allowlist է (probe. `https://evil.example` → 400) |
| Callback | 303, `Referrer-Policy: no-referrer`, `no-store` |
| Թեստեր | 12 OIDC unit + 12 integration (mock issuer, mock GitHub). բոլորն անցնում են |
| **Իրական provider-ով** | ❗ **Այս audit-ում չի ստուգվել**։ Իրական Google/GitHub sign-in-ը պահանջում է արտաքին account և browser-ի interaction, որոնք audit-ի սահմանափակումներից դուրս են։ Իրական provider-ի աշխատանքը համարվում է **IMPLEMENTED BUT UNVERIFIED** |

---

## 11. Home Page Assessment

### 11.1 Route, guard, navigation

| Ստուգում | Արդյունք |
| --- | --- |
| Signed-out `/home` | 307 → `/login` (curl + E2E + browser) |
| Incomplete account | → `/account/complete` (E2E) |
| API-ն անհասանելի է | «We couldn’t check your sign-in» (E2E) |
| Forged cookie | → `/login` (browser 21) |
| Registration → `/home` | ✓ (browser 1–2) |
| Sign-in → `/home` | ✓ (browser 20) |
| OAuth → `/home` | Կոդով ✓ (`/account/complete` → `router.replace('/home')`), իրական provider-ով չի ստուգվել |
| Communication → `/chat` | ✓ (A, C) |
| Messages → `/chat` | ✓ (B) |
| Chat → Home | ✗ Չկա (F-06) |
| Vercel production | 404 **միտումնավոր** (`chatPreviewEnabled()` → `VERCEL_ENV !== 'production'`) |

### 11.2 Վիդեո asset

| Հատկություն | Արժեք |
| --- | --- |
| Ֆայլ | `apps/web/public/videos/home-animation.mp4` |
| Resolution | 1920×1080 |
| Տևողություն | 17.0 վրկ |
| Frame rate | 30 fps (510 frame) |
| Codec | H.264 (`avc1`), ձայն չկա |
| Bitrate | ~2.58 Mbps |
| Չափ | 5,504,603 byte (5.25 MiB) |
| Keyframe-ներ | 3 (վերջին կադրին seek անելը decode է անում մոտակա keyframe-ից) |
| Faststart | Այո (`moov`-ը `mdat`-ից առաջ է) |
| Cache | `Cache-Control: public, max-age=0` (ամեն այցելության ժամանակ revalidation) |
| Կրկնօրինակ | `public/videos/home-animation.mp4.mp4` (repo root, untracked)։ **SHA-256-ը նույնն է** (`3a0f2201…`), կրկնակի extension |

Վարքը (իրական browser).

- autoplay, muted, առանց controls-ի, առանց loop-ի, inline
- 1 վրկ անց `currentTime`-ը ≈1.0–1.2 վրկ է, `paused=false`
- վերջում `ended`/`paused` է, մնում է վերջին կադրի վրա (E2E)
- reduced motion → միանգամից վերջին կադրը (կոդ)
- autoplay-ի մերժում → վերջին կադրը (կոդ)
- **ցանցի խափանման դեպքում** `error=4`, `readyState=0`, էկրանը **ամբողջովին մուգ-կապույտ և դատարկ է**, link-երը կան, բայց անտեսանելի են (F-01)
- `/chat`-ից վերադառնալիս վիդեոն նորից է նվագում (5.25 MiB revalidation)

### 11.3 Կառավարման տարրերի իրական վիճակը

| Տարր | Վիճակ |
| --- | --- |
| Home | Static pixels (վիդեոյում) |
| Marketplace | Static pixels |
| Jobs & Recruitment | Static pixels |
| **Communication** | **Թափանցիկ clickable overlay → `/chat`** |
| **Messages** | **Թափանցիկ clickable overlay → `/chat`** |
| Calls & Meetings | Static pixels |
| AI Assistant | Static pixels |
| Global Search | Static pixels |
| Notifications | Static pixels |
| Theme Switch | Static pixels |
| User Profile | Static pixels |
| Floating AI Assistant | Static pixels |

### 11.4 Responsive

- Landscape (1440×900, 1920×1080, 1280×1024, 2560×1080, 844×390) էկրաններում ամբողջ կադրը երևում է (contain)։
- Portrait (390×844) էկրանում կադրը լցնում է բարձրությունը, կողմերը կտրվում են։ Hotspot-ները ≥44 px են, էկրանի մեջ (E2E)։
- Ռիսկ. hotspot-ների կոորդինատները կոշտ կապված են վիդեոյի պիքսելներին (`--x`, `--y`)։ Վիդեոն փոխելու դեպքում դրանք կսխալվեն, և դա ոչ մի թեստ չի բռնի, բացի E2E-ի չափսերից (F-17)։
- Hotspot-ները աշխատում են առաջին կադրից, երբ կոճակները դեռ չեն երևում։ Սա անտեսանելի clickable տարածք է (F-17)։

**Եզրակացություն.** Video-based interface-ը **պիտանի է միայն որպես visual prototype**։ Production-ի համար պետք է իրական HTML/CSS interface (վիդեոն կարող է մնալ որպես ֆոն), poster կամ fallback, և ազնիվ վիճակներ inert բաժինների համար։

---

## 12. Messenger and Chat Assessment

### 12.1 Ֆունկցիոնալություն

| Ֆունկցիա | Վիճակ | Ապացույց |
| --- | --- | --- |
| Private conversation (ստեղծում, race-safe) | VERIFIED | Integration + browser 5 |
| Group, Channel, AI conversation | MOCKED (Sample) | UI fixture-ներ, E2E |
| User search (username/display name prefix, ≥3 նիշ) | VERIFIED | Browser 4 (email-ով չի գտնում) |
| Conversation list, pagination (50, cursor) | VERIFIED (list), pagination-ը՝ IMPLEMENTED BUT UNVERIFIED UI-ում | Integration |
| History, pagination (`before`/`after`) | VERIFIED | Browser 10, 14 |
| Send / receive real time | VERIFIED | Browser 6–9. live delivery 4–121 ms |
| Persistence, ordering (gap-free sequence) | VERIFIED | Integration + refresh |
| Edit (sender, optimistic revision) | VERIFIED | Browser 16 |
| Delete for me / everyone (crypto-shredding) | VERIFIED | Browser 16, integration |
| Reply, forward, attachments, reactions | NOT IMPLEMENTED (UI-ում inert, «coming soon») | Կոդ |
| Delivered / Seen receipts | VERIFIED | Browser 13 |
| Unread counter | VERIFIED | Browser 13 |
| Typing indicator | VERIFIED | Browser 11 |
| Presence / last seen | VERIFIED | Browser 12 |
| Duplicate prevention (idempotency) | VERIFIED | Browser 15 (200/200/201, 409) |
| Failed message / retry / offline | VERIFIED | Browser 14 |
| Block / report | VERIFIED | Browser 17, integration |
| Encryption at rest (AES-256-GCM envelope, KEK-ը config-ից) | VERIFIED (dev) | Integration «no plaintext in the row, the outbox or the request hash» |

### 12.2 Real-time անվտանգություն

| Ստուգում | Արդյունք |
| --- | --- |
| Ticket առանց session-ի / forged | Մերժվում է (401, integration) |
| Ticket-ի կրկնակի օգտագործում | Մերժվում է (GETDEL) |
| Long-polling | 400 (probe) |
| Օտար/բացակա Origin | Մերժվում է (`allowRequest`) |
| Room-եր | Միայն `account:<id>`, `session:<id>`։ Client-ը join անել չի կարող |
| Third user | UI-ում «Conversation not found», API-ն 404/404/404 (browser 18) |
| Sign-out | Մյուս tab-ի socket-ը փակվում է server-ի կողմից (browser 19) |
| Session expiry բաց socket-ով | Socket-ը փակվեց **11.1 վրկ** անց (15 վրկ sweep) |
| Back button sign-out-ից հետո | Chat-ի տեքստ չի երևում, reload → `/login` (browser 23) |

### 12.3 Գտածոներ

F-11, F-12, F-06։

**Գնահատական.** Private Chat-ը **հուսալի է development-ի համար**։ Groups, channels և AI-ն sample են և ազնվորեն նշված են այդպես։

---

## 13. Database Assessment

- **Schema-ներ.** `identity`, `messenger`, `notifications` (early access)։ Մնացած 13 namespace-ը ստեղծված են, բայց դատարկ (`marketplace`, `organizations`, …)։
- **Key-եր.**
  - UUIDv7 primary key-եր
  - unique՝ `email_canonical`, `token_hash`, `(provider, subject)`, `pair_key`, `(conversation_id, sequence)`, `(conversation_id, sender, client_message_id)`
  - `verified_phone` (PK phone, unique account)
- **CHECK constraint-ներ.**
  - `account_active_is_verified`
  - `profile_username_format`
  - `conversation_kind IN ('PRIVATE')`
  - `read_sequence <= delivered_sequence`
  - `message_state`
  - `block_distinct`
- **FK-եր.** Identity-ում `ON DELETE CASCADE` (runtime role-ը DELETE իրավունք չունի)։ Messenger-ում `RESTRICT`։ Messenger-ից Identity FK չկա, ըստ դիզայնի (schema isolation)։ Orphan-ի ռիսկը փակվում է `activeAccounts()` ստուգումով։
- **Index-ներ.** History-ի (`conversation_id, sequence`), membership-ի (`account_id, conversation_id`), block-ի և outbox unpublished-ի index-ները կան։ Display name prefix search-ի համար կա `profile_display_name_prefix` index։
- **Pool.** `statement_timeout 5 s`, `connectionTimeout 2.5 s`, pool budget formula։
- **Migration-ներ.** 5 migration, բոլորը `SET LOCAL ROLE owner`, transaction-ում։ Destructive փոփոխություն չկա (միայն constraint-ի փոխարինում)։
- **Կրկնվող registration.** DB unique-ը + decoy-ը. կոնֆլիկտային identity չի ստեղծվում (integration)։
- **Ռիսկ F-09.** Expire եղած session-ները, challenge-ները, OAuth transaction-ները, `security_event`-ը և երկու outbox-ը **երբեք չեն ջնջվում**։ Runtime role-ը DELETE չունի, worker-ը job չունի։
- **User/Office separation.** Իրական տարանջատում չկա, միայն `onboarding_intent` (տես §9)։

---

## 14. Security Assessment

### 14.1 OWASP Top 10 / ASVS ամփոփում

| Կատեգորիա | Վիճակ |
| --- | --- |
| A01 Broken access control | ✓ Membership-ը server-ում է, 404 ոչ-անդամին, deny-by-default guard։ ⚠ F-11 (low) |
| A02 Cryptographic failures | ✓ Argon2id, AES-256-GCM, HMAC + pepper, SHA-256 token hash։ ⚠ Messenger KEK-ը config-ից է (MR-B1) |
| A03 Injection | ✓ Prisma + tagged `$queryRaw` (parameterized)։ Raw string concatenation չի գտնվել |
| A04 Insecure design | ✓ Decoy, binding cookie-ներ, single-use ticket |
| A05 Misconfiguration | ✓ Production guard-եր (dev adapter-ներ, HTTPS, Turnstile)։ ⚠ F-07 (տեղական ֆայլեր), dev server-ը LAN-ում (F-18) |
| A06 Vulnerable components | ✓ `pnpm audit`. 0 high/critical։ 5 moderate + 1 low, **միայն dev dependency-ներում** (jest → glob/minimatch, eslint → minimatch) |
| A07 Auth failures | ✓ Rate limit-եր, rotation, timing-equal sign-in։ ⚠ Targeted lockout-ը հնարավոր է (F-14) |
| A08 Integrity | ✓ Lockfile frozen (Vercel)։ ⚠ Երկու lockfile (F-19) |
| A09 Logging | ✓ Redact։ Error monitoring (Sentry/OTEL) **չկա** (F-03) |
| A10 SSRF | ✓ Արտաքին fetch-երը միայն fixed host-երով են (Turnstile, HIBP, Google, GitHub, Resend), test override-ը արգելված է production-ում |

### 14.2 Ակտիվ probe-եր (միայն `127.0.0.1:4101`, `localhost:3400`, test DB)

| Probe | Արդյունք |
| --- | --- |
| POST `/auth/sessions` `Origin: https://evil.example` | 403 |
| POST առանց Origin-ի | 403 |
| POST `text/plain` same origin | 403 |
| Register + `"state":"ACTIVE"` (mass assignment) | 400 `UNKNOWN_FIELD` |
| 20 KB body | 400 |
| OAuth `returnPath: https://evil.example` | 400 |
| Socket long-polling | 400 |
| Forged `mz_session` cookie | `/home`, `/chat` → `/login`, API 401, ticket 401 |
| Third user-ը օտար conversation-ում | 404 ×3 |

### 14.3 Header-ներ

- **Web.**
  - CSP nonce
  - `X-Frame-Options: DENY`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`
  - `Permissions-Policy`
  - `Strict-Transport-Security: max-age=63072000` (առանց `includeSubDomains`/`preload`)
- **API.**
  - `default-src 'none'`
  - `frame-ancestors 'none'`
  - `nosniff`
  - `no-store`
  - `x-powered-by`-ն անջատված է
- **CORS.** API-ն CORS credential չի տալիս, միայն GET/HEAD/OPTIONS։ Browser-ը աշխատում է same-origin proxy-ով։

### 14.4 Secrets

- Git-ում secret pattern-ներ (Resend, GitHub token, AWS key, private key) **չեն գտնվել**։ `.env`, `api.env` և `.env.local` ֆայլերը երբեք commit չեն արվել։
- INC-DB-001-ը (Neon credential, 2026-12-02) **CLOSED** է։
- F-07. տեղական `.env`-ը (644) պարունակում է ոչ դատարկ `DATABASE_URL`, `DATABASE_URL_UNPOOLED`։ `api.env`-ը (644) պարունակում է ոչ դատարկ `TURNSTILE_SECRET_KEY`, `SMTP_PASSWORD`, `REDIS_URL`, **և կոդը այդ ֆայլը չի կարդում**։ Արժեքները audit-ում չեն կարդացվել։

---

## 15. Performance Assessment

**Չափված (տեղական, մեկ մեքենա, ոչ benchmark).**

| Չափում | Արժեք |
| --- | --- |
| `GET /auth/config` | ~1 ms |
| Sign-in (Argon2id), իրական account | 26–44 ms |
| Sign-in, անհայտ email | 21–23 ms |
| `/login` TTFB (next start) | ~8 ms |
| `/home` (signed-out redirect) | ~9 ms |
| Message live delivery | 4–121 ms |
| Վիդեո | 5.25 MiB, loopback-ով 13 ms |
| API RSS | ~256 MB (Nest + Prisma + Socket.IO) |
| Web RSS | ~125 MB |
| Client JS | 1.2 MB raw, ամենամեծ chunk-ը 72 KB gzip |

**Տեսական ռիսկեր (չափված չեն).**

- Home վիդեոն ամեն այցելությանը 5.25 MiB է (`max-age=0`)։ Բջջային ցանցում 2.58 Mbps-ը կարող է ընդհատվել։ Poster չկա (F-10)։
- Guard-ը (`/home`, `/chat`) ամեն navigation-ի ժամանակ մեկ API request է անում։
- Socket sweep-ը ամեն 15 վրկ ստուգում է բոլոր local socket-ների session-ները (`IN (...)`)։ Մեծ քանակի դեպքում պետք է batch անել։
- Outbox relay-ը 1 վրկ polling է անում։ Live event-ը կարող է կորչել crash-ի դեպքում (client-ը resync է անում reconnect-ի ժամանակ)։
- Load testing **չի արվել** (արգելված է audit-ի սահմանափակումներով)։

---

## 16. Dependency Assessment

- **Pin-եր.** Ճշգրիտ տարբերակներ (առանց `^`)։ Node `>=22.13 <23`, pnpm 11.14.0։
- **Հիմնական տարբերակներ.**
  - Next 16.4.6, React 19.3.1
  - NestJS 11.2.12, Prisma 7.10.1, Express 5.2.1
  - Socket.IO 4.8.3, ioredis 6.1.1
  - Argon2 (`@node-rs`) 2.2.2
- **Համատեղելիություն.** Build, typecheck և բոլոր թեստերը կանաչ են, համատեղելիության խնդիր չի հայտնաբերվել։
- **Vulnerabilities.** 0 runtime։ 6 dev-only (moderate/low)։
- **Drift.**
  - Root `package.json`-ում կան `@neon/config` և `@neon/env` **runtime** dependency-ներ, որոնք օգտագործում է միայն `neon.ts` (tool config)
  - `package-lock.json`-ը (npm) pnpm-ի կողքին է (F-19)
- **Dependabot.** Կա (`.github/dependabot.yml`), CI workflow չկա (F-03)։

---

## 17. Production Readiness Assessment

| Ոլորտ | Վիճակ |
| --- | --- |
| Production build | ✓ `pnpm run build` մաքուր (20.5 վրկ) |
| Identity Vercel-ում (G-11) | Թույլատրված է։ Production guard-երը կոդում են։ Իրական production վարքը audit-ում **չի ստուգվել** (deploy չկա) |
| `/home`, `/chat` Vercel-ում | 404, **միտումնավոր անվտանգության սահմանափակում** ([chat-preview.ts](../../apps/web/src/server/chat-preview.ts)), ոչ defect |
| Messenger | BLOCKED. MR-B1 (KMS), MR-B2 (WebSocket host, Vercel Function-ը չի կարող պահել), MR-B3 (retention), MR-B4 (moderation) |
| Email provider | Resend adapter-ը կա, իրական առաքումը audit-ում չի ստուգվել |
| SMS | Անջատված է (MA-DEC-019) |
| CI/CD | ✗ Չկա (F-03) |
| Monitoring / tracing | ✗ Չկա |
| Health check | `/health` կա (DB readiness) |
| Backup / recovery / rollback | Փաստաթղթավորված կամ իրականացված չէ (կոդում չկա) |
| Migration strategy | `migrate-development.mjs` (dev)։ Production migration-ը արգելված է (AGENTS) |
| Վիդեոյի առաքում | Static, առանց CDN cache policy-ի (`max-age=0`) |

**Production-ի պատրաստվածություն. ցածր, և դա համապատասխանում է governance-ին** (production-ը թույլատրված չէ)։

---

## 18. Git and Repository Hygiene

| Իրավիճակ | Մանրամասներ |
| --- | --- |
| Branch | `dev-Rado`, origin-ից 1 commit առաջ (`312090d`, push չի արվել)։ Տեղական `main`-ը origin-ից 128 commit հետ է |
| Փոփոխված (unstaged) | `behavior.spec.ts`, `chat.spec.ts`, `complete-account.tsx`, `account-access.ts`, `session.ts` (21+/17−) |
| Untracked | `apps/web/e2e/home.spec.ts`, `apps/web/public/videos/`, `apps/web/src/app/home/`, `public/` |
| Կրկնօրինակ | `public/videos/home-animation.mp4.mp4` ≡ `apps/web/public/videos/home-animation.mp4` (5.25 MiB, նույն SHA-256), + `public/.DS_Store` |
| Stash | `stash@{0}` հին է (`989671e`, PR #17-ի ժամանակաշրջան) |
| Tracked պատահական ֆայլեր | `install.cmd` (Claude Code-ի Windows installer-ը, նախագծին չի վերաբերում), `list.md` (պատմական checklist), `neon.ts`, `package-lock.json` |
| Կրկնվող տեղեկատու | `apps/api/.agents`, `.claude`, `.windsurf`. նույն Prisma skill-երի 3 պատճեն (76 ֆայլ ամեն մեկում) |
| `.git` չափ | 149 MB (pack 134.6 MiB, դիզայնի WebP/PNG պատմություն) |
| `.gitignore` | Ճիշտ է ծածկում `.env*`, `api.env`, `*.env`, `.next`, `dist`, generated Prisma |
| Visual baseline-ներ | `login-*`/`register-*` baseline-ները **բացակայում են** (commit `c49eb18`-ը դրանք ջնջել է)։ Առաջին գործարկումը ստեղծում է չստուգված baseline-ներ (F-15) |

Audit-ի ընթացքում E2E-ն ինքնաբերաբար ստեղծեց 8 նոր baseline (`login-*`, `register-*`, desktop/mobile)։ Դրանք **ջնջվել են**, քանի որ մինչ audit-ը գոյություն չունեին։ Աշխատանքային ծառը վերջում **նույնն է, ինչ սկզբում** (`git status`-ով ստուգված)։

---

## 19. Complete Test Results

| # | Հրաման | Արդյունք | Ժամանակ |
| --- | --- | --- | --- |
| 1 | `pnpm lint` | 0 error, 0 warning, image formats passed | 5.4 վրկ |
| 2 | `pnpm typecheck` (api, worker, web) | Մաքուր | 13.9 վրկ |
| 3 | `pnpm test` (Jest) | 21 suite, **174/174** passed | — |
| 4 | `pnpm test` (node --test, scripts) | **7/7** passed | — |
| 5 | `pnpm --filter @meduzellar/api test:integration` | 14 suite, **64/64** passed (իրական PG 17 + Redis, 2 API instance) | 11.3 վրկ |
| 6 | `pnpm --filter @meduzellar/api test:oidc` | **12/12** passed | — |
| 7 | `pnpm run build` | Մաքուր (12 route) | 20.5 վրկ |
| 8 | `pnpm audit` | 0 critical/high, 5 moderate + 1 low (dev-only) | — |
| 9 | E2E, լրիվ, 3 worker (`npx playwright test -c …/pw-chrome.config.mjs --workers=3`) | **226 passed, 22 failed, 2 skipped** | 5.9 րոպե, load average մինչև **46** |
| 10 | Ձախողված 3 behavior թեստ, `--repeat-each=5 --workers=1` | **15/15 passed** | 34 վրկ |
| 11 | E2E առանց visual-ի, 2 worker | **228 passed, 0 failed, 2 skipped** | 3.7 րոպե |
| 12 | Իրական երկու օգտատիրոջ browser թեստ (Chrome, իրական web + API + socket + test DB) | **24/25**. քայլ 22-ը վերստուգվեց առանձին և անցավ | 1.6 րոպե |
| 13 | Session expiry diagnostic | Socket-ը փակվեց 11.1 վրկ անց, էջը → `/login` | — |

### 19.1 22 E2E ձախողումների վերլուծություն

- **19 visual (`visual.spec.ts`).**
  - 11-ի baseline-ը կա, բայց տարբերվում է 4–20%-ով։ Diff-ը **միայն տեքստի rendering-ն է** (font anti-aliasing, glyph-ի դիրք), layout-ը նույնն է։ Պատճառը. audit-ը աշխատում է **տեղադրված Chrome-ով** (`channel: 'chrome'`), իսկ baseline-ները ստեղծվել են Playwright-ի bundled Chromium-ով։ Bundled Chromium-ը տեղադրել չի թույլատրվում (dependency installation)։ → **Environment limitation**, visual regression-ը այս միջավայրում **BLOCKED/UNVERIFIED** է։
  - 8-ը (`login-*`, `register-*`) ձախողվեցին «A snapshot doesn't exist»-ով։ → **Թեստային դիզայնի defect** (F-15)։
- **3 mobile behavior.**
  - «a required phone without SMS…»-ը `toHaveURL(/account/complete)` timeout էր
  - «registration enforces the account contract…»-ը և «Google, GitHub and Apple stay unavailable…»-ը «Test timeout … while setting up "page"» էին
  - Սրանք ձախողվեցին load average ≈40–46-ի դեպքում, անցան 15/15 մեկ worker-ով և 228/228 երկու worker-ով։ → **Resource exhaustion**, ոչ թե product defect։ Բայց 30 վրկ timeout-ը և 3 worker-ը այս մեքենայի համար շատ են։ Մեկ հաջող rerun-ը հուսալիություն չի ապացուցում։ Պետք է CI-ում `--repeat-each` (F-15)։
- **Նախորդ զեկույցի «4 timeout»-ը** նույն դասին է պատկանում. load-ից կախված timeout-ներ։ Այս audit-ում load-ի տակ դրանք 3-ն էին, և բոլորը անցան load-ը իջեցնելուց հետո։

### 19.2 Browser թեստի քայլերը (իրական)

1–2. Registration + email կոդ → `/home`
   - վիդեո. muted, controls/loop false, նվագում է
   - Communication (A) / Messages (B) → `/chat`

3. Profile (username)
4. Search
5. Conversation
6–9. Send/receive live
10. Refresh-ից հետո history-ն պահպանված է
11. Typing
12. Presence
13. Receipts/unread
14. Offline/reconnect
15. Idempotency
16. Edit/delete
17. Block
18. Third user-ը մերժվում է
19. Sign-out-ը փակում է socket-ը
20. Sign-in → `/home` → Communication → history
21. Forged cookie-ն մերժվում է
22. Session expiry-ն (11.1 վրկ, diagnostic)
23. Back button
24. Վիդեոյի cache և failure

**Չստուգված.**

- Office registration (առանձին flow չկա)
- իրական Google/GitHub
- իրական email առաքում (file mailbox)
- SMS
- Safari/Firefox/iOS (միայն Chrome)
- իրական բջջային սարք (միայն emulation)

---

## 20. Functionality Status Matrix

| Feature | Module | Frontend | Backend | Database | Integration | Test evidence | Overall | Missing | Files |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Email/password registration | Identity | ✓ | ✓ | ✓ | ✓ | Integration, E2E, browser | **VERIFIED** | — | `identity.service.ts`, `register-form.tsx` |
| Email verification (6 նիշ) | Identity | ✓ | ✓ | ✓ | ✓ | Integration, browser | **VERIFIED** | Իրական Resend առաքում | `challenges.ts` |
| Phone collection + E.164 | Identity | ✓ | ✓ | ✓ | ✓ | Unit, E2E | **VERIFIED** | — | `rules.ts`, `phone-field.tsx` |
| Phone ownership (SMS OTP) | Identity | ✓ | ✓ | ✓ | ✗ | Integration (memory SMS) | **BLOCKED** | SMS provider (MA-DEC-019) | `identity.service.ts` |
| User/Office selection | Identity | ✓ | intent only | intent only | — | E2E | **PARTIALLY IMPLEMENTED** | Office entity, անդամներ | `workspace/choose`, `rules.ts` |
| Professional direction | Identity | ✗ | ✗ | ✗ | — | — | **NOT IMPLEMENTED** | Ամբողջը | — |
| Sign-in / sign-out | Identity | ✓ | ✓ | ✓ | ✓ | Integration, browser | **VERIFIED** | — | `sign-in-form.tsx` |
| Session management | Identity | — | ✓ | ✓ | ✓ | Integration, browser 19–23 | **VERIFIED** | Session list UI | `sessions.ts` |
| Password recovery | Identity | ✓ | ✓ | ✓ | ✓ | Integration, E2E | **VERIFIED** (email-ը՝ file mailbox) | — | `recovery-form.tsx` |
| Google OAuth | Identity | ✓ | ✓ | ✓ | mock | 12 OIDC + integration | **IMPLEMENTED BUT UNVERIFIED** (իրական) | Իրական provider-ի test | `oidc.ts`, `oauth.service.ts` |
| GitHub OAuth (dev) | Identity | ✓ | ✓ | ✓ | mock | Integration | **IMPLEMENTED BUT UNVERIFIED** (իրական) | Production-ը փակ է | `github.ts` |
| Apple | Identity | disabled | ✗ | — | — | E2E (unavailable) | **NOT APPLICABLE** | Unauthorized | — |
| Turnstile bot check | Identity | ✓ | ✓ | — | dev (no secret) | Unit | **IMPLEMENTED BUT UNVERIFIED** (իրական) | — | `bot-check.tsx`, `protection.ts` |
| HIBP check | Identity | — | ✓ | — | ✓ | Integration | **VERIFIED** | — | `protection.ts` |
| `/home` guard + redirect | Web | ✓ | — | — | ✓ | E2E, browser | **VERIFIED** | — | `home/page.tsx` |
| Home animation | Web | ✓ | — | — | — | E2E, browser | **VERIFIED** (happy path) / **BROKEN** (network failure → դատարկ էկրան) | Poster, fallback | `home-stage.tsx` |
| Home: Communication, Messages | Web | overlay | — | — | ✓ | Browser | **VERIFIED** | — | `home.module.css` |
| Home: մյուս 10 կոճակ | Web | pixels | ✗ | ✗ | — | — | **UI ONLY** | Ամբողջը | Վիդեո |
| Chat → Home | Web | ✗ | — | — | — | — | **NOT IMPLEMENTED** (rail-ում «coming soon») | Link | `navigation-rail.tsx` |
| Private messaging | Messenger | ✓ | ✓ | ✓ | ✓ | 64 integration, browser 21 քայլ | **VERIFIED** (dev) | Production (MR-B1/B2) | `messenger.service.ts`, `live/*` |
| Search people | Messenger | ✓ | ✓ | ✓ | ✓ | Browser 4 | **VERIFIED** | — | — |
| Receipts, typing, presence | Messenger | ✓ | ✓ | ✓/Redis | ✓ | Browser 11–13 | **VERIFIED** | — | `realtime.ts` |
| Edit / delete | Messenger | ✓ | ✓ | ✓ | ✓ | Browser 16 | **VERIFIED** | — | — |
| Block / report | Messenger | ✓ | ✓ | ✓ | ✓ | Browser 17, integration | **VERIFIED** (report-ի review-ը՝ MR-B4) | Moderation | — |
| Groups / channels | Chat | sample | ✗ | ✗ | — | E2E (sample) | **MOCKED** | Ամբողջ backend-ը | `fixtures.ts` |
| AI assistant | Chat | sample | ✗ | ✗ | — | E2E | **MOCKED** | Provider (unauthorized) | `fixtures.ts` |
| Reply / forward / attachments / reactions / voice / translate | Chat | inert | ✗ | ✗ | — | E2E (announce) | **UI ONLY** | Ամբողջը | `conversation-view.tsx` |
| Calls / meetings / WebRTC | — | inert | ✗ | ✗ | — | — | **NOT APPLICABLE** (unauthorized) | — | — |
| Global search, notifications | Chat header | inert | ✗ | ✗ | — | E2E | **UI ONLY** | — | `global-header.tsx` |
| Message retention / evidence vault | — | — | ✗ | ✗ | — | Փաստաթղթեր | **NOT APPLICABLE** (planning) | MR-B3 | `docs/architecture/message-retention/` |
| Marketplace / Jobs / Network | — | ✗ | ✗ | դատարկ schema | — | — | **NOT IMPLEMENTED** | Ամբողջը | — |
| Early access signup | Web | ✓ | Next route | ✓ | — | E2E | **IMPLEMENTED BUT UNVERIFIED** (DB write audit-ում) | — | `api/early-access/route.ts` |
| Coming Soon / Welcome / Workspace / 404 | Web | ✓ | — | — | — | E2E, axe | **VERIFIED** (visual-ը՝ BLOCKED) | — | `app/page.tsx`, `barev/` |
| Worker | Worker | — | stub | — | — | — | **NOT IMPLEMENTED** | Job-եր | `apps/worker/src/main.ts` |
| CI | Repo | — | — | — | — | — | **NOT IMPLEMENTED** | Workflow | `.github/` |

---

## 21. Critical Findings (P0)

**Հաստատված P0 չկա։** Ոչ մի տվյալի արտահոսք, authorization bypass, injection կամ data corruption չի գտնվել ոչ կոդում, ոչ ակտիվ probe-երում։

---

## 22. High-Priority Findings (P1)

### F-01 — Home Page-ը դատարկ է, երբ վիդեոն չի բեռնվում

| Դաշտ | Արժեք |
| --- | --- |
| Severity | P1 |
| Module | Web / Home |
| Ֆայլ | [apps/web/src/app/home/home-stage.tsx](../../apps/web/src/app/home/home-stage.tsx) L36–67, [home.module.css](../../apps/web/src/app/home/home.module.css) |
| Ապացույց | Browser քայլ 24. `route('**/videos/**', abort)` → `video.error=4`, `readyState=0`, էկրանը միագույն մուգ-կապույտ է (screenshot), 2 link-ը կան, բայց անտեսանելի են |
| Root cause | Ամբողջ UI-ը վիդեոյի մեջ է։ `poster`, `onError` handler կամ HTML fallback չկա |
| Actual | Ցանցի խափանման, codec-ի չաջակցման, data saver-ի կամ CDN-ի սխալի դեպքում օգտատերը տեսնում է դատարկ էկրան և չգիտի, որ կարող է սեղմել |
| Expected | Poster (վերջին կադրի WebP) + տեսանելի fallback navigation |
| User impact | Բարձր. մուտքից հետո առաջին էջն անօգտագործելի է |
| Security impact | Չկա |
| Reproduction | Signed-in → DevTools → Block request URL `/videos/home-animation.mp4` → `/home` |
| Լուծում | `poster="/videos/home-final.webp"` (WebP, AGENTS image rule), `onError` → fallback state տեսանելի link-երով |
| Effort | 0.5–1 օր |
| Verification | E2E. blocked video route → poster-ը տեսանելի է, link-երը տեսանելի են |

### F-02 — Video-based Home interface-ը production-ի համար պիտանի չէ

| Դաշտ | Արժեք |
| --- | --- |
| Severity | P1 (production-blocking Home-ի համար) |
| Ֆայլ | `home-stage.tsx`, `home.module.css` L(hotspot կոորդինատներ), `public/videos/home-animation.mp4` |
| Ապացույց | §11.3. 12-ից 10 կառավարման տարրը static pixels են, ազդանշան չկա, որ չեն աշխատում (ի տարբերություն Chat-ի «coming soon»-ի) |
| Root cause | Դիզայնը մատակարարված է որպես վիդեո, ոչ թե component-ներ |
| User impact | Օգտատերը սեղմում է Marketplace/Search/Profile, և ոչինչ չի լինում։ Theme-ը և language-ը չեն փոխվում։ Text-ը screen reader-ի համար գոյություն չունի (միայն 2 link) |
| Լուծում | Header-ը և քարտերը վերակառուցել HTML/CSS-ով (design tokens), վիդեոն թողնել որպես դեկորատիվ ֆոն։ Inert բաժինները նշել «Coming soon» |
| Dependencies | Owner-ի որոշում, դիզայնի reference-ներ (PAGE_REGISTRY) |
| Effort | 3–5 օր |
| Verification | Axe, keyboard navigation, visual baseline-ներ, E2E բոլոր կոճակների համար |

### F-03 — CI pipeline և production observability չկան

| Դաշտ | Արժեք |
| --- | --- |
| Severity | P1 (production readiness) |
| Ֆայլ | `.github/` (միայն `dependabot.yml`, `ISSUE_TEMPLATE`, `PULL_REQUEST_TEMPLATE.md`) |
| Ապացույց | `ls .github/workflows` → չկա։ Sentry/OTEL փոփոխականները `.env`-ում դատարկ են, կոդում չեն օգտագործվում |
| Root cause | CI-ն պահանջում է առանձին owner-ի թույլտվություն (AGENTS. «executable CI»), չի տրվել |
| Impact | Lint, typecheck, unit, integration և E2E թեստերը գործարկվում են միայն ձեռքով։ Regression-ը կարող է հասնել `main`։ PR #41-ում «kept both sides of conflicts» դեպքը (commit `3cc2f7a`) դրա օրինակն է |
| Լուծում | `docs/reference/workflows/ci-quality.yml.example`-ի հիման վրա workflow՝ lint, typecheck, test, integration (Postgres + Redis service container), E2E (bundled Chromium), build |
| Dependencies | Owner-ի թույլտվություն |
| Effort | 1–2 օր |

### F-04 — Messenger-ի production blocker-ները (MR-B1…B4)

| Դաշտ | Արժեք |
| --- | --- |
| Severity | P1 (BLOCKED, documented) |
| Ֆայլ | [messenger.config.ts](../../apps/api/src/messenger/messenger.config.ts) L20–27, [MESSENGER_PRIVATE_MVP_AUTHORIZATION_2026-12-08.md](../architecture/MESSENGER_PRIVATE_MVP_AUTHORIZATION_2026-12-08.md) |
| Ապացույց | `readMessengerConfig`-ը throw է անում `NODE_ENV=production`-ում և `VERCEL=1`-ի դեպքում |
| Root cause | KMS ընտրված չէ։ Vercel Function-ները WebSocket չեն պահում։ Retention-ը և moderation-ը պլանավորման փուլում են |
| Լուծում | Owner-ի որոշումներ. KMS, WebSocket host (container/VM), retention period-ներ, moderation-ի երկու անձ |
| Note | Սա **ճիշտ** fail-closed վարք է։ Չի կարելի հեռացնել |

---

## 23. Medium-Priority Findings (P2)

| ID | Վերնագիր | Ֆայլ / տող | Ապացույց և root cause | Ազդեցություն | Լուծում | Effort |
| --- | --- | --- | --- | --- | --- | --- |
| **F-05** | `/home`-ը և redirect-ի փոփոխությունը գրանցված չեն governance-ում | [DECISION_REGISTER_HY.md](../architecture/DECISION_REGISTER_HY.md) MA-DEC-021, `docs/design/PAGE_REGISTRY.md`, `apps/web/src/app/(auth)/complete-account.tsx` L118 | `grep` docs-ում `/home` չի գտնում։ MA-DEC-021-ը ասում է «`/chat` … destination after sign-in»։ AGENTS. «Conversation history … does not become a repository decision» | Կոդը հակասում է գրանցված որոշմանը։ Հետագա agent-ները/ծրագրավորողները կարող են «ուղղել» ետ | Owner-ը գրանցում է MA-DEC-023 (Home Page, redirect, prototype status), PAGE_REGISTRY-ի տող, CLAUDE/AGENTS-ի ամսաթվային տող | 0.5 օր |
| **F-06** | Chat-ից Home վերադառնալու ճանապարհ չկա | [navigation-rail.tsx](../../apps/web/src/app/chat/navigation-rail.tsx) L20, [global-header.tsx](../../apps/web/src/app/chat/global-header.tsx) L38 | Rail-ի «Home»-ը `aria-disabled`, «Home is coming soon»։ Logo-ն տանում է `/chat` | Home-ը կա, բայց Chat-ը ասում է, որ չկա։ Ապակողմնորոշիչ է | Rail Home → `/home`, logo → `/home` (owner-ի հաստատմամբ) | 1–2 ժամ |
| **F-07** | Տեղական գաղտնիքներ world-readable ֆայլերում, և չօգտագործվող `api.env` | `.env` (644), `api.env` (644) | `stat`. `-rw-r--r--`։ Ոչ դատարկ `DATABASE_URL*` (`.env`), `TURNSTILE_SECRET_KEY`, `SMTP_PASSWORD` (`api.env`)։ `api.env`-ը կոդը չի կարդում (`run-local.mjs`-ը կարդում է `.env` և `.env.local`) | Նույն մեքենայի այլ օգտատեր/process կարող է կարդալ | `chmod 600 .env api.env`, `api.env`-ի բովանդակությունը տեղափոխել `.env.local`, SMTP գաղտնաբառը rotate անել, եթե կասկած կա | 0.5 ժամ (owner) |
| **F-08** | Phone ownership-ը չի ստուգվում, և unverified phone-ները կարող են կրկնվել | [identity.service.ts](../../apps/api/src/identity/identity.service.ts) L82–97, schema (`phone_e164`-ը unique չէ, միայն `verified_phone`-ն է) | MA-DEC-019. SMS-ը անջատված է | Phone-ը ոչ մի բան չի ապացուցում։ Մեկ համարով շատ account (spam) | SMS provider-ը միացնելուց հետո `requireVerifiedPhone`-ը կիրառել զգայուն գործողություններում։ Մինչ այդ UI-ում չասել «verified» | Կախված է owner-ից |
| **F-09** | Ժամկետանց տվյալները երբեք չեն մաքրվում | `apps/worker/src/main.ts` (no jobs), identity migration L271–274 (runtime role-ը առանց DELETE-ի) | `session`, `verification_challenge`, `oauth_transaction`, `pending_link`, `security_event`, `identity.outbox_event`, `messenger.outbox_event` | Table-ների անվերջ աճ, index-ների դանդաղում, PII-ի (`security_event` IP) պահպանում retention-ից ավելի երկար | Worker job (owner-ի role-ով, ոչ runtime). expire+grace-ից հետո ջնջում, outbox-ի published-ի մաքրում։ Պահանջում է retention-ի որոշում (G-8, MR-B3) | 2–3 օր |
| **F-10** | Home վիդեո. 5.25 MiB ամեն այցելության, առանց cache policy-ի և poster-ի, կրկնօրինակ root-ում | `apps/web/public/videos/home-animation.mp4`, `public/videos/home-animation.mp4.mp4`, [proxy.ts](../../apps/web/src/proxy.ts) matcher | `Cache-Control: public, max-age=0`։ Proxy matcher-ը `videos/`-ը բացառություն չի դնում (CSP nonce-ը գեներացվում է ամեն range request-ի համար)։ Նույն SHA-256-ով կրկնօրինակ | Բջջային traffic, դանդաղ առաջին կադր, repo-ի աղտոտում | Versioned file name + `Cache-Control: public, max-age=31536000, immutable`, `videos/`-ը ավելացնել matcher-ի բացառություններին, poster, H.264 + AV1/WebM տարբերակներ, root-ի կրկնօրինակը ջնջել (owner) | 0.5–1 օր |
| **F-15** | E2E-ն հուսալի չէ load-ի տակ, իսկ visual regression-ը չի աշխատում այս միջավայրում | `apps/web/e2e/visual.spec.ts`, `playwright.config.ts` (30 վրկ timeout), `__screenshots__` | 22 ձախողում (§19.1)։ `login`/`register` baseline-ները չկան → առաջին գործարկումը **գրում է** չստուգված baseline | Կեղծ կարմիր/կանաչ արդյունքներ, baseline-ները կարող են անգիտակցաբար «ընդունվել» | CI-ում bundled Chromium, `updateSnapshots: 'none'` CI-ում, baseline-ների վերականգնում owner-ի review-ով, `workers` ըստ CPU-ի, `--repeat-each` flaky-detection | 1 օր |

---

## 24. Low-Priority Findings (P3)

| ID | Վերնագիր | Ֆայլ / տող | Ապացույց | Լուծում |
| --- | --- | --- | --- | --- |
| **F-11** | `DELETE /auth/sessions/:id`-ը `sessionEnded(id)`-ը կանչում է **անպայման**, նաև օտար session-ի ID-ի համար | [identity.controller.ts](../../apps/api/src/identity/identity.controller.ts) L326–340, [realtime.ts](../../apps/api/src/messenger/realtime.ts) `endSession` | Revoke-ը filter է անում `accountId`-ով (ճիշտ), բայց listener-ը ստանում է raw `id`-ն և անջատում է `session:<id>` room-ի socket-ները՝ առանց սեփականության ստուգման։ Signed-in հարձակվողը, որը **գիտի** զոհի session UUID-ն, կարող է անջատել զոհի socket-ները (client-ը reconnect է անում)։ Session ID-ն ուրիշներին չի բացահայտվում, UUIDv7-ի 74 random bit-ը չի գուշակվում | Կանչել `sessionEnded` միայն այն ժամանակ, երբ revoke count > 0 (վերադարձնել count-ը service-ից)։ Ավելացնել integration թեստ |
| **F-12** | Block-ից հետո sender-ը դեռ կարող է edit անել հին message-ները։ Typing-ը կարող է հասնել մինչև 30 վրկ | [messenger.service.ts](../../apps/api/src/messenger/messenger.service.ts) `edit` L573–603, `realtime.ts` typing cache | `edit`-ում `blockedBetween` ստուգում չկա։ `targets` cache-ը 30 վրկ է | `edit`-ում block check, block-ի դեպքում cache-ի invalidation |
| **F-13** | Հնացած մեկնաբանություններ | `server/chat-preview.ts` L2 («no messaging backend»), `chat/layout.tsx` L16 («default destination after sign-in»), `server.ts` L24 (`api/index.mjs`, իրականում `.cjs`), `activation.ts` L22 («phone is optional», MA-DEC-019-ի հետ) | Կոդի կարդացում | Թարմացնել |
| **F-14** | Targeted lockout. 20 սխալ փորձ/15 րոպե email-ի համար ցանկացած IP-ից փակում է իրական տիրոջ մուտքը 15 րոպեով | [protection.ts](../../apps/api/src/identity/protection.ts) L21 | Integration «locked out after 20 failures spread across IP addresses» (դիտավորյալ) | Ընդունելի trade-off։ Հետագայում՝ «trusted device» bypass կամ email unlock link |
| **F-16** | Git hygiene | Root | `install.cmd` (Claude Code installer), `list.md`, `neon.ts`, `package-lock.json`, `apps/api/.agents|.claude|.windsurf` (228 կրկնվող ֆայլ), հին `stash@{0}`, `public/.DS_Store` | Owner-ի որոշմամբ հեռացնել/տեղափոխել, `.DS_Store`-ը ավելացնել ignore-ում (արդեն կա, բայց root `public/`-ը untracked է) |
| **F-17** | Home hotspot-ները կոշտ կապված են վիդեոյի կոորդինատներին և ակտիվ են կոճակների երևալուց առաջ | `home.module.css` (`--x`, `--y`, `--w`, `--h`) | Կոդ, քայլ 1–2 (սեղմումը 1 վրկ-ին աշխատում է) | Լուծվում է F-02-ով |
| **F-18** | Web dev server-ը LAN-ի դեպքում լսում է `0.0.0.0` | [apps/web/scripts/dev.mjs](../../apps/web/scripts/dev.mjs) L13–25 | `lsof`. `*:3000`։ Դիտավորյալ է (բջջային թեստավորման համար)։ API-ն մնում է loopback-ում, բայց proxy-ն LAN-ից է հասանելի | Լռելյայն `--local`, LAN-ը opt-in |
| **F-19** | Config drift | `.env` (~270 փոփոխական, մեծ մասը չօգտագործվող), root `package.json` (`@neon/*` runtime deps), երկու lockfile | `grep` | `.env`-ը բերել `.env.example`-ի կոնտրակտին, `@neon/*`-ը տեղափոխել dev-ի մեջ, `package-lock.json`-ը հեռացնել |
| **F-20** | 25 դատարկ package և cross-module import | `packages/**/index.mjs`, `messenger/realtime.ts` L18 (`../identity/crypto.js`) | Կոդ | Ընդհանուր crypto/ID helper-ները տեղափոխել `shared-kernel`, դատարկ package-ները պահել միայն owner-ի որոշմամբ |
| **F-21** | Dev dependency vulnerabilities | `pnpm audit` | 5 moderate + 1 low (glob, minimatch jest/eslint-ի միջոցով) | Dependabot update |

---

## 25. Incomplete Functionality

- **Office/Organization.** Միայն `onboarding_intent`։
- **Professional direction.** Չկա։
- **Phone verification.** Կոդը պատրաստ է, SMS-ը անջատված է։
- **Home.** 10 static կոճակ, Chat → Home link չկա։
- **Chat.** Group, channel, AI, reply, forward, attachments, reactions, voice, translate, calls, global search, notifications, settings։
- **Session-ների ցուցակի UI.** API-ն կա (`GET /auth/sessions`), UI չկա։
- **Worker job-եր** (cleanup, outbox relay-ը առանձին process-ում)։
- **Moderation.** Report-ները պահվում են, review-ի գործընթաց չկա (MR-B4)։
- **Retention.** Միայն պլանավորում (MR-B3)։

---

## 26. Unverified Functionality

- **Իրական Google և GitHub OAuth.** Միայն mock issuer և mock GitHub։
- **Իրական email առաքում** (Resend/SMTP). Audit-ում օգտագործվել է file mailbox։
- **Turnstile-ը իրական secret-ով.**
- **Twilio SMS.**
- **Production-ի վարքը Vercel-ում.** Cookie `__Host-`, HTTPS, `trustVercelEdge`, G-11 registration։
- **Safari, Firefox, iOS, Android.** Իրական սարքերով չի ստուգվել, միայն Chrome desktop և Pixel 7 emulation։
- **Visual fidelity** դիզայնի reference-ների հետ և **visual regression** (§19.1)։
- **Conversation list-ի pagination-ը UI-ում** (>50 խոսակցություն)։
- **Բազմա-instance Socket.IO-ն** իրական երկու process-ով (Redis adapter-ը integration-ում ստուգված է plumbing մակարդակում)։
- **Load և scalability.**
- **Early access signup-ի DB write.**

---

## 27. Technical Debt

1. Մեծ ֆայլեր. `messenger.service.ts` (827), `identity.service.ts` (813), `messenger-state.tsx` (814), `live-conversation.tsx` (722), `chat.module.css` (1866)։
2. Video-based Home (F-02)։
3. Placeholder package-ներ և կրկնվող agent skill-եր (F-16, F-20)։
4. Config drift (F-19)։
5. Հնացած մեկնաբանություններ (F-13)։
6. Visual baseline-ների կախվածությունը browser build-ից (F-15)։
7. Outbox relay-ը API process-ում (worker-ի փոխարեն)։

---

## 28. Blockers

| ID | Blocker | Ում որոշումն է |
| --- | --- | --- |
| B-1 | MR-B1 KMS (Messenger production) | Owner |
| B-2 | MR-B2 WebSocket host (Vercel Function-ը չի աջակցում) | Owner + DevOps |
| B-3 | MR-B3 retention period-ներ, G-8 (cleanup job-երը կախված են սրանից) | Owner |
| B-4 | MR-B4 moderation | Owner |
| B-5 | SMS provider (phone ownership) | Owner (MA-DEC-019) |
| B-6 | CI-ի թույլտվություն | Owner |
| B-7 | Home Page-ի իրական դիզայնը (component-ներ, ոչ վիդեո) և MA-DEC-023 | Owner + դիզայն |
| B-8 | Audit-ի միջավայր. bundled Chromium չկա, visual regression-ը չի ստուգվում | Թույլտվություն տեղադրելու համար |

---

## 29. Prioritized Remediation Plan

> Պլան, ոչ թե կատարում։ Յուրաքանչյուր task-ի համար պետք է առանձին owner-ի թույլտվություն։

### Phase 1 — Critical Corrections

P0 չկա։ Անվտանգության քայլեր, որոնք ցածր ռիսկով են.

| Task | Findings | Priority | Փոփոխություն | Acceptance | Թեստեր | Owner auth |
| --- | --- | --- | --- | --- | --- | --- |
| R-1 | F-07 | High | `chmod 600 .env api.env`, `api.env`-ը միացնել `.env.local`-ին, SMTP գաղտնաբառի rotation-ը՝ ըստ որոշման | `stat` → 600, `api.env` չկա | — | Այո (տեղական ֆայլեր) |
| R-2 | F-11 | Medium | `sessionEnded`-ը միայն revoke count > 0 դեպքում | Օտար ID-ն չի անջատում socket | Integration «foreign session id does not end another person's sockets» | Այո |

### Phase 2 — Existing Functionality Completion

| Task | Findings | Priority | Փոփոխություն | Dependencies | Effort | Acceptance |
| --- | --- | --- | --- | --- | --- | --- |
| R-3 | F-01 | High | Poster (WebP) + `onError` fallback Home-ում | — | 0.5–1 օր | Blocked video → poster և տեսանելի link-եր (E2E) |
| R-4 | F-05 | High | MA-DEC-023 + PAGE_REGISTRY + CLAUDE/AGENTS տող | Owner | 0.5 օր | Docs-ը համապատասխանում է կոդին |
| R-5 | F-06 | Medium | Chat rail Home → `/home`, logo → `/home` | R-4 | 2 ժամ | E2E. `/chat` → Home → `/home` |
| R-6 | F-12 | Low | Block check `edit`-ում, typing cache-ի invalidation | — | 0.5 օր | Integration թեստ |
| R-7 | F-02, F-17 | High | Home-ի HTML/CSS interface (վիդեոն որպես ֆոն), «Coming soon» inert բաժինների համար | B-7, դիզայն | 3–5 օր | Axe, keyboard, visual baseline-ներ, ամեն կոճակի E2E |

### Phase 3 — Reliability and Testing

| Task | Findings | Փոփոխություն | Effort | Acceptance |
| --- | --- | --- | --- | --- |
| R-8 | F-03 | CI workflow. lint, typecheck, unit, integration (PG + Redis), E2E (bundled Chromium), build | 1–2 օր | PR-ի վրա կանաչ pipeline |
| R-9 | F-15 | Visual baseline-ների վերականգնում review-ով, `updateSnapshots: 'none'` CI-ում, worker-ների քանակը ըստ CPU-ի | 1 օր | 3 անընդմեջ կանաչ գործարկում `--repeat-each=3` |
| R-10 | §26 | Իրական OAuth և email smoke test (owner-ի test account-ներով), Safari/Firefox | 1 օր | Փաստաթղթավորված արդյունք |

### Phase 4 — Performance and Maintainability

| Task | Findings | Փոփոխություն | Effort |
| --- | --- | --- | --- |
| R-11 | F-10 | Video caching (immutable), matcher-ի բացառություն, WebM/AV1, ավելի փոքր bitrate բջջայինի համար | 0.5–1 օր |
| R-12 | F-13, F-19, F-20 | Մեկնաբանություններ, config drift, crypto helper-ները `shared-kernel`-ում | 1 օր |
| R-13 | §27 | `messenger.service.ts`-ի և `messenger-state.tsx`-ի բաժանում (conversations, messages, safety) | 2 օր |
| R-14 | F-16 | Repo-ի մաքրում (owner-ի որոշմամբ) | 0.5 օր |

### Phase 5 — Production Readiness

| Task | Findings | Փոփոխություն | Dependencies |
| --- | --- | --- | --- |
| R-15 | F-09 | Cleanup job-եր worker-ում (owner role) | B-3 |
| R-16 | F-04 | KMS, WebSocket host, `MEDUZELLAR_REALTIME_ORIGIN` (wss), retention, moderation | B-1…B-4 |
| R-17 | F-03 | Monitoring (error tracking), backup/restore runbook, rollback strategy | Owner |
| R-18 | F-08 | SMS provider, `requireVerifiedPhone` զգայուն գործողություններում | B-5 |

---

## 30. Final Recommendations

1. **Մի փոխեք Identity-ի և Messenger-ի core-ը** (session, challenge, CSRF guard, membership, encryption, outbox)։ Դրանք ամենալավ ապացուցված մասերն են։ Ցանկացած փոփոխության դեպքում integration թեստերը պետք է մնան կանաչ։
2. **Մի հեռացրեք production guard-երը** (`chatPreviewEnabled`, `readMessengerConfig`, GitHub production refusal)։
3. **Նախ փակեք կարճ և անվտանգ քայլերը.** R-1, R-4, R-3, R-5, R-2։
4. **Հետո CI** (R-8, R-9)։ Առանց դրա հաջորդ feature-ները կավելացնեն regression ռիսկը։
5. **Home Page-ի ապագան** (R-7) որոշեք նախքան նոր բաժիններ ավելացնելը։ Վիդեոյի վրա նոր hotspot-ներ ավելացնելը կխորացնի տեխնիկական պարտքը։
6. Նոր domain-ներ (Marketplace, Jobs, Groups) սկսեք միայն owner-ի գրանցված որոշումներից հետո, նույն pattern-ով (սեփական schema, runtime role, contract, integration թեստեր)։

---

## 31. Project Scorecard

| Կատեգորիա | Միավոր | Հիմքը |
| --- | --- | --- |
| Architecture | **78** | Schema/role isolation, contract, outbox, deny-by-default (+)։ Placeholder package-ներ, relay-ը API-ում, governance drift (−) |
| Frontend | **70** | Guard, CSP, ազնիվ sample-ներ, axe (+)։ Video Home, Chat → Home-ի բացակայություն, մեծ component-ներ (−) |
| Backend | **85** | Validation, transaction, idempotency, concurrency-ն ապացուցված, error envelope (+)։ Cleanup-ի բացակայություն, F-11 (−) |
| Authentication | **85** | Argon2id, rotation, decoy, rate limit, CSRF, ակտիվ probe-եր (+)։ Phone unverified, targeted lockout (−) |
| Registration | **72** | Email, phone format, uniqueness, HIBP (+)։ Office, professional direction, phone ownership (−) |
| OAuth | **UNVERIFIED** (կոդ + mock ≈ 80) | State/PKCE/nonce/binding/allowlist կոդում և mock-ով։ Իրական provider-ով ապացույց չկա |
| Home Page | **40** | Guard, redirect, autoplay, final frame (+)։ Fallback-ի բացակայություն, 10/12 static, prototype (−) |
| Messenger (private) | **84** | 64 integration, 21+ browser քայլ, encryption, isolation (+)։ Production blocker-ներ, F-12 (−) |
| Database | **85** | Constraint, unique, role-ներ, transactional migration-ներ (+)։ Retention/cleanup չկա (−) |
| Security | **82** | P0/P1 խոցելիություն չկա, header-ներ, CSP, probe-եր (+)։ Տեղական secret-ներ, `unsafe-inline` style, HSTS առանց `includeSubDomains`, F-11 (−) |
| Performance | **Մասնակի (≈70)** | Ցածր latency տեղական չափումներով (+)։ Load test չկա, վիդեոյի 5.25 MiB առանց cache (−) |
| Accessibility | **75** | Axe-ը կանաչ է բոլոր էջերում, skip link, announce-ներ (+)։ Home-ում բովանդակությունը վիդեոյում է (−) |
| Responsive Design | **72** | Desktop/mobile E2E, 6 viewport Home-ում (+)։ Իրական սարքերով չի ստուգվել, portrait crop (−) |
| Test Coverage | **78** | Unit + integration + E2E + իրական browser (+)։ Visual-ը չի աշխատում, CI չկա, իրական provider-ներ (−) |
| Reliability | **68** | Integration-ը կայուն է (+)։ E2E-ն load-ի տակ ձախողվում է, Home-ի fallback-ը չկա (−) |
| Maintainability | **70** | Մաքուր lint/typecheck, մեկնաբանված կոդ (+)։ Մեծ ֆայլեր, drift, կրկնօրինակներ (−) |
| Scalability | **60** | Redis adapter, SKIP LOCKED, pool budget (+)։ Sweep-ը բոլոր socket-ներով, relay-ը API-ում, անվերջ աճող table-ներ (−) |
| Production Readiness | **25** | Production guard-երը ճիշտ են (+)։ CI, monitoring, backup, KMS, WebSocket host չկան (−)։ *Սա ակնկալվող է, production-ը թույլատրված չէ* |

**Technical quality և feature completion տարբեր են.** Գոյություն ունեցող կոդի որակը բարձր է (~80), բայց ամբողջ պլանավորված platform-ի ֆունկցիոնալ ծածկույթը ցածր է (Marketplace, Jobs, Network, Groups և AI չկան)։

---

## 32. Final Owner Summary

**1. Ի՞նչ ենք իրականում կառուցել։**
- Development-ում աշխատող Identity համակարգ. registration, email verification, sign-in, recovery, Google/GitHub OAuth-ի կոդը, session-ներ
- Իրական 1-to-1 գաղտնագրված messenger real time-ով
- Chat UI, որտեղ private մասը իրական է, մնացածը sample
- Marketing էջեր (Coming Soon, Welcome, Workspace)
- Վիդեոյով Home Page prototype

**2. Ի՞նչն է ամբողջությամբ աշխատում։**
- Email/password registration, email կոդ, sign-in/out, session-ներ, recovery
- Private messaging. ուղարկում, ստացում, history, edit, delete, receipts, typing, presence, block, report, offline/retry
- `/home` guard-ը և redirect-ը
- Communication/Messages → `/chat`

**3. Ի՞նչն է միայն ավարտված թվում։**
- Home Page-ի 10 կոճակ (վիդեոյի պիքսելներ)
- Chat-ի groups, channels, AI, calls, attachments, reactions, search, notifications (sample/inert, բայց ազնվորեն նշված)

**4. Ի՞նչն է մասնակի։**
- Office registration (միայն intent)
- Phone verification (կոդը կա, SMS-ը անջատված)
- Session list (API-ն կա, UI չկա)
- Moderation (report-ները պահվում են, review չկա)

**5. Ի՞նչն է կոտրված։**
- Home Page-ը դատարկ է, երբ վիդեոն չի բեռնվում (F-01)
- Visual regression թեստերը այս միջավայրում չեն աշխատում, իսկ login/register baseline-ները բացակայում են (F-15)
- Product-ի այլ կոտրված ֆունկցիա չի գտնվել

**6. Ի՞նչը երբեք պատշաճ չի թեստավորվել։**
- Իրական Google/GitHub
- Իրական email առաքում
- Turnstile-ը իրական secret-ով
- SMS
- Safari/Firefox/iOS, իրական բջջային սարքեր
- Production Vercel-ում
- Load
- Visual fidelity

**7. Ի՞նչ խոցելիություններ կան։**
- Կրիտիկական կամ բարձր խոցելիություն **չի գտնվել**
- Ցածր. օտար session ID-ով socket-ի անջատում (F-11), edit block-ից հետո (F-12), targeted lockout (F-14)
- Տեղական գաղտնիքներ world-readable ֆայլերում (F-07)

**8. Ի՞նչ ճարտարապետական խնդիրներ կան։**
- Video-based UI (F-02)
- Governance drift (F-05)
- Cleanup-ի և worker-ի բացակայություն (F-09)
- Placeholder package-ներ, relay-ը API-ում, մեծ ֆայլեր

**9. Ի՞նչ performance խնդիրներ կան։**
- Չափված խնդիր չկա
- Ռիսկեր. 5.25 MiB վիդեո առանց cache-ի, անվերջ աճող table-ներ, socket sweep-ը մեծ մասշտաբում

**10. Ի՞նչն է խանգարում production-ին։**
- Owner-ի թույլտվությունը (production-ը փակ է)
- KMS, WebSocket host, retention, moderation (Messenger)
- CI, monitoring, backup
- Home-ի fallback-ը և իրական interface-ը

**11. Ի՞նչ ուղղել առաջինը։**
- R-1 (տեղական գաղտնիքներ)
- R-4 (MA-DEC-023)
- R-3 (Home fallback)
- R-5 (Chat → Home)
- R-2 (F-11)

**12. Ի՞նչը չփոխել։**
- Identity-ի և Messenger-ի core-ը (session, challenge, CSRF guard, membership, encryption, outbox)
- DB role-ների և schema-ների բաժանումը
- Production guard-երը
- Integration թեստերը

**13. Authentication-ը հուսալի՞ է։**
Այո, development-ի համար։ Այն լավ նախագծված է և ապացուցված 64 integration թեստով և իրական browser-ով։ Production-ի համար պետք է իրական provider-ների ստուգում և SMS։

**14. Chat-ը հուսալի՞ է։**
Private chat-ը՝ այո, development-ի համար։ Groups, channels և AI-ն sample են։ Production-ը blocked է MR-B1/B2-ով։

**15. Home Page-ը տեխնիկապես ավարտվա՞ծ է։**
Ոչ։ Այն աշխատող prototype է. guard-ը, redirect-ը և 2 link-ը աշխատում են։ Բայց fallback-ը չկա, 10 կոճակ static են, և պահանջվում է իրական HTML interface։

**16. Նախագիծը պատրա՞ստ է հետագա զարգացման։**
Այո, պայմանով, որ նախ փակվեն R-1…R-5 քայլերը և ավելացվի CI (R-8)։ Backend-ի հիմքը ամուր է և կրկնօրինակելի pattern ունի նոր domain-ների համար։

**17. Ուղղումների ճշգրիտ հերթականությունը.**

1. R-1. տեղական գաղտնիքներ
2. R-4. MA-DEC-023 և PAGE_REGISTRY
3. R-3. Home poster/fallback
4. R-5. Chat → Home
5. R-2. F-11
6. R-6. F-12
7. R-8. CI
8. R-9. visual/E2E կայունություն
9. R-10. իրական OAuth/email smoke test
10. R-11. վիդեոյի cache
11. R-12…R-14. maintainability
12. R-7. Home-ի իրական interface (owner-ի դիզայնի որոշումից հետո)
13. R-15…R-18. production readiness (owner-ի որոշումներից հետո)

---

*Audit-ի ընթացքում ոչ մի գաղտնի արժեք չի կարդացվել կամ տպվել։ Տեղական env ֆայլերից օգտագործվել են միայն փոփոխականների անունները և permission-ները։*

---

## 33. Ուղղումների կարգավիճակ — Phase 1 Stabilization (2026-12-09)

Այս բաժինը ավելացվել է audit-ից հետո։ Վերևի բաժինները (ապացույցներ, գնահատականներ, scorecard) **փոփոխված չեն** և նկարագրում են վիճակը audit-ի պահին։ Այստեղ գրված է միայն այն, ինչ ուղղվել և **ստուգվել** է։ Ոչինչ commit, push կամ deploy չի արվել։

| ID | Կարգավիճակ | Ի՞նչ փոխվեց | Ստուգում |
|---|---|---|---|
| **F-07** | **PARTIALLY RESOLVED** | `.env`-ը և `api.env`-ը հիմա `600` են (`.env.local`-ը արդեն `600` էր)։ Երեքն էլ git-ignored են, Git-ում tracked՝ 0։ Արժեքները չեն կարդացվել և չեն փոխվել։ | `stat`, `git check-ignore`, `git ls-files`։ **Մնացածը.** չօգտագործվող `api.env`-ը տեղափոխելը կամ ջնջելը պահանջում է owner-ի հաստատում (BLOCKED՝ հաստատման գեյթով)։ |
| **F-05** | **RESOLVED** | MA-DEC-023-ը գրանցված է [DECISION_REGISTER_HY.md](../architecture/DECISION_REGISTER_HY.md)-ում (OWNER_APPROVED, development only)։ MA-DEC-021-ի նպատակակետի մասը նշված է որպես փոխարինված։ Ստեղծված է [HOME_PAGE_PROTOTYPE_AUTHORIZATION_2026-12-09.md](../architecture/HOME_PAGE_PROTOTYPE_AUTHORIZATION_2026-12-09.md)։ Թարմացված են `CLAUDE.md`-ը, `AGENTS.md`-ը, `CHAT_UI_AUTHORIZATION_2026-12-07.md`-ը (superseded in part) և `PAGE_REGISTRY.md`-ը (Home-ը **visual prototype** է, DSG-06 չէ)։ | `pnpm run lint` (agent config validation)՝ 0 error։ |
| **F-01** | **RESOLVED** | Ստեղծված է վերջին կադրը՝ `apps/web/public/videos/home-final.webp` (1920×1080, 115 KB, t=16.983 վրկ)։ Այն `poster` է, ինչպես նաև stage-ի CSS ֆոն։ Home-ը երեք վիճակ ունի (`poster` → `video` → `final`)։ Վիդեոյի `error`-ը, մերժված `play()`-ը և `prefers-reduced-motion`-ը տանում են `final`-ի. վերջին կադրը և երկու link-երը մնում են տեսանելի։ Բնօրինակ վիդեոն չի փոխվել։ | Նոր E2E (desktop+mobile). poster-ը սպասարկվում է (`image/webp`), 404 վիդեո, չվերծանվող վիդեո, մերժված autoplay, reduced motion։ Բոլոր դեպքերում `data-stage=final`, ֆոնը վերջին կադրն է, link-երը տեսանելի են և աշխատում են։ |
| **F-06** | **RESOLVED** | Chat-ի rail-ի Home-ը `/` → `/home` ([navigation-rail.tsx](../../apps/web/src/app/chat/navigation-rail.tsx))։ Layout-ը և դիզայնը չեն փոխվել։ | E2E և իրական browser. Home → Communication → Chat → Home → Messages → Chat, session-ը պահպանվում է։ |
| **Task 5** (նոր պահանջ) | **RESOLVED** | Անիմացիան նվագում է մեկ անգամ browser session-ում. `sessionStorage`-ի `mz:home-animation-played` դրոշը (միայն `'1'`, ոչ մի auth տվյալ) դրվում է `playing` event-ի ժամանակ և ջնջվում sign-out-ի ժամանակ (header-ի կոճակ և սերվերի session-ended)։ Վերադարձը ցույց է տալիս վերջին կադրը անմիջապես։ | E2E. վերադարձ և reload → `final`, video element չկա. sign-out-ից հետո դրոշը `null` է։ Իրական browser. stage-ը `final` է կլիկից ~230–270 ms հետո։ |
| **F-11** | **RESOLVED** | `IdentityService.revokeSession`-ը հիմա վերադարձնում է `revoked` (true միայն եթե տվյալ caller-ի session-ը իրականում revoked է)։ Controller-ը `sessionEnded`-ը կանչում է **միայն** `revoked === true`-ի դեպքում (`DELETE /auth/sessions/:id` և `DELETE /auth/sessions/current`)։ HTTP պատասխանը չի փոխվել (204, ոչ մի enumeration)։ | Նոր integration թեստեր. «revoking a session id one does not own ends nobody else's sockets» և «the gateway disconnects only the revoked session's room»։ Հին կոդի վրա **fail** են, նորի վրա **pass**։ Իրական browser. A-ն ուղարկում է `DELETE` B-ի session ID-ով → 204, B-ի socket-ը մնում է բաց, B-ն մնում է signed in։ |
| **F-12** | **RESOLVED** | `MessengerService.edit`-ը transaction-ի ներսում ստուգում է block-ը երկու ուղղությամբ և վերադարձնում `403 CANNOT_MESSAGE`։ Պատմությունը և delete for everyone-ը (հաստատված վարքագիծ) մնում են։ `block.changed` outbox event-ը relay-ի միջոցով կանչում է `blockChanged`, որը մաքրում է typing target-ների cache-ը այս instance-ում և `serverSideEmit`-ով մյուս instance-ներում։ | Նոր integration թեստեր. «a block either way refuses edits; history and delete for everyone stay» և «a block drops cached typing targets, on this and other instances»։ Հին կոդի վրա **fail**, նորի վրա **pass**։ Իրական browser/API. block-ից հետո edit → 403, history-ն պահպանված է, delete-ը աշխատում է։ |

### F-17-ի ճշգրտում

Վերևում (բաժին 13 և 24) գրված է, որ hotspot-ները «ակտիվ են կոճակների երևալուց առաջ»։ Կադրերի ստուգումը (կադր 0 և վերջին կադր) ցույց տվեց, որ վիդեոյի **առաջին կադրում ամբողջ interface-ը արդեն տեսանելի է**, անիմացիա ունի միայն մեդուզան։ Այսինքն F-17-ի «անտեսանելի clickable տարածք» մասը սխալ էր։ Կոորդինատների կոշտ կապը վիդեոյի հետ մնում է իրական ռիսկ (R-7)։

### Ստուգումներ (2026-12-09)

| Ստուգում | Արդյունք |
|---|---|
| `pnpm run lint` | 0 error, 0 warning |
| `pnpm run typecheck` | pass (api, worker, web) |
| `pnpm test` (Jest + node) | Jest 21 suite / 174 test pass; node 7/7 pass |
| API integration (`meduzellar_test`, Redis 13/15) | 68/68 pass (ներառյալ 4 նոր թեստ, որոնք HEAD-ի կոդի վրա 4/4 fail են) |
| `test:oidc` | 12/12 pass |
| `pnpm run build` | pass (`/home`, `/chat` routes), `next-env.d.ts`-ը վերականգնված է |
| Home E2E (desktop + mobile) | 28/28 pass |
| Ոչ-վիզուալ E2E ամբողջությամբ, 2 worker | 238 pass, 2 skip, 2 timeout (`/this-page-does-not-exist`, ծանրաբեռնված մեքենա), որոնք առանձին rerun-ով pass են 4/4 |
| Իրական browser (Chrome, իզոլացված stack 3400/4101) | 12/12 pass. Registration → email verification → Home (վիդեո) → Communication → Chat → Home (վերջին կադր, ~250 ms) → Messages → Chat → Sign Out. F-11-ի և F-12-ի HTTP/socket ստուգումները նույնպես pass են։ 0 չսպասված console error |

Visual baseline-ները չեն թարմացվել։ Վիզուալ համեմատության թեստերը այս միջավայրում բաց են թողնված (տեքստի rendering-ի տարբերություն, տես բաժին 26)։

### Մնացած ռիսկեր

- `api.env`-ի տեղափոխումը կամ ջնջումը սպասում է owner-ի հաստատմանը (F-07)։
- `sessionStorage`-ի դրոշը կախված է tab-ից. նոր tab-ում անիմացիան նորից կնվագի։ Սա browser session-ի սովորական սահմանն է։
- Typing-ի cache-ը մաքրվում է block-ի transaction-ից հետո, երբ relay-ը մշակում է `block.changed`-ը (controller-ը relay-ը `kick` է անում անմիջապես, պահուստային ցիկլը 1 վրկ է)։ Այդ կարճ պատուհանում typing event-ը տեսականորեն կարող է անցնել. message-ը, edit-ը և open-ը արգելված են սերվերում transaction-ի մակարդակով։
- F-02, F-17 (կոորդինատներ) և R-7-ը (Home-ի HTML interface) մնում են բաց և պահանջում են դիզայնի որոշում։
- Production-ը մնում է փակ (MR-B1, MR-B2, G-11 սահմանները)։
