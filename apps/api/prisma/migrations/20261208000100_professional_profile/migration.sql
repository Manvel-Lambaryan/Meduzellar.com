-- B-03a: a person's own private professional profile (owner authorization 2026-12-08).
-- Development and disposable databases only. Additive; no other schema is touched and there
-- is no cross-schema foreign key: account_id is the Identity account id from its public contract.
BEGIN;
SET LOCAL ROLE "mdz_owner_professional_network";

CREATE TABLE "professional_network"."professional_profile" (
    "account_id" UUID NOT NULL,
    "onboarding_state" VARCHAR(16) NOT NULL,
    "step" SMALLINT NOT NULL DEFAULT 1,
    "status" VARCHAR(32),
    "categories" TEXT[],
    "work_arrangements" TEXT[],
    "employment_types" TEXT[],
    "open_to_work" BOOLEAN NOT NULL DEFAULT false,
    "open_to_freelance" BOOLEAN NOT NULL DEFAULT false,
    "open_to_collaboration" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "professional_profile_pkey" PRIMARY KEY ("account_id"),
    CONSTRAINT "professional_profile_state" CHECK ("onboarding_state" IN ('IN_PROGRESS', 'COMPLETED', 'SKIPPED')),
    CONSTRAINT "professional_profile_step" CHECK ("step" BETWEEN 1 AND 5),
    CONSTRAINT "professional_profile_version" CHECK ("version" > 0)
);

CREATE TABLE "professional_network"."profile_specialization" (
    "account_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "level" VARCHAR(24),
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "position" SMALLINT NOT NULL,

    CONSTRAINT "profile_specialization_pkey" PRIMARY KEY ("account_id", "code")
);

CREATE TABLE "professional_network"."profile_skill" (
    "account_id" UUID NOT NULL,
    "code" VARCHAR(64) NOT NULL,
    "position" SMALLINT NOT NULL,

    CONSTRAINT "profile_skill_pkey" PRIMARY KEY ("account_id", "code")
);

ALTER TABLE "professional_network"."profile_specialization" ADD CONSTRAINT "profile_specialization_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "professional_network"."professional_profile"("account_id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "professional_network"."profile_skill" ADD CONSTRAINT "profile_skill_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "professional_network"."professional_profile"("account_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- At most one primary specialization per profile.
CREATE UNIQUE INDEX "profile_specialization_one_primary" ON "professional_network"."profile_specialization"("account_id") WHERE "is_primary";

-- Least privilege: DELETE only on the selection rows a person replaces while editing.
GRANT USAGE ON SCHEMA "professional_network" TO "mdz_api_professional_network";
GRANT SELECT, INSERT, UPDATE ON "professional_network"."professional_profile" TO "mdz_api_professional_network";
GRANT SELECT, INSERT, DELETE ON "professional_network"."profile_specialization", "professional_network"."profile_skill" TO "mdz_api_professional_network";

RESET ROLE;
COMMIT;
