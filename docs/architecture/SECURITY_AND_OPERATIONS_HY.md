# Անվտանգություն, սպառնալիքներ և գործառնական ճարտարապետություն

**ID:** MA-SEC-001 · **v1.0** · **Status:** DELEGATED_APPROVED պահանջներ, IMPLEMENTED չէ · **Authority:** [AGENTS.md](../../AGENTS.md#security-invariants), SP-DEC-007–008 · **Phase:** A։ Չի հավաստում certification կամ գործարկված վերահսկողություն։

## Անփոփոխ անվտանգություն

Գաղտնիքները պաշտպանել, արտաքին մուտքը վավերացնել, server-side resource authorization, անվտանգ password hashing, parameterized queries, PII-safe errors/logs։ Strict CORS allowlist, authenticated browser mutation-ի CSRF, secure cookie/TLS/CSP, input/output validation, tenant isolation, least privilege, rate/bot protection, signed/replay-protected webhook, vulnerability review, audit, backup/restore պարտադիր են։ Անվտանգության բացառության մեխանիզմ այս repository-ում չկա։ Unresolved Critical dependency-ը affected implementation-ը կանգնեցնում է։

## Trust boundaries և threat model

| Boundary / asset | Սպառնալիք | Վերահսկողություն | Վավերացում |
| --- | --- | --- | --- |
| Browser → API/session | credential stuffing, CSRF, token theft | Argon2id, revocable HttpOnly Secure cookies, SameSite, CSRF, rate/bot, MFA | recovery abuse, session revoke, origin tests |
| OAuth/OIDC provider → callback | account takeover by linking, code/state replay, mix-up, open redirect | Authorization Code + PKCE, one-use `state`/`nonce`, ID token validation (`iss`, `aud`, `exp`, signature), identity key = `sub`, no auto-link on email match, proof of ownership, allowlisted returnPath (MA-DEC-017) | state/nonce replay, wrong `aud`, linked-elsewhere, email-match takeover tests |
| Email/SMS code → account | code guessing, enumeration, SMS pumping and cost abuse | 6-digit CSPRNG code, keyed hash, short expiry, attempt limit, cooldown, per account/destination/IP/country limits, spend cap, bot check, provider-independent port (MA-DEC-018) | brute force, resend flood, toll-fraud country, timing and response-equality tests |
| Workspace → resource | cross-tenant read/write, stale role | deny default, membership/resource checks, versioned revocation | revoked member + concurrent request tests |
| Product/order/payment | forged callback, duplicate charge, release tampering | hosted checkout, signed webhook, inbox, idempotency, immutable release, reconciliation | duplicate/delayed webhook, timeout, crash |
| File upload → storage | malware, archive bomb/path traversal, public executable | size/type/content checks, quarantine, isolated scan, private object, authorized short TTL delivery | scanner outage, malicious archive, expired grant |
| CV/application/verification | unauthorized recruiter/admin access | private by default, scoped purpose, minimal provider reference, audit | access matrix, export/deletion review |
| Messenger/realtime | impersonation, forged room, replay, stale access | authenticated handshake/command, Origin policy, participant recheck, durable idempotent message | reconnect/revoke/duplicate send tests |
| AI request/tool | prompt injection, secret leakage, tenant crossing, budget abuse | untrusted content, tool allowlist, context minimization, per-resource auth, atomic reserve, audit | adversarial prompt, cross-tenant retrieval, parallel quota |
| Admin/support | overbroad privilege, insider misuse | scoped roles, MFA, step-up, separation of duties, audit | least-privilege negative tests |
| Provider/worker | forged webhooks, supply-chain compromise, retry storm | signature/replay checks, bounded retry, pinned reviewed deps later, isolation | failure injection, dependency audit |
| Cloud/backup | secret exposure, data loss, region mismatch | environment isolation, secret manager, encryption, restore drills, residency review | restore and access review |

AI-ը չի ստանում չսահմանափակված platform access։ Prompt, file, retrieval և model response-ը untrusted են։ AI-ը չի կատարում ինքնավար consequential finance/hiring/admin որոշում։ Private messaging-ը TLS և encryption at rest է. server-side translation-ի դեպքում E2EE պնդում չկա։ E2EE-ն առանձին ապագա mode է։ Call recording-ը default off, transcription/translation-ը participant notice/consent է պահանջում։ Private content-ը model training-ի համար չի օգտագործվում առանց իրավական հիմքի և քաղաքականության։

## Fail-closed, degradation և recovery

Fail-closed՝ authentication, authorization, seller eligibility, payment confirmation, ledger integrity, scan, private delivery, AI budget։ Degrade՝ email, analytics, translation, recommendation, secondary notification, AI generation։ Original text messaging-ը պետք է գործի, երբ translation provider-ը չի գործում և սեփական DB/authorization-ը հասանելի են։ Marketplace-ը AI-ից անկախ է։

| Failure | Սահման / վերականգնում |
| --- | --- |
| PostgreSQL | հիմնական durable writes դադարում են; fail safely; restore from tested backup/PITR, reconcile provider outcomes |
| Redis cache | presence/cache կորում են; DB-authoritative operations continue under load caps |
| Redis queue | jobs pause; durable outbox/process state-ից replay, dedupe |
| Object storage | upload/delivery unavailable; existing entitlements preserved |
| Payment/KYC provider | new affected commercial flow pauses; unknown result state, status/reconciliation, no blind retry |
| AI provider | AI/translation unavailable; original messaging and commerce independent |
| Worker crash | lease/retry/replay with idempotent consumer |
| Network/resource exhaustion | timeout, circuit breaker, bounded concurrency, backpressure, load shedding |

RPO≤15 րոպե և RTO≤4 ժամ՝ նախնական նպատակներ, իրական provider backup/restore test-ից կախված։ Backup-ը reliable չէ, մինչև restore-ը հաջողությամբ փորձված չէ։ Scope՝ PostgreSQL, critical object storage, configuration, ledger/audit evidence։ Recovery drill-ը ստուգում է data integrity, entitlement access և financial reconciliation։

## Observability և incident response

Թիրախ stack՝ Pino, OpenTelemetry, Sentry; provider/hosting compatibility ստուգել։ Չլոգավորել գաղտնիք, token, ամբողջ private prompt/message կամ ավելորդ PII։ Correlation ID-ն անցնում է API→outbox→worker→provider adapter։ Չափել API p95/errors, DB latency/pool, queue depth/age, job failure, provider latency, reconciliation mismatch, AI tokens/cost, auth anomalies, storage errors։ Alert severity-ը կապել business impact-ի և օպերատորի իրական հասանելիության հետ։ Incident-ը արձանագրում է detection, containment, recovery, customer/legal communication և postmortem։

## Privacy, trust, legal և operations

Data minimization, scoped access, retention/deletion/export/anonymization ու third-party processor register պահանջվում են։ Terms, Privacy, Seller/Buyer Agreements, licenses, refund, copyright, AI, cookie, retention, prohibited content, organization և international transfer policies-ը իրավաբանական ստուգում են պահանջում։ Ֆինանսական գրառման/entitlement-ի պահպանման ժամկետները իրավական որոշում են։ Գեներացված legal տեքստը attorney-approved չէ։

Trust & Safety-ը պահում է product ownership/copyright, malware, fake job, spam/fraud, report/block/appeal workflow-ներ՝ human review-ով։ Support P0՝ Help Center, tickets և մարդուն հասնող escalation։ Admin panel-ի user/verification/moderation/finance/support/AI/system գործիքները scoped role/resource checks ունեն. «բոլորը տեսնող admin» default չկա։ Փոքր թիմում մեկ անձը կարող է մի քանի դեր կատարել, սակայն approval/audit սահմանները չեն անհետանում։ Public launch-ից առաջ որոշել իրական հերթապահ, ֆինանսական review և incident-response կարողությունը։

## Նախաիրականացման ընդունում

Threat model-ը վերանայված է համապատասխան module owner-ի կողմից, authorization matrix-ը action/resource մակարդակով է, file scan pipeline-ը fail-closed է, payment webhook replay-ը փորձված է, AI quota concurrency և cross-tenant թեստերը անցել են, critical restore-ը փորձված է, privacy/legal/provider պայմանները հաստատված են։ Այստեղ ոչ մի acceptance test իրականում չի կատարվել։
