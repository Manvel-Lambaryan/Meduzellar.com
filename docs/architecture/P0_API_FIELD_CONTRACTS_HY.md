# P0 API field-level logical contracts

**ID:** MA-API-FIELDS-001 · **Status:** DELEGATED_APPROVED planning contract · **Phase:** A · **Implementation:** NONE. Յուրաքանչյուր operation-ի method/path, owner, action, rate class և event-ը սահմանված են [P0 route catalog-ում](AUTHORIZATION_AND_API_CONTRACTS_HY.md#p0-route-catalog). այս փաստաթուղթը տալիս է անհատական request/response, validation, state, հատուկ սխալ և acceptance սահմանները։ Երկու փաստաթղթերը միասին են canonical logical API contract-ը։ Machine-readable OpenAPI generation և executable tests-ը Phase B աշխատանք են։

## Ընդհանուր տիպեր և վարք

`Id` opaque UUID/ULID, մինչև 128 bytes; `Version` positive integer և ETag; `Time` RFC3339 UTC; `Locale` `hy|en|ru` P0; `Currency` ISO 4217 թույլատրված policy list-ից, 3 uppercase ASCII; `Minor` integer ≥0 և ≤ policy transaction cap, decimal/string/float մերժվում է; `Email` normalized ≤254, հասցեն չի արտացոլվում public error-ում; `Phone` E.164 string `+` և 8–15 թվանշան (country code-ով), normalized server-side, համարը չի արտացոլվում public error-ում ([MA-DEC-016](DECISION_REGISTER_HY.md)); `Text` UTF-8, NFC, trim, control-character rejection և per-field cap; `Ref` `{type:enum,id:Id,workspaceId?:Id}`; `Page<T>` `{items:T[],nextCursor:string|null}`։ Բոլոր response-ները թույլատրելի field allowlist ունեն. unknown request field → 400։ `Id`-ները opaque են, client-ը չի որոշում owner/provider state/ledger journal-ը։ Body չունեցող GET/DELETE request-ները միայն path/query/header են։ `If-Match` պարտադիր է PATCH/PUT և consequential approve/revoke գործողության վրա. բացակայելիս 428 `PRECONDITION_REQUIRED`, հնացած տարբերակ՝ 409 `VERSION_CONFLICT`։ `Idempotency-Key` պարտադիր է create-once mutation-ների համար, բացառությամբ register/recovery challenge, որտեղ challenge token-ը unique է. բացակայելիս 428։

Փակ nested տիպեր. `OrganizationProfile` = `{summary?:Text,website?:httpsURL,logoFileId?:Id}`; `PublicProfileSections` = `{headline?:Text,bio?:Text,skills?:string[],portfolioRefs?:Ref[]}`; `SupportMessage` = `{id:Id,authorKind:enum(requester,support),body:string,createdAt:Time}`; `JobFilters` = `{location?:string,remote?:boolean,category?:string}`։ `httpsURL`-ը HTTPS-only, առանց private IP/loopback fetch-ի; URL-ը ցուցադրելը ինքնուրույն server fetch չի թույլատրում։ P0 marketplace category = `frontend_ui|backend_modules|developer_tools`; Complete Projects/Plugins controlled pilot են՝ versioned policy enable-ից հետո։ `VerificationStatus` = `SUBMITTED|MORE_INFO_REQUIRED|APPROVED|REJECTED|EXPIRED`; verification scope-ը versioned policy-ի փակ enum է։ `CheckoutAction`-ը մինչև provider validation unavailable է; provider ընտրությունից հետո դրա միայն client-safe redirect/session fields-ը առանձին contract version-ով է հաստատվում։ `state:string` դաշտերը owner-ի [state machine](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md)-ի enum-ներից են, client-ը չի կարող նոր state ուղարկել։

Ընդհանուր սխալները, HTTP status-ները, audit/retry/transaction/pagination/CSRF/CORS և authorization-ը [MA-CONTRACT-002](AUTHORIZATION_AND_API_CONTRACTS_HY.md)-ից են։ Հատուկ սյունակի error-ը լրացուցիչ է։ Բոլոր write-երի acceptance-ը ներառում է valid positive case, malformed field, foreign tenant, stale membership/version, duplicate idempotency key, invalid state, permission denial և DB failure rollback։ Բոլոր read-երը ներառում են unauthorized/foreign resource concealment, cursor tamper և no side effect։ `Req → Res` նշագրության բոլոր field-երը պարտադիր են, եթե `?` չկա; `[]`-ը ցուցակ է, `enum(...)`-ը փակ արժեքների հավաքածու։ Response-ում `state`-ը server-owned է։

## Identity, workspace, authorization, verification

| Operation | Req → Res | Validation/state; հատուկ error կամ acceptance |
| --- | --- | --- |
| `registerAccount` | `{email:Email,phone:Phone,password:string,consentVersion:Version}` → `{accountId:Id,verificationPending:true}` | password ≥12 chars, ≤128 bytes; consent current; generic duplicate-email/phone response; one account per canonical email; one personal identity per canonical E.164 phone (MA-DEC-016) |
| `verifyEmail` | `{challenge:string}` → 204 | one-use hashed challenge, ≤30 min candidate, account-bound; reused/expired → `STATE_CONFLICT`; no email enumeration |
| `startPhoneVerification` | `{}` → `{expiresAt:Time}` | own account, phone on record unverified; bounded one-use code, rate/cost limit per account, phone and IP; resend cooldown; SMS provider deferred to B-01 (EV-13) |
| `verifyPhone` | `{code:string}` → 204 | one-use hashed code, short expiry, attempt limit then lock; account-bound; reused/expired → `STATE_CONFLICT`; no phone enumeration. Full platform access requires verified email and phone (MA-DEC-016) |
| `createSession` | `{email:Email,password:string,mfaCode?:string}` → `{sessionId:Id,expiresAt:Time}` + secure cookie | generic credential error, lock/rate policy; MFA when required; session rotation, no session ID fixation |
| `listSessions` | `cursor?,limit?` → `Page<{sessionId:Id,createdAt:Time,lastUsedAt?:Time,current:boolean}>` | own only, no token/PII; stable order |
| `revokeSession` | `path id:Id,If-Match` → 204 | own active session; revoke current session clears cookie; repeat revoke 204, foreign hidden |
| `startRecovery` | `{email:Email}` → 202 | identical public response existing/nonexisting; bounded challenge; no account disclosure |
| `completeRecovery` | `{challenge:string,newPassword:string}` → 204 | one-use account-bound challenge, password policy, revoke all sessions; expired/reused → generic 400/409 |
| `startOAuthLink` | `{provider:enum(google,github),returnPath:string}` → `{authorizationUrl:string,expiresAt:Time}` | relative allowlisted returnPath, state/nonce/PKCE, current session, risky link MFA; no arbitrary redirect |
| `completeOAuthLink` | provider callback `{code,state}` → `{linked:true,provider:enum}` | state/nonce single use, provider subject verified; already-linked other account → `STATE_CONFLICT`; no raw provider token. An identity created or linked through Google, GitHub or Apple must add and verify a unique phone before full access (MA-DEC-016) |
| `createOrganization` | `{name:Text,locale:Locale}` → `{id:Id,name:string,version:Version}` | name 2–120 chars; verified account, anti-abuse cap; creator owner membership atomic |
| `getOrganization` | `path id:Id` → `{id:Id,name:string,profile?:OrganizationProfile,version:Version}` | public fields only to anonymous; private fields require active membership |
| `listWorkspaces` | `cursor?,limit?` → `Page<{id:Id,name:string,membershipId:Id,roleLabels:string[]}>` | active memberships only; removed workspace never cached into response |
| `updateOrganization` | `path id:Id,If-Match,{name?:Text,profile?:OrganizationProfile}` → `{id:Id,version:Version}` | at least one mutable field; profile strict allowlist, max 4 KiB; foreign/last-owner policy denied |
| `inviteMember` | `path id:Id,{email:Email,role:string}` → `{invitationId:Id,expiresAt:Time}` | role delegable by inviter; max pending cap; no escalation; duplicate invite stable result |
| `acceptInvitation` | `{token:string}` → `{membershipId:Id,workspaceId:Id,policyVersion:Version}` | recipient verified email, token one-use/expiry, org active; raced revoke or second accept → `STATE_CONFLICT` |
| `revokeMember` | `path id/memberId,If-Match` → 204 | cannot remove last owner; membership/policy version increments; subsequent API/socket/worker denied |
| `transferOwnership` | `path id,{targetMemberId:Id},If-Match` → `{transferId:Id,state:"PENDING_ACCEPTANCE"}` | current owner MFA; target active and eligible; expiry candidate 24h; transfer alone does not remove owner |
| `acceptOwnershipTransfer` | `path id/transferId,{mfaProof:string},If-Match` → `{ownerMemberId:Id,policyVersion:Version}` | target identity, fresh MFA, pending transfer, preserve ≥1 owner atomically; stale grant denied |
| `grantPermission` | `path id/memberId,{roleIds:Id[]},If-Match` → `{policyVersion:Version}` | dedupe ≤20, delegable subset only, no security admin elevation from org owner; last-owner invariant |
| `getAuthorizationDecision` | internal `{actionId:string,resourceId:Id,workspaceId?:Id}` → `{allow:boolean,policyVersion:Version,reasonCode?:string}` | service authentication and origin actor required; no public endpoint/oracle; stale/missing policy → deny |
| `submitVerification` | `{subjectType:enum(person,organization),subjectId:Id,evidenceFileIds:Id[],consentVersion:Version}` → `{caseId:Id,status:"SUBMITTED"}` | owner/authorized org, clean private files, country/purpose; duplicate active case conflict |
| `getVerification` | `path id:Id` → `{caseId:Id,status:VerificationStatus,scope:string,updatedAt:Time}` | no raw KYC/document/provider data; own subject/assigned reviewer |
| `reviewVerification` | `path id,{decision:enum(approve,reject,request_more),reasonCode:string},If-Match` → `{caseId:Id,status:enum}` | assigned operator, MFA, evidence complete, immutable decision/audit; self-review blocked where required |

## Marketplace, Payments, Billing և Ledger

| Operation | Req → Res | Validation/state; հատուկ error կամ acceptance |
| --- | --- | --- |
| `applySeller` | `{principalRef:Ref,rightsDeclarationVersion:Version}` → `{sellerAccountId:Id,state:"PENDING_REVIEW"}` | verified personal/active organization owner, one active seller account per principal, rights declaration current; no payout eligibility implied |
| `getSellerAccount` | `workspaceId?` → `{sellerAccountId:Id,state:string,eligibilityScope:string,updatedAt:Time}` | own personal/organization principal only; no provider KYB evidence returned |
| `reviewSeller` | `path id,{decision:enum(approve,reject,request_more,suspend),reasonCode:string},If-Match` → `{sellerAccountId:Id,state:string}` | assigned operator MFA, Verification status and rights evidence, no self-review; suspension preserves existing customer entitlement |
| `searchProducts` | `q?,category?,sort?,cursor?,limit?` → `Page<{id:Id,title:string,priceMinor:Minor,currency:Currency,releaseId:Id}>` | published, approved and eligible only; q≤200; stale projection filtered by owner |
| `listSellerProducts` | `workspaceId?,cursor?,limit?,state?` → `Page<{id:Id,title:string,state:string,version:Version}>` | own seller context; inactive membership fails; drafts not public search results |
| `getProduct` | `path id:Id` → `{id:Id,title:string,description:string,releaseId?:Id,priceMinor?:Minor,currency?:Currency,state:string}` | active public product has release/price/currency; seller-owned draft may omit them; unlisted/blocked hidden to public |
| `createProduct` | `{title:Text,category:enum(frontend_ui,backend_modules,developer_tools),description:Text,workspaceId?:Id}` → `{id:Id,state:"DRAFT",version:Version}` | title 3–160, description ≤10k, category approved P0; workspace permission checked |
| `updateProduct` | `path id,{title?:Text,description?:Text,category?:enum},If-Match` → `{id:Id,version:Version}` | draft/reviewable fields only; published release immutable, new revision for content change |
| `publishRelease` | `path productId,{fileIds:Id[],licenseVersion:Version,priceMinor:Minor,currency:Currency}` → `{releaseId:Id,state:"PENDING_REVIEW"}` | 1–20 clean owned files, seller eligible, license approved, amount within cap; no active release overwrite |
| `reviewRelease` | `path releaseId,{decision:enum(approve,reject,request_changes),reasonCode:string},If-Match` → `{caseId:Id,state:string}` | assigned moderator MFA, digest-bound clean artifact, seller eligible, no self-review; approval does not publish until Marketplace rechecks current release/version |
| `createCheckout` | `{offerId:Id,releaseId:Id,currency:Currency,workspaceId?:Id}` → `{orderId:Id,state:string,checkoutAction?:CheckoutAction}` | P0 one seller/offer/currency, server price snapshot, no self-purchase; payment provider unavailable → 503 without charge |
| `getOrder` | `path id:Id` → `{orderId:Id,state:string,amountMinor:Minor,currency:Currency,releaseId:Id,createdAt:Time}` | buyer/delegated purchaser only; provider reference redacted |
| `listEntitlements` | `cursor?,limit?` → `Page<{id:Id,releaseId:Id,state:string,grantedAt:Time}>` | buyer workspace scope; inactive entitlement visibly marked, no delivery grant |
| `createDownloadGrant` | `path entitlementId,{fileId:Id}` → `{url:string,expiresAt:Time}` | entitlement active, exact release file clean, short TTL/single purpose; grant not a public durable URL |
| `getPaymentAttempt` | `path id:Id` → `{attemptId:Id,orderId:Id,state:string,amountMinor:Minor,currency:Currency}` | own buyer/finance scope, no provider secret/raw callback |
| `paymentWebhook` | provider path + raw signed body/headers → 202 after durable inbox | exact signature/timestamp/replay, provider account/amount/currency match; invalid signature 401, mismatch quarantine; never trust browser redirect |
| `requestRefund` | `{orderId:Id,amountMinor:Minor,reason:enum}` → `{refundId:Id,state:"REQUESTED"}` | buyer owns order, captured amount and cumulative pending/confirmed cap, policy window; no direct provider call |
| `reviewRefund` | `path id,{decision:enum(approve,reject),reason:string},If-Match` → `{refundId:Id,state:string}` | assigned finance operator, fresh MFA, non-self-review if possible; approved request emits durable command |
| `getRefund` | `path id:Id` → `{refundId:Id,orderId:Id,state:string,amountMinor:Minor,currency:Currency}` | requester or scoped operator, no sensitive provider details |
| `requestPayout` | `{sellerId:Id,amountMinor:Minor,currency:Currency},If-Match` → `{payoutId:Id,state:"REQUESTED"}` | scoped finance operator MFA, seller eligible, confirmed available proceeds reservation; no negative balance |
| `getPayout` | `path id:Id` → `{payoutId:Id,state:string,amountMinor:Minor,currency:Currency}` | scoped finance only; provider account details redacted |
| `getReconciliation` | `path id:Id` → `{id:Id,periodStart:Time,periodEnd:Time,state:string,mismatchCount:number}` | finance read+MFA, no raw payment instrument; mismatch count cannot be hidden |
| `getPlans` | `locale?,workspaceType?` → `{plans:[{planId:Id,version:Version,features:string[],priceMinor?:Minor,currency?:Currency}]}` | only active market/country plans; price is versioned, no implicit activation |
| `choosePlan` | `{planId:Id,priceVersion:Version,consentVersion:Version,workspaceId?:Id}` → `{subscriptionId:Id,state:string}` | eligible owner, explicit consent, current price; stale price → 409; payment state pending until verified |
| `cancelPlan` | `path id,If-Match` → `{subscriptionId:Id,state:"CANCEL_SCHEDULED",effectiveAt:Time}` | current owner/finance permission, no immediate retroactive fee change; repeat idempotent |
| `getUsage` | `workspaceId?,period?` → `{quota:number,used:number,reserved:number,periodEnd:Time}` | subject scope, nonnegative counters, `used+reserved≤quota`; no cross-tenant read |

## Network, Messenger, AI

| Operation | Req → Res | Validation/state; հատուկ error կամ acceptance |
| --- | --- | --- |
| `getProfile` | `path id:Id` → `{id:Id,displayName:string,publicSections:PublicProfileSections,version:Version}` | public projection only; private CV never embedded |
| `updateProfile` | `{displayName?:Text,bio?:Text,skills?:string[],visibility?:enum},If-Match` → `{id:Id,version:Version}` | displayName 2–120, bio≤4k, skills≤50, approved visibility; no arbitrary HTML |
| `createPortfolioProject` | `{title:Text,summary?:Text,sourceUrl?:httpsURL,fileIds?:Id[],visibility:enum(private,public)}` → `{id:Id,version:Version}` | own profile; title 3–160, summary≤4k, clean own files; source link is self-declared, no implied verification or server fetch |
| `listPortfolioProjects` | `path profileId:Id,cursor?,limit?` → `Page<{id:Id,title:string,summary?:string,sourceUrl?:string,version:Version}>` | public view returns approved visible items only; owner can see private items; revoked or hidden reference excluded |
| `updatePortfolioProject` | `path id:Id,If-Match,{title?:Text,summary?:Text,sourceUrl?:httpsURL,visibility?:enum(private,public),fileIds?:Id[]}` → `{id:Id,version:Version}` | own project; at least one field, clean files, version guard; visibility change rechecks permissions and updates projection |
| `uploadCV` | `{fileId:Id,visibility:enum(private,application_only)}` → `{cvId:Id,state:string}` | clean own private file, explicit purpose, never public by default |
| `getCV` | `path id:Id` → `{cvId:Id,fileGrant?:string,version:Version}` | own or recruiter assigned exact application; short grant, audit private read |
| `listJobs` | `q?,filters?:JobFilters,cursor?,limit?` → `Page<{id:Id,title:string,organizationId:Id,state:string}>` | published only, stale source filtered; q≤200 |
| `publishJob` | `{title:Text,description:Text,workspaceId:Id}` → `{jobId:Id,state:string,version:Version}` | recruiter permission, title 3–160, description≤10k, verified employer and approved job review policy |
| `applyJob` | `path jobId,{cvId:Id,coverText?:Text,consentVersion:Version}` → `{applicationId:Id,state:"SUBMITTED"}` | active job, own CV, applicant consent, duplicate active application blocked; no pay-to-apply gate |
| `listApplications` | `path jobId,cursor?,limit?` → `Page<{id:Id,applicantProfileId:Id,state:string,submittedAt:Time}>` | assigned recruiter exact job; no CV body in list |
| `getApplication` | `path id:Id` → `{id:Id,jobId:Id,state:string,coverText?:string,cvId?:Id}` | own applicant or assigned recruiter; CV delivery separate A-NET-01 check |
| `withdrawApplication` | `path id:Id,If-Match` → `{id:Id,state:"WITHDRAWN",version:Version}` | applicant only, eligible nonterminal state, consented processing stops subject to lawful retention; repeat/terminal transition safe, recruiter cannot withdraw |
| `reviewApplication` | `path id,{state:enum(IN_REVIEW,INTERVIEW,OFFERED,HIRED,REJECTED),note?:Text},If-Match` → `{id:Id,state:string,version:Version}` | only legal forward/terminal transitions, assigned recruiter, human decision, note private≤2k; WITHDRAWN belongs only to applicant |
| `listConversations` | `cursor?,limit?` → `Page<{id:Id,participantIds:Id[],lastMessageAt?:Time}>` | current participant, membership recheck; no content of revoked room |
| `createConversation` | `{participantIds:Id[],context?:Ref}` → `{id:Id,state:"ACTIVE"}` | P0 exactly 2 unique consenting participants, context authorization; duplicate pair/context stable by key |
| `listMessages` | `path conversationId,cursor?,limit?` → `Page<{id:Id,sequence:number,text?:string,fileIds?:Id[],createdAt:Time}>` | current participant, sequence stable; private content never indexed publicly |
| `sendMessage` | `path conversationId,{clientMessageId:Id,text?:Text,fileIds?:Id[]}` → `{messageId:Id,serverSequence:number}` | exactly one of text/file; text≤4k, ≤10 clean files, participant at commit, unique clientMessageId |
| `translateMessage` | `path messageId,{targetLocale:Locale,sourceRevision:Version,consentVersion:Version}` → `{translationId:Id,state:string}` | current participant, source revision current, consent/budget/quota, no original overwrite |
| `getTranslation` | `path id:Id` → `{translationId:Id,state:string,text?:string,sourceRevision:Version,targetLocale:Locale}` | current participant; stale revision visibly stale, never changes original |
| `createAIConversation` | `{title?:Text}` → `{id:Id,state:"ACTIVE"}` | title≤120, actor owns; quota/capability policy |
| `listAIConversations` | `cursor?,limit?` → `Page<{id:Id,title?:string,updatedAt:Time}>` | own or explicitly delegated workspace, no cross-tenant cache |
| `getAIConversation` | `path id:Id,cursor?,limit?` → `{id:Id,title?:string,messages:Page<{id:Id,role:enum(user,assistant),text:string,createdAt:Time}>}` | own/delegated scope; no provider raw traces or other tenant context |
| `sendAIMessage` | `path conversationId,{text:Text,contextRefs?:Ref[],modelPolicyVersion:Version}` → `{runId:Id,state:"QUEUED",streamUrl:string}` | text≤8k, refs≤10 each authorized, quota reserved atomically, provider policy/consent; prompt cannot authorize tools |
| `getAIRun` | `path id:Id` → `{runId:Id,state:string,usage?:{units:number,costMinor:Minor,currency:Currency}}` | own authorized run, usage final only after settlement |
| `streamAIRun` | `path id:Id,Last-Event-ID?` → SSE `{sequence,type,data}` events | signed/authorized session each connect, sequence monotonic, resumable durable status, no cached other tenant stream |
| `cancelAIRun` | `path id:Id,If-Match` → `{runId:Id,state:enum(CANCEL_REQUESTED,CANCELLED,COMPLETED)}` | own run, cancellation best effort after provider submission; settle measured usage and release remaining reservation; duplicate cancel stable |
| `getAIUsage` | `workspaceId?,period?` → `{usedUnits:number,reservedUnits:number,costMinor:Minor,currency:Currency,periodEnd:Time}` | own scope, settled vs estimated explicit, budget hard stop |

## Notifications, Storage, Support, Trust, Admin և Configuration

| Operation | Req → Res | Validation/state; հատուկ error կամ acceptance |
| --- | --- | --- |
| `listNotifications` | `cursor?,limit?` → `Page<{id:Id,type:string,createdAt:Time,readAt?:Time}>` | own recipient, private payload redacted; stable cursor |
| `updatePreferences` | `{channels:{email?:boolean,sms?:boolean,inApp?:boolean}},If-Match` → `{version:Version}` | mandatory security/transactional notices cannot be disabled; marketing opt-in separate |
| `requestUpload` | `{purpose:enum(product,cv,message,verification,ai),size:number,mediaType:string,checksum:string}` → `{uploadId:Id,url:string,expiresAt:Time}` | purpose-specific size/type cap, SHA-256 lowercase hex checksum (64 chars), tenant owner, private quarantine; URL short TTL |
| `completeUpload` | `path id,{checksum:string}` → `{fileId:Id,scanState:"QUARANTINED"}` | object version/checksum/size match; scanner job durable; no delivery until CLEAN |
| `createTicket` | `{topic:enum(account,commerce,safety,technical),body:Text,resourceRef?:Ref}` → `{ticketId:Id,state:"OPEN"}` | body≤5k, resourceRef accessible, requester identity; no financial operator impersonation |
| `replyTicket` | `path id,{body:Text}` → `{messageId:Id,state:string}` | body≤5k, own/assigned case; closed ticket state conflict; redact secrets |
| `closeTicket` | `path id:Id,{reasonCode:enum(resolved,withdrawn,duplicate,escalated)},If-Match` → `{id:Id,state:"CLOSED",version:Version}` | requester may withdraw own ticket; assigned support agent may close resolved/duplicate/escalated case; stale version → `VERSION_CONFLICT`; repeat same idempotency key returns original result; owner transaction emits `support.ticket_updated` and audit |
| `listTickets` | `cursor?,limit?` → `Page<{id:Id,topic:string,state:string,updatedAt:Time}>` | requester own or assigned support queue only |
| `getTicket` | `path id:Id` → `{id:Id,topic:string,state:string,messages:Page<SupportMessage>}` | requester/assigned operator, message pagination, no unrelated case |
| `reportContent` | `{resourceRef:Ref,reason:enum(spam,fraud,malware,abuse,rights),detail?:Text}` → `{caseId:Id,state:"OPEN"}` | valid accessible report target, detail≤2k, anti-spam; report does not auto-sanction |
| `reviewReport` | `path id,{decision:enum(no_action,restrict,remove,escalate),reason:string},If-Match` → `{caseId:Id,state:string}` | assigned moderator MFA, evidence/appeal path, source-owner command via contract |
| `listAdminTasks` | `cursor?,limit?,status?` → `Page<{id:Id,type:string,state:string,assignedTo?:Id}>` | assigned operator only, scope filter server-side |
| `decideAdminTask` | `path id,{decision:enum(approve,reject,escalate),reason:string},If-Match` → `{id:Id,state:string}` | task scope, MFA, no arbitrary domain mutation, dual control if required |
| `queryAudit` | `from:Time,to:Time,caseId?:Id,actorId?:Id,cursor?,limit?` → `Page<{id:Id,actionId:string,occurredAt:Time,outcome:string}>` | bounded interval≤31d candidate, explicit purpose/case, MFA; query itself audited |
| `activateConfig` | `path id,{reason:string},If-Match` → `{activeVersion:Version}` | reviewed version, MFA, no security invariant disable, atomic rollout/rollback record |

Logical request/response fields are specified. Provider-dependent checkout payload, exact webhook signature format, legal retention, final pricing and physical schemas remain validation items; client cannot assume a provider until EV-01–05 resolve. Exact enums for `category`, verification `scope` and region plan availability come from versioned policy records, never request-defined free text.
