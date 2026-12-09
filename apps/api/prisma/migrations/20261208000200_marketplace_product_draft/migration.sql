-- Marketplace M1: a seller's private product drafts (owner authorization 2026-12-08).
-- Development and disposable databases only. Additive; no other schema is touched and there
-- is no cross-schema foreign key: owner_id is the Identity account id from its public contract.
BEGIN;
SET LOCAL ROLE "mdz_owner_marketplace";

CREATE TABLE "marketplace"."product" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "owner_id" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'DRAFT',
    "title" VARCHAR(120) NOT NULL,
    "type" VARCHAR(32) NOT NULL,
    "summary" VARCHAR(200) NOT NULL DEFAULT '',
    "description" VARCHAR(4000) NOT NULL DEFAULT '',
    "fields" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "technologies" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "price_minor" INTEGER,
    "currency" CHAR(3) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_status" CHECK ("status" = 'DRAFT'),
    CONSTRAINT "product_price" CHECK ("price_minor" >= 0),
    CONSTRAINT "product_version" CHECK ("version" > 0)
);

CREATE INDEX "product_owner_updated" ON "marketplace"."product"("owner_id", "updated_at" DESC);

-- Least privilege: M1 never deletes a product.
GRANT USAGE ON SCHEMA "marketplace" TO "mdz_api_marketplace";
GRANT SELECT, INSERT, UPDATE ON "marketplace"."product" TO "mdz_api_marketplace";

RESET ROLE;
COMMIT;
