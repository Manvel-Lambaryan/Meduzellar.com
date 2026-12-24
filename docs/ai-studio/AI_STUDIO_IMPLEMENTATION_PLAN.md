# Meduzellar AI Studio: implementation plan (MA-DEC-044)

**Authorization:** owner request of 2026-12-24, development only. Production, paid services and
models, providers other than Google Gemini, and sending personal platform data to a model are not
authorized.

## What the repository already has

| Area | Existing |
|---|---|
| Web | Next.js 16 App Router, signed-in `(app)` group with `AppShell`, `ui` components, themes light/dark/midnight (`welcome-theme`), `/ai` assistant |
| API | NestJS 11 on Express, deny-by-default route markers, origin + JSON guard, Redis rate limits, safe error envelope |
| Assistant | `apps/api/src/ai`: Gemini through `@google/genai` 3.12.0 (`v1`), streamed, limits, no text stored (MA-DEC-043) |
| Database | PostgreSQL 17, one schema and runtime role per owner; `custom_ai` namespace reserved and unused; `vector` 0.8.7 available locally |
| Authorization | Identity actor (`ACTIVE` + full session); reviewers by account-id list (`MARKETPLACE_REVIEWER_IDS`) |
| Admin UI | `/admin` is a sample page; no administrator role exists |
| Messaging and calls | Real one-to-one messages, people search, drafts, voice calls (development) |
| Sample only | Jobs, network feed and people pages, meetings, notifications, global search people and jobs |

Not present: any knowledge base, embeddings, retrieval, configuration versions, admin roles, tools.

## Design

- **Owner of the data:** the new Studio tables in `custom_ai`, written only by the `ai` module
  through `mdz_api_custom_ai`.
- **Configuration:** one working draft and numbered, immutable releases. A release holds identity,
  instructions, behavior, model and retrieval settings and is published by one insert, so a
  half-published state cannot exist. Rollback publishes a copy of an older release.
- **Knowledge and approved answers:** each item has immutable versions and draft, review,
  published and archived states. Only the published version is indexed and used.
- **Request pipeline:** session, validation, limits, published release, approved answer (exact,
  then semantic), retrieval, context builder, provider, response checks, usage record.
- **Tools:** a typed registry in the API. The model proposes one function call; the API validates
  tool, arguments, role and switch, records it, and sends a structured action. The web app maps
  identifiers to routes and handlers. Messages and calls need the person's confirmation and use
  the existing messaging and call services with that person's own permissions.
- **Roles:** `owner` (server setting `AI_STUDIO_OWNER_IDS`), `admin`, `editor`, `viewer`
  (granted in the Studio). Every Studio route checks the role on the server.
- **New dependency:** `unpdf` for PDF text. DOCX is read with a small bounded reader over Node's
  `zlib`; text and Markdown need none.

## Stages and acceptance criteria

| # | Stage | Done when |
|---|---|---|
| 0 | Discovery and architecture | this plan and the authorization record exist |
| 1 | Orchestration and identity | the assistant answers with the published release's identity; defaults apply without one |
| 2 | Instructions and configuration | draft, preview, publish, compare and restore work; publishing runs the mandatory checks |
| 3 | Knowledge base | articles and PDF, DOCX, Markdown and text files are validated, versioned, published and deleted |
| 4 | Retrieval | published text is chunked, embedded and retrieved by similarity with visibility filters; reindex and deletion propagate |
| 5 | Approved answers | exact, semantic and reference modes work with priority, dates and an explanation of the choice |
| 6 | Behavior, providers, tools | behavior and model settings change requests; tools are validated, authorized, confirmed and audited |
| 7 | Admin UI and playground | every section works on desktop and phone in three themes; the playground tests draft and published releases |
| 8 | Feedback, evaluation, versions | reports are reviewed, test suites run, mandatory failures block publishing |
| 9 | Analytics | figures come only from recorded events; empty states otherwise |
| 10 | Hardening and regression | the workflow test of the assignment passes; lint, types, unit, integration and browser tests pass |

## Risks and limits known before starting

- Language understanding and real retrieval quality need real Gemini calls, which wait for the
  owner's confirmation of the free tier. Until then they are checked against a local fake.
- Similarity thresholds are starting values to tune with real embeddings.
- `vector` must be created by a database superuser; the local setup script does it.
