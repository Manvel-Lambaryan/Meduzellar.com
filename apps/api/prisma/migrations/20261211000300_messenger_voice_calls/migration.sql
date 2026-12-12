-- MA-DEC-036: one-to-one voice calls in private Messenger conversations. Development only.
-- Additive. Only call metadata is stored: who, in which conversation, how it ended and when.
-- Audio, SDP and ICE candidates are never stored. The conversation timeline gets a message of
-- kind CALL (sealed like every message) when a call ends.
BEGIN;
SET LOCAL ROLE "mdz_owner_messenger";

ALTER TABLE "messenger"."message" DROP CONSTRAINT "message_kind";
ALTER TABLE "messenger"."message"
    ADD CONSTRAINT "message_kind" CHECK ("kind" IN ('TEXT', 'VOICE', 'CALL'));

CREATE TABLE "messenger"."call" (
    "id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "caller_account_id" UUID NOT NULL,
    "callee_account_id" UUID NOT NULL,
    "state" VARCHAR(12) NOT NULL DEFAULT 'RINGING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answered_at" TIMESTAMPTZ(3),
    "connected_at" TIMESTAMPTZ(3),
    "ended_at" TIMESTAMPTZ(3),

    CONSTRAINT "call_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "call_state" CHECK ("state" IN (
      'RINGING', 'CONNECTING', 'CONNECTED',
      'DECLINED', 'CANCELLED', 'MISSED', 'BUSY', 'FAILED', 'ENDED')),
    CONSTRAINT "call_distinct" CHECK ("caller_account_id" <> "callee_account_id"),
    CONSTRAINT "call_final" CHECK (
      ("state" IN ('RINGING', 'CONNECTING', 'CONNECTED')) = ("ended_at" IS NULL)),
    CONSTRAINT "call_conversation_id_fkey" FOREIGN KEY ("conversation_id")
      REFERENCES "messenger"."conversation"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "call_conversation_id_created_at_idx"
  ON "messenger"."call"("conversation_id", "created_at");
-- Finds calls left open by a crashed instance.
CREATE INDEX "call_open_idx" ON "messenger"."call"("created_at") WHERE "ended_at" IS NULL;

GRANT SELECT, INSERT, UPDATE ON "messenger"."call" TO "mdz_api_messenger";

RESET ROLE;
COMMIT;
