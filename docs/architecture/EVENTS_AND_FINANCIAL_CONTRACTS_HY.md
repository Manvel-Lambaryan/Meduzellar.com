# Event, job և ֆինանսական պայմանագրեր

**ID:** MA-FIN-002 · **Status:** DELEGATED_APPROVED logical design; provider/accounting validation pending · **Phase:** A. No executable schema or provider integration.

## Event և job կանոն

Domain event-ը նույն module-ի ավարտված փաստն է. integration event-ը public versioned contract է. command-ը թույլտվություն պահանջող մտադրություն է, job-ը կատարման միավոր է, Socket.IO/SSE notification-ը միայն client projection է։ Notification-ը business fact-ի աղբյուր չէ։ Critical integration event-երը owner-ի ACID transaction-ում outbox row են, dispatcher-ը at-least-once փոխանցում է, consumer-ը `(consumer,eventId)` durable inbox uniqueness և business effect-ի նույն transaction-ով է մշակում։ Redis queue կորուստը չի ջնջում PostgreSQL outbox/process state-ը. scanner-ը վերագտնում է pending/expired lease-երը։ Exactly-once distributed delivery չի խոստացվում։ Event version-ը անհամատեղելի փոփոխության դեպքում բարձրանում է. անհայտ version → quarantine/dead letter + alarm, ոչ silent skip։ Per aggregate ordering՝ `aggregateVersion` monotonic, gap → defer/reload; cross aggregate global order չկա։ Retry՝ exponential backoff+jitter 5 bounded attempts, ապա durable failed state/manual replay, ֆինանսական uncertain արտաքին գործողությանը blind retry չկա։ Retention՝ outbox/inbox/journal-ը policy+legal review-ով, մինչև այդ ոչ purge; transient realtime delivery-ը կարող է TTL ունենալ միայն durable source-ից վերակառուցվելու դեպքում։

Ընդհանուր envelope՝ `{eventId,type,version:1,producer,occurredAt,correlationId,causationId,aggregateId,aggregateVersion,workspaceId?,classification,payload}`։ `correlationId` request/process-ինն է, `causationId` առաջացնող event/command ID-ն. root-ի դեպքում null։ Բոլոր ID-ները opaque; payload-ում token, full CV, KYC evidence, message body, prompt, card data չկա։ `classification`: PUBLIC, INTERNAL, RESTRICTED, FINANCIAL։ Consumer-ը միայն ցուցակվածը, այլ consumer-ը contract review է պահանջում։

| Event v1 / producer | Trigger և payload schema (required) | Authorized consumers / order / classification |
| --- | --- | --- |
| `identity.user_registered` / Identity | durable account creation `{accountId}` | Notifications, Audit / account / INTERNAL |
| `identity.email_verified` / Identity | one-use 6-digit code consumed (MA-DEC-018); no email address in payload `{accountId,verificationVersion}` | Authorization, Notifications, Audit / account / RESTRICTED |
| `identity.phone_verified` / Identity | one-use phone code consumed `{accountId,verificationVersion}`; no phone number in payload | Authorization, Notifications, Audit / account / RESTRICTED |
| `identity.session_revoked` / Identity | revoke `{accountId,sessionId}` | Authorization, Messenger / account / RESTRICTED |
| `identity.account_activated` / Identity | last requirement met: email and phone verified, consent current `{accountId,activationVersion}` | Authorization, Organizations, Notifications, Audit / account / RESTRICTED |
| `identity.external_identity_linked` / Identity | provider identity linked after verified callback and proof of ownership `{accountId,provider,linkId}`; no provider subject, email or token | Notifications (security notice), Audit / account / RESTRICTED |
| `identity.credential_changed` / Identity | password set, changed or reset `{accountId,kind:enum(password_set,password_changed,password_reset)}` | Notifications (security notice), Audit / account / RESTRICTED |
| `organizations.organization_created` / Organizations | create `{organizationId}` | Audit, Search / org / INTERNAL |
| `organizations.organization_updated` / Organizations | profile change `{organizationId,version}` | Search, Audit / org / INTERNAL |
| `organizations.membership_changed` / Organizations | accept/revoke/role link `{organizationId,accountId,membershipVersion,status}` | Authorization, Messenger, Audit / membership / RESTRICTED |
| `authorization.assignment_changed` / Authorization | policy commit `{subjectId,workspaceId,policyVersion}` | API auth cache, workers, Audit / subject / RESTRICTED |
| `verification.case_submitted` / Verification | evidence accepted into private case `{caseId,subjectId,scope}` | Verification worker, Audit / case / RESTRICTED |
| `verification.eligibility_changed` / Verification | reviewed decision `{subjectId,scope,status,version}` | Marketplace, Payments, Billing, Audit / subject / RESTRICTED |
| `marketplace.seller_admission_changed` / Marketplace | reviewed seller state `{sellerAccountId,principalRef,state,version}` | Billing, Payments, Audit / seller / RESTRICTED |
| `marketplace.release_published` / Marketplace | approved clean release `{productId,releaseId,version}` | Search, Notifications, Audit / product / INTERNAL |
| `marketplace.order_opened` / Marketplace | locked offer `{orderId,buyerId,sellerId,amountMinor,currency,priceVersion,expiresAt}` | Payments, Audit / order / FINANCIAL |
| `payments.attempt_confirmed` / Payments | verified settled provider state `{orderId,attemptId,providerRefHash,amountMinor,currency}` | Marketplace process manager, Ledger, Audit / order / FINANCIAL |
| `payments.attempt_unknown` / Payments | timeout/ambiguous provider response `{orderId,attemptId}` | Reconciliation, Audit / attempt / FINANCIAL |
| `marketplace.entitlement_granted` / Marketplace | confirmed order and clean release `{orderId,entitlementId,releaseId}` | Notifications, Storage, Audit / order / RESTRICTED |
| `payments.refund_state_changed` / Payments | verified refund status `{refundId,orderId,state,amountMinor,currency}` | Ledger, Marketplace, Notifications, Audit / refund / FINANCIAL |
| `payments.payout_state_changed` / Payments | verified payout status `{payoutId,sellerId,state,amountMinor,currency}` | Ledger, Notifications, Audit / payout / FINANCIAL |
| `ledger.journal_posted` / Ledger | balanced journal commit `{journalId,sourceType,sourceId,currency}` | Reconciliation, Audit / journal / FINANCIAL |
| `billing.subscription_changed` / Billing | consented state `{subscriptionId,planVersion,state}` | Quota, Notifications, Audit / subscription / FINANCIAL |
| `billing.quota_reserved` / Billing | atomic admission `{reservationId,scope,units,expiresAt}` | AI Gateway, Audit / reservation / INTERNAL |
| `network.job_published` / Network | approved job `{jobId,workspaceId,version}` | Search, Notifications / job / INTERNAL |
| `network.profile_updated` / Network | visibility/profile/portfolio projection change `{profileId,version,visibility}` | Search, Audit / profile / RESTRICTED |
| `network.application_submitted` / Network | consented application `{applicationId,jobId,applicantId}` | Notifications, Audit / application / RESTRICTED |
| `network.application_state_changed` / Network | recruiter stage decision or applicant withdrawal `{applicationId,jobId,state,version}` | Notifications, Audit / application / RESTRICTED |
| `messenger.message_persisted` / Messenger | DB message sequence committed `{conversationId,messageId,sequence,revision}` | realtime fanout, Notifications, Audit metadata / conversation sequence / RESTRICTED |
| `messenger.translation_requested` / Messenger | participant consent and quota `{messageId,revision,targetLocale,requestId}` | AI Gateway / message revision / RESTRICTED |
| `ai.run_requested` / Custom AI | context refs authorized, reservation `{runId,conversationId,reservationId}` | AI Gateway, Audit / run / RESTRICTED |
| `ai.run_cancelled` / Custom AI | cancellation settled or requested `{runId,reservationId,state}` | AI Gateway, Billing, Audit / run / RESTRICTED |
| `ai.usage_settled` / AI Gateway | metered result `{runId,units,costMinor,currency}` | Billing, Custom AI, Audit / run / FINANCIAL |
| `storage.scan_completed` / Storage | scanner verdict `{fileId,objectVersion,verdict}` | Marketplace, Network, Messenger, Audit / file / RESTRICTED |
| `storage.file_quarantined` / Storage | upload completion `{fileId,objectVersion,purpose}` | Scan worker, Audit / file / RESTRICTED |
| `notifications.preference_changed` / Notifications | scoped preference update `{recipientId,version}` | Delivery worker, Audit / recipient / RESTRICTED |
| `safety.case_opened` / Trust & Safety | report persisted `{caseId,resourceRef}` | Moderation queue, Audit / case / RESTRICTED |
| `safety.case_decided` / Trust & Safety | human decision `{caseId,resourceRef,decision}` | resource owner, Audit / case / RESTRICTED |
| `support.ticket_created` / Support | case persisted `{ticketId,requesterId}` | Notifications, Audit / ticket / RESTRICTED |
| `support.ticket_updated` / Support | reply or state change `{ticketId,version,state}` | Notifications, Audit / ticket / RESTRICTED |
| `config.version_activated` / Configuration | reviewed activation `{policyType,version}` | API, workers, Audit / policy / INTERNAL |

`Payment confirmation`-ը provider signed webhook կամ status reconciliation-ից է. client redirect success-ը ապացույց չէ։ Event payload-ի field-level JSON Schema-ն Phase B contract artifact է, սակայն required fields և meaning-ը այստեղ normative են։ Բոլոր financial consumer-ները amount/currency/provider reference և source state-ը owner contract-ով վերաստուգում են։

| Job ID / owner | Input, concurrency, timeout | Retry և recovery |
| --- | --- | --- |
| J-OUT / outbox dispatcher | `{outboxId}`; per aggregate serial; 30s lease | pending scan, inbox dedupe; Redis loss replay |
| J-MAIL / Notifications | `{notificationId,templateVersion}`; per recipient cap; 30s | bounded provider retry, delivery state, human escalation |
| J-SCAN / Storage | `{fileId,objectVersion}`; isolated worker, size cap; 5min candidate | fail closed, quarantine, rescan/manual review; archive bomb limits |
| J-PAY / Payments | `{attemptId,providerRef}`; per attempt serial; provider timeout | status query first, unknown hold, no second charge |
| J-REF / Payments | `{refundId,providerRef}`; per refund serial; provider timeout | status query first, no duplicate refund |
| J-PAYOUT / Payments | `{payoutId,providerRef}`; per seller cap; provider timeout | status query first, uncertain payout frozen |
| J-RECON / Ledger | `{providerId,period,checkpoint}`; single checkpoint; bounded batch | resume from checkpoint, mismatch incident, no overwrite |
| J-EXP / Marketplace | `{orderId,expiresAt}`; per order serial | recheck provider unknown before expire; rescan durable process |
| J-QUOTA / Billing | `{reservationId,expiresAt}`; per quota scope serial | release/settle idempotently; periodic orphan sweep |
| J-SEARCH / Search | `{sourceType,sourceId,version}`; per resource serial | rebuild projection from owner; redact on access |
| J-TRAN / AI Gateway | `{requestId,messageId,revision}`; bounded provider concurrency; policy timeout | quota settle/refund, no duplicate visible translation |
| J-AI / AI Gateway | `{runId,reservationId}`; per user cap; policy timeout | uncertain provider cost reconcile, one run record |
| J-RET / data owner | `{subjectId,policyVersion,checkpoint}`; bounded batch | retention hold recheck, evidence and resume |

Timeout values are candidate bounds, not measured provider guarantees. Worker service identity, signed internal command, originating actor and current resource/eligibility recheck are mandatory. Poison jobs retain durable failure and alert; operator replay uses same business idempotency key.

## Ֆինանսական state machine-ներ

Յուրաքանչյուր transition-ը owner-ի ACID write + outbox է; external operation-ն առանձին է։ `UNKNOWN` վիճակն արգելում է նոր external mutation մինչև provider status և reconciliation։ Եթե provider-ը չի տալիս idempotency/status evidence, affected integration-ը BLOCKED։ Բոլոր states-ը versioned, transition-ը compare-and-swap/unique constraint-ով։ `M` manual human review; `P` verified provider evidence; `T` timer with owner-state recheck։ Financial records append-only, correction journal-ով։

| Machine / initial | Allowed transitions (owner; trigger/condition) | Terminal, forbidden, recovery / acceptance |
| --- | --- | --- |
| Order `OPEN` | `OPEN→PAYMENT_PENDING` Marketplace checkout; locked offer. `PAYMENT_PENDING→PAID` Marketplace on verified Payments event. `OPEN/PAYMENT_PENDING→EXPIRED` T only no confirmed/unknown attempt. `PAID/PARTIALLY_REFUNDED→REFUND_PENDING→PARTIALLY_REFUNDED/REFUNDED` verified refund. `PAID/PARTIALLY_REFUNDED→DISPUTED` chargeback. | `EXPIRED/REFUNDED` terminal for purchase; paid→expired forbidden. Duplicate event one order/entitlement. Unknown → RECONCILE_HOLD, no expiry completion until status known. |
| Payment attempt `CREATED` | `CREATED→SUBMITTED` Payments with provider idempotency key. `SUBMITTED→CONFIRMED/FAILED/UNKNOWN` P/status. `UNKNOWN→CONFIRMED/FAILED` P reconciliation. | terminal CONFIRMED/FAILED; no resubmit UNKNOWN, no currency/amount change. Timeout test expects one provider charge. |
| Confirmation `UNSEEN` | `UNSEEN→VERIFIED` Payments signature+event inbox+amount/currency/merchant match; `VERIFIED→POSTED` after separately idempotent Marketplace order/entitlement and Ledger journal owner transitions. | duplicate callback no second journal or entitlement. Mismatch → QUARANTINED, alert. |
| Checkout expiry `SCHEDULED` | `SCHEDULED→EXPIRED` T after provider status check; `SCHEDULED→CANCELLED` confirmed paid. | no deletion; worker crash replays. Unknown attempt holds expiry. |
| Refund request `REQUESTED` | `REQUESTED→REVIEW→APPROVED/REJECTED` H permission+M, policy and remaining refundable cap; `APPROVED→EXECUTING` Payments. | denied/duplicate review no external call; no self-approval where second operator exists, founder exception audit. |
| Refund execution `EXECUTING` | `EXECUTING→CONFIRMED/FAILED/UNKNOWN` P; `UNKNOWN→CONFIRMED/FAILED` status. | cumulative confirmed+in-flight ≤ captured amount per currency. Partial refund only if provider and product policy support; entitlement adjusted per explicit policy, never silently recreated. |
| Chargeback `NONE` | `NONE→OPEN→WON/LOST` P evidence; `LOST→ADJUSTED` Ledger + entitlement policy. | dispute evidence immutable; duplicate dispute no double adjustment. Human fraud review; provider reversal reconciled. |
| Seller payout `ELIGIBLE` | `ELIGIBLE→REQUESTED→SUBMITTED→CONFIRMED/FAILED/UNKNOWN` Payments; `UNKNOWN→CONFIRMED/FAILED` P. | one payout per obligation/idempotency key; available proceeds reservation atomic; FAILED releases after evidence, UNKNOWN freezes. No assumption Meduzellar holds funds. |
| Entitlement `PENDING` | `PENDING→ACTIVE` Marketplace confirmed paid+clean release; `ACTIVE→SUSPENDED/REVOKED` verified refund/chargeback or adjudicated safety policy; `SUSPENDED→ACTIVE` appeal/reversal. | one entitlement per order line/release; never grant on redirect. Purchased rights remain independent of listing removal subject to policy/legal review. |
| Subscription `CHOSEN` | `CHOSEN→PENDING_PAYMENT→ACTIVE` explicit consent + confirmed payment; `ACTIVE→RENEWAL_DUE→ACTIVE/PAST_DUE`; `ACTIVE/PAST_DUE→CANCEL_SCHEDULED→CANCELLED` request/period end. | no auto activation after free allowance. Renewal uses consented terms, versioned price, idempotent invoice; unknown payment holds. |
| Quota reservation `AVAILABLE` | `AVAILABLE→RESERVED→SETTLED/RELEASED/EXPIRED` Billing atomic scoped balance and unique use ID. | `used+reserved≤limit`; concurrent admission test; duplicate settle no overcharge, Redis outage cannot change balance. |
| Commission policy `ZERO_INITIAL` | `ZERO_INITIAL→ALLOWANCE_EXHAUSTED→SELLER_CHOICE_PENDING→SUBSCRIPTION_ZERO_COMMISSION/COMMISSION_BASED` Billing explicit seller consent; new offer blocked while pending. | no retroactive rate on prior order, no automatic plan. Rate snapshot on offer/order; policy revision auditable. |
| Reconciliation `OPEN` | `OPEN→MATCHED/MISMATCH/UNKNOWN` Ledger compare provider settlement, Payments, ledger, order; `MISMATCH→INVESTIGATING→CORRECTED/ESCALATED` H. | correction is reversal/new journal; never erase mismatch. Daily checkpoint candidate, signed evidence, alert threshold any unexplained money mismatch. |

Every transition requires tests for legal path, forbidden prior state, stale version, duplicate request/event, concurrent requests, provider timeout, crash before/after outbox, amount/currency mismatch and reversal. No negative available seller proceeds, over-refund, double capture/payout or blind retry is permitted.

Marketplace ADR-009 PA-05/06-ի հատուկ invariant՝ մեկ order-ի համար մեկ **ակտիվ** PaymentAttempt։ Եթե provider-ում, այնուամենայնիվ, իրական երկրորդ capture է տեղի ունեցել, Payments-ը պահում է առանձին verified provider fact և `UNEXPECTED_CAPTURE` investigation record՝ առանց երկրորդ order/entitlement ստեղծելու։ Ledger-ը երկրորդ գումարը գրանցում է առանձին suspense/control journal-ով, reconciliation-ը նշում է mismatch, financial operator-ը authorized refund/reversal workflow է սկսում provider պայմաններով։ Երկրորդ capture-ը չի թաքցվում duplicate webhook dedupe-ով. dedupe-ը միայն նույն provider event/effect-ի կրկնությունն է վերացնում։ Այս սցենարի sandbox ապացույցը B-07/08 gate է։ Seller suspension-ը ինքնաբերաբար չի չեղարկում արդեն գնված usage entitlement-ը. dangerous artifact emergency delivery cutoff-ը առանձին audited safety decision է՝ գնորդի իրավունքների և refund policy-ի իրավական վերանայմամբ։

## Double-entry operational ledger

Journal `{journalId,sourceType,sourceId,sourceVersion,occurredAt,postedAt,currency,policyVersion,correlationId,reversalOf?,entries[]}`; entry `{accountId,side:DEBIT|CREDIT,amountMinor}` positive integer. `Σ debit = Σ credit` per journal and currency; no mixed-currency journal. ISO currency exponent from versioned metadata; conversion is separate paired journals with explicit FX evidence/rate, not implicit rounding. Money is integer minor units or exact decimal according to currency exponent; binary float forbidden. Round once at line allocation using documented half-even candidate, remainder assigned deterministically to one line; provider settlement amounts override estimates through reconciliation, never silent balancing. Unique `(sourceType,sourceId,entryPurpose,version)` avoids duplicate posting.

Operational account categories: provider clearing receivable/control, buyer payment control, seller proceeds obligation/control, marketplace commission revenue control, provider fee expense/control, refund payable/control, dispute/chargeback control, payout in transit/control, suspense for unresolved provider differences. Names describe reconciliation buckets, not statutory recognition or custody. Example for 100.00 USD captured, zero commission, 3.00 provider fee charged to seller under a **hypothetical contract**: debit provider clearing 10000 / credit seller proceeds 10000; debit seller proceeds 300 / credit provider fee control 300; payout confirmation debit seller proceeds 9700 / credit provider clearing 9700. Actual fee bearer, cash flow and accounts depend on contract and qualified accounting review. Refund posts a new reversing/adjusting journal linked to original, including fee treatment per provider evidence. Chargeback and payout failure likewise post explicit correction/control transfers. No journal is deleted or edited after posting. Daily reconciliation matches provider gross, fees, settlement, refunds, disputes and payouts by provider reference/currency, with unmatched suspense and human investigation.

Technical ledger is not statutory bookkeeping or tax advice. Legal entity/merchant-of-record, custody, VAT/tax, refund rights, commissions, seller payout obligations, accounting chart and retention require written provider terms and qualified counsel/accountant review [EV-01–05](ROADMAP_AND_VALIDATION_HY.md). Zero initial marketplace commission and consented seller choice remain planning policy, provider fees remain distinct.

Վերևի թվային օրինակում, եթե provider-ը փաստացի պահել է 300 minor-unit fee, settlement evidence-ով լրացուցիչ debit provider fee control 300 / credit provider clearing 300 journal-ը փակում է այդ երկու operational control balance-ը։ Եթե fee bearer-ը Meduzellar-ն է կամ provider-ը փոխանցում է այլ net amount, օրինակն անպիտան է և պետք է փոխարինվի պայմանագրով հաստատված journal mapping-ով։
