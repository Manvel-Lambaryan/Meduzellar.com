-- MA-DEC-039: a person's own account preferences (Settings). Development only. Additive.
-- Localization (no translation) and notification choices that the API itself enforces.
BEGIN;
SET LOCAL ROLE "mdz_owner_identity";

CREATE TABLE "identity"."account_preference" (
    "account_id" UUID NOT NULL,
    -- Interface language; only English exists today, so only English is accepted.
    "language" VARCHAR(8) NOT NULL DEFAULT 'en',
    -- ISO 3166-1 alpha-2, or null for "from the browser".
    "region" VARCHAR(2),
    -- IANA time zone, or null for "from the browser".
    "time_zone" VARCHAR(64),
    "date_format" VARCHAR(8) NOT NULL DEFAULT 'AUTO',
    "time_format" VARCHAR(8) NOT NULL DEFAULT 'AUTO',
    -- An email after each new sign-in (sent by Identity, see sign-in).
    "sign_in_alerts" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "account_preference_pkey" PRIMARY KEY ("account_id"),
    CONSTRAINT "account_preference_account_id_fkey" FOREIGN KEY ("account_id")
      REFERENCES "identity"."account"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
    CONSTRAINT "account_preference_language" CHECK ("language" IN ('en')),
    CONSTRAINT "account_preference_region" CHECK ("region" IS NULL OR "region" ~ '^[A-Z]{2}$'),
    CONSTRAINT "account_preference_date_format" CHECK ("date_format" IN ('AUTO', 'DMY', 'MDY', 'YMD')),
    CONSTRAINT "account_preference_time_format" CHECK ("time_format" IN ('AUTO', 'H24', 'H12')),
    CONSTRAINT "account_preference_version" CHECK ("version" > 0)
);

GRANT SELECT, INSERT, UPDATE ON "identity"."account_preference" TO "mdz_api_identity";

RESET ROLE;
COMMIT;
