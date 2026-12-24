# AI Studio 1.0: final report

2026-12-25. MA-DEC-044, development only. Nothing was committed, pushed or deployed, and nothing
was sent to Google: every check of model behavior used a fake Gemini on this computer.

The assistant on `/ai` is now managed from `/ai-studio`: identity, instructions, knowledge and
retrieval, approved answers, behavior, model settings, playground, feedback, evaluation,
versions, analytics, permissions, and the actions it may perform. The Gemini model is a
replaceable supplier and is named truthfully when asked.

## Status by module

"Verified" means tested end to end here. Anything that depends on how the real model or real
embeddings behave stays "not fully verified" until a Gemini run.

| Module | Status | Evidence and gaps |
|---|---|---|
| AI identity | Implemented, not fully verified | draft, publish, rollback verified; the assistant shows the published name. Whether the model keeps to the identity and names itself only when asked is unverified |
| System instructions | Complete and verified | edit, categories, enable, review, publish; the published text reaches the model; leak and override checks |
| Behavior | Complete and verified | settings change the instruction; security rules can't be turned off |
| Model settings and providers | Implemented, not fully verified | Gemini adapter against the fake with the real SDK; no real request. OpenAI, Anthropic, self-hosted: not implemented |
| Knowledge base | Complete and verified | articles and PDF, Markdown and text uploads, versions, restore, archive, delete; DOCX by unit test only. Original files can't be downloaded again |
| Starter platform knowledge | Complete and verified | 15 articles with feature status, 10 answers, 15 test cases; facts as the repository recorded them on 2026-12-24: review them |
| Retrieval (RAG) | Implemented, not fully verified | chunking, vector and keyword search, visibility, limits, reindex, deletion; thresholds are untuned |
| Approved answers | Implemented, not fully verified | exact match, priority, dates, explanation verified; meaning matching only with a fake embedding |
| Playground | Complete and verified | draft against live, sources, timing, tokens, cost when priced, save as test case; runs nothing |
| Feedback | Complete and verified | rate or report, review, turn into a draft answer or article |
| Evaluation | Implemented, not fully verified | runs and the publication block verified; results need the real model. A draft that was never evaluated can still be published (the static checks always apply) |
| Analytics | Complete and verified | counts from real requests, date ranges, empty states |
| Versioning | Complete and verified | releases with compare and rollback; knowledge and answer versions |
| Security and permissions | Implemented, not fully verified | roles on every route, audit, limits, upload checks verified; prompt-injection defenses not tried against a real model; no malware scan, no penetration test |
| Database | Implemented, not fully verified | additive migration applies to an empty database; the rollback script was not run |
| Studio screens | Complete and verified | 14 sections; 3 themes at 1440, 820 and 390 px in Chrome; no other browsers or screen-reader test |
| Chat integration | Implemented, not fully verified | streaming and history kept; published configuration used; failures shown as failures. No real Gemini answer |
| Tools and actions | Implemented, not fully verified | 18 available tools with server checks and confirmations verified in the browser; commands matching approved answers work without the model ("Take me to Marketplace.", "Բացիր իմ պրոֆիլը։", "Միացրու Midnight Theme-ը։", "Բացիր իմ հաղորդագրությունները։"). Understanding other phrasings, such as "Գտիր React Developer-ի աշխատանք։", needs the real model |
| Meetings tool (`create_meeting`) | Not started | meetings are sample screens; the tool is listed as not available |
| Context for actions | Partially implemented | the model gets the conversation and how earlier actions ended, not the current page, chat or search results |
| Documentation | Complete | this folder |

There are no tools for editing a profile, applying for a job, publishing, buying, deleting or
changing security settings, so the assistant cannot do those at all.

## What was added

- **API** (`apps/api/src/ai/`): pipeline, Studio services and controllers, retrieval, tools,
  usage; changes to `server.ts`, `security.ts`, `identity/protection.ts`, `app.module.ts` and the
  local database and run scripts; dependency `unpdf`.
- **Web**: `/ai-studio` (new), action cards and feedback in `/ai`, and small changes to the theme
  switch, the Marketplace search address, the call provider and the bar chart.
- **Database**: migration `20261224000100_ai_studio`, 17 tables ([database](AI_STUDIO_DATABASE.md)).
- **Endpoints and errors**: [API](AI_STUDIO_API.md). **Protections**: [security](AI_STUDIO_SECURITY.md).

## Test results

See the [test report](AI_STUDIO_TEST_REPORT.md).

## What you need to do

1. `pnpm --filter @meduzellar/api db:local migrate meduzellar_dev`
2. Add your account ID (shown on `/ai-studio`) to `AI_STUDIO_OWNER_IDS`, then restart the API.
3. Before any real model request, confirm the Google project of your Gemini key is on the Free
   tier; then a short real check can tune thresholds and prove the model behavior.

Monthly allowance is 20 questions per account unless `AI_MONTHLY_MESSAGES` is set.

## Risks and production readiness

- **Not ready for production**, which is also not authorized.
- Google may use and review free-tier content; internal documents are sent for indexing.
- A real model may phrase, refuse or call tools differently from the fake one; the server checks
  hold regardless.
- Missing before production: billing and data-terms decision, retention for feedback and audit,
  malware scanning, penetration test, and a UTF-8 database with a language locale.
