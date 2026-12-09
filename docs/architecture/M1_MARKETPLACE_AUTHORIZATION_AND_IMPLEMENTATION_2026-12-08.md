# Marketplace M1 «Վաճառողի ապրանքի սևագիր» — լիազորում և իրականացման գրառում (2026-12-08)

## Լիազորում

Սեփականատերը 2026-12-08-ին ակտիվ զրույցում. «Լիազորում եմ M1-ը development-ի համար»։ Շրջանակը՝ [տեսլականի §7](../marketplace/MARKETPLACE_OWNER_VISION_ARCHITECTURE_2026-12-08_HY.md)-ի M1-ը։

- Միայն development և disposable database։ **Production-ը փակ է** (API-ն հրաժարվում է մեկնարկել, `db:identity production`-ը մերժվում է)։
- B-05-ի նեղ ենթաշրջանակ. B-02-ին կախվածությունը այս փաթեթի համար կիրառելի չէ (ֆայլ, ծանուցում, հրապարակում չկա)։
- Վաճառողը միայն ակտիվ, `USER` ընտրած հաշիվ է։ Office-ը սպասում է Organizations մոդուլին։
- SellerAccount, invite-only ընդունում և audit դեռ չկան. դրանք պարտադիր են մինչև հրապարակումը (M2)։
- DSG-22-ի reference նկարները բացակայում են. դիզայնը ածանցված է գործող auth և onboarding էջերից։
- Արժույթը `USD`՝ որպես development-ի ենթադրություն, ոչ launch որոշում։

Մնացած փուլերը (M2–M7), B-05-ի մնացածը և վճարումները լիազորված չեն։

## Իրականացված

| Մաս      | Տեղ                                                                                                            |
| -------- | -------------------------------------------------------------------------------------------------------------- |
| API      | `GET marketplace/options`, `GET/POST marketplace/seller/products`, `GET/PATCH marketplace/seller/products/:id` |
| Կանոններ | strict validation, `If-Match` տարբերակ, 50 սևագիր մեկ հաշվի համար, օտար ապրանքը՝ 404                           |
| DB       | migration `20261208000200_marketplace_product_draft`, դեր `mdz_api_marketplace` (առանց DELETE)                 |
| Contract | `professional-network/public.ts`՝ ուղղությունների և տեխնոլոգիաների ընդհանուր բառարան                           |
| Web      | `/seller`, `/seller/products/new`, `/seller/products/[productId]`                                              |

## Միացումը development-ում

1. `pnpm --filter @meduzellar/api db:identity`
2. `.env.local`՝ `MARKETPLACE_ENABLED=1`, `MDZ_DATABASE_API_OWNER_POOLS=3` (connection budget-ը պետք է բավարարի)։

## Դիզայնի ընտրություն (2026-12-08)

Սեփականատերն ընտրել է «A-ի տեսքը՝ B-ի դասավորությամբ». Sapphire Glass ոճ, ձախ մենյու և քարտերի ցանց ([էսքիզներ](https://claude.ai/artifact/4bQGMq1dnjKYcs8gTv583g))։ Կիրառված է վաճառողի էջերում. կատալոգը M2-ն է։

## Սահմանափակումներ

- UI-ն անգլերեն է. սևագիրը ջնջել չի լինում. առանձին rate limit չկա։
- `/seller` տանող հղում դեռ ոչ մի էջում չկա։
- Visual baseline չկա։

## «Add Product» reference (2026-12-08)

Սեփականատերն ուղարկել է «Add Product» էջի նկարը («look like this design»). այն փոխարինում է վերևի ոճի ընտրությունը վաճառողի էջերի համար։ Նկարը repository-ում պահված չէ։

- Ավելացել է սևագրի `details` (migration `20261208000300_marketplace_product_details`)՝ delivery, license, platforms, repository, version, demo/docs հղումներ (միայն `https`), update, support, tags։ Վաճառողի հայտարարածն է, չի ստուգվում։
- Երևում են, բայց անջատված են՝ Publish, Visibility, նկարի վերբեռնում, որոնում և դեռ չստեղծված բաժինները։
- Reference-ից տարբերություններ՝ rich text editor չկա. նկարի gallery-ի օրինակներ, ծանուցումներ, նամակներ, լեզվի ընտրիչ և avatar չկան. սահմանները մնացել են 200 / 4000 (նկարում՝ 160 / 5000)։

## Սեփականատիրոջ դիզայնի reference-ներ (2026-12-08)

- [Կատալոգ](../design/references/marketplace/catalog.webp) — «this is full my marketplace design»։ **Դեռ իրականացված չէ**. կատալոգը M2-ն է և լիազորված չէ։
- [Add Product](../design/references/marketplace/add-product.webp) — իրականացված է (տես վերևում)։

## M2 — լիազորում և իրականացում (2026-12-08)

Սեփականատերը. «Լիազորում եմ M2-ը development-ի համար, բաց մենյու, 7 կատեգորիա»։ Production-ը, վճարումները և ֆայլերի վերբեռնումը փակ են։ Վերևի «կատալոգը դեռ իրականացված չէ» գրառումը այլևս ուժի մեջ չէ։

- Վիճակներ՝ `DRAFT → PENDING → PUBLISHED | REJECTED`։ Ցանկացած խմբագրում վերադարձնում է `DRAFT`։
- Հաստատողը՝ միայն `MARKETPLACE_REVIEWER_IDS`-ում նշված հաշիվը (էջ՝ `/seller/review`)։ Որոշումները գրանցվում են append-only `review_event` աղյուսակում։
- Հանրային՝ `GET marketplace/catalog`, `catalog/:id` (առանց owner-ի տվյալի), էջեր՝ `/marketplace`, `/marketplace/[productId]`։
- Կատեգորիաները (7) փոխարինում են ADR-009-ի 3-ը։ Գլխավորում օգտատիրոջ ոլորտի ապրանքները առաջինն են (70/30 կշռում չկա)։
- Սահմանափակումներ՝ նորագույն 100 ապրանք, որոնումը browser-ում. rate limit, invite-only ընդունում և կոդի ստուգում չկան։ Գնահատական, ներբեռնումների թիվ, գնում չկան։

## M3 — լիազորում և իրականացում (2026-12-08)

Սեփականատերը խնդրել է անցնել հաջորդ փուլին և ընտրել «Սեփական ստուգումներ»-ը այն հարցում, որտեղ նշված էր, որ ընտրությունը լիազորում է M3-ը՝ միայն development-ում։

- Նկարներ՝ մինչև 5, միայն մաքուր WebP (browser-ը փոխակերպում է), մինչև 1 MB։ Կոդ՝ ZIP մինչև 6 MB։ Պահվում են `apps/api/.local/marketplace`-ում (`MARKETPLACE_STORAGE_DIR`)։
- Ստուգումներ (`meduzellar-basic-1`)՝ արխիվի անվտանգություն, մնացած գաղտնիքներ, ծրագրեր և ներդրված արխիվներ, վտանգավոր հրամաններ, README/node_modules նշումներ։ Մերժված ZIP-ը չի պահվում. առանց անցած ստուգման հրապարակման հայտ չկա։
- **Չի ստուգվում՝** վիրուսներ, խոցելի dependencies, լիցենզիաներ, խորը վերլուծություն, կոդի գործարկում։ Passport-ը դա նշում է։
- Սահմանափակումներ՝ ստուգումը API process-ում է (մինչ ավելի լայն օգտագործում՝ առանձին մեկուսացված worker). rate limit և սկավառակի quota չկա. հանված ֆայլերը սկավառակից չեն ջնջվում. գնորդի ներբեռնում դեռ չկա (M5)։

## Production — լիազորում (2026-12-08)

Սեփականատերը. «Լիազորում եմ Marketplace-ը production-ում. Vercel Blob ուղիղ վերբեռնում, ZIP մինչև 50 MB, վաճառում են միայն իմ թույլատրած հաշիվները»։ Վերևի «production-ը փակ է» գրառումները Marketplace-ի M1–M3-ի համար այլևս ուժի մեջ չեն։ Վճարումները, M4+ և production-ի մյուս փակ մասերը մնում են փակ։

- Production-ում API-ն Marketplace-ը միացնում է միայն `BLOB_READ_WRITE_TOKEN`-ով և ոչ դատարկ `MARKETPLACE_SELLER_IDS`-ով։
- ZIP-ը browser-ից գնում է ուղիղ private Blob (10 րոպեանոց, մեկ ֆայլի token), ստուգվում է, չստուգված պատճենը ջնջվում է։ Web CSP-ի `connect-src`-ին ավելացել է միայն `https://vercel.com/api/blob`։
- Վաճառողի փոփոխությունները սահմանափակ են՝ 120 ժամում։ API function-ի `maxDuration`-ը՝ 60 վ։
- **Բաց ռիսկեր՝** վիրուսի և dependency ստուգում չկա. ստուգումը API process-ում է. հանրային կատալոգը rate limit չունի. private Blob-ի հոսքը production-ում դեռ փորձարկված չէ։
- **Դեռ չի արվել՝** production բազայի migration-ը, Blob store-ը, env-երը և deploy-ը։

`MARKETPLACE_AUTO_APPROVE=1` (սեփականատիրոջ խնդրանքով, 2026-12-08)՝ միայն development-ում հրապարակում է առանց հաստատողի. production-ում անտեսվում է։

## Ratings and comments (owner request 2026-12-08, development only)

The owner asked for a review section on the product page. Production keeps it closed: with
`NODE_ENV=production` the review endpoints answer 404 and no rating is shown.

- Data: `marketplace.product_review` (migration `20261208000600`), one row per account and product.
- API: `GET` (public) and `POST` (any active account, rate limited) `marketplace/catalog/:id/reviews`.
  Published products only; a seller cannot rate their own; author ids are never returned.
- Limits: no purchase check, names are typed and unverified, no moderation, takedown or delete.
  These are needed before production.

## M4 Shop Basic — լիազորում և իրականացում (2026-12-09, միայն development)

Սեփականատերը խնդրել է անցնել հաջորդ փուլին և ընտրել «M4 Shop Basic, միայն development»։ Production-ը, վճարումները, բաժանորդագրությունը և M5+ մնում են փակ։ Վերևի «M4+ փակ է» գրառումը M4-ի համար այլևս ուժի մեջ չէ, բայց միայն development-ում։

- Տվյալներ՝ `marketplace.shop` (migration `20261209000100`), մեկ խանութ մեկ վաճառողի համար, եզակի `slug`. DB role-ը կարող է SELECT/INSERT/UPDATE, ոչ DELETE։ Owner-ի id-ն cross-schema foreign key չունի։
- API՝ `GET/POST/PATCH seller/shop` (`If-Match` version, ինչպես ապրանքների մոտ) և հանրային `GET shops/:slug`։ Հանրային պատասխանը չի պարունակում owner, version, state. ցույց է տալիս միայն հրապարակված խանութը և նրա սեփականատիրոջ հրապարակված ապրանքները։ `NODE_ENV=production`-ում բոլոր shop endpoint-ները 404 են, `options`-ը `shop: null` է։
- Վալիդացիա՝ slug 3–32 նիշ (`a-z0-9` և միայնակ գծիկ, ծայրերում գծիկ չկա), վերապահված բառեր (`admin`, `api`, `shop`, …), թեմաներ՝ `ocean`, `sunset`, `forest`. անհայտ դաշտերը մերժվում են (strict)։ Զբաղված slug-ը՝ `400` `fields: [{slug, taken}]`։
- Web՝ `/seller/shop` (խմբագրիչ, sidebar-ում «My Shop») և հանրային `/shop/[slug]`։
- Թեստեր՝ API integration (5 նոր՝ իրավունքներ, մերժումներ, slug-ի եզակիություն, հանրային տեսանելիություն, DELETE-ի արգելք), web e2e (2 նոր՝ axe, overflow, light/dark)։
- **Սահմանափակումներ՝** ապրանքի էջը դեռ չի հղվում խանութին. խանութի բոլոր հրապարակված ապրանքները ցուցադրվում են (ընտրություն չկա). մինչև 100 ապրանք. բաժանորդագրություն, սեփական domain, editor և analytics չկան. slug-ի փոփոխությունը կոտրում է հին հղումը. production migration-ը չի արվել։

### M4 addendum: shop style studio (2026-12-09, development only)

A seller edits the shop in `/seller/shop` with a live preview that follows every choice before it is saved. Choices: banner style (aurora, waves, grid, minimal), banner title and description, a banner picture (WebP, up to 1 MB, uploaded after the text is saved, served by `GET /marketplace/shops/:slug/banner/:sha256`, private until the shop is published), colour theme and product card style (classic, overlay, list, outline). Migration `20261209000200_marketplace_shop_style` adds the columns. Production stays closed.

### M4 addendum: storefront layout (2026-12-10, development only)

A seller can choose the Storefront layout: a split hero with the banner picture, category tiles built from the shop's own published products, a featured row, up to four highlights (a listed icon, a title and a short text), and an optional promo block. Every word in these sections is the seller's; the page invents no ratings, delivery or return claims. The promo button only scrolls to the products, so links are not accepted. No email collection. Migration `20261210000100_marketplace_shop_storefront` adds `layout` and `storefront`; the API validates them strictly and falls back to defaults for stored data it cannot read. Production stays closed.
