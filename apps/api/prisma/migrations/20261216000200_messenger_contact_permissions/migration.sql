-- MA-DEC-039: who may start a chat with or call a person. Enforced by the Messenger API.
-- Development only. Additive; existing profiles keep today's behavior (EVERYONE).
BEGIN;
SET LOCAL ROLE "mdz_owner_messenger";

ALTER TABLE "messenger"."profile"
    ADD COLUMN "allow_new_chats" VARCHAR(12) NOT NULL DEFAULT 'EVERYONE',
    ADD COLUMN "allow_calls" VARCHAR(12) NOT NULL DEFAULT 'EVERYONE',
    ADD CONSTRAINT "profile_allow_new_chats" CHECK ("allow_new_chats" IN ('EVERYONE', 'NOBODY')),
    ADD CONSTRAINT "profile_allow_calls" CHECK ("allow_calls" IN ('EVERYONE', 'CONTACTS', 'NOBODY'));

RESET ROLE;
COMMIT;
