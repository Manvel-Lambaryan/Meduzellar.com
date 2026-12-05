# Տվյալներ, թույլտվություններ և պայմանագրեր

**ID:** MA-DATA-001 · **v1.0** · **Status:** DELEGATED_APPROVED logical design; physical schemas/API signatures `VALIDATION_REQUIRED` · **Authority:** SP-DEC-003–006 · **Phase:** A։ Ոչ մի Prisma model, SQL migration կամ endpoint այս փաստաթղթով չի ստեղծվում։

## Data ownership և logical ERD

Մեկ PostgreSQL-ը authoritative transactional store է։ Ստորևի անունները logical ownership area են, ոչ 20 ֆիզիկական PostgreSQL schema։ Redis-ը ephemeral/derived cache և queue է, object storage-ը binary է. երկուսն էլ ֆինանսական կամ հաղորդագրային ճշմարտության միակ աղբյուր չեն։ Cross-module write-ը միայն owner-ի public contract-ով է։ Physical schema/Prisma բազմասխեմա, permissions և migration strategy-ը նախաիրականացման validation են։

| Owner | Authoritative entities | Սպառող և սահման |
| --- | --- | --- |
| Identity | Account, Credential, Session, ExternalIdentity | բոլորը՝ authenticated principal contract |
| Organizations | Organization, Workspace, Membership, Invitation | բոլորը՝ membership snapshot/recheck |
| Authorization | Role, Permission, Assignment, PolicyVersion | API/worker՝ resource decision |
| Verification | VerificationCase, EligibilityStatus, ProviderReference | Marketplace/Payments՝ scoped eligibility |
| Billing | Plan, Subscription, Quota, Reservation, PricePolicyVersion | AI/Marketplace՝ admission/settlement |
| Payments | PaymentAttempt, ProviderEvent, Refund, Payout | Marketplace՝ verified state only |
| Ledger | Journal, Entry, Reconciliation | Finance՝ append/correction, balanced invariant |
| Storage | File, ScanState, ObjectReference, DeliveryGrant | բոլոր upload-ները՝ quarantine/authorized delivery |
| Notifications | Notification, Preference, DeliveryAttempt | domain event consumers |
| AI Gateway | ProviderRequest, AIUsage, CostRecord | Custom AI/translation՝ cost and limits |
| Search | Projection, IndexState | source owner-ի versioned projection; no source writes |
| Trust & Safety | Report, ModerationCase, Appeal | domain action via contract |
| Audit | AuditEvent | append-only security/business evidence |
| Admin Operations | AdminTask, Approval | scoped operator workflow |
| Support | Ticket, SupportMessage, Escalation | domain-linked case |
| Configuration | FeatureFlag, CapabilityPolicy | versioned controlled config |
| Marketplace | SellerAccount, SellerAdmission, SellerRestriction, Product, Offer, Release, Order, Entitlement, LicenseReference | SellerAccount-ը ճիշտ մեկ personal կամ organization principal-ի domain commerce profile է, ոչ նոր login/Organization կամ payment account; entitlement independent of listing |
| Professional Network | ProfessionalProfile, CV, PortfolioItem, Job, Application, InterviewInvite | public profile vs private CV/application |
| Messenger | Conversation, Participant, Message, MessageRevision, Translation, Receipt | authorized participants; original retained |
| Custom AI | AIConversation, AIRun, AIMessage | Gateway meters usage; chat owns conversation |

```mermaid
erDiagram
  ACCOUNT ||--o{ SESSION : has
  ACCOUNT ||--o{ EXTERNAL_IDENTITY : links
  ACCOUNT ||--o{ MEMBERSHIP : holds
  ORGANIZATION ||--o{ MEMBERSHIP : contains
  ROLE ||--o{ PERMISSION : grants
  MEMBERSHIP }o--o{ ROLE : assigned
  ACCOUNT ||--o{ VERIFICATION_CASE : subject
  ORGANIZATION ||--o{ VERIFICATION_CASE : subject
  ACCOUNT ||--o{ SELLER_ACCOUNT : personal_owner
  ORGANIZATION ||--o{ SELLER_ACCOUNT : organization_owner
  SELLER_ACCOUNT ||--o{ PRODUCT : sells
  PRODUCT ||--o{ RELEASE : publishes
  PRODUCT ||--o{ ORDER : sold_as
  ORDER ||--|| ENTITLEMENT : grants
  ORDER ||--o{ PAYMENT_ATTEMPT : attempts
  PAYMENT_ATTEMPT ||--o{ JOURNAL : records
  JOURNAL ||--|{ LEDGER_ENTRY : balances
  ORGANIZATION ||--o{ SUBSCRIPTION : owns
  SUBSCRIPTION ||--o{ QUOTA_RESERVATION : reserves
  CONVERSATION ||--o{ MESSAGE : contains
  MESSAGE ||--o{ MESSAGE_REVISION : changes
  MESSAGE_REVISION ||--o{ TRANSLATION : translated_as
  ACCOUNT ||--o{ AI_CONVERSATION : owns
  AI_CONVERSATION ||--o{ AI_RUN : executes
  AI_RUN ||--o{ AI_USAGE : measured_by
  ACCOUNT ||--o{ NOTIFICATION : receives
  ACCOUNT ||--o{ AUDIT_EVENT : acts
```

`ENTITLEMENT`-ը հնարավոր է մեկ order line-ի համար բազմակի լինի ապագա մոդելում. P0 single-offer/single-seller կանոնը թույլ է տալիս մեկ entitlement հարաբերության նախնական logical պատկերը։ Ֆիզիկական cardinality-ը վերջնականացվում է order line model-ի որոշմամբ։ Financial entry-ները exact decimal/integer minor units են՝ currency/rounding metadata-ով։ Posted journal-ը չի overwrite արվում։ Account deletion-ը չի ոչնչացնում ledger-ը կամ գնելու իրավունքը. retention/legal workflow-ը առանձին է։

Marketplace-ի պատմական [domain master](../marketplace/MEDUZELLAR_MARKETPLACE_MASTER_ARCHITECTURE_HY.md)-ի `SellerAccount`-ը Platform-ում Marketplace-ի authoritative seller-commerce profile է. `principalRef`-ը ստուգվում է Identity/Organizations-ի contract-ով, իսկ seller eligibility-ն Verification-ի authoritative status-ից է։ Հին `Settlement.LedgerEntry/SettlementBatch/PayoutReference` անվանումները **երկրորդ owner չեն ստեղծում**. operational journal/reconciliation-ը SC-07 Ledger-ինն է, provider attempt/refund/payout reference-ը SC-06 Payments-ինն է, Marketplace-ը պահում է order/fulfillment/source reference-ները և read-only seller earnings projection-ը Ledger/Payments contract-ներով։ Ֆիզիկական migration և namespace mapping-ը B-07-ի առանձին որոշում են։

[CT-SP-03/06](../custom-telegram/CUSTOM_TELEGRAM_SHARED_PLATFORM_DEPENDENCY_HANDOFF_HY.md)-ի նախկին առանձին «Realtime Translation owner»-ը Platform-ի 4-domain մոդելում նոր domain չէ. Messenger-ը տնօրինում է բնօրինակը, revision-ը, consent-ը և translation output/state-ը; AI Gateway-ը տնօրինում է provider request/usage/cost evidence-ը; Billing-ը՝ quota reservation/settlement-ը։ [AI-SP-05](../custom-ai/CUSTOM_AI_SHARED_PLATFORM_DEPENDENCY_HANDOFF_HY.md)-ի «AI admission/spend ledger»-ը run-specific usage/cost evidence է, ոչ երկրորդ financial ledger. money journal-ը միայն SC-07-ինն է, quota-ն միայն SC-05-ինը։ Մեկ translation operation ID-ը կապում է երեք owner-ների փաստերը՝ duplicate reservation կամ double charge բացառելու համար։

## Identity և authorization

Identity = մեկ անձի primary account։ Office = organization workspace, ոչ shared login։ Մարդը կարող է լինել buyer, seller, applicant, organization owner կամ member նույն identity-ով։ Registration՝ email/password կամ Google (OIDC), GitHub և Apple՝ նույն architecture-ի ապագա provider-ներ ([MA-DEC-017](DECISION_REGISTER_HY.md)); 6-նիշ code-ով email verification ([MA-DEC-018](DECISION_REGISTER_HY.md)); required, unique, verified phone ([MA-DEC-016](DECISION_REGISTER_HY.md))։ Social-ով ստեղծված հաշիվը password չի պահանջում. email-ի համընկնումը ինքնաշխատ linking չէ։ Սովորական գրանցումը passport չի պահանջում։ Argon2id, revocable server-controlled sessions, HttpOnly/Secure/SameSite cookies, CSRF, OAuth/OIDC-ի ստանդարտ library, recovery/rate limits։ TOTP և protected recovery codes՝ admin և բարձր արտոնության գործողությունների համար։ Exact token/session mechanism-ը security review է պահանջում։

**Identity lifecycle (MA-DEC-016/017/018).** Account state-ը Identity-ինն է. requirement-ները հաշվարկվում են server-ում։

| State | Entered by | Can do | Leaves by |
| --- | --- | --- | --- |
| `PENDING` | `registerAccount`, or `completeOAuthSignIn` for a new provider `sub` | restricted session: `getAccountStatus`, `verifyEmail`, `resendEmailVerification`, `completeAccount`, phone verification, sign-out | → `ACTIVE` when email verified, phone verified and consent current (`identity.account_activated`); unverified accounts expire after a retention period (policy candidate 30 days) |
| `ACTIVE` | all requirements met | full platform access subject to normal authorization | → `PENDING` if the phone or email is changed until re-verified, or consent version becomes outdated; → `LOCKED`, `SUSPENDED` |
| `LOCKED` | security trigger (credential stuffing, recovery abuse) | recovery only | recovery completion or security operator |
| `SUSPENDED` | Trust & Safety decision | appeal, data rights | adjudicated reversal |

Credential: optional Argon2id password hash (absent for social-only accounts). ExternalIdentity: `(provider, subject)` unique, one account each; linked only through a verified callback plus proof of ownership. Session: opaque, server-stored, revocable. Verification challenges: keyed hash of the code, purpose, destination hash, expiry, attempts, consumed time.

| Դեր | Աշխատանքային թույլտվություն | Պարտադիր լրացուցիչ ստուգում |
| --- | --- | --- |
| Owner | workspace ownership և role delegation | ownership transfer workflow + MFA |
| Administrator | կազմակերպական կառավարում | resource/tenant scope + MFA |
| Finance Manager | կազմակերպական ֆինանսական դիտում/գործողություններ | explicit finance permission, step-up, audit |
| Recruiter | job/application workflow | applicant consent և private CV scope |
| Seller Manager | product/release workflow | seller eligibility, listing ownership |
| Member | սահմանափակ աշխատանքային գործողություններ | resource permission |
| Viewer | թույլատրված ընթերցում | private-data visibility |

Դերերը թեկնածու taxonomy են։ Կոնկրետ permission matrix-ը կազմվում է action/resource մակարդակում՝ նախքան endpoint-ը։ Յուրաքանչյուր protected operation ստուգում է session, workspace, membership, role, permission, ownership, resource state և policy version։ Workspace ID-ը frontend-ից կամ event-ից authorization ապացույց չէ։ Membership revoke-ը արգելում է հաջորդ գործողությունները՝ ներառյալ WebSocket/SSE և worker retry։ Revocation race-ի համար պետք է versioned policy կամ transactionally rechecked membership. stale cache-ը չի կարող թույլատրել գործողություն։ Deny-by-default։

## API և event contracts

Արտաքին API՝ versioned REST/OpenAPI (`/api/v1/auth`, `organizations`, `marketplace`, `network`, `messenger`, `ai`, `billing`, `payments`, `verification`, `notifications`, `admin`)։ Socket.IO՝ durable message fanout/presence, SSE՝ AI streaming, verified webhook՝ provider callback։ Namespaces-ը logical են։ Authn/Authz, idempotency, pagination/cursors, errors առանց PII-ի, rate limits, CORS/CSRF/Origin policy և API version compatibility-ը contract-ի մաս են։ Public API implementation դեռ չկա։

Event envelope՝ `{eventId,type,schemaVersion,producer,occurredAt,correlationId,causationId?,workspaceId?,aggregateId?,aggregateVersion?,payload}`։ Payload-ը նվազագույն է, credential/private document չի ներառում։ Producer-ը authoritative owner-ն է։ Consumer-ը պահում է durable dedupe և version/ordering policy։ Outbox-ը նույն DB transaction-ում է business fact-ի հետ։

| Event v1 candidate | Producer | Սպառող / acceptance |
| --- | --- | --- |
| UserRegistered | Identity | Notifications; duplicate → մեկ logical welcome |
| IdentityVerified | Verification | eligibility projection; stale event չի նվազեցնում ստուգումը |
| OrganizationCreated | Organizations | Audit/Search; tenant scope validated |
| MembershipRevoked | Organizations | Authorization/Realtime; անմիջական recheck |
| ProductPublished | Marketplace | Search/Notifications; unpublished product removed |
| PaymentConfirmed | Payments | Marketplace/Ledger; verified, deduplicated, uncertain state reconciled |
| OrderCompleted | Marketplace | Entitlement/Notifications; one grant per order line |
| JobPublished | Network | Search/Notifications; private draft absent |
| ApplicationSubmitted | Network | Notifications; CV remains private |
| MessageCreated | Messenger | Socket fanout/translation; persistent before acknowledgment |
| SubscriptionActivated | Billing | entitlement projection; versioned pricing |
| QuotaExhausted | Billing | UI/AI Gateway; no overdraft race |

Logical job groups՝ financial, AI, translation, scan, notification/email, indexing, lifecycle։ Յուրաքանչյուր job-ի contract-ը սահմանում է owner, durable source, idempotency key, timeout, bounded retry, concurrency, priority, retention, dead-letter/recovery, telemetry։ BullMQ/Redis-ը ընտրված coordination ուղղություն է, բայց critical state-ը PostgreSQL-ում է։

## Գործարքային sequence-ներ

```mermaid
sequenceDiagram
  participant B as Buyer
  participant M as Marketplace
  participant P as Payments/provider
  participant L as Ledger
  B->>M: order + idempotency key
  M->>M: quote snapshot; seller eligibility
  M->>P: hosted checkout attempt
  P-->>P: signed webhook or verified status; ACID attempt fact + outbox
  P-->>M: verified payment event; durable inbox and ownership recheck
  M->>M: ACID order transition + one entitlement + outbox
  M-->>B: purchase status + authorized entitlement
  P-->>L: idempotent verified financial fact
  L->>L: balanced journal and provider reconciliation
```

```mermaid
sequenceDiagram
  participant U as User
  participant C as Messenger
  participant D as PostgreSQL
  participant R as Socket.IO
  participant A as AI Gateway
  U->>C: send(messageId, conversation)
  C->>C: participant + block policy
  C->>D: transaction: sequence + message + outbox
  D-->>C: commit
  C-->>U: durable accepted + cursor
  C->>R: fanout/reconnect
  C->>A: async translation by revision+target
  A-->>C: separate result/status
```

```mermaid
sequenceDiagram
  participant U as User
  participant AI as Custom AI
  participant B as Billing
  participant G as AI Gateway
  U->>AI: authorized run
  AI->>B: atomic reserve(max usage)
  B-->>AI: reservation
  AI->>G: bounded provider request
  G-->>AI: stream + measured usage
  AI->>B: idempotent settle/release unused
  AI-->>U: final status or unknown/reconcile
```

## Data lifecycle և acceptance

Classify public profile, private CV/application, communication content, verification reference, financial/audit record, AI prompt/file, secret։ Each owner defines create/update, access, retention, export, anonymization, deletion, backup expiry, cache invalidation, projection cleanup։ Exact periods and jurisdictional rules need qualified legal review։ Critical acceptance tests՝ duplicate/out-of-order webhook/event, payment timeout/crash, quota concurrency, tenant isolation, revoked member, scanner outage, expired download, prompt injection, AI cross-tenant leakage, worker/Redis/PostgreSQL failure։
