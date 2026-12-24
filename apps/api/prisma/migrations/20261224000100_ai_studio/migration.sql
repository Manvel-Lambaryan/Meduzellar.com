-- MA-DEC-044: AI Studio (configuration, knowledge, approved answers, tools, feedback,
-- evaluation, usage). Development only. Additive. Needs the `vector` extension, which a
-- superuser creates (scripts/local-database.mjs does it locally).
BEGIN;
SET LOCAL ROLE "mdz_owner_custom_ai";

-- CreateTable
CREATE TABLE "custom_ai"."draft" (
    "id" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "status" VARCHAR(8) NOT NULL DEFAULT 'editing',
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "draft_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "draft_singleton" CHECK ("id" = 1),
    CONSTRAINT "draft_status" CHECK ("status" IN ('editing', 'review'))
);

-- CreateTable
CREATE TABLE "custom_ai"."release" (
    "number" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "note" VARCHAR(500) NOT NULL,
    "restored_from" INTEGER,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "release_pkey" PRIMARY KEY ("number")
);

-- CreateTable
CREATE TABLE "custom_ai"."member" (
    "account_id" UUID NOT NULL,
    "role" VARCHAR(8) NOT NULL,
    "added_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "member_pkey" PRIMARY KEY ("account_id"),
    CONSTRAINT "member_role" CHECK ("role" IN ('admin', 'editor', 'viewer'))
);

-- CreateTable
CREATE TABLE "custom_ai"."audit_event" (
    "id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" VARCHAR(48) NOT NULL,
    "entity" VARCHAR(24) NOT NULL,
    "entity_id" VARCHAR(64),
    "details" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_ai"."document" (
    "id" UUID NOT NULL,
    "status" VARCHAR(9) NOT NULL,
    "latest_version" INTEGER NOT NULL,
    "published_version" INTEGER,
    "title" VARCHAR(200) NOT NULL,
    "category" VARCHAR(40) NOT NULL,
    "tags" TEXT[],
    "language" VARCHAR(8) NOT NULL,
    "visibility" VARCHAR(8) NOT NULL,
    "feature_status" VARCHAR(12),
    "source_type" VARCHAR(16) NOT NULL,
    "content_hash" VARCHAR(64) NOT NULL,
    "index_state" VARCHAR(8) NOT NULL DEFAULT 'none',
    "index_error" VARCHAR(48),
    "indexed_at" TIMESTAMPTZ(3),
    "seed_key" VARCHAR(64),
    "created_by" UUID NOT NULL,
    "updated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "document_status" CHECK ("status" IN ('draft', 'review', 'published', 'archived')),
    CONSTRAINT "document_visibility" CHECK ("visibility" IN ('members', 'internal')),
    CONSTRAINT "document_index_state" CHECK ("index_state" IN ('none', 'indexed', 'failed'))
);

-- CreateTable
CREATE TABLE "custom_ai"."document_version" (
    "document_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "content_hash" VARCHAR(64) NOT NULL,
    "file_name" VARCHAR(200),
    "file_mime" VARCHAR(100),
    "file_size" INTEGER,
    "file_hash" VARCHAR(64),
    "file_data" BYTEA,
    "note" VARCHAR(500) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(3),

    CONSTRAINT "document_version_pkey" PRIMARY KEY ("document_id","version")
);

-- CreateTable
CREATE TABLE "custom_ai"."chunk" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "heading" VARCHAR(200) NOT NULL,
    "content" TEXT NOT NULL,
    "hash" VARCHAR(64) NOT NULL,
    "embedding" vector(768),
    "embedding_model" VARCHAR(64),
    "pipeline" VARCHAR(16) NOT NULL,
    "search" tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, "heading" || ' ' || "content")) STORED,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "chunk_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_ai"."answer" (
    "id" UUID NOT NULL,
    "status" VARCHAR(9) NOT NULL,
    "latest_version" INTEGER NOT NULL,
    "published_version" INTEGER,
    "intent" VARCHAR(64) NOT NULL,
    "question" VARCHAR(500) NOT NULL,
    "category" VARCHAR(40) NOT NULL,
    "priority" INTEGER NOT NULL,
    "mode" VARCHAR(9) NOT NULL,
    "kind" VARCHAR(6) NOT NULL,
    "seed_key" VARCHAR(64),
    "created_by" UUID NOT NULL,
    "updated_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "answer_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "answer_status" CHECK ("status" IN ('draft', 'review', 'published', 'archived')),
    CONSTRAINT "answer_mode" CHECK ("mode" IN ('exact', 'semantic', 'reference')),
    CONSTRAINT "answer_kind" CHECK ("kind" IN ('text', 'action'))
);

-- CreateTable
CREATE TABLE "custom_ai"."answer_version" (
    "answer_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "note" VARCHAR(500) NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(3),

    CONSTRAINT "answer_version_pkey" PRIMARY KEY ("answer_id","version")
);

-- CreateTable
CREATE TABLE "custom_ai"."answer_question" (
    "id" UUID NOT NULL,
    "answer_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "language" VARCHAR(8) NOT NULL,
    "text" VARCHAR(500) NOT NULL,
    "normalized" VARCHAR(500) NOT NULL,
    "embedding" vector(768),
    "embedding_model" VARCHAR(64),

    CONSTRAINT "answer_question_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_ai"."tool_setting" (
    "tool_id" VARCHAR(48) NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "audience" VARCHAR(8) NOT NULL,
    "confirm" BOOLEAN NOT NULL,
    "updated_by" UUID NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tool_setting_pkey" PRIMARY KEY ("tool_id"),
    CONSTRAINT "tool_setting_audience" CHECK ("audience" IN ('everyone', 'office', 'studio'))
);

-- CreateTable
CREATE TABLE "custom_ai"."tool_action" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "tool" VARCHAR(48) NOT NULL,
    "risk" VARCHAR(13) NOT NULL,
    "status" VARCHAR(10) NOT NULL,
    "source" VARCHAR(10) NOT NULL,
    "summary" JSONB NOT NULL,
    "error_code" VARCHAR(48),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tool_action_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tool_action_status" CHECK ("status" IN ('proposed', 'confirmed', 'succeeded', 'failed', 'cancelled', 'rejected'))
);

-- CreateTable
CREATE TABLE "custom_ai"."feedback" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "kind" VARCHAR(9) NOT NULL,
    "status" VARCHAR(9) NOT NULL DEFAULT 'new',
    "question" TEXT NOT NULL,
    "answer" TEXT NOT NULL,
    "comment" VARCHAR(1000) NOT NULL,
    "language" VARCHAR(8) NOT NULL,
    "release" INTEGER,
    "sources" JSONB NOT NULL,
    "correction" TEXT,
    "note" VARCHAR(1000) NOT NULL DEFAULT '',
    "answer_id" UUID,
    "reviewed_by" UUID,
    "reviewed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "feedback_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "feedback_kind" CHECK ("kind" IN ('up', 'down', 'incorrect', 'poor')),
    CONSTRAINT "feedback_status" CHECK ("status" IN ('new', 'reviewing', 'resolved', 'dismissed'))
);

-- CreateTable
CREATE TABLE "custom_ai"."test_case" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "category" VARCHAR(24) NOT NULL,
    "language" VARCHAR(8) NOT NULL,
    "messages" JSONB NOT NULL,
    "expect" JSONB NOT NULL,
    "mandatory" BOOLEAN NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "seed_key" VARCHAR(64),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "test_case_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_ai"."evaluation_run" (
    "id" UUID NOT NULL,
    "release" INTEGER,
    "draft_revision" INTEGER,
    "mode" VARCHAR(6) NOT NULL,
    "total" INTEGER NOT NULL,
    "passed" INTEGER NOT NULL,
    "failed" INTEGER NOT NULL,
    "mandatory_failed" INTEGER NOT NULL,
    "started_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "evaluation_run_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_ai"."evaluation_result" (
    "run_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "category" VARCHAR(24) NOT NULL,
    "mandatory" BOOLEAN NOT NULL,
    "status" VARCHAR(7) NOT NULL,
    "checks" JSONB NOT NULL,
    "answer" TEXT,
    "latency_ms" INTEGER,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,

    CONSTRAINT "evaluation_result_pkey" PRIMARY KEY ("run_id","case_id")
);

-- CreateTable
CREATE TABLE "custom_ai"."usage_record" (
    "id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "user_ref" VARCHAR(64) NOT NULL,
    "outcome" VARCHAR(12) NOT NULL,
    "error_code" VARCHAR(48),
    "source" VARCHAR(10) NOT NULL,
    "provider" VARCHAR(16),
    "model" VARCHAR(64),
    "release" INTEGER,
    "language" VARCHAR(8) NOT NULL,
    "latency_ms" INTEGER NOT NULL,
    "first_token_ms" INTEGER,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "retrieved" INTEGER NOT NULL DEFAULT 0,
    "answer_id" UUID,
    "tool" VARCHAR(48),
    "playground" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "usage_record_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "audit_event_created_at_idx" ON "custom_ai"."audit_event"("created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "document_seed_key_key" ON "custom_ai"."document"("seed_key");

-- CreateIndex
CREATE INDEX "document_status_updated_at_idx" ON "custom_ai"."document"("status", "updated_at");

-- CreateIndex
CREATE INDEX "document_content_hash_idx" ON "custom_ai"."document"("content_hash");

-- CreateIndex
CREATE INDEX "document_version_file_hash_idx" ON "custom_ai"."document_version"("file_hash");

-- CreateIndex
CREATE UNIQUE INDEX "chunk_document_id_version_ordinal_key" ON "custom_ai"."chunk"("document_id", "version", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "answer_seed_key_key" ON "custom_ai"."answer"("seed_key");

-- CreateIndex
CREATE INDEX "answer_status_updated_at_idx" ON "custom_ai"."answer"("status", "updated_at");

-- CreateIndex
CREATE INDEX "answer_question_normalized_idx" ON "custom_ai"."answer_question"("normalized");

-- CreateIndex
CREATE INDEX "answer_question_answer_id_idx" ON "custom_ai"."answer_question"("answer_id");

-- CreateIndex
CREATE INDEX "tool_action_created_at_idx" ON "custom_ai"."tool_action"("created_at" DESC);

-- CreateIndex
CREATE INDEX "tool_action_account_id_created_at_idx" ON "custom_ai"."tool_action"("account_id", "created_at");

-- CreateIndex
CREATE INDEX "feedback_status_created_at_idx" ON "custom_ai"."feedback"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "test_case_seed_key_key" ON "custom_ai"."test_case"("seed_key");

-- CreateIndex
CREATE INDEX "evaluation_run_created_at_idx" ON "custom_ai"."evaluation_run"("created_at" DESC);

-- CreateIndex
CREATE INDEX "usage_record_created_at_idx" ON "custom_ai"."usage_record"("created_at");

-- AddForeignKey
ALTER TABLE "custom_ai"."document_version" ADD CONSTRAINT "document_version_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "custom_ai"."document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_ai"."chunk" ADD CONSTRAINT "chunk_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "custom_ai"."document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_ai"."answer_version" ADD CONSTRAINT "answer_version_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "custom_ai"."answer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_ai"."answer_question" ADD CONSTRAINT "answer_question_answer_id_fkey" FOREIGN KEY ("answer_id") REFERENCES "custom_ai"."answer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_ai"."evaluation_result" ADD CONSTRAINT "evaluation_result_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "custom_ai"."evaluation_run"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Passages and questions are searched by cosine distance; words by full text.
CREATE INDEX "chunk_embedding_idx" ON "custom_ai"."chunk" USING hnsw ("embedding" vector_cosine_ops);
CREATE INDEX "chunk_search_idx" ON "custom_ai"."chunk" USING gin ("search");
CREATE INDEX "answer_question_embedding_idx" ON "custom_ai"."answer_question" USING hnsw ("embedding" vector_cosine_ops);

GRANT USAGE ON SCHEMA "custom_ai" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."document" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."document_version" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."chunk" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."answer" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."answer_version" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."answer_question" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."tool_setting" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."tool_action" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."feedback" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."test_case" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."evaluation_run" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."evaluation_result" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."member" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT, UPDATE, DELETE ON "custom_ai"."draft" TO "mdz_api_custom_ai";
-- Published releases and the audit trail cannot be changed or removed by the API.
GRANT SELECT, INSERT ON "custom_ai"."release" TO "mdz_api_custom_ai";
GRANT SELECT, INSERT ON "custom_ai"."audit_event" TO "mdz_api_custom_ai";
-- Usage rows are only added, and removed when their retention ends.
GRANT SELECT, INSERT, DELETE ON "custom_ai"."usage_record" TO "mdz_api_custom_ai";

RESET ROLE;
COMMIT;
