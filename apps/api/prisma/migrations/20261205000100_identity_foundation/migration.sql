-- B-01 Identity foundation (MA-DEC-016/017/018). Reviewed SQL per ADR-015.
-- Objects are owned by mdz_owner_identity (ADR-013). The runtime role mdz_api_identity
-- must exist before this migration (created by provisioning, never by a migration).
BEGIN;

SET LOCAL ROLE "mdz_owner_identity";

-- CreateEnum
CREATE TYPE "identity"."AccountState" AS ENUM ('PENDING', 'ACTIVE', 'LOCKED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "identity"."SessionKind" AS ENUM ('RESTRICTED', 'FULL');

-- CreateEnum
CREATE TYPE "identity"."ChallengePurpose" AS ENUM ('EMAIL_VERIFY', 'PHONE_VERIFY', 'RECOVERY', 'LINK_PROOF');

-- CreateTable
CREATE TABLE "identity"."account" (
    "id" UUID NOT NULL,
    "state" "identity"."AccountState" NOT NULL DEFAULT 'PENDING',
    "email_canonical" VARCHAR(254) NOT NULL,
    "email_display" VARCHAR(254) NOT NULL,
    "email_verified_at" TIMESTAMPTZ(3),
    "phone_e164" VARCHAR(16),
    "phone_verified_at" TIMESTAMPTZ(3),
    "consent_version" INTEGER,
    "consent_at" TIMESTAMPTZ(3),
    "given_name" VARCHAR(100),
    "family_name" VARCHAR(100),
    "onboarding_intent" VARCHAR(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activated_at" TIMESTAMPTZ(3),

    CONSTRAINT "account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity"."password_credential" (
    "account_id" UUID NOT NULL,
    "hash" VARCHAR(255) NOT NULL,
    "changed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "password_credential_pkey" PRIMARY KEY ("account_id")
);

-- CreateTable
CREATE TABLE "identity"."verified_phone" (
    "phone_e164" VARCHAR(16) NOT NULL,
    "account_id" UUID NOT NULL,
    "verified_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verified_phone_pkey" PRIMARY KEY ("phone_e164")
);

-- CreateTable
CREATE TABLE "identity"."external_identity" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "provider" VARCHAR(16) NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "email_verified_by_provider" BOOLEAN NOT NULL,
    "linked_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(3),

    CONSTRAINT "external_identity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity"."session" (
    "id" UUID NOT NULL,
    "token_hash" BYTEA NOT NULL,
    "account_id" UUID NOT NULL,
    "kind" "identity"."SessionKind" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idle_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "absolute_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "authenticated_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "revoke_reason" VARCHAR(32),
    "device_label" VARCHAR(64),

    CONSTRAINT "session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity"."verification_challenge" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "purpose" "identity"."ChallengePurpose" NOT NULL,
    "destination_hash" BYTEA NOT NULL,
    "code_hash" BYTEA NOT NULL,
    "binding_hash" BYTEA,
    "sent_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 5,
    "consumed_at" TIMESTAMPTZ(3),
    "invalidated_at" TIMESTAMPTZ(3),

    CONSTRAINT "verification_challenge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity"."oauth_transaction" (
    "id" UUID NOT NULL,
    "binding_hash" BYTEA NOT NULL,
    "provider" VARCHAR(16) NOT NULL,
    "state" VARCHAR(64) NOT NULL,
    "nonce" VARCHAR(64) NOT NULL,
    "pkce_verifier_enc" BYTEA NOT NULL,
    "return_path" VARCHAR(200) NOT NULL,
    "intent" VARCHAR(6),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),

    CONSTRAINT "oauth_transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity"."pending_link" (
    "id" UUID NOT NULL,
    "binding_hash" BYTEA NOT NULL,
    "provider" VARCHAR(16) NOT NULL,
    "subject" VARCHAR(255) NOT NULL,
    "target_account_id" UUID NOT NULL,
    "email_verified_by_provider" BOOLEAN NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),

    CONSTRAINT "pending_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity"."consent_record" (
    "id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "accepted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" VARCHAR(16) NOT NULL,

    CONSTRAINT "consent_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity"."security_event" (
    "id" UUID NOT NULL,
    "account_id" UUID,
    "type" VARCHAR(48) NOT NULL,
    "ip_hash" BYTEA,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "identity"."outbox_event" (
    "id" UUID NOT NULL,
    "type" VARCHAR(64) NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "aggregate_id" UUID NOT NULL,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "correlation_id" VARCHAR(64),
    "payload" JSONB NOT NULL,
    "dispatched_at" TIMESTAMPTZ(3),

    CONSTRAINT "outbox_event_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "account_email_canonical_key" ON "identity"."account"("email_canonical");

-- CreateIndex
CREATE UNIQUE INDEX "verified_phone_account_id_key" ON "identity"."verified_phone"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_identity_provider_subject_key" ON "identity"."external_identity"("provider", "subject");

-- CreateIndex
CREATE UNIQUE INDEX "external_identity_account_id_provider_key" ON "identity"."external_identity"("account_id", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "session_token_hash_key" ON "identity"."session"("token_hash");

-- CreateIndex
CREATE INDEX "session_account_id_revoked_at_idx" ON "identity"."session"("account_id", "revoked_at");

-- CreateIndex
CREATE INDEX "verification_challenge_account_id_purpose_idx" ON "identity"."verification_challenge"("account_id", "purpose");

-- CreateIndex
CREATE INDEX "verification_challenge_binding_hash_idx" ON "identity"."verification_challenge"("binding_hash");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_transaction_state_key" ON "identity"."oauth_transaction"("state");

-- CreateIndex
CREATE INDEX "pending_link_binding_hash_idx" ON "identity"."pending_link"("binding_hash");

-- CreateIndex
CREATE INDEX "consent_record_account_id_idx" ON "identity"."consent_record"("account_id");

-- CreateIndex
CREATE INDEX "security_event_account_id_created_at_idx" ON "identity"."security_event"("account_id", "created_at");

-- CreateIndex
CREATE INDEX "outbox_event_dispatched_at_occurred_at_idx" ON "identity"."outbox_event"("dispatched_at", "occurred_at");

-- AddForeignKey
ALTER TABLE "identity"."password_credential" ADD CONSTRAINT "password_credential_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "identity"."account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity"."verified_phone" ADD CONSTRAINT "verified_phone_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "identity"."account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity"."external_identity" ADD CONSTRAINT "external_identity_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "identity"."account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity"."session" ADD CONSTRAINT "session_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "identity"."account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity"."verification_challenge" ADD CONSTRAINT "verification_challenge_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "identity"."account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity"."pending_link" ADD CONSTRAINT "pending_link_target_account_id_fkey" FOREIGN KEY ("target_account_id") REFERENCES "identity"."account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "identity"."consent_record" ADD CONSTRAINT "consent_record_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "identity"."account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Database-level rules that back the application checks.
ALTER TABLE "identity"."account"
  ADD CONSTRAINT "account_email_canonical_lower" CHECK ("email_canonical" = lower("email_canonical")),
  ADD CONSTRAINT "account_email_length" CHECK (octet_length("email_canonical") BETWEEN 3 AND 254),
  ADD CONSTRAINT "account_phone_e164" CHECK ("phone_e164" IS NULL OR "phone_e164" ~ '^\+[1-9][0-9]{7,14}$'),
  ADD CONSTRAINT "account_phone_verified_has_phone" CHECK ("phone_verified_at" IS NULL OR "phone_e164" IS NOT NULL),
  ADD CONSTRAINT "account_consent_positive" CHECK ("consent_version" IS NULL OR "consent_version" > 0),
  ADD CONSTRAINT "account_consent_pair" CHECK (("consent_version" IS NULL) = ("consent_at" IS NULL)),
  ADD CONSTRAINT "account_intent" CHECK ("onboarding_intent" IS NULL OR "onboarding_intent" IN ('USER', 'OFFICE')),
  ADD CONSTRAINT "account_version_positive" CHECK ("version" > 0),
  ADD CONSTRAINT "account_active_is_verified" CHECK (
    "state" <> 'ACTIVE' OR ("email_verified_at" IS NOT NULL AND "phone_verified_at" IS NOT NULL AND "consent_version" IS NOT NULL)
  );
ALTER TABLE "identity"."verified_phone"
  ADD CONSTRAINT "verified_phone_e164" CHECK ("phone_e164" ~ '^\+[1-9][0-9]{7,14}$');
ALTER TABLE "identity"."external_identity"
  ADD CONSTRAINT "external_identity_provider" CHECK ("provider" IN ('google', 'github', 'apple')),
  ADD CONSTRAINT "external_identity_subject" CHECK (length("subject") > 0);
ALTER TABLE "identity"."session"
  ADD CONSTRAINT "session_token_hash_length" CHECK (octet_length("token_hash") = 32),
  ADD CONSTRAINT "session_lifetimes" CHECK ("idle_expires_at" <= "absolute_expires_at" AND "created_at" < "absolute_expires_at");
ALTER TABLE "identity"."verification_challenge"
  ADD CONSTRAINT "challenge_hash_lengths" CHECK (octet_length("code_hash") = 32 AND octet_length("destination_hash") = 32),
  ADD CONSTRAINT "challenge_attempts" CHECK ("attempts" >= 0 AND "max_attempts" BETWEEN 1 AND 10),
  ADD CONSTRAINT "challenge_expiry" CHECK ("expires_at" > "sent_at");
ALTER TABLE "identity"."oauth_transaction"
  ADD CONSTRAINT "oauth_transaction_provider" CHECK ("provider" IN ('google', 'github', 'apple')),
  ADD CONSTRAINT "oauth_transaction_return_path" CHECK ("return_path" ~ '^/[A-Za-z0-9/_-]*$'),
  ADD CONSTRAINT "oauth_transaction_intent" CHECK ("intent" IS NULL OR "intent" IN ('USER', 'OFFICE'));
ALTER TABLE "identity"."pending_link"
  ADD CONSTRAINT "pending_link_provider" CHECK ("provider" IN ('google', 'github', 'apple'));
ALTER TABLE "identity"."consent_record"
  ADD CONSTRAINT "consent_record_version" CHECK ("version" > 0),
  ADD CONSTRAINT "consent_record_source" CHECK ("source" IN ('register', 'completion'));

RESET ROLE;
SET LOCAL ROLE "mdz_owner_identity";

-- Least privilege for the Identity runtime role: no DELETE (retention is not approved, G-8),
-- no DDL, no access to any other schema.
GRANT USAGE ON SCHEMA "identity" TO "mdz_api_identity";
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA "identity" TO "mdz_api_identity";

RESET ROLE;
COMMIT;
