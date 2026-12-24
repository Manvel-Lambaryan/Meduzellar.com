# Repository guidance

## Platform Phase A baseline (2026-11-30)

**2026-12-01 scoped Phase B update:** the owner explicitly authorized [B-00 Engineering Foundation and conditional DSG-01 Welcome UI](docs/architecture/PHASE_B_AUTHORIZATION_2026-12-01.md) in this repository. B-00 may proceed under its recorded scope. DSG-01 may proceed only after B-00 mandatory gates pass and official design assets are verified. Phase C, production, B-01–B-12, and the separate Pre-Launch scope remain unauthorized by this update. Historical NOT_GRANTED statements below describe the 2026-11-30 baseline status.

**2026-12-04 auth UI update:** the owner authorized a [UI-only DSG-03 Login (`/login`) and DSG-04 Registration (`/register`)](docs/architecture/AUTH_UI_AUTHORIZATION_2026-12-04.md) scope with functional workspace-intent selection. B-01 Identity and every backend authentication behavior remain unauthorized.

**2026-12-05 identity decisions:** the owner recorded MA-DEC-016–018 (required verified phone; Google sign-in/sign-up with OIDC and no email-match auto-linking; 6-digit email codes; provider-independent email/SMS). The owner then [authorized B-01 for development](docs/architecture/B01_AUTHORIZATION_RECORD_2026-12-05.md) (development and disposable databases only; no production, GitHub, Apple, paid services or external accounts); see the [implementation record](docs/architecture/B01_IMPLEMENTATION_RECORD_2026-12-05.md).

**2026-12-05 activation update:** the owner recorded [MA-DEC-019](docs/architecture/DECISION_REGISTER_HY.md): while SMS is not provisioned, accounts activate with a verified email (6-digit code via Resend, free tier), a phone number on file and consent; phone verification stays a separate state required for sensitive operations and returns when SMS is turned on (`SMS_ADAPTER=twilio`). How it was reconciled with the 2026-12-06 decision is in [B-01 record §13](docs/architecture/B01_IMPLEMENTATION_RECORD_2026-12-05.md).

**2026-12-06 GitHub sign-in:** the owner recorded [MA-DEC-020](docs/architecture/DECISION_REGISTER_HY.md) and authorized GitHub sign-in and sign-up **in development only**, on the MA-DEC-017 architecture with MA-DEC-019 activation (Meduzellar email code, phone required and unverified). Production stays closed for GitHub (the API refuses it when `NODE_ENV=production`); Apple stays unauthorized. See [B-01 record §14](docs/architecture/B01_IMPLEMENTATION_RECORD_2026-12-05.md).

**2026-12-07 Chat preview:** the owner recorded [MA-DEC-021](docs/architecture/DECISION_REGISTER_HY.md) and authorized a [frontend-only Chat UI preview](docs/architecture/CHAT_UI_AUTHORIZATION_2026-12-07.md) at `/chat` with development fixtures, as the temporary destination after sign-in for ACTIVE accounts, plus the [Message Retention and Compliance planning set](docs/architecture/message-retention/README.md) (documents only). Messaging backend, storage, real-time, evidence vault, calls, AI providers and production `/chat` stay unauthorized.

**2026-12-08 Private messaging:** the owner recorded [MA-DEC-022](docs/architecture/DECISION_REGISTER_HY.md) and authorized [real 1-to-1 private messaging](docs/architecture/MESSENGER_PRIVATE_MVP_AUTHORIZATION_2026-12-08.md) for development only: the Messenger module in `apps/api` (own `messenger` schema and `mdz_api_messenger` role), Socket.IO real time with Redis, and the private part of `/chat`. Groups, channels, AI, calls, the evidence vault, production retention and every production use stay unauthorized (blockers MR-B1 KMS, MR-B2 socket host). Commit, push and deploy need separate owner authorization.

**2026-12-09 Home Page:** the owner recorded [MA-DEC-023](docs/architecture/DECISION_REGISTER_HY.md). ACTIVE accounts go to the [`/home` prototype](docs/architecture/HOME_PAGE_PROTOTYPE_AUTHORIZATION_2026-12-09.md) after sign-in, registration and verification, instead of `/chat`. `/home` is the supplied animation with two working links (Messages and Communication to `/chat`). It is a visual prototype, not a production interface, and it is development only. Every other drawn control does nothing.
**2026-12-06 Google and GitHub in production:** the owner recorded [MA-DEC-033](docs/architecture/DECISION_REGISTER_HY.md) (cited as MA-DEC-021 until 2026-12-10) and opened Google and GitHub sign-in and sign-up on the Vercel address ([G-11 extension](docs/architecture/G11_PRODUCTION_AUTHORIZATION_2026-12-05.md)). Production uses its own GitHub OAuth App; secrets live only in the Vercel environment. Apple stays unauthorized.

**2026-12-10 sign-in destinations:** the owner recorded [MA-DEC-032](docs/architecture/DECISION_REGISTER_HY.md). Every successful sign-in (password, Google, GitHub), a finished or skipped professional onboarding and a new Office account go to `/home`; a new Individual goes through onboarding first. `/onboarding` requires a session. It replaces the earlier B-03a redirects to `/` and `/marketplace`.

**2026-12-11 Messenger profiles:** the owner recorded [MA-DEC-034](docs/architecture/DECISION_REGISTER_HY.md). Messenger may show another person's name, username, account type and (to contacts) presence. Professional details appear only when their owner switches `share_in_messenger` on; it is off by default, existing profiles included. Work preferences, availability, email, phone and account state are never shown. Development only.

**2026-12-11 Messenger voice messages:** the owner recorded [MA-DEC-035](docs/architecture/DECISION_REGISTER_HY.md). The existing composer microphone records real voice messages. Audio is encrypted per message (AES-256-GCM, its key inside the message's sealed content) and kept in a storage adapter (development: local disk). It is played only by conversation members through an authenticated endpoint. Audio never passes through Socket.IO or Redis. Delete for everyone crypto-shreds it. Development only: production returns 503 until a private object store is decided. Calls, video and other attachments are not authorized.

**2026-12-11 Messenger voice calls:** the owner recorded [MA-DEC-036](docs/architecture/DECISION_REGISTER_HY.md) ([record](docs/architecture/MESSENGER_VOICE_CALLS_2026-12-11.md)). The existing header phone button starts a real one-to-one WebRTC voice call. Signaling goes over the existing Socket.IO server, on a separate call socket that never changes presence, and only between the two bound sockets of the call. Active call state lives in Redis (atomic, fail-closed). History lives in PostgreSQL (`messenger.call` and a `CALL` timeline entry); audio, SDP and ICE are never stored. Development only. Video, group calls, meetings, transcription and translation are not authorized.

**2026-12-12 Messenger private messaging completion:** the owner recorded [MA-DEC-037](docs/architecture/DECISION_REGISTER_HY.md) ([record](docs/architecture/MESSENGER_PRIVATE_COMPLETION_2026-12-12.md)): replies, text forwarding, reactions, pinned messages, message search, unread tools, conversation preferences, drafts and privacy settings for one-to-one chats. Reactions and drafts are sealed like messages. No index derived from message text is stored: search decrypts a bounded number of the caller's own messages per request. Development only. Groups, channels, video, AI, attachments and end-to-end encryption are not authorized.

**2026-12-24 AI Assistant on Google Gemini:** the owner recorded [MA-DEC-043](docs/architecture/DECISION_REGISTER_HY.md) ([record](docs/architecture/AI_ASSISTANT_GEMINI_2026-12-24.md)) and authorized `/ai` with the real Google Gemini API through a new `ai` module in `apps/api`, for development only: the key stays on the server, only Free Tier models, per-account and daily limits, no text stored on the server, and history only in the person's browser. Billing, paid models, other providers, sending platform data to a model, server-side history and production stay unauthorized.

**2026-12-24 AI Studio and AI Tools:** the owner recorded [MA-DEC-044](docs/architecture/DECISION_REGISTER_HY.md) ([plan](docs/ai-studio/AI_STUDIO_IMPLEMENTATION_PLAN.md), [progress](docs/ai-studio/AI_STUDIO_PROGRESS.md)) and authorized, for development only, the protected `/ai-studio` workspace, the knowledge base with pgvector retrieval, approved answers, versioned configuration, evaluation, feedback, analytics and an allowlisted tool engine for the assistant. The model only proposes actions; consequential ones run only after the person confirms, through existing permissions. Production, paid services, other providers and sending personal platform data to a model stay unauthorized.

**2026-12-08 professional profile:** the owner authorized [B-03a, a person's own private professional profile, for development only](docs/architecture/B03A_AUTHORIZATION_AND_IMPLEMENTATION_2026-12-08.md); the rest of B-03 and production stay closed.

**2026-12-08 Marketplace M1:** the owner authorized [M1, a seller's private product drafts, for development only](docs/architecture/M1_MARKETPLACE_AUTHORIZATION_AND_IMPLEMENTATION_2026-12-08.md); the rest of Marketplace and production stay closed. M2 (manual review and public catalog, development only) was authorized the same day in the same record, as was M3 (uploads, basic checks, Passport, development only).

**2026-12-04 update:** the owner [retired the separate Pre-Launch application](docs/architecture/PRE_LAUNCH_RETIREMENT_2026-12-04.md). `apps/pre-launch` no longer exists. The Platform web app `apps/web` serves the temporary Coming Soon page at `/`, Welcome at `/barev`, workspace choice at `/workspace/choose` and the branded 404. Pre-Launch records are archived under `docs/archive/pre-launch/`.

The owner has explicitly approved Meduzellar Architecture Baseline v1.0 and completed internal Phase A planning, governance reconciliation, and PA-01 semantic audit on 2026-11-30. The canonical planning entry point is [docs/01-ARCHITECTURE.md](docs/01-ARCHITECTURE.md); the [Technology Card](docs/TECH_CARD.md) records the Platform direction and pins. Consult the [Phase A closure and owner sign-off record](docs/architecture/PHASE_A_CLOSURE_AUDIT.md), [decision register](docs/architecture/DECISION_REGISTER_HY.md), [reconciliation ledger](docs/architecture/RECONCILIATION_LEDGER_HY.md), and [external validation register](docs/architecture/ROADMAP_AND_VALIDATION_HY.md) for status and unresolved evidence. Constituent `DELEGATED_APPROVED` decisions retain that provenance within the now owner-approved baseline; this approval is not implementation authorization. Phase B for the Platform remains **NOT_GRANTED**; Phase C also remains unauthorized. The former `apps/pre-launch` application was retired on 2026-12-04; its approvals do not transfer to the Platform.

For future tasks, inspect Git state and affected modules, identify data owner, public contract, security implications and acceptance criteria, then change only the authorized scope and report actual validation. Use the minimum needed specialization. Architecture, backend, frontend, database, security, QA, DevOps, documentation and review roles are responsibilities, not a requirement to run multiple agents. Agent instructions must not claim tests, deployments or provider validation that did not happen.

This repository is **Meduzellar Platform**, the first product of Meduzellar. It is in Concept & Planning. Product scope lives in [`README.md`](README.md) and the working brief in [`docs/BRIEF.md`](docs/BRIEF.md). The always-on product boundary is [`.cursor/rules/02-product.mdc`](.cursor/rules/02-product.mdc).

Described marketplace, recruitment, communication, realtime translation, and assistant capabilities are the target system. They are not implemented behavior.

## Mandatory Platform frontend design discovery

For every future Platform frontend task, before editing a page: (1) read [DESIGN_MASTER.md](docs/design/DESIGN_MASTER.md); (2) read [DESIGN_TOKENS.md](docs/design/DESIGN_TOKENS.md); (3) find the requested page in [PAGE_REGISTRY.md](docs/design/PAGE_REGISTRY.md); (4) read its `SPECIFICATION.md`; (5) visually inspect the appropriate genuine reference images; (6) inspect official assets in [docs/design/brand/](docs/design/brand/); (7) read applicable business, architecture, API and authorization contracts; and (8) verify implementation authorization. During authorized implementation, (9) follow the specified visual design; (10) compare rendered desktop and mobile light/dark output against available matching references; (11) correct significant visual differences; and (12) report missing references, assets and validation limits. If an image cannot be inspected, report that limit and do not claim visual fidelity. A missing reference does not authorize inventing a replacement. This workflow does not grant Platform Phase B or change Pre-Launch scope.

## Before substantial work

1. Read the explicit user task and preserve its scope.
2. Read `README.md` when the task touches product scope, domains, or status.
3. Read `docs/TECH_CARD.md` when it exists and the task depends on an approved stack.
4. Read `docs/01-ARCHITECTURE.md` when it exists and the task depends on approved structure.
5. Do not start application code, schema, or vendor setup while size, stack, and architecture are still unapproved.

## Instruction locations

```text
Product concept
→ README.md

Working brief
→ docs/BRIEF.md

Approved stack and architecture, once they exist
→ docs/TECH_CARD.md
→ docs/01-ARCHITECTURE.md

Cursor coding standards
→ .cursor/rules/

Reusable workflows
→ .agents/skills/

Skill catalog and profiles
→ .agents/catalog/

Agent-system documentation
→ .agents/system/
```

Use the applicable Rule or Skill instead of copying its full content into this file. Template recommendations under `docs/reference/` are options, not decisions.

## Authority classes

Keep these classes distinct. A lower class never becomes a higher class by being copied, generated, or discussed.

| Order | Class                                             | What it can decide                                                  | Where it lives                                                                                                                          |
| ----- | ------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Security invariants                               | The controls listed below. Nothing else can waive them              | This section. Always-applied safety statements in `.cursor/rules/00-core.mdc` repeat it                                                 |
| 2     | Repository governance                             | How work is done, approval gates, and workflow stops                | This file's working boundaries, `.cursor/rules/` workflow rules, accepted records in `.agents/system/DECISIONS.md` for the agent system |
| 3     | Owner-approved product scope                      | What the product is and an explicit task to change that scope       | Explicit owner approval and `README.md`                                                                                                 |
| 4     | Approved stack and structure                      | Approved technologies and folder structure                          | Approved `docs/TECH_CARD.md` and approved `docs/01-ARCHITECTURE.md`                                                                     |
| 5     | Approved project documentation and implementation | Accepted requirements and behavior built under an approved decision | `docs/BRIEF.md` only after owner approval, accepted ADRs, and approved application code or schema                                       |
| 6     | Templates and defaults                            | Options and examples                                                | `docs/reference/`, skill `references/`, workflow examples, and general engineering defaults                                             |

### Security invariants

These controls stay in force for every technology choice, task, TECH_CARD, architecture document, template, generated file, and implementation:

- Protect secrets and credentials.
- Validate external input.
- Enforce authorization on the server.
- Use secure password hashing when passwords are stored.
- Use parameterized database queries.
- Prevent sensitive information from leaking through errors and logs.
- Preserve mandatory security controls.
- Never weaken a security control merely to pass a check.

An ordinary task, product decision, or architecture approval does not waive a control. Choosing a vendor, framework, database, or authentication approach is not approval to weaken one.

This repository does not define a security exception process, and it has no exception register. No exception is valid. Do not infer one from conversation, a task, a TECH_CARD row, or an architecture note.

A future process may exist only after the owner explicitly approves both the process and a record file. The proposed record is `docs/SECURITY_EXCEPTIONS.md`. Do not create that file until the owner asks for it. Until an entry there names the exact control, the exception, the risk, and the compensating controls, and the owner has explicitly approved that entry, the work that needs the exception stays stopped.

`docs/BRIEF.md` is a working brief until the owner approves it. It does not expand README scope by itself. Conversation history may explain context. It does not become a repository decision until the owner asks for that decision to be written into an approved document.

Repository governance does not select product scope, stack, or vendors. The owner does. A workflow gate yields only when the owner explicitly authorizes that specific action. Approval of a technology is not approval to scaffold, deploy, migrate production, or waive a security invariant.

## Decision precedence

```text
security invariants
→ repository governance and workflow gates
→ explicit owner-approved task and README.md product scope
→ approved TECH_CARD and approved 01-ARCHITECTURE
→ approved project documentation
→ existing implementation that was itself approved
→ template or reference example
→ general engineering default
```

A template default never overrides the README. An example, template, reference page, generated file, or accidental scaffold is not an approved decision. Preserve an approved implementation unless the approved task or TECH_CARD explicitly requires a migration. Do not preserve an unapproved scaffold as authority. Neither an approved implementation nor an approved TECH_CARD can waive a security invariant.

## Conflict resolution

When two statements disagree:

1. Identify the conflicting instructions and quote the files that contain them.
2. Identify the authority class of each statement from the table above.
3. If one statement weakens a security invariant, stop the affected work. Do not apply the technology or product class over the invariant.
4. Otherwise apply the higher class. Do not silently choose between two statements of the same class.
5. Do not treat an example, template, reference, generated file, or accidental implementation as the winner.
6. Stop and ask the owner when the classes do not resolve a material conflict, when resolving it would approve a technology, change product scope, bypass an approval gate, or depend on a security exception.
7. Report the conflict, both sources, and the affected files before any further change.

If the conflict is inside an unapproved draft, leave the draft unapproved and ask. Do not "fix" it by selecting a vendor.

## Working boundaries

- Do not change architecture, stack, public APIs, database schema, or business behavior outside the approved task.
- Do not add a later Meduzellar product to this repository.
- Do not perform production deployment.
- Do not perform production database migrations.
- Do not delete data.
- Do not commit or push without an explicit request.
- Do not hide or bypass test, lint, build, or validation failures.
- Do not weaken security controls to make a check pass.
- Do not invent accounts, vendor keys, or sample secrets.
- Preserve unrelated user changes and keep edits scoped.
- Store raster images only as WebP and icons only as SVG; convert supplied files before adding them. Playwright screenshot baselines stay PNG. `pnpm lint` enforces this through `scripts/check-image-formats.mjs`.
- After meaningful changes, run project-appropriate validation and use `.agents/skills/verify-before-completion/`.

Report checks that were not run and any remaining uncertainty instead of claiming unsupported success.
