# Meduzellar engineering instructions for Claude Code

**Scoped status update (2026-12-01):** [B-00 is authorized; DSG-01 is conditional](docs/architecture/PHASE_B_AUTHORIZATION_2026-12-01.md). The Phase A-only paragraph below is historical for other Platform slices. Phase C and production are not authorized.

**2026-12-04:** [Pre-Launch is retired](docs/architecture/PRE_LAUNCH_RETIREMENT_2026-12-04.md). `apps/web` serves `/` (Coming Soon), `/barev`, `/workspace/choose` and the 404.

**2026-12-04:** [DSG-03/04 auth UI is authorized, UI only](docs/architecture/AUTH_UI_AUTHORIZATION_2026-12-04.md); B-01 Identity is not.

**2026-12-05:** Identity decisions MA-DEC-016–018 are recorded; [B-01 is authorized for development only](docs/architecture/B01_AUTHORIZATION_RECORD_2026-12-05.md) ([implementation record](docs/architecture/B01_IMPLEMENTATION_RECORD_2026-12-05.md)); [G-11 is open for Identity registration on Vercel only](docs/architecture/G11_PRODUCTION_AUTHORIZATION_2026-12-05.md); everything else stays closed.

**2026-12-05:** [MA-DEC-019](docs/architecture/DECISION_REGISTER_HY.md): temporary email-code activation (Resend, free tier); phone stays required, phone verification is separate and gates sensitive operations.

**2026-12-06:** [MA-DEC-020](docs/architecture/DECISION_REGISTER_HY.md): GitHub sign-in and sign-up are authorized for development only; production stays closed.

**2026-12-07:** [MA-DEC-021](docs/architecture/DECISION_REGISTER_HY.md): [Chat UI preview at `/chat`](docs/architecture/CHAT_UI_AUTHORIZATION_2026-12-07.md) (frontend, fixtures, not in production) is the post-sign-in destination; [message retention](docs/architecture/message-retention/README.md) is planning only.

**2026-12-08:** [MA-DEC-022](docs/architecture/DECISION_REGISTER_HY.md): [real 1-to-1 private messaging](docs/architecture/MESSENGER_PRIVATE_MVP_AUTHORIZATION_2026-12-08.md) (Messenger module, Socket.IO, private `/chat`) is authorized for development only; groups, channels and AI stay samples; production is blocked (MR-B1 KMS, MR-B2 socket host).

**2026-12-09:** [MA-DEC-023](docs/architecture/DECISION_REGISTER_HY.md): after sign-in, registration and verification, ACTIVE accounts go to [`/home`](docs/architecture/HOME_PAGE_PROTOTYPE_AUTHORIZATION_2026-12-09.md) instead of `/chat`. `/home` is a video-based visual prototype (development only, 404 on Vercel production); only Messages and Communication work.
**2026-12-06:** [MA-DEC-033](docs/architecture/DECISION_REGISTER_HY.md) (cited as MA-DEC-021 until 2026-12-10): Google and GitHub sign-in and sign-up are authorized in production on Vercel ([G-11 extension](docs/architecture/G11_PRODUCTION_AUTHORIZATION_2026-12-05.md)); Apple stays closed.
**2026-12-10:** [MA-DEC-032](docs/architecture/DECISION_REGISTER_HY.md): every successful sign-in (password, Google, GitHub), a finished or skipped onboarding and a new Office account go to `/home`; a new Individual goes through onboarding first. `/onboarding` is signed-in only. This replaces B-03a's redirects to `/` and `/marketplace`.

**2026-12-11:** [MA-DEC-034](docs/architecture/DECISION_REGISTER_HY.md): Messenger shows another person's profile (name, username, account type, presence for contacts) and their professional summary only if they opt in (`share_in_messenger`, off by default); development only.

**2026-12-11:** [MA-DEC-035](docs/architecture/DECISION_REGISTER_HY.md): [Messenger voice messages](docs/architecture/MESSENGER_VOICE_MESSAGES_2026-12-11.md) (existing mic button, encrypted local storage adapter, authenticated playback); development only, production returns 503 until private object storage is decided; no calls.

**2026-12-11:** [MA-DEC-036](docs/architecture/DECISION_REGISTER_HY.md): [one-to-one voice calls](docs/architecture/MESSENGER_VOICE_CALLS_2026-12-11.md) (existing phone button, WebRTC audio, Socket.IO signaling, Redis call state, call history); development only; no video or group calls.

**2026-12-12:** [MA-DEC-037](docs/architecture/DECISION_REGISTER_HY.md): [private messaging completion](docs/architecture/MESSENGER_PRIVATE_COMPLETION_2026-12-12.md) (replies, text forwarding, reactions, pins, search without a stored text index, conversation preferences, drafts, privacy settings); development only; no groups, channels, video, AI or attachments.

**2026-12-08 professional profile:** the owner authorized [B-03a, a person's own private professional profile, for development only](docs/architecture/B03A_AUTHORIZATION_AND_IMPLEMENTATION_2026-12-08.md); the rest of B-03 and production stay closed.

**2026-12-08 Marketplace M1:** the owner authorized [M1, a seller's private product drafts, for development only](docs/architecture/M1_MARKETPLACE_AUTHORIZATION_AND_IMPLEMENTATION_2026-12-08.md); the rest of Marketplace and production stay closed. M2 (manual review and public catalog, development only) was authorized the same day in the same record, as was M3 (uploads, basic checks, Passport, development only). **2026-12-09:** M4 Shop Basic (a seller's public shop at `/shop/slug`) is authorized for development only in the same record; checkout, subscriptions and production stay closed.

Read [AGENTS.md](AGENTS.md) first. It is the tool-independent governance source, including non-waivable security invariants and phase gates. Then read [docs/01-ARCHITECTURE.md](docs/01-ARCHITECTURE.md), [docs/TECH_CARD.md](docs/TECH_CARD.md), the [decision register](docs/architecture/DECISION_REGISTER_HY.md), and affected domain documents. Inspect current Git state and the affected module before acting. Define data owner, public contract, authorization and acceptance tests. Report checks actually run and unresolved blockers.

The future Platform is in Phase A planning. No Platform scaffolding, dependencies, schemas, executable CI or deployment without separate owner authorization. The retired Pre-Launch stack approvals (archived in `docs/archive/pre-launch/`) never transfer to the Platform. Do not expose secrets, weaken security, overwrite user work, or claim documentation is implemented behavior.

For future Platform frontend tasks, follow the mandatory design discovery and visual verification workflow in [AGENTS.md](AGENTS.md). Its canonical sources are [docs/design/DESIGN_MASTER.md](docs/design/DESIGN_MASTER.md), [DESIGN_TOKENS.md](docs/design/DESIGN_TOKENS.md), and [PAGE_REGISTRY.md](docs/design/PAGE_REGISTRY.md). Report missing references and assets accurately.
