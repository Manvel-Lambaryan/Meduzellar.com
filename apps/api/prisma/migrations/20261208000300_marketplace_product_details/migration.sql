-- Marketplace M1: seller-declared draft details. Development and disposable databases only.
BEGIN;
SET LOCAL ROLE "mdz_owner_marketplace";

ALTER TABLE "marketplace"."product" ADD COLUMN "details" JSONB NOT NULL DEFAULT '{}';

RESET ROLE;
COMMIT;
