-- Marketplace M3: product images and the checked code archive (development only).
BEGIN;
SET LOCAL ROLE "mdz_owner_marketplace";

ALTER TABLE "marketplace"."product"
    ADD COLUMN "images" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    ADD COLUMN "package" JSONB;

RESET ROLE;
COMMIT;
