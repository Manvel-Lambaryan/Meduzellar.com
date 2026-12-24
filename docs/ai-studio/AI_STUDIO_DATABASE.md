# AI Studio: database

Migration: `apps/api/prisma/migrations/20261224000100_ai_studio/`. It only adds objects, in the
`custom_ai` schema (owner `mdz_owner_custom_ai`, runtime role `mdz_api_custom_ai`). It needs the
`vector` extension (pgvector), which only a superuser can create.

## Tables

| Table | Holds | Key | API role may |
|---|---|---|---|
| `draft` | the working configuration (one row) | `id = 1` | read, write |
| `release` | published configurations | `number` | read, insert only |
| `member` | Studio roles (`admin`, `editor`, `viewer`) | `account_id` | read, write |
| `audit_event` | who changed what | `id` | read, insert only |
| `document` | knowledge articles and files | `id` | read, write |
| `document_version` | every version, with the uploaded file | `document_id, version` | read, write |
| `chunk` | passages of the published version, with vectors | `id` | read, write |
| `answer`, `answer_version` | approved answers and their versions | `id`, `answer_id, version` | read, write |
| `answer_question` | each question of a published answer, with its vector | `id` | read, write |
| `tool_setting` | administrator changes to a tool | `tool_id` | read, write |
| `tool_action` | proposed actions and how they ended | `id` | read, write |
| `feedback` | reports people chose to send, with that question and answer | `id` | read, write |
| `test_case`, `evaluation_run`, `evaluation_result` | evaluation | | read, write |
| `usage_record` | one row per question: outcome, timing, tokens; no text | `id` | read, insert, delete |

Constraints: check constraints on every status, role, mode, kind and audience column; unique
`seed_key` for starter content; `(document_id, version, ordinal)` unique for passages; foreign
keys with `ON DELETE CASCADE` from versions, passages, questions and results to their parent.

Indexes: HNSW cosine indexes on passage and question vectors, a GIN full-text index on
passages, and B-tree indexes on the columns listed and filtered by.

The database must be UTF-8 with a language locale such as `en_US.UTF-8`. With the `C` locale,
PostgreSQL does not lower-case Armenian or Russian letters, so case-insensitive word search
(here and in Messenger's people search) stops working for them.

## Retention

- `usage_record`: 180 days. `tool_action`: 90 days. Both are removed at most once a day, when a
  new usage record is written.
- `feedback`, `audit_event`, releases and versions are kept; nothing removes them
  automatically. A retention rule is needed before production.
- Deleting a document or answer removes its versions, passages or questions. A document's
  uploaded files go with its versions.

## Local setup

```
pnpm --filter @meduzellar/api db:local migrate meduzellar_dev
```

This creates the local roles and the `vector` extension and applies pending migrations. It
refuses production, non-local hosts and unknown database names.

## Checks made

- All migrations apply to an empty database.
- `prisma migrate diff` shows only what Prisma cannot express (the vector and search indexes and
  the generated column), plus three lines that predate this work.

## Rollback

The migration only adds objects, so turning the Studio off (`AI_STUDIO_ENABLED=0`) is the safe
rollback: the tables stay and are not used.

To remove the objects from a development database (this deletes all Studio data; not run or
tested):

```sql
BEGIN;
SET LOCAL ROLE "mdz_owner_custom_ai";
DROP TABLE "custom_ai"."evaluation_result", "custom_ai"."evaluation_run",
  "custom_ai"."test_case", "custom_ai"."feedback", "custom_ai"."usage_record",
  "custom_ai"."tool_action", "custom_ai"."tool_setting", "custom_ai"."answer_question",
  "custom_ai"."answer_version", "custom_ai"."answer", "custom_ai"."chunk",
  "custom_ai"."document_version", "custom_ai"."document", "custom_ai"."audit_event",
  "custom_ai"."member", "custom_ai"."release", "custom_ai"."draft";
COMMIT;
```

Afterwards the migration's row in `_prisma_migrations` must be removed before it can be applied
again. The `vector` extension can stay.
