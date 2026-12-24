# AI Studio: API

All paths are under `/api/v1`. Every route needs a signed-in, active account with a full
session. Writes need a trusted `Origin` and JSON (uploads: `application/octet-stream`).
Responses are `Cache-Control: no-store`. Errors are `{ code, message, requestId }` with safe
details only; provider messages never leave the server.

## Assistant

| Method and path | Does |
|---|---|
| `GET /ai/status` | model, allowance, configured name, the caller's Studio role |
| `POST /ai/chat` | `{ messages: [{ role, text, action? }] }`; server-sent events `delta`, `action`, `sources`, `error`, `done` |
| `POST /ai/actions/:id/confirm` | confirm a consequential action |
| `POST /ai/actions/:id/result` | `{ outcome: succeeded \| failed \| cancelled, errorCode? }` |
| `POST /ai/feedback` | report an answer (up, down, incorrect, poor) with that question and answer |

## Studio (`/ai/studio`)

Minimum role in brackets: **V**iewer, **E**ditor, **A**dmin, **O**wner. Writes are limited to 30 a
minute per account.

| Area | Routes |
|---|---|
| You | `GET me` (any account: your role or none) |
| Overview | `GET overview` [V] |
| Configuration | `GET config` [V]; `PUT config/draft`, `POST config/submit`, `config/discard`, `config/preview` [E]; `POST config/publish` [A] |
| Releases | `GET releases`, `releases/compare`, `releases/:number` [V]; `POST releases/:number/rollback` [A] |
| Models | `GET models` [V]; `POST models/check` [E] |
| Knowledge | `GET knowledge`, `knowledge/:id` [V]; `POST knowledge`, `knowledge/upload` (file in the body), `PUT knowledge/:id`, `POST knowledge/:id/submit`, `/reprocess`, `/unarchive`, `/restore` [E]; `/publish`, `/reindex`, `/archive`, restore-and-publish, `DELETE knowledge/:id` [A] |
| Retrieval | `POST retrieval/test` [E] |
| Answers | `GET answers`, `answers/:id` [V]; `POST answers`, `answers/match`, `PUT answers/:id`, `POST answers/:id/submit`, `/unarchive`, `/restore` [E]; `/publish`, `/archive`, restore-and-publish, `DELETE answers/:id` [A] |
| Feedback | `GET feedback` [V]; `PUT feedback/:id`, `POST feedback/:id/answer`, `/article` [E] |
| Playground | `POST playground` [E] |
| Evaluation | `GET cases`, `evaluations`, `evaluations/:id` [V]; `POST cases`, `PUT cases/:id`, `POST evaluations` `{ target: draft \| live }` [E]; `DELETE cases/:id` [A] |
| Analytics | `GET analytics?days=1\|7\|30\|90` [V] |
| Tools | `GET tools` [V]; `POST tools/:id/test` (dry run, nothing runs) [E]; `PUT tools/:id`, `GET tools-history` [A] |
| Members | `GET members` [A]; `PUT members/:accountId`, `DELETE members/:accountId` [O] |
| Audit | `GET audit` [A] |
| Starter content | `POST seed` `{ publish }` [A] |

Publishing fails with `CHECKS_FAILED` (422) and the findings. Editing with an old revision or
version fails with `REVISION_CONFLICT` (409).

## Error codes

Assistant: `AI_NOT_CONFIGURED`, `AI_KEY_REJECTED`, `AI_MODEL_UNAVAILABLE`,
`AI_REGION_UNSUPPORTED`, `AI_QUOTA_EXHAUSTED`, `AI_PROVIDER_BUSY`, `AI_RATE_LIMITED`,
`AI_ALLOWANCE_USED`, `AI_DAILY_LIMIT`, `AI_IN_PROGRESS`, `AI_REQUEST_REJECTED`, `AI_BLOCKED`,
`AI_TIMEOUT`, `AI_UNAVAILABLE`.

Studio: `STUDIO_UNAVAILABLE`, `STUDIO_FORBIDDEN`, `STUDIO_NOT_FOUND`, `STUDIO_INVALID`,
`REVISION_CONFLICT`, `STATE_CONFLICT`, `DUPLICATE_CONTENT`, `CHECKS_FAILED`, `FILE_TOO_LARGE`,
`UNSUPPORTED_FILE`, `EXTRACTION_FAILED`, `INDEXING_FAILED`, `EVALUATION_RUNNING`,
`ACTION_EXPIRED`.
