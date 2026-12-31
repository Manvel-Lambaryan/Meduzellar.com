-- A message of kind POST refers to a Network post. Its sealed content holds only the post id
-- and the sender's own words: nothing of the post itself is stored with the message.
BEGIN;
SET LOCAL ROLE "mdz_owner_messenger";

ALTER TABLE "messenger"."message" DROP CONSTRAINT "message_kind";
ALTER TABLE "messenger"."message"
    ADD CONSTRAINT "message_kind" CHECK ("kind" IN ('TEXT', 'VOICE', 'CALL', 'MEDIA', 'POST'));

-- Message search walks visible messages that carry written words; a shared post may.
DROP INDEX "messenger"."message_search_text_idx";
CREATE INDEX "message_search_text_idx" ON "messenger"."message"("conversation_id", "id" DESC)
  WHERE "kind" IN ('TEXT', 'MEDIA', 'POST') AND "state" = 'VISIBLE';

RESET ROLE;
COMMIT;
