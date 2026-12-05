-- Owner decision 2026-12-05 (changes MA-DEC-016): sign-up is email-only and the phone is
-- optional. An ACTIVE account needs a verified email and accepted terms; a phone, when one is
-- stored, is still verified before it counts (account_phone_verified_has_phone is unchanged).
BEGIN;

SET LOCAL ROLE "mdz_owner_identity";

ALTER TABLE "identity"."account" DROP CONSTRAINT "account_active_is_verified";
ALTER TABLE "identity"."account"
  ADD CONSTRAINT "account_active_is_verified" CHECK (
    "state" <> 'ACTIVE' OR ("email_verified_at" IS NOT NULL AND "consent_version" IS NOT NULL)
  );

RESET ROLE;
COMMIT;
