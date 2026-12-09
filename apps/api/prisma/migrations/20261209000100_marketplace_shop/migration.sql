-- M4 Shop Basic: one public storefront per seller (owner authorization 2026-12-09).
-- Development and disposable databases only. Additive.
BEGIN;
SET LOCAL ROLE "mdz_owner_marketplace";

CREATE TABLE "marketplace"."shop" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    -- Identity account id (public contract); deliberately no cross-schema foreign key.
    "owner_id" UUID NOT NULL,
    "slug" VARCHAR(32) NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "tagline" VARCHAR(140) NOT NULL DEFAULT '',
    "about" VARCHAR(1000) NOT NULL DEFAULT '',
    "theme" VARCHAR(16) NOT NULL DEFAULT 'ocean',
    "published" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shop_pkey" PRIMARY KEY ("id"),
    -- 3-32 characters, lowercase letters, digits and single hyphens, never at the ends.
    CONSTRAINT "shop_slug_format" CHECK ("slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length("slug") BETWEEN 3 AND 32)
);

CREATE UNIQUE INDEX "shop_owner_id_key" ON "marketplace"."shop"("owner_id");
CREATE UNIQUE INDEX "shop_slug_key" ON "marketplace"."shop"("slug");

GRANT SELECT, INSERT, UPDATE ON "marketplace"."shop" TO "mdz_api_marketplace";

RESET ROLE;
COMMIT;
