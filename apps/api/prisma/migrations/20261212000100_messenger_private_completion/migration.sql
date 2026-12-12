-- MA-DEC-037: private messaging completion. Development only. Additive.
-- Replies, forwards, reactions, pins, per-member preferences, sealed drafts, privacy settings
-- and a change counter so a client can recover edits, deletions and reactions it missed.
-- No text, and nothing derived from text, is stored outside the sealed columns.
BEGIN;
SET LOCAL ROLE "mdz_owner_messenger";

-- Privacy: who may see that this person is online, typing or has read a message.
ALTER TABLE "messenger"."profile"
    ADD COLUMN "show_online" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "show_typing" BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN "read_receipts" BOOLEAN NOT NULL DEFAULT true;

-- Moves with every edit, deletion and reaction, under the conversation's row lock.
ALTER TABLE "messenger"."conversation"
    ADD COLUMN "change_sequence" BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN "pins_version" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "messenger"."message"
    ADD COLUMN "reply_to_id" UUID,
    -- 0: written here; n: forwarded n times on its way. The origin itself is never stored.
    ADD COLUMN "forward_hops" SMALLINT NOT NULL DEFAULT 0,
    ADD COLUMN "change_sequence" BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN "reaction_version" INTEGER NOT NULL DEFAULT 0,
    ADD CONSTRAINT "message_forward_hops" CHECK ("forward_hops" BETWEEN 0 AND 1000),
    ADD CONSTRAINT "message_reply_to_id_fkey" FOREIGN KEY ("reply_to_id")
      REFERENCES "messenger"."message"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
CREATE INDEX "message_changed_idx"
  ON "messenger"."message"("conversation_id", "change_sequence") WHERE "change_sequence" > 0;
-- Message search walks a conversation's own text from new to old (ids are time-ordered).
CREATE INDEX "message_search_walk_idx"
  ON "messenger"."message"("conversation_id", "id" DESC) WHERE "kind" = 'TEXT' AND "state" = 'VISIBLE';

ALTER TABLE "messenger"."conversation_member"
    -- What the other member is told was read; stands still while receipts are switched off.
    ADD COLUMN "shared_read_sequence" BIGINT NOT NULL DEFAULT 0,
    -- "Clear history": this member no longer sees messages up to here.
    ADD COLUMN "cleared_sequence" BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN "muted_until" TIMESTAMPTZ(3),
    ADD COLUMN "archived_at" TIMESTAMPTZ(3),
    ADD COLUMN "pinned_at" TIMESTAMPTZ(3),
    ADD COLUMN "marked_unread" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "draft_ciphertext" BYTEA,
    ADD COLUMN "draft_wrapped_key" BYTEA,
    ADD COLUMN "draft_key_id" VARCHAR(32),
    ADD COLUMN "draft_revision" INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN "draft_reply_to_id" UUID,
    ADD COLUMN "draft_updated_at" TIMESTAMPTZ(3);
-- Receipts already given keep their meaning.
UPDATE "messenger"."conversation_member" SET "shared_read_sequence" = "read_sequence";
ALTER TABLE "messenger"."conversation_member"
    ADD CONSTRAINT "conversation_member_shared_read"
      CHECK ("shared_read_sequence" >= 0 AND "shared_read_sequence" <= "read_sequence"),
    ADD CONSTRAINT "conversation_member_cleared"
      CHECK ("cleared_sequence" >= 0 AND "cleared_sequence" <= "read_sequence"),
    ADD CONSTRAINT "conversation_member_draft" CHECK (
      ("draft_ciphertext" IS NULL) = ("draft_wrapped_key" IS NULL)
      AND ("draft_ciphertext" IS NULL) = ("draft_key_id" IS NULL));

-- One reaction per person per message. The emoji is sealed like message text.
CREATE TABLE "messenger"."reaction" (
    "message_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "wrapped_key" BYTEA NOT NULL,
    "key_id" VARCHAR(32) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reaction_pkey" PRIMARY KEY ("message_id", "account_id"),
    CONSTRAINT "reaction_message_id_fkey" FOREIGN KEY ("message_id")
      REFERENCES "messenger"."message"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- Messages pinned for both members.
CREATE TABLE "messenger"."pinned_message" (
    "conversation_id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "pinned_by_account_id" UUID NOT NULL,
    "pinned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pinned_message_pkey" PRIMARY KEY ("conversation_id", "message_id"),
    CONSTRAINT "pinned_message_conversation_id_fkey" FOREIGN KEY ("conversation_id")
      REFERENCES "messenger"."conversation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "pinned_message_message_id_fkey" FOREIGN KEY ("message_id")
      REFERENCES "messenger"."message"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- DELETE only where removing the row is the feature.
GRANT SELECT, INSERT, UPDATE, DELETE ON "messenger"."reaction" TO "mdz_api_messenger";
GRANT SELECT, INSERT, DELETE ON "messenger"."pinned_message" TO "mdz_api_messenger";

RESET ROLE;
COMMIT;
