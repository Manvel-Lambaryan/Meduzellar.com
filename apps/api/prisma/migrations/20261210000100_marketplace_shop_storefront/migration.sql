-- M4 Shop Basic: storefront layout and its seller-written sections (owner request 2026-12-10).
-- Development only. Additive.
BEGIN;
SET LOCAL ROLE "mdz_owner_marketplace";

ALTER TABLE "marketplace"."shop"
    ADD COLUMN "layout" VARCHAR(16) NOT NULL DEFAULT 'classic',
    -- Highlights, promo and section switches; validated by the API before it is written.
    ADD COLUMN "storefront" JSONB NOT NULL DEFAULT '{}';

RESET ROLE;
COMMIT;
