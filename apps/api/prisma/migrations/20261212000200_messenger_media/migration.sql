-- MA-DEC-038: media and file sharing in private Messenger conversations. Development only.
-- Additive. A message of kind MEDIA has 1-10 attachments; its sealed content is the caption.
-- An attachment points at a media object, which several messages may share after forwarding.
-- The bytes live in the private storage adapter, encrypted with the object's own data key.
-- That key, the file name, detected type, checksum, dimensions and duration are sealed in
-- `media_object` (same envelope encryption as message text), never stored in clear.
BEGIN;
SET LOCAL ROLE "mdz_owner_messenger";

ALTER TABLE "messenger"."message" DROP CONSTRAINT "message_kind";
ALTER TABLE "messenger"."message"
    ADD CONSTRAINT "message_kind" CHECK ("kind" IN ('TEXT', 'VOICE', 'CALL', 'MEDIA'));

CREATE TABLE "messenger"."media_object" (
    -- Also the storage name: random, never anything a person chose.
    "id" UUID NOT NULL,
    "owner_account_id" UUID NOT NULL,
    -- Where it was uploaded for. Forwarded copies are attachments in other conversations.
    "conversation_id" UUID NOT NULL,
    "client_upload_id" UUID NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "state" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "scan_state" VARCHAR(12) NOT NULL DEFAULT 'PENDING',
    "failure" VARCHAR(32),
    -- Declared size until processing ends, then what is really stored.
    "size" BIGINT NOT NULL,
    "received_parts" INTEGER NOT NULL DEFAULT 0,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "ciphertext" BYTEA,
    "wrapped_key" BYTEA,
    "key_id" VARCHAR(32),
    -- Processing lease, so another instance continues after a crash.
    "attempts" SMALLINT NOT NULL DEFAULT 0,
    "claimed_until" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    -- Set until a message uses the object.
    "expires_at" TIMESTAMPTZ(3),
    -- When the stored bytes were removed.
    "purged_at" TIMESTAMPTZ(3),

    CONSTRAINT "media_object_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "media_object_kind" CHECK ("kind" IN ('IMAGE', 'VIDEO', 'AUDIO', 'FILE')),
    CONSTRAINT "media_object_state" CHECK ("state" IN (
      'PENDING', 'UPLOADING', 'UPLOADED', 'VALIDATING', 'PROCESSING', 'READY',
      'FAILED', 'CANCELLED', 'QUARANTINED', 'EXPIRED', 'DELETED')),
    CONSTRAINT "media_object_scan_state" CHECK ("scan_state" IN (
      'PENDING', 'CLEAN', 'INFECTED', 'UNAVAILABLE')),
    -- Nothing becomes usable without a clean scan, whatever the code does.
    CONSTRAINT "media_object_ready" CHECK ("state" <> 'READY' OR "scan_state" = 'CLEAN'),
    -- The key is erased as soon as the object is over: its bytes can no longer be read.
    CONSTRAINT "media_object_sealed" CHECK (
      ("state" IN ('FAILED', 'CANCELLED', 'QUARANTINED', 'EXPIRED', 'DELETED'))
        = ("ciphertext" IS NULL)
      AND ("ciphertext" IS NULL) = ("wrapped_key" IS NULL)
      AND ("ciphertext" IS NULL) = ("key_id" IS NULL)),
    CONSTRAINT "media_object_numbers" CHECK (
      "size" > 0 AND "received_parts" >= 0 AND "revision" >= 1 AND "attempts" >= 0),
    CONSTRAINT "media_object_conversation_id_fkey" FOREIGN KEY ("conversation_id")
      REFERENCES "messenger"."conversation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "media_object_owner_client_upload_id_key"
  ON "messenger"."media_object"("owner_account_id", "client_upload_id");
CREATE INDEX "media_object_owner_state_idx"
  ON "messenger"."media_object"("owner_account_id", "state");
CREATE INDEX "media_object_queue_idx" ON "messenger"."media_object"("updated_at")
  WHERE "state" IN ('UPLOADED', 'VALIDATING', 'PROCESSING');
CREATE INDEX "media_object_expiry_idx" ON "messenger"."media_object"("expires_at")
  WHERE "expires_at" IS NOT NULL;
CREATE INDEX "media_object_unpurged_idx" ON "messenger"."media_object"("updated_at")
  WHERE "purged_at" IS NULL
    AND "state" IN ('FAILED', 'CANCELLED', 'QUARANTINED', 'EXPIRED', 'DELETED');

CREATE TABLE "messenger"."attachment" (
    "id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "object_id" UUID NOT NULL,
    -- Copied from the message and the object, for the gallery's index.
    "conversation_id" UUID NOT NULL,
    "sequence" BIGINT NOT NULL,
    "kind" VARCHAR(8) NOT NULL,
    "position" SMALLINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "attachment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "attachment_kind" CHECK ("kind" IN ('IMAGE', 'VIDEO', 'AUDIO', 'FILE')),
    CONSTRAINT "attachment_position" CHECK ("position" BETWEEN 0 AND 9),
    CONSTRAINT "attachment_message_id_fkey" FOREIGN KEY ("message_id")
      REFERENCES "messenger"."message"("id") ON DELETE RESTRICT ON UPDATE RESTRICT,
    CONSTRAINT "attachment_object_id_fkey" FOREIGN KEY ("object_id")
      REFERENCES "messenger"."media_object"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX "attachment_message_id_position_key"
  ON "messenger"."attachment"("message_id", "position");
CREATE INDEX "attachment_object_id_idx" ON "messenger"."attachment"("object_id");
CREATE INDEX "attachment_gallery_idx"
  ON "messenger"."attachment"("conversation_id", "kind", "sequence" DESC, "position");

-- The gallery's voice tab reads existing VOICE messages.
CREATE INDEX "message_voice_idx" ON "messenger"."message"("conversation_id", "sequence" DESC)
  WHERE "kind" = 'VOICE' AND "state" = 'VISIBLE';
-- Message search now also reads captions. The index it walked covered TEXT only.
CREATE INDEX "message_search_text_idx" ON "messenger"."message"("conversation_id", "id" DESC)
  WHERE "kind" IN ('TEXT', 'MEDIA') AND "state" = 'VISIBLE';

GRANT SELECT, INSERT, UPDATE ON "messenger"."media_object" TO "mdz_api_messenger";
-- Deleting a message for everyone removes its attachments.
GRANT SELECT, INSERT, DELETE ON "messenger"."attachment" TO "mdz_api_messenger";

RESET ROLE;
COMMIT;
