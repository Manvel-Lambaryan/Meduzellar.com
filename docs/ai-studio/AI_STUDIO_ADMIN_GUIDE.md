# AI Studio: admin guide

The Studio is where the assistant on `/ai` is managed. Development only.

## Turn it on (local development)

1. `pnpm --filter @meduzellar/api db:local migrate meduzellar_dev` (once).
2. Sign in and open `/ai-studio`. Without a role it shows **AI Studio is restricted** and your
   account ID.
3. Add that ID to `AI_STUDIO_OWNER_IDS` in the API's local settings (comma-separated for several
   people) and restart the API (`pnpm dev` in `apps/api`).
4. Open `/ai-studio` again (or **AI Studio** on `/ai`). On **Overview**, use **Import and
   publish** to add the starter content: documented facts about Meduzellar, approved answers and
   test cases. **Import as drafts** adds them for review first. Nothing existing is overwritten.

The Studio is on by default with the assistant on a local database. `AI_STUDIO_ENABLED=0` turns
it off. A Gemini key is needed for real answers; see the
[assistant record](../architecture/AI_ASSISTANT_GEMINI_2026-12-24.md) before sending anything to
Google.

## Roles

| Role | Can |
|---|---|
| Viewer | read settings, knowledge, answers, feedback and analytics |
| Editor | also edit drafts, use the Playground, run evaluations, review feedback |
| Admin | also publish, roll back, delete, manage tools, see members and the audit log |
| Owner | also add, change and remove members (owners come from the server setting) |

## Changing the assistant

Identity, instructions, behavior, model settings, retrieval settings and answer matching are one
configuration with a draft and releases:

1. Edit in **AI Identity**, **System Instructions**, **Behavior**, **Model Settings**, **RAG
   Engine** or **Answer Management** and choose **Save draft**. People still get the live
   release.
2. Try the draft in **Playground** (**Compare with** shows the live answer beside it) and run
   **Evaluation** on it.
3. **Publish** (admins). Publication checks run first; a failed mandatory test case for this
   draft blocks it. **Submit for review** marks it for an admin; **Discard** returns to the live
   version.
4. **Version History** lists releases, compares them and rolls back (which publishes a copy of
   an older one).

## Knowledge and approved answers

- **Knowledge Base**: **New article** or **Upload file** (PDF, DOCX, Markdown, text; 5 MB).
  Choose a category, language, visibility (`members` may be used in answers; `internal` only in
  the Studio) and, for features, a status (Available, Beta, In development, Planned,
  Unavailable). Publishing indexes it; the assistant sees only the published version. Archive or
  delete removes it from search at once. **Restore** brings back an older version.
- Internal documents are sent to Google when indexed. Don't put anything confidential in them.
- **Answer Management**: a question with other wordings, in English, Armenian and Russian, an
  answer (or an action), a priority and optional dates. Modes: **Exact** (same words),
  **Semantic** (same meaning), **Reference** (guides the model). **Which answer would a
  question get?** explains the choice.
- **RAG Engine** > **Test retrieval** shows which passages a question finds and why others were
  left out.

## Tools and actions

**Tools & Actions** lists everything the assistant can do. Turn a tool off, limit who may use it
(everyone, Office accounts, Studio members) or make it ask first. Sending messages and starting
calls always ask. **Schema** shows the full description and input; **Test** checks arguments
without running anything. The history shows recent proposals and refusals.

## Feedback, analytics, security

- **Feedback Center**: answers people rated or reported. Mark them, turn one into a draft
  approved answer or article, then publish that. Nothing trains a model.
- **Analytics & Usage**: real requests for today, 7, 30 or 90 days, without conversation text.
  Set token prices in **Model Settings** to estimate cost.
- **Security & Permissions**: members, the audit log and the protections that are always on.
