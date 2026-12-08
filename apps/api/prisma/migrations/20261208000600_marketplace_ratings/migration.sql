-- Buyer ratings and comments on published products (owner request 2026-12-08).
-- Development and disposable databases only. Additive.
BEGIN;
SET LOCAL ROLE "mdz_owner_marketplace";

CREATE TABLE "marketplace"."product_review" (
    "product_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "rating" SMALLINT NOT NULL,
    "name" VARCHAR(60) NOT NULL DEFAULT '',
    "body" VARCHAR(1000) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    -- One review per person per product.
    CONSTRAINT "product_review_pkey" PRIMARY KEY ("product_id", "author_id"),
    CONSTRAINT "product_review_rating" CHECK ("rating" BETWEEN 1 AND 5)
);

GRANT SELECT, INSERT, UPDATE ON "marketplace"."product_review" TO "mdz_api_marketplace";

RESET ROLE;
COMMIT;
