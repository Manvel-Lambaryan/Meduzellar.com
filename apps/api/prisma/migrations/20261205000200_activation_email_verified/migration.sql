-- MA-DEC-019 (2026-12-05): activation no longer requires phone verification while SMS is
-- not provisioned. An ACTIVE account still needs a verified email, a phone number on file
-- and consent. Phone verification stays a separate state (phone_verified_at,
-- verified_phone) that sensitive operations require; nothing here marks a phone verified.
-- Reviewed SQL per ADR-015; objects stay owned by mdz_owner_identity (ADR-013).
BEGIN;

SET LOCAL ROLE "mdz_owner_identity";

ALTER TABLE "identity"."account" DROP CONSTRAINT "account_active_is_verified";
ALTER TABLE "identity"."account"
  ADD CONSTRAINT "account_active_is_verified" CHECK (
    "state" <> 'ACTIVE' OR ("email_verified_at" IS NOT NULL AND "phone_e164" IS NOT NULL AND "consent_version" IS NOT NULL)
  );

RESET ROLE;
COMMIT;
