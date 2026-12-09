-- M4 Shop Basic: how a shop looks (owner request 2026-12-09). Development only. Additive.
BEGIN;
SET LOCAL ROLE "mdz_owner_marketplace";

ALTER TABLE "marketplace"."shop"
    ADD COLUMN "banner_style" VARCHAR(16) NOT NULL DEFAULT 'aurora',
    ADD COLUMN "card_style" VARCHAR(16) NOT NULL DEFAULT 'classic',
    ADD COLUMN "banner_title" VARCHAR(80) NOT NULL DEFAULT '',
    ADD COLUMN "banner_text" VARCHAR(200) NOT NULL DEFAULT '',
    -- SHA-256 of the stored WebP banner picture.
    ADD COLUMN "banner_image" VARCHAR(64),
    ADD CONSTRAINT "shop_banner_image_format" CHECK ("banner_image" IS NULL OR "banner_image" ~ '^[0-9a-f]{64}$');

RESET ROLE;
COMMIT;
