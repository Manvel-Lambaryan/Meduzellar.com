-- MA-DEC-040: Office workspaces, members, roles, invitations and their audit trail.
-- Development only. Additive; the first tables of the organizations schema. No cross-schema
-- foreign key: account ids are Identity account ids from its public contract.
BEGIN;
SET LOCAL ROLE "mdz_owner_organizations";

CREATE TABLE "organizations"."workspace" (
    "id" UUID NOT NULL,
    -- The Office account that created it; one workspace per Office account.
    "owner_account_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" VARCHAR(500) NOT NULL DEFAULT '',
    "language" VARCHAR(8) NOT NULL DEFAULT 'en',
    "region" VARCHAR(2),
    "time_zone" VARCHAR(64),
    -- Who may invite: the owner only, or owner and administrators.
    "invite_policy" VARCHAR(8) NOT NULL DEFAULT 'ADMINS',
    -- Who may list the members: every member, or owner and administrators only.
    "member_directory" VARCHAR(8) NOT NULL DEFAULT 'MEMBERS',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_owner_account_id_key" UNIQUE ("owner_account_id"),
    CONSTRAINT "workspace_language" CHECK ("language" IN ('en')),
    CONSTRAINT "workspace_region" CHECK ("region" IS NULL OR "region" ~ '^[A-Z]{2}$'),
    CONSTRAINT "workspace_invite_policy" CHECK ("invite_policy" IN ('OWNER', 'ADMINS')),
    CONSTRAINT "workspace_member_directory" CHECK ("member_directory" IN ('MEMBERS', 'ADMINS')),
    CONSTRAINT "workspace_version" CHECK ("version" > 0)
);

CREATE TABLE "organizations"."workspace_member" (
    "workspace_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "role" VARCHAR(8) NOT NULL,
    "joined_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_member_pkey" PRIMARY KEY ("workspace_id", "account_id"),
    CONSTRAINT "workspace_member_role" CHECK ("role" IN ('OWNER', 'ADMIN', 'MEMBER')),
    CONSTRAINT "workspace_member_workspace_id_fkey" FOREIGN KEY ("workspace_id")
      REFERENCES "organizations"."workspace"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "workspace_member_account_id_idx" ON "organizations"."workspace_member"("account_id");
-- Exactly one owner row per workspace.
CREATE UNIQUE INDEX "workspace_member_one_owner" ON "organizations"."workspace_member"("workspace_id") WHERE "role" = 'OWNER';

CREATE TABLE "organizations"."workspace_invitation" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    -- Canonical address. The response never says whether an account with it exists.
    "invitee_email" VARCHAR(254) NOT NULL,
    "role" VARCHAR(8) NOT NULL,
    "invited_by" UUID NOT NULL,
    "state" VARCHAR(10) NOT NULL DEFAULT 'PENDING',
    "accepted_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "decided_at" TIMESTAMPTZ(3),

    CONSTRAINT "workspace_invitation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_invitation_role" CHECK ("role" IN ('ADMIN', 'MEMBER')),
    CONSTRAINT "workspace_invitation_state" CHECK ("state" IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED')),
    CONSTRAINT "workspace_invitation_workspace_id_fkey" FOREIGN KEY ("workspace_id")
      REFERENCES "organizations"."workspace"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
-- One open invitation per address and workspace.
CREATE UNIQUE INDEX "workspace_invitation_one_pending" ON "organizations"."workspace_invitation"("workspace_id", "invitee_email") WHERE "state" = 'PENDING';
CREATE INDEX "workspace_invitation_invitee_email_idx" ON "organizations"."workspace_invitation"("invitee_email") WHERE "state" = 'PENDING';

CREATE TABLE "organizations"."workspace_audit_event" (
    "id" UUID NOT NULL,
    "workspace_id" UUID NOT NULL,
    "actor_account_id" UUID NOT NULL,
    "action" VARCHAR(40) NOT NULL,
    "target_account_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "workspace_audit_event_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "workspace_audit_event_workspace_id_fkey" FOREIGN KEY ("workspace_id")
      REFERENCES "organizations"."workspace"("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX "workspace_audit_event_workspace_idx" ON "organizations"."workspace_audit_event"("workspace_id", "created_at" DESC);

GRANT USAGE ON SCHEMA "organizations" TO "mdz_api_organizations";
GRANT SELECT, INSERT, UPDATE ON "organizations"."workspace", "organizations"."workspace_invitation" TO "mdz_api_organizations";
GRANT SELECT, INSERT, UPDATE, DELETE ON "organizations"."workspace_member" TO "mdz_api_organizations";
-- The audit trail is append-only for the API.
GRANT SELECT, INSERT ON "organizations"."workspace_audit_event" TO "mdz_api_organizations";

RESET ROLE;
COMMIT;
