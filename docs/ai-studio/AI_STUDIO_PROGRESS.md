# AI Studio: progress

Updated as work lands, so it can resume after an interruption. Statuses: NOT STARTED, IN
PROGRESS, DONE (code and tests). Details of the checks are in the
[test report](AI_STUDIO_TEST_REPORT.md).

| # | Stage | Status |
|---|---|---|
| 0 | Discovery and architecture | DONE |
| 1 | Orchestration and identity | DONE |
| 2 | Instructions and configuration | DONE |
| 3 | Knowledge base | DONE |
| 4 | Retrieval | DONE (quality unverified with real embeddings) |
| 5 | Approved answers | DONE (meaning matching unverified with real embeddings) |
| 6 | Behavior, providers, tools | DONE (Gemini only; meetings not available) |
| 7 | Admin UI and playground | DONE |
| 8 | Feedback, evaluation, versions | DONE |
| 9 | Analytics | DONE |
| 10 | Hardening and regression | DONE for development; production not authorized |

## Open

- Real Gemini check: waits for the owner to confirm the key's billing tier. Nothing has been
  sent to Google.
- Before production: see [security](AI_STUDIO_SECURITY.md#before-production).

## Notes for resuming

- Code: `apps/api/src/ai/` (server), `apps/web/src/app/(app)/ai/` (chat) and
  `apps/web/src/app/(app)/ai-studio/` (workspace). Migration:
  `apps/api/prisma/migrations/20261224000100_ai_studio/`.
- Never read `.env*` or `api.env`. Never run `next` inside `apps/web`; build in a copy.
- Nothing is committed or pushed.
