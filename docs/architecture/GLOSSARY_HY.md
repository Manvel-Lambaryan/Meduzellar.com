# Meduzellar Architecture բառարան

**ID:** MA-GLOSS-001 · **v1.0** · **Status:** DELEGATED_APPROVED terminology · **Phase:** A։

| Տերմին | Կանոնական իմաստ |
| --- | --- |
| User / Identity | Անձի միասնական authenticated account և security principal |
| Office / Organization | Կազմակերպական workspace, ոչ shared login |
| Workspace | Անձնական կամ կազմակերպական գործողության scope |
| Membership | Identity-ի՝ organization workspace-ին կապը, վիճակով և դերերով |
| Buyer / Seller | Նույն Identity-ի կամ organization-ի գործողության դերերը, առանձին հաշիվներ չեն |
| Product | Marketplace-ի փոփոխվող catalog listing |
| Release | Product-ի immutable, scan-ով հաստատված ֆայլային տարբերակ |
| Order | Հաստատված offer/price/currency snapshot-ի գնում |
| Payment | Արտաքին provider-ի հետ հաստատվող գումարային գործողություն. internal ledger-ը provider չէ |
| Entitlement | Գնորդի պահպանվող մուտքի իրավունք, listing metadata-ից անկախ |
| Subscription | Billing-ի plan-ի ժամանակային իրավունքը |
| Quota | Billing-ի հաշվառվող օգտագործման սահման և reservation |
| Verification | Տարբեր account/identity/seller/organization/payout eligibility փուլեր; email-ը KYC չէ |
| Conversation | Messenger-ի authorized participant-ների հաղորդակցության սահման |
| Message | PostgreSQL-ում durable բնօրինակ հաղորդագրություն, revision-ներով |
| Domain | Marketplace, Professional Network, Messenger, Custom AI արտադրանքային պատասխանատվություն |
| Shared Platform | SC-01–SC-16 logical shared capability-ներ, ոչ առանձին microservice-ներ |
| P0 / P1 / P2 | Product priority, ոչ runtime queue priority կամ implementation authorization |
| Phase A / B / C | Planning / implementation / pilot-launch՝ առանձին owner gates |

Ստատիկ UI localization-ը, user-generated content-ի լեզուն և AI translation-ը առանձին հասկացություններ են։ Timestamps-ը պահվում են UTC, ցուցադրվում locale/timezone-ով։
