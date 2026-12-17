-- MA-DEC-039/040: support and feedback requests from Settings. Development only. Additive.
-- Stored for the support team; no external ticketing provider is connected.
BEGIN;
SET LOCAL ROLE "mdz_owner_support";

CREATE TABLE "support"."support_request" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    -- Set when an Office member asks on behalf of a workspace (membership checked by the API).
    "workspace_id" UUID,
    "category" VARCHAR(12) NOT NULL,
    "subject" VARCHAR(120) NOT NULL,
    "body" VARCHAR(4000) NOT NULL,
    "state" VARCHAR(8) NOT NULL DEFAULT 'OPEN',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_request_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "support_request_category" CHECK ("category" IN ('ACCOUNT', 'MESSENGER', 'MARKETPLACE', 'WORKSPACE', 'BUG', 'FEEDBACK', 'OTHER')),
    CONSTRAINT "support_request_state" CHECK ("state" IN ('OPEN', 'CLOSED'))
);
CREATE INDEX "support_request_account_idx" ON "support"."support_request"("account_id", "created_at" DESC);

GRANT USAGE ON SCHEMA "support" TO "mdz_api_support";
GRANT SELECT, INSERT ON "support"."support_request" TO "mdz_api_support";

RESET ROLE;
COMMIT;
