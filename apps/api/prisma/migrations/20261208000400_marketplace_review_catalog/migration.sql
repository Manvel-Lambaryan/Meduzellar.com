-- Marketplace M2: manual review and the public catalog (owner authorization 2026-12-08).
-- Development and disposable databases only. No data is deleted.
BEGIN;
SET LOCAL ROLE "mdz_owner_marketplace";

ALTER TABLE "marketplace"."product"
    DROP CONSTRAINT "product_status",
    ADD CONSTRAINT "product_status" CHECK ("status" IN ('DRAFT', 'PENDING', 'PUBLISHED', 'REJECTED')),
    ADD COLUMN "review_note" VARCHAR(500) NOT NULL DEFAULT '',
    ADD COLUMN "published_at" TIMESTAMPTZ(3);

-- The three M1 categories become the seven the owner chose.
UPDATE "marketplace"."product" SET "type" = CASE "type"
    WHEN 'frontend-ui' THEN 'templates'
    WHEN 'backend-module' THEN 'source-code'
    WHEN 'developer-tool' THEN 'tools'
    ELSE "type"
END;

CREATE INDEX "product_status_published" ON "marketplace"."product"("status", "published_at" DESC);

CREATE TABLE "marketplace"."review_event" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "product_id" UUID NOT NULL,
    "actor_id" UUID NOT NULL,
    "action" VARCHAR(16) NOT NULL,
    "version" INTEGER NOT NULL,
    "note" VARCHAR(500) NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_event_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "review_event_product" ON "marketplace"."review_event"("product_id", "created_at");

-- Append-only for the API: no UPDATE, no DELETE.
GRANT SELECT, INSERT ON "marketplace"."review_event" TO "mdz_api_marketplace";

RESET ROLE;
COMMIT;
