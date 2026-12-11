# B-03a «Own professional profile» — լիազորում և իրականացման գրառում (2026-12-08)

**2026-12-10. [MA-DEC-032](DECISION_REGISTER_HY.md).** Owner-ի հստակ որոշմամբ մուտքից հետո ուղղորդումը այլևս `/` կամ `/marketplace` չէ. ակտիվ հաշիվը գնում է `/home`, onboarding-ի ավարտը կամ բաց թողնելը՝ նույնպես `/home`։ Նոր Individual-ը ակտիվացումից հետո դեռ սկսում է onboarding-ից։

## Լիազորում

Սեփականատերը 2026-12-08-ին ակտիվ զրույցում. «Լիազորում եմ B-03a-ն development-ի համար՝ պլանի առաջարկներով»։ Շրջանակը՝ [պլանի](PROFESSIONAL_ONBOARDING_PLAN_2026-12-08.md) §3–4։

- Միայն development և disposable database։ **Production-ը փակ է** (G-11-ը չի ընդլայնվել)։
- B-02-ին կախվածությունը այս նեղ փաթեթի համար բացառված է (ֆայլ, ծանուցում, policy չկա)։
- `OFFICE`/`USER` ընտրությունը ակտիվացումից հետո անփոփոխ է. ընտրություն չունեցողը ընտրում է մեկ անգամ։
- Նպատակակետը `/` է (`/chat` գոյություն չունի)։
- DSG-05-ի reference նկարները բացակայում են. դիզայնը ածանցված է գործող auth էջերից։

B-03-ի մնացածը, B-02-ը և B-04–B-12-ը լիազորված չեն։

## Իրականացված

| Մաս                     | Տեղ                                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Taxonomy (միակ աղբյուր) | `apps/api/src/professional-network/taxonomy.ts`                                                                           |
| API                     | `GET network/taxonomy`, `GET network/me/onboarding`, `GET/PATCH network/me/profile`, `POST network/me/profile/onboarding` |
| Identity                | public `Actor` contract, `POST auth/account/intent`, intent-ի ամրագրում                                                   |
| DB                      | migration `20261208000100_professional_profile` (3 աղյուսակ, դեր `mdz_api_professional_network`)                          |
| Web                     | `/onboarding`, հրավեր `/account/complete`-ում, մուտքից հետո ուղղորդում                                                    |

Պլանից շեղում. taxonomy-ն `apps/api`-ում է (Identity-ի նախադեպով), ոչ `packages/domains/professional-network`-ում։

## Միացումը development-ում

1. `pnpm --filter @meduzellar/api db:identity` — ստեղծում է Network դերը Neon **development** branch-ում և կիրառում migration-ը։ (Այս աշխատանքի ընթացքում **չի գործարկվել**։)
2. `.env.local`՝ `PROFESSIONAL_PROFILE_ENABLED=1`, `MDZ_DATABASE_API_OWNER_POOLS=2`։

`db:identity production`-ը այժմ դիտավորյալ մերժվում է, քանի որ այն կկիրառեր նաև այս migration-ը։ Production Identity-ի հաջորդ migration-ից առաջ սեփականատիրոջ որոշում է պետք։

## Ստուգումներ (2026-12-08, Windows)

- Պրոֆիլի HTTP integration՝ 10/10. Identity integration՝ 46/46 (disposable PostgreSQL 17.12, WSL Redis)։
- Jest, typecheck, ESLint, module boundaries՝ անցել են։
- Playwright՝ onboarding, behavior, accessibility, routes. 161 անցավ, 1 GitHub թեստ մեկ անգամ ձախողվեց JSON սխալով և կրկնելիս 10/10 անցավ։
- Visual suite՝ **ամբողջությամբ չի անցնում**. login/register baseline-եր repo-ում չկան, mobile workspace-ը տարբերվում է baseline-ից։ Այդ էջերի ֆայլերը չեն փոխվել, բայց ձախողումը մաքուր branch-ի վրա չի ստուգվել։

## Սահմանափակումներ

- UI-ն անգլերեն է (web-ում i18n չկա). `hy/ru` label կան status-ի, ուղղությունների և work preference-ի համար, ոչ մասնագիտացումների։
- «Other»-ի ազատ տեքստ չկա։
- Պրոֆիլի գրառումների առանձին rate limit և `network.profile_updated` event չկա։
- Իրական Google OAuth-ով ամբողջական ուղին ձեռքով չի ստուգվել (mock-ով Identity թեստերը անցնում են)։

## Addendum 2026-12-08: choice on the sign-up form

At the owner's request, `/register` shows an optional professional status and specialization choice for Individual (User) accounts only. It waits in `sessionStorage` and is saved through the same profile API after activation; the server rules are unchanged. A Google or GitHub sign-up that does not pass through `/account/complete` does not carry the choice over. `db:identity` has since been run on development.
