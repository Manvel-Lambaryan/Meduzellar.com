-- Messenger private messaging MVP (MA-DEC-022). Reviewed SQL per ADR-015.
-- Objects are owned by mdz_owner_messenger (ADR-013). The runtime role mdz_api_messenger
-- must exist before this migration (created by provisioning, never by a migration).
-- No foreign key leaves the schema: account ids are Identity's, checked through its
-- in-process contract (ADR-014).
-- Message text is never stored in plaintext: each body is AES-256-GCM ciphertext under its own
-- data key, stored wrapped by a key-encryption key (docs/architecture/message-retention).
BEGIN;

SET LOCAL ROLE "mdz_owner_messenger";

-- Public Messenger profile, set by the person: the only names other people can see or search.
CREATE TABLE "messenger"."profile" (
    "account_id" UUID NOT NULL,
    "username" VARCHAR(32) NOT NULL,
    "display_name" VARCHAR(64) NOT NULL,
    "discoverable" BOOLEAN NOT NULL DEFAULT true,
    "show_last_seen" BOOLEAN NOT NULL DEFAULT true,
    "last_seen_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profile_pkey" PRIMARY KEY ("account_id"),
    CONSTRAINT "profile_username_format" CHECK ("username" ~ '^[a-z][a-z0-9_]{2,31}$'),
    CONSTRAINT "profile_display_name_length"
      CHECK (char_length(btrim("display_name")) BETWEEN 1 AND 64)
);
CREATE UNIQUE INDEX "profile_username_key" ON "messenger"."profile"("username");
-- Prefix search on display names (lower(), text_pattern_ops). Not modeled in Prisma.
CREATE INDEX "profile_display_name_prefix"
  ON "messenger"."profile"(lower("display_name") text_pattern_ops);

-- A conversation. Only PRIVATE exists in this scope; groups and channels are not authorized.
CREATE TABLE "messenger"."conversation" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL DEFAULT 'PRIVATE',
    -- "<smaller account id>:<larger account id>": one private conversation per pair.
    "pair_key" VARCHAR(73),
    "last_sequence" BIGINT NOT NULL DEFAULT 0,
    "last_message_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "conversation_kind" CHECK ("kind" IN ('PRIVATE')),
    CONSTRAINT "conversation_pair"
      CHECK ("kind" <> 'PRIVATE' OR "pair_key" ~ '^[0-9a-f-]{36}:[0-9a-f-]{36}$'),
    CONSTRAINT "conversation_sequence" CHECK ("last_sequence" >= 0)
);
CREATE UNIQUE INDEX "conversation_pair_key_key" ON "messenger"."conversation"("pair_key");

CREATE TABLE "messenger"."conversation_member" (
    "conversation_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Receipt cursors: monotonic, never above the conversation's last sequence.
    "delivered_sequence" BIGINT NOT NULL DEFAULT 0,
    "read_sequence" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "conversation_member_pkey" PRIMARY KEY ("conversation_id", "account_id"),
    CONSTRAINT "conversation_member_cursors"
      CHECK ("read_sequence" >= 0 AND "read_sequence" <= "delivered_sequence"),
    CONSTRAINT "conversation_member_conversation_id_fkey" FOREIGN KEY ("conversation_id")
      REFERENCES "messenger"."conversation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "conversation_member_account_id_idx"
  ON "messenger"."conversation_member"("account_id", "conversation_id");

CREATE TABLE "messenger"."message" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "sequence" BIGINT NOT NULL,
    "sender_account_id" UUID NOT NULL,
    "client_message_id" UUID NOT NULL,
    -- Keyed hash of the first submitted text: a retry with the same id must carry the same text.
    "request_hash" BYTEA,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "state" VARCHAR(8) NOT NULL DEFAULT 'VISIBLE',
    "ciphertext" BYTEA,
    "wrapped_key" BYTEA,
    "key_id" VARCHAR(32),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "edited_at" TIMESTAMPTZ(3),
    "deleted_at" TIMESTAMPTZ(3),

    CONSTRAINT "message_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "message_sequence" CHECK ("sequence" > 0 AND "revision" >= 1),
    CONSTRAINT "message_state" CHECK ("state" IN ('VISIBLE', 'DELETED')),
    -- Deleting for everyone erases the content, its key and the text hash: only a tombstone stays.
    CONSTRAINT "message_content" CHECK (
      ("state" = 'VISIBLE' AND "ciphertext" IS NOT NULL AND "wrapped_key" IS NOT NULL
        AND "key_id" IS NOT NULL AND octet_length("request_hash") = 32 AND "deleted_at" IS NULL)
      OR ("state" = 'DELETED' AND "ciphertext" IS NULL AND "wrapped_key" IS NULL
        AND "request_hash" IS NULL AND "deleted_at" IS NOT NULL)
    ),
    CONSTRAINT "message_conversation_id_fkey" FOREIGN KEY ("conversation_id")
      REFERENCES "messenger"."conversation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "message_conversation_id_sequence_key"
  ON "messenger"."message"("conversation_id", "sequence");
CREATE UNIQUE INDEX "message_conversation_id_sender_account_id_client_message_id_key"
  ON "messenger"."message"("conversation_id", "sender_account_id", "client_message_id");

-- "Delete for me": the message stays for the other member.
CREATE TABLE "messenger"."message_hidden" (
    "message_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "hidden_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "message_hidden_pkey" PRIMARY KEY ("message_id", "account_id"),
    CONSTRAINT "message_hidden_message_id_fkey" FOREIGN KEY ("message_id")
      REFERENCES "messenger"."message"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "messenger"."block" (
    "blocker_account_id" UUID NOT NULL,
    "blocked_account_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "block_pkey" PRIMARY KEY ("blocker_account_id", "blocked_account_id"),
    CONSTRAINT "block_distinct" CHECK ("blocker_account_id" <> "blocked_account_id")
);
CREATE INDEX "block_blocked_account_id_idx" ON "messenger"."block"("blocked_account_id");

-- A report reference: ids and a reason only. No content snapshot (evidence vault not authorized).
CREATE TABLE "messenger"."report" (
    "id" UUID NOT NULL,
    "reporter_account_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "message_id" UUID,
    "reason" VARCHAR(16) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'RECEIVED',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "report_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "report_reason" CHECK ("reason" IN ('spam', 'harassment', 'other')),
    CONSTRAINT "report_status" CHECK ("status" IN ('RECEIVED')),
    CONSTRAINT "report_conversation_id_fkey" FOREIGN KEY ("conversation_id")
      REFERENCES "messenger"."conversation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "report_message_id_fkey" FOREIGN KEY ("message_id")
      REFERENCES "messenger"."message"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "report_reporter_account_id_created_at_idx"
  ON "messenger"."report"("reporter_account_id", "created_at");

-- Transactional outbox: ids only, never content.
CREATE TABLE "messenger"."outbox_event" (
    "id" UUID NOT NULL,
    "type" VARCHAR(48) NOT NULL,
    "aggregate_id" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "published_at" TIMESTAMPTZ(3),

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("id")
);
-- Unpublished events, oldest first. Partial index: not modeled in Prisma.
CREATE INDEX "outbox_event_unpublished"
  ON "messenger"."outbox_event"("created_at") WHERE "published_at" IS NULL;

RESET ROLE;
SET LOCAL ROLE "mdz_owner_messenger";

-- Least privilege for the Messenger runtime role: no DDL, no other schema, and DELETE only
-- where removing a row is the feature (unblocking).
GRANT USAGE ON SCHEMA "messenger" TO "mdz_api_messenger";
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA "messenger" TO "mdz_api_messenger";
GRANT DELETE ON "messenger"."block" TO "mdz_api_messenger";

RESET ROLE;
COMMIT;
