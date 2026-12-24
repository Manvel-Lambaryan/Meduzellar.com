# AI Studio: architecture (MA-DEC-044)

As built on 2026-12-25. Development only; production is not authorized. See also the
[database](AI_STUDIO_DATABASE.md), [API](AI_STUDIO_API.md), [security](AI_STUDIO_SECURITY.md)
and [retrieval](AI_STUDIO_RAG.md) notes.

## Parts

| Part | Where | Does |
|---|---|---|
| Assistant | `apps/api/src/ai/` (`ai.controller`, `ai.service`, `pipeline`, `rules`) | chat stream, action confirm and result, feedback |
| Studio API | `apps/api/src/ai/studio/` | everything under `/api/v1/ai/studio` |
| Retrieval | `apps/api/src/ai/rag/` | file text, chunks, search |
| Tools | `apps/api/src/ai/tools/` | the registry of allowed actions and the engine that checks them |
| Model services | `provider.ts` (interfaces), `gemini.provider.ts`, `gemini.embeddings.ts`, `providers.ts` | Google Gemini only |
| Chat UI | `apps/web/src/app/(app)/ai/` | shows answers and runs actions |
| Studio UI | `apps/web/src/app/(app)/ai-studio/` | 14 sections |
| Data | `custom_ai` schema (role `mdz_api_custom_ai`); Redis for limits | |

The Gemini model is a replaceable supplier behind `AiProvider` and `EmbeddingProvider`. Only the
Gemini implementations exist; OpenAI, Anthropic and self-hosted are listed in the settings as
not implemented.

The `ai` module owns the data. Without `AI_STUDIO_ENABLED` and a database, the assistant still
answers from the built-in configuration, without knowledge, approved answers or actions.

## One question, start to finish

1. A signed-in, active account; origin and JSON guard; body up to 256 KB.
2. Validation: up to 60 turns; the newest question up to 4,000 characters.
3. Limits: 6 questions a minute per account, one answer at a time per account.
4. The live release (the built-in configuration before the first publication).
5. An **exact** approved answer is returned at once: no model call, no monthly allowance.
6. Otherwise a message is taken from the monthly and daily allowances. It is given back when no
   answer is delivered.
7. The question (a short follow-up together with the question before it) is embedded. If that
   fails, search uses keywords.
8. A **semantic** approved answer above its threshold is returned (the allowance is given back).
   Other close answers become examples.
9. Published, member-visible passages are retrieved ([retrieval](AI_STUDIO_RAG.md)).
10. The functions this account may use are declared to the model.
11. The instruction is composed, in this order: fixed rules, identity, behavior, enabled
    instructions, knowledge, examples.
12. One `generateContent` stream (API `v1`). If a guard marker from the instruction appears in
    the output, the answer is stopped before the marker is sent.
13. A proposed function call is checked and recorded. The browser gets an `action` event, or a
    plain refusal. Otherwise it gets the `sources` the answer drew on.
14. One usage record without any text.

If the database or retrieval fails after step 5, the answer comes from the published
configuration alone.

## Configuration releases

There is one draft (with a revision number, `editing` or `review`) and numbered releases. The
highest number is live. Publishing and rolling back each insert one row, so a half-published
configuration cannot exist. The API's database role cannot change or delete a release.

Knowledge articles and approved answers have their own versions; only the published version is
searched or used.

## Actions

```
model proposes one function call
  → API: known? available? enabled? allowed for this account? arguments valid? page allowed?
  → recorded in tool_action (expires after 5 minutes)
  → browser gets { id, tool, title, args, confirm }
  → card runs it with the person's own session, through existing routes and services
  → for consequential actions: the person confirms first, and the API must accept the confirm
  → the outcome is reported and recorded
```

The model never gets a URL, code, SQL or shell to use: pages are chosen by id from a fixed list,
and the web app maps each id to its route (a test keeps both lists and the pages on disk in
step). Success is shown only after the app has seen it: the page opened, the message was
accepted, the other person's app rang.

## What is sent to Google

Sent: the conversation (by default the newest 20 turns, up to 24,000 characters), a one-line
note of how an earlier action ended, the published configuration, retrieved passages, approved
examples and the function declarations. For search, the question text and the text of documents
being published (including internal ones) are sent for embedding.

Not sent: account data, profile, contacts, the current page or theme, Messenger messages, or
the results shown on action cards.

Because of this, a follow-up cannot refer to a card's results ("message the second one"); the
person names who they mean.
