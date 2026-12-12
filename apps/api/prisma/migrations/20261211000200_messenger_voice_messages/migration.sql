-- MA-DEC-035: voice messages in private Messenger conversations. Development only. Additive.
-- A voice message is a message row of kind VOICE. Its sealed content (same envelope
-- encryption as text) holds the audio's own data key, duration and waveform; the encrypted
-- audio itself lives in the storage adapter, never in the database, Redis or the socket.
-- Delete for everyone erases the sealed content, which crypto-shreds the audio.
BEGIN;
SET LOCAL ROLE "mdz_owner_messenger";

ALTER TABLE "messenger"."message"
    ADD COLUMN "kind" VARCHAR(8) NOT NULL DEFAULT 'TEXT',
    ADD CONSTRAINT "message_kind" CHECK ("kind" IN ('TEXT', 'VOICE'));

RESET ROLE;
COMMIT;
