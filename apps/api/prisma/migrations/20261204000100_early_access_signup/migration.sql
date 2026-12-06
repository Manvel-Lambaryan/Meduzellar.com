-- Early-access launch notification list (owner: notifications).
-- Requires the login role mdz_web_early_access, provisioned by
-- scripts/early-access-database.mjs before this migration runs.
BEGIN;

SET LOCAL ROLE "mdz_owner_notifications";

CREATE TABLE "notifications"."early_access_signup" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "email" VARCHAR(254) NOT NULL,
    "consented_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "early_access_signup_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "early_access_signup_email_normalized" CHECK (
        "email" = lower(btrim("email")) AND char_length("email") BETWEEN 3 AND 254
    )
);

CREATE UNIQUE INDEX "early_access_signup_email_key" ON "notifications"."early_access_signup"("email");

REVOKE ALL ON "notifications"."early_access_signup" FROM PUBLIC;
GRANT USAGE ON SCHEMA "notifications" TO "mdz_web_early_access";
GRANT INSERT ("email", "consented_at") ON "notifications"."early_access_signup" TO "mdz_web_early_access";

RESET ROLE;

COMMIT;
