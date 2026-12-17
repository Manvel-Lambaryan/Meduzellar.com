-- MA-DEC-039: sign-in alerts are opt-in. Development only. Additive (a column default).
BEGIN;
SET LOCAL ROLE "mdz_owner_identity";
ALTER TABLE "identity"."account_preference" ALTER COLUMN "sign_in_alerts" SET DEFAULT false;
RESET ROLE;
COMMIT;
