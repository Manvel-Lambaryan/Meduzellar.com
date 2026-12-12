-- MA-DEC-034: a person may show part of their professional profile in Messenger.
-- Off for everyone, existing profiles included: nothing that was private becomes visible
-- until its owner switches this on. Development only. Additive.
BEGIN;
SET LOCAL ROLE "mdz_owner_professional_network";

ALTER TABLE "professional_network"."professional_profile"
    ADD COLUMN "share_in_messenger" BOOLEAN NOT NULL DEFAULT false;

RESET ROLE;
COMMIT;
