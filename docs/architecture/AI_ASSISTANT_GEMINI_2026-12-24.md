# AI Assistant on Google Gemini: decision and implementation (MA-DEC-043, 2026-12-24)

**Status:** owner-requested, development only. With `NODE_ENV=production` or on Vercel the
assistant stays off: the API logs that and keeps running (until 2026-12-25 the whole API,
sign-in included, refused to start instead). Billing, paid models, other providers, server-side
history, production use and real user data stay unauthorized.

## What exists

- **Screen:** `/ai` (desktop and phone). The question box, thread, history and settings of the
  approved design now talk to the real service: streamed answers, Stop, Retry, Regenerate,
  Copy, Markdown with code blocks, conversation history with rename, search and delete, and
  clear states for a missing key, an exhausted quota, limits, lost connections and refusals.
  Model output is rendered as React elements, never as HTML; only `http(s)` links are live.
- **Flow:** browser → same-origin `/api/v1/ai` (the web proxy) → session check → origin and
  JSON guard → validation → rate limits → `AiService` → `GeminiProvider` (`@google/genai`
  3.12.0, `generateContentStream`, API version `v1`) → Google. The browser never calls Google
  and never sees the key.
- **Data owner:** the person. The server stores no question or answer and logs only outcome
  codes and token counts. Redis holds counters under keyed hashes. History lives in the
  browser's `localStorage` (`mdz-ai:<account id>`, at most 50 conversations) and is removed on
  Sign Out. A session that expires leaves it there, under that account's id only.
- **What reaches Google:** a fixed system instruction and the newest turns of the open
  conversation (at most 20 turns and 24,000 characters). No name, email, account id, profile,
  message, file or other platform data is added. A question Gemini refused is not sent again.

## Public contract

| Route | Answer |
|---|---|
| `GET /api/v1/ai/status` | `{provider, model, configured, allowance: {limit, used, remaining, resetsOn}}` |
| `POST /api/v1/ai/chat` with `{messages: [{role: "user" \| "assistant", text}]}` | Server-sent events: `delta {text}`, then `done {finish: "stop" \| "length" \| "other", remaining?}` or `error {code, retryAfter?, remaining?}` |

Before the first part of an answer, failures are HTTP errors in the contract envelope
(`{error: {code, message, correlationId, retryAfter?}}`). Codes: `AI_NOT_CONFIGURED`,
`AI_KEY_REJECTED`, `AI_MODEL_UNAVAILABLE`, `AI_REGION_UNSUPPORTED`, `AI_QUOTA_EXHAUSTED`,
`AI_PROVIDER_BUSY`, `AI_RATE_LIMITED`, `AI_ALLOWANCE_USED`, `AI_DAILY_LIMIT`, `AI_IN_PROGRESS`,
`AI_REQUEST_REJECTED`, `AI_BLOCKED`, `AI_TIMEOUT`, `AI_UNAVAILABLE`. Google's own messages never
leave the server. Without the module the routes answer 404 and the screen says it is
unavailable.

**Authorization:** an ACTIVE account with a full session (401 without one, 403 otherwise).
The routes are denied by default and marked `@AiRoute()`.

## Limits

| Limit | Value |
|---|---|
| Newest question | 4,000 characters |
| Request | 60 turns of at most 32,000 characters, 256 KB body |
| Answer | 2,048 output tokens (`AI_MAX_OUTPUT_TOKENS`, 64 to 8,192) |
| Per account | one answer at a time; 6 questions a minute; 20 a month (`AI_MONTHLY_MESSAGES`) |
| All accounts | 100 requests to Google a day (`AI_DAILY_REQUESTS`) |
| Time | 60 s for an answer; 25 s of silence |

A question that gets no answer does not count against the month. Nothing is retried by
itself: the SDK is set to one attempt. After Google reports the daily quota as used up, the API
process sends nothing more until midnight Pacific time. Without Redis the limits fail closed.

## Configuration

| Variable | Meaning |
|---|---|
| `AI_ASSISTANT_ENABLED` | `1` turns the module on (requires Identity). Local development turns it on by default. |
| `GEMINI_API_KEY` | The key, server only. Without it the screen says it is not set up. |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` (default), `gemini-3.1-flash-lite` (shut down by Google on 2027-05-07), `gemini-3.6-flash` or `gemini-3.8-flash`. Other names are refused. |

`apps/api/scripts/run-local.mjs` passes these to the local API. It reads them from the usual
local environment files, and takes only `GEMINI_*` names from the repository's `api.env` when
nothing else set them. `AI_GEMINI_BASE_URL` (loopback only) exists for tests and is not passed
on by the local runner.

## Free Tier, privacy and what the owner must check

- The model list only keeps paid-only models out. **Whether a request is billed depends on the
  billing tier of the key's Google project**, which this code cannot read. Before real use,
  check in Google AI Studio that the project shows the Free tier. A project with billing turned
  on is charged for the same models.
- On the unpaid tier, Google's [Gemini API terms](https://ai.google.dev/gemini-api/terms) allow
  Google to use prompts and answers to improve its products, and people may review them. Only
  synthetic or non-sensitive text should be sent. The terms also require paid services for
  users in the EEA, Switzerland and the United Kingdom, and users must be 18 or older.
- Before production: owner authorization, the terms above, consent and privacy texts,
  retention rules, abuse handling, quota planning and secret management.

## Acceptance tests

| Command | What it shows |
|---|---|
| `npx jest apps/api/src/ai apps/web/src/app/\(app\)/ai` | configuration, request rules, error mapping, context, Markdown |
| `pnpm --filter @meduzellar/api test:ai` | the real SDK against a local fake Gemini: key in the header only, no retries, cancel, limits, refunds, quota block, timeouts |
| `pnpm --filter @meduzellar/api test:integration:ai` | the whole API with PostgreSQL and Redis: 401, 403, origin check, validation, streaming, limits, no provider text or key in answers or logs |
| `apps/web/e2e/ai.spec.ts` | the screen on desktop and phone against a mocked API, with an accessibility scan |

The tests never call Google. A real request is verified separately, after the billing check.

## Not included

Attachments and file reading, images, voice, tools or actions, access to platform data,
server-side history or sync between devices, other models or providers, and the sample chat
`/chat/meduzellar-ai` inside Messenger, which stays a fixture.
