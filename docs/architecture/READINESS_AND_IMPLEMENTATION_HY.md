# Անվտանգություն, տվյալների կառավարում, գործառնական պատրաստվածություն և Phase B backlog

**ID:** MA-READY-002 · **Status:** DELEGATED_APPROVED planning controls; validation and owner gates pending · **Phase:** A. Բոլոր controls-ները պահանջներ են, ոչ implemented/tested փաստեր։ [Security baseline](SECURITY_AND_OPERATIONS_HY.md) և [authorization contract](AUTHORIZATION_AND_API_CONTRACTS_HY.md) պարտադիր են։

## Threat register

Likelihood/impact `L/M/H`՝ նախնական qualitative գնահատում։ Blocking scope-ը վերաբերում է միայն նշված feature-ի իրականացման/թողարկման gate-ին. յուրաքանչյուր validation test ապագա authorized միջավայրի համար է։

| ID · asset / trust boundary · scenario | L/I | Mitigation; validation; blocking scope |
| --- | --- | --- |
| TH-01 identity / browser→API · credential stuffing, session theft | H/H | Argon2id, revocable secure cookies, rate limits, MFA; abuse/revoke tests; auth release |
| TH-02 OAuth / provider→callback · account linking takeover | M/H | state, nonce, PKCE, verified provider subject, no auto-link on email match, proof of ownership (fresh sign-in or email code) before linking (MA-DEC-017); replay/link tests; OAuth release |
| TH-03 recovery / email→account · challenge guessing | H/H | generic response, hashed short-lived single-use code with attempt limit, session revoke (MA-DEC-018); enumeration/race tests; recovery release |
| TH-04 browser / origin→API · CORS/CSRF/XSS | H/H | exact origin allowlist, CSRF token, CSP, output encoding/sanitization; adversarial browser tests; web release |
| TH-05 DB / input→query · injection | M/H | schema validation, parameterized Prisma/raw query review; injection tests; DB feature release |
| TH-06 tenant / workspace→resource · IDOR, stale membership | H/H | server resource checks, versioned membership at commit; cross-tenant/concurrent revoke tests; all protected features |
| TH-07 file / upload→private storage · malware, archive bomb, traversal | H/H | quarantine, limits, isolated scan, clean-only grant; malicious archive/scanner-down tests; downloads |
| TH-08 download / URL→object · token reuse, leaked private file | M/H | short TTL scoped grant, object version, audit; revoked/expired grant tests; private delivery |
| TH-09 payments / provider→webhook · forgery, replay, mismatch | H/H | signature over raw body, timestamp, inbox, merchant/amount/currency check; replay/forgery tests; paid commerce |
| TH-10 finance / operator→provider · refund/payout fraud | M/H | scoped MFA, approval record, cap, idempotency, reconciliation; duplicate/unknown tests; payouts/refunds |
| TH-11 KYC/CV / provider or recruiter→private record · excess access | M/H | minimization, purpose binding, restricted storage, audit; access tests; verification/recruitment |
| TH-12 AI / untrusted prompt/tool→platform · injection and tool abuse | H/H | allowlist, per-resource auth, no autonomous finance/hiring, context isolation; red-team prompts; AI tools |
| TH-13 AI / context→provider · cross-tenant leak, privacy breach | M/H | scoped retrieval, DPA/consent, redaction; cross-tenant and provider log review; AI release |
| TH-14 URL fetch / API→network · SSRF | M/H | no arbitrary fetch by default, URL allowlist, egress rules, DNS rebinding protection; SSRF tests; fetch feature |
| TH-15 API/realtime / client→gateway · abuse, forged room | H/M | limits, authenticated handshake, per-command participant check, Origin policy; reconnect/revoke tests; realtime |
| TH-16 dependencies/CI / registry→build · supply-chain compromise | M/H | pinned versions, audit, provenance, least privilege, reviewed updates; SBOM/scan; Phase B bootstrap |
| TH-17 secrets/backup / ops→cloud · exposure or lost restore | M/H | secret manager, encryption, restricted access, restore drill; access/restore tests; pilot |
| TH-18 admin/log / operator→private data · insider abuse, PII leak | M/H | task-scoped roles, MFA, redacted logs, immutable audit; access/log review; admin release |
| TH-19 verification messaging / attacker→SMS/email provider · SMS pumping, toll fraud, code flooding | H/M | country allowlist, per account/phone/IP limits, cooldown, daily spend cap, bot check, provider fraud controls (MA-DEC-018, EV-13); cost-abuse tests; phone verification release |

## Data governance և privacy

Տվյալների owner-ը [logical ownership table](DATA_AND_CONTRACTS_HY.md)-ի module-ն է։ Classifications՝ PUBLIC (approved profile/listing), INTERNAL (operational IDs/policy), RESTRICTED (identity, CV, messages, prompts, support), HIGHLY_RESTRICTED (verification evidence, credentials, financial provider references)։ Processor-ը owner չէ. բոլոր export/erase հարցումները մեկ case ID-ով ուղղորդվում են owners-ին։ Ոչ մի routine log չի պահում content/secret։

| Data / owner / purpose | Access և minimization | Retention/delete/export plan; legal status |
| --- | --- | --- |
| Identity/contact/session / Identity / authentication | own user, scoped security operator; hashed credentials, no plaintext token | session expiry+revocation; account erasure request, legal hold check; policy proposed, legal review pending |
| Workspace/membership / Organizations / collaboration | active member scoped; invitation email only pending | revoke access immediately; historical actor pseudonym where permitted; legal review |
| Verification/KYC / Verification / seller eligibility | restricted reviewer/provider reference; avoid storing raw ID if provider can hold | case closure, provider deletion instruction, minimal status retained; qualified legal review |
| Order/payment/ledger / Marketplace, Payments, Ledger / commerce/reconciliation | buyer/seller own redacted, finance scoped | immutable financial evidence with legal retention hold; export redacted; accounting/legal review |
| Profile/CV/application / Network / hiring | public profile opt-in, CV/application purpose-scoped | owner export, applicant withdrawal and retention decision; employment/privacy review |
| Message/translation / Messenger / communication | participants only, translation provider only with notice/consent | per-conversation retention candidate; deletion/anonymization subject to other participant and legal hold; legal review |
| AI prompt/usage / Custom AI, AI Gateway / requested assistance/cost | user scoped, model minimal context, no training by default | export/delete content, retain minimal billing usage as required; DPA and international transfer review |
| File/scan / Storage / secure delivery | private object, clean state, short grant | orphan quarantine cleanup, entitlement/legal hold; retention policy pending |
| Audit/support/moderation / Audit, Support, Trust / safety and dispute | case assigned, redacted; access itself logged | retention category and appeal hold; legal review |
| Search/cache/backup / Search/infra / derived lookup and recovery | projection only, encrypted backup and scoped operators | deletion propagation, backup expiry and restore-time re-erasure queue; restore drill required |

Deletion workflow: verify requester/MFA → inventory owner records → freeze new processing where feasible → check statutory/contractual holds → erase or pseudonymize allowed records and processor copies → tombstone projections/cache → record exceptions and completion evidence → restore replay erasure list after backup recovery. Export includes machine-readable own data with third-party content redacted. Retention periods remain **unset** until counsel/accountant confirms jurisdiction, purpose and legal hold. Data processing purposes, lawful basis, international transfer, child/age policy, cookies, AI disclosure, user/seller/buyer terms, license, refund/dispute, copyright, hiring, moderation/appeal, processor DPA and breach notification require qualified legal review. Architecture requirement ≠ legal finding. Processor register must record entity, service, data class, region/subprocessors, transfer mechanism, DPA, retention, deletion route, breach route and review date before integration.

### Processor candidate register (not contracted)

| Processor candidate / data class / purpose | Region, DPA, transfer, retention, deletion, breach route | Status / blocking scope |
| --- | --- | --- |
| Payment provider / HIGHLY_RESTRICTED finance and KYB / charge, refund, payout | All fields unverified; determine merchant-of-record and seller data flow by contract | VALIDATION_REQUIRED; real money B-07/08 |
| AI model provider / RESTRICTED prompts/files and usage / inference, translation | Region/subprocessors, training exclusion, retention/deletion, DPA and transfer unverified | VALIDATION_REQUIRED; AI/translation provider processing |
| Email/SMS provider / RESTRICTED contact and delivery metadata / notices | Sender eligibility, region, DPA, retention, opt-out and breach route unverified | VALIDATION_REQUIRED; external notification pilot |
| Storage/scan provider / RESTRICTED and HIGHLY_RESTRICTED files / quarantine, scan, delivery | Region/key access, scanner subprocessors, retention/deletion and DPA unverified | VALIDATION_REQUIRED; private uploads/delivery |
| Hosting/DB/Redis/observability / all stored classes by component / runtime and recovery | Region, backups, support access, subprocessor, DPA and deletion evidence unverified | VALIDATION_REQUIRED; corresponding deployed slice |

Այս աղյուսակը procurement կամ processor approval չէ։ Իրական provider-ների անունները, պայմանագրային կողմը, տվյալների տեղակայումը և փոփոխության ամսաթիվը լրացվում են միայն պաշտոնական պայմաններով և անհրաժեշտ իրավական վերանայմամբ։ Candidate տեխնիկական ապացույցը [provider register-ում](PROVIDER_EVIDENCE_HY.md) է։

## Founder-operated operations և measurable gates

Owner is the initial accountable operator until a named delegate exists; no second reviewer is assumed. High-risk self-action is logged with delayed independent review once a qualified person is available; if law/provider requires independent approval, affected operation remains blocked. Safe automation: health alerts, deduped outbox replay, quota expiry, clean-only delivery, reconciliation comparison, backup scheduling. Human review: disputed money, unknown provider result, KYC exception, moderation appeal, security incident, production restore decision, legal communication. Support triage separates access/security, money, safety, normal questions; incident severity P1 data/financial compromise, P2 core outage, P3 isolated defect. P1: contain affected flow, preserve evidence, notify owner immediately, invoke provider/security contacts, reconcile before reopen; legal notification timing must be counsel-set. Customer messages state known impact/next update without speculation. Every incident has timeline, impact, recovery proof and follow-up.

| Gate | Minimum evidence required |
| --- | --- |
| Internal Alpha | authorized Phase B scope; secure auth and tenant tests; synthetic data; alerts and incident runbook; no real money/KYC without validation |
| Invite-only pilot | named duty coverage and support channel; consent/privacy review; isolated production-like environment, scan, backup restore test, abuse controls, provider DPA; participant cap |
| Paid pilot | merchant/seller payout eligibility and contract, legal/tax/accounting review, sandbox webhook/refund/payout/chargeback proof, daily reconciliation, refund operator, tested restore, financial incident drill |
| Controlled public launch | measured workload targets, sustained duty capacity, moderation/appeal, security review, data rights workflow, cost envelope, recovery and provider outage drills, owner release approval |

Recovery targets are **proposed**, not measured SLA. PostgreSQL+critical object data RPO≤15 min and service RTO≤4 h; availability target 99.9% monthly for core API excluding announced maintenance; P0 API p95≤300 ms, message persistence p95≤500 ms, search p95≤500 ms, critical queue oldest age≤60 s under nominal load, reconciliation daily with unexplained mismatch count 0 before paid pilot, AI first token p95≤5 s candidate and per-user budget hard cap. Exact AI model/provider-dependent targets require benchmark. Measure server-side tracing and independent synthetic client; publish sample count, interval, errors, cold/warm split, region and payload. Test workload candidates: 100 concurrent users, 10 writes/s, 1k active sockets, 100k products, 1m messages, 10k pending jobs and worst-case AI quota concurrency; scale to expected pilot x2 after demand evidence. Pass only if objectives hold for 1 h with zero cross-tenant/financial invariant violation; no dropped durable message or unexplained journal mismatch. Restore test: encrypted backup to isolated environment, verify latest restorable point, sample checksum/entitlement/ledger/outbox, replay erasure list, measure RPO/RTO. Failure injection: DB failover, Redis loss, worker kill between provider confirmation and journal, scanner down, provider unknown outcome, object outage and revoked membership during realtime; expected fail-closed/degrade behavior is in [security baseline](SECURITY_AND_OPERATIONS_HY.md). These tests have **not** run.

Domain recovery tier reconciliation՝ [CT-SP-12](../custom-telegram/CUSTOM_TELEGRAM_SHARED_PLATFORM_DEPENDENCY_HANDOFF_HY.md)-ի Messenger RTO≤2h թեկնածուն պահվում է որպես **ավելի խիստ** P0 Messenger թիրախ։ Քանի որ Messenger-ի durable writes-ը նույն PostgreSQL-ից են կախված, shared DB-ի Messenger-ին անհրաժեշտ recovery path-ն էլ պետք է ≤2h ապացուցի, մինչ Platform-ի մնացած core service-ների վերին ընդհանուր RTO≤4h է։ Marketplace RPO≤15min/RTO≤4h, Network/AI-ի նախկին RPO≤1h/RTO≤4h թեկնածուները չեն թուլացնում shared authoritative DB-ի ≤15min RPO-ն։ Եթե provider/restore drill-ը ≤2h-ը չի ապացուցում, Messenger pilot/production readiness-ը **NOT_READY** է, մինչև չափման կամ owner-ի նոր բացահայտ target որոշման ստացումը. թիվը լուռ չի փոխվում։

## P0 UX logical contract

P0 էջերի logical UX contract-ը հետևյալն է. բոլոր էջերն ունեն keyboard focus order, screen-reader label, mobile/tablet/desktop layout, հայերեն/անգլերեն/ռուսերեն static UI, UTC-ի locale display, loading/empty/error/denied/offline state։ Protected էջերը workspace switch-ից հետո նորից ստուգում են membership-ը. տվյալները երբեք չեն ցուցադրվում հին workspace cache-ից։ Color palette-ը [roadmap](ROADMAP_AND_VALIDATION_HY.md)-ում candidate է, semantic token կամ WCAG AA claim չէ մինչև measured contrast-ը։

| Էջ / P0 նպատակ | Պարտադիր վիճակ և գործողության սահման |
| --- | --- |
| Home, catalog, product, job search | public approved data; search latency/degraded state, no private projection leak |
| Signup, login, recovery, workspace switch | generic recovery response, MFA challenge, revoked membership/expired session state |
| Profile, portfolio, CV, organization | public/private preview, visibility/consent indicator, owner and recruiter scope |
| Seller dashboard, release, checkout, buyer library | moderation/scan pending, eligibility, immutable price, unknown payment, entitlement/download denial |
| Jobs, application, recruiter view | submitted/withdrawn status, consent, private CV, assigned recruiter scope |
| Conversation, attachments, translation | persisted/sending/retry, participant revoked, original text fallback, consent/cost notice |
| AI chat/history/usage | quota estimate and hard stop, streaming interruption, context source, provider unavailable |
| Plan/usage, notifications, support | explicit commercial choice, mandatory notice, ticket escalation and response status |
| Restricted admin verification/moderation/finance/audit/health | scoped case queue, MFA, maker/checker where available, redacted private data, outage banner |

Acceptance for each page: keyboard-only completion, screen-reader name/state, no tenant content after switch, no false paid/verified success on pending/unknown, and axe/manual WCAG AA checks in authorized UI environment. Exact visual design, copy, contrast measurements and usability testing remain product/UX validation.

Candidate palette-ի WCAG contrast հաշվարկը (sRGB relative luminance, 2026-11-30 local script, միայն նշված solid background/foreground զույգերի համար)՝ `#102039` on `#FFFFFF` 16.31:1, `#FFFFFF` on `#2456A6` 7.10:1, `#102B50` on `#DCE9FC` 11.53:1՝ normal text AA; `#3975C3` on `#DCE9FC` 3.80:1՝ normal text AA **չի անցնում**, միայն large text-ի 3:1 threshold-ն է անցնում։ Ուստի վերջին զույգը սովորական տեքստի semantic token չի դառնում։ Component state, hover/focus, opacity, icon և actual rendering contrast-ը Phase B UI validation են. palette-ի ստուգումը ամբողջական WCAG audit չէ։

Armenian search benchmark specification՝ owner-approved 200+ query/expected-result labeled corpus՝ հայերեն հոլովումներ, ուղղագրական տարբերակ, լատինատառ տառադարձություն, mixed script, exact product/job title, արգելափակված կամ revoked visibility և 0-result դեպքերով։ Երկու bilingual reviewer adjudication՝ disagreement գրանցմամբ։ Candidate pass՝ Recall@10 ≥0.85 և MRR@10 ≥0.70, private hit leak = 0, p95≤500 ms տվյալների վերևում նշված workload-ով; corpus/threshold-ը pilot-ում calibration է պահանջում։ Translation benchmark՝ 100+ consented կամ սինթետիկ domain sentence յուրաքանչյուր `hy↔en`, `hy↔ru`, `en↔ru` ուղղության համար, human adequacy/fluency blind 1–5 scale, critical meaning error = 0 safety/financial instructions-ի sample-ում, mean ≥4.0, original text always accessible, quota/cost per 1k characters և p95 latency չափված։ Ոչ corpus, reviewer, provider call կամ benchmark արդյունք այս փուլում չկա։

## Dependency-driven future backlog

**2026-12-01 authorization update:** [B-00 is expressly authorized and DSG-01 is separately conditional](PHASE_B_AUTHORIZATION_2026-12-01.md). The future-status wording in this baseline table applies to B-01–B-12 and to B-00 before the dated grant. No production or Phase C grant exists.

**2026-12-02 database readiness update:** [Neon development integration](NEON_DEVELOPMENT_INTEGRATION_2026-12-02.md) was separately authorized and verified without a business schema or production change. The owner subsequently authorized the [Prisma database foundation package](DATABASE_FOUNDATION_NEXT_PACKAGE_HY.md), but its [physical ownership and migration/test prerequisites](DATABASE_FOUNDATION_AUTHORIZATION_GATE_2026-12-02_HY.md) remain blocked. It is not a B-00 gate pass or permission to begin B-01.

**Later 2026-12-02 gate update:** [ADR-013/015](ADR-013-PLATFORM-PHYSICAL-SCHEMA-OWNERSHIP_HY.md) record delegated physical ownership and migration/test policy; [ADR-014](ADR-014-PLATFORM-DB-ROLES-AND-CROSS-DOMAIN_ENFORCEMENT_HY.md) requires an owner decision. [INC-DB-001](DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md) remains open for the exposed production credential. EV-11 and Database Foundation implementation are blocked; B-00/DSG-01 and B-01 gates remain independent.

**2026-12-04 status:** the paragraph above is superseded. [INC-DB-001 is closed](DATABASE_CREDENTIAL_INCIDENT_2026-12-02_HY.md), [EV-11 passed](DATABASE_FOUNDATION_EV11_STATUS_2026-12-02_HY.md), ADR-014 Option C is owner-approved, and the [Database Foundation](DATABASE_FOUNDATION_NEXT_PACKAGE_HY.md) is complete in development. B-00 is complete. The Pre-Launch application is [retired](PRE_LAUNCH_RETIREMENT_2026-12-04.md). B-01–B-12 still require explicit owner authorization.

### B-00 owner authorization dossier — preparation only

**Objective:** future Platform workspace and toolchain skeleton that demonstrates the frozen module boundaries, with no domain behavior. This is a proposed package, not Phase B authorization. A future owner grant must name B-00, the approved document revisions, and the writable target. It does not grant B-01–B-12.

**Authorized scope after that grant:** a separate Platform monorepo workspace with thin web, API and worker composition roots, empty domain and Shared Platform module packages, contract-only exports, dependency boundary checks, local test configuration, and security foundations. The root Platform planning documents and existing `apps/pre-launch` application remain independent. No feature endpoint, database model/migration, real provider adapter, payment flow, monetary operation, external CI activation, deployment or production configuration belongs to B-00.

**Required inputs:** [Architecture](../01-ARCHITECTURE.md), [Technology Card](../TECH_CARD.md), [decision register](DECISION_REGISTER_HY.md), [data ownership](DATA_AND_CONTRACTS_HY.md), [authorization/API](AUTHORIZATION_AND_API_CONTRACTS_HY.md), [field contracts](P0_API_FIELD_CONTRACTS_HY.md), [events/finance](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md), [security](SECURITY_AND_OPERATIONS_HY.md), [traceability](P0_TRACEABILITY_HY.md), this backlog, and repository `AGENTS.md`. Validate current supported Node, TypeScript, Next.js/React, NestJS, Prisma, PostgreSQL and package-manager compatibility from primary release and peer metadata before exact version selection; record the matrix and security advisories. Choose minimal pinned dependencies only after license, transitive dependency, peer, runtime and vulnerability review. Do not inherit Pre-Launch pins or its npm lockfile.

**Composition and boundaries:** web renders UI and calls public API contracts, never imports server persistence; API owns request validation, identity context, server authorization and module orchestration; worker composes owner public commands and durable job handlers, never imports API private internals. Four product domains and 16 shared logical modules are packages or explicit internal boundaries, not separate deployments. One owner per write model; cross-module reads/commands use public contracts. Automated import and cycle rules reject deep imports, reverse shared dependencies, cross-owner writes and worker/API private coupling. Any boundary exception requires an architecture decision and cannot waive security invariants.

**Local isolation/security:** use synthetic data and loopback-only local services, separate Platform env names, credentials, stores, ports and build output from Pre-Launch. Example env files contain names and safe placeholders only. Bootstrap deny-default server authorization, external input validation, parameterized DB access policy, secure password hashing policy, secret redaction, safe errors, CSRF/CORS/Origin policy, and test fixtures for tenant denial. No secrets or provider accounts are created by B-00.

**Deliverables and acceptance:** reviewed compatibility/dependency matrix; reproducible workspace manifest and lockfile under the future grant; empty composition roots; boundary checker; local env example; security policy/test harness; README with commands and ownership map; passing format/lint/type/build, boundary-negative tests, secret scan and dependency security review in an isolated environment. Evidence must identify tool versions, commands and failures. Rollback is removal of the new isolated Platform skeleton and its local synthetic outputs after confirming target paths; never reset or delete Pre-Launch or unrelated user files. Stop if versions conflict, a critical vulnerability remains, a required security control cannot be represented, local isolation fails, the owner grant is absent, or a requested change reaches B-01+, money movement, provider integration, CI, production or Phase C.

Each row is a future Phase B task, **NOT_GRANTED**. Common security requirement: [threat register](#threat-register), server-side deny-by-default, safe logs, input validation. Common deliverable: implementation+contract+operational documentation; common tests: unit/integration/negative auth and idempotency where relevant. Complexity S/M/L/XL is relative, not a schedule. Out-of-scope for every task: production deployment, unrelated domain, Phase C launch. Blocker column names additional evidence/approval.

| ID / phase / domain · objective & scope | Dependencies, reference, additional blocker | Deliverable / acceptance / tests / complexity |
| --- | --- | --- |
| B-00 / B / platform · authorized workspace and toolchain | Phase B explicit grant; [TECH_CARD](../TECH_CARD.md), [architecture](../01-ARCHITECTURE.md); EV-12 | isolated skeleton after approval, pinned versions, boundary lint; build/type/security scan; M |
| B-01 / B / Identity+Organizations+Authorization · personal and organization access | B-00; [permission contract](AUTHORIZATION_AND_API_CONTRACTS_HY.md) | session, invitations, revoke, role version; cross-tenant/race/MFA tests; XL |
| B-02 / B / Audit+Config+Notifications+Storage · shared admission | B-01; [events](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md); EV-13/14 for external send/download | durable audit, versioned policy, private quarantine; scanner-down and delivery tests; L |
| B-03 / B / Network vertical slice · profile→job→application | B-01,B-02; [domain](../professional-network/MEDUZELLAR_PROFESSIONAL_NETWORK_MASTER_ARCHITECTURE_HY.md); privacy review | scoped CV/application; recruiter denial and export tests; L |
| B-04 / B / Messenger vertical slice · 1:1 durable text | B-01,B-02; [domain](../custom-telegram/MEDUZELLAR_CUSTOM_TELEGRAM_MASTER_ARCHITECTURE_HY.md); EV-08/09 | persisted-before-fanout message, reconnect; revoke/duplicate/queue loss tests; XL |
| B-05 / B / Marketplace catalog · seller draft→review→clean release | B-01,B-02; [domain](../marketplace/MEDUZELLAR_MARKETPLACE_MASTER_ARCHITECTURE_HY.md); scan/eligibility | public catalog, private file, moderation; foreign seller/malware tests; L |
| B-06 / B / Billing+Quota · consented plan and atomic reservation | B-01,B-02; [finance](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md); pricing/legal review for paid plan | no auto plan, versioned policy, quota; parallel reserve tests; L |
| B-07 / B / Payments+Ledger · provider-independent financial core | B-05,B-06; EV-01–05, accounting review for actual money | attempt, verified webhook, balanced journal, reconciliation; duplicate/unknown/crash tests; XL |
| B-08 / B / Commerce vertical slice · checkout→paid→entitlement→refund/payout | B-07; provider sandbox and payout contract | one entitlement/payout/refund, secure grant; full failure matrix; XL |
| B-09 / B / Custom AI + translation · bounded chat and messaging translation | B-04,B-06; EV-06/07, DPA, model cost | Gateway, consent, quota, SSE; prompt injection/cross-tenant/cost tests; XL |
| B-10 / B / Support+Trust+Admin · restricted operations | B-01,B-02, relevant domain; legal/moderation policy | case workflows; operator scope/self-review tests; L |
| B-11 / B / Search+cross-domain · rebuildable discovery | B-03,B-05; EV-20 | projection/rebuild; stale private result tests; M |
| B-12 / B / validation · security/recovery/performance | B-01–11 as affected; EV-08–20 | measured reports, restore/game day, accessibility; no readiness claim before pass; XL |

**B-00–B-12 contract for future task cards.** Each stable ID above remains the task identifier. The first column is objective and scope; the second gives dependencies, canonical architecture reference and specific gate; the third is expected deliverable, acceptance and representative required tests. Every task also requires the repository [security invariants](../../AGENTS.md#security-invariants), [authorization/API contract](AUTHORIZATION_AND_API_CONTRACTS_HY.md), [event/finance contract](EVENTS_AND_FINANCIAL_CONTRACTS_HY.md) where applicable, negative tenant/resource authorization tests, input validation and redacted audit/error evidence. Missing external evidence blocks only the affected integration or launch scope; missing security invariant blocks the affected implementation. Every B task requires an explicit owner Phase B authorization naming scope, and B-00 does not automatically authorize B-01–12. Real monetary operations, production deployment and Phase C require separate gates. Future task cards must record the exact deliverable, acceptance test result, reviewer and unresolved blocker before claiming completion.

**Track separation.** Non-financial sequence: B-00 → B-01 → B-02; then B-03, B-04 text, B-05 draft/catalog, B-06 free quota, B-10 restricted support/admin and B-11 search according to their stated dependencies. B-09 AI Gateway contracts may be designed after B-04/B-06, while live AI requires EV-06/07 and privacy proof. Financial sequence: EV-01–05 provider/merchant/seller eligibility, legal/tax/accounting review and financial contract confirmation → B-07 provider-independent core and sandbox → B-08 checkout/entitlement/refund/payout failure matrix → paid pilot reconciliation, restore and operations drills. Simulated providers may be used only under separately authorized Phase B scope and do not establish commercial readiness.

Order allows non-financial slices B-03/B-04/B-05 while payment validation continues, subject to separate Phase B authorization and each feature's security/privacy gate. Paid commerce waits for B-07/08 evidence. Phase C remains separate authorization.
