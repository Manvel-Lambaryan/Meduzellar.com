-- MA-DEC-040: an invitation is bound to the account Identity resolves for the address at
-- invitation time (the address never leaves Identity the other way), and expires visibly.
-- Development only. Additive.
BEGIN;
SET LOCAL ROLE "mdz_owner_organizations";

ALTER TABLE "organizations"."workspace_invitation"
    ADD COLUMN "invitee_account_id" UUID,
    DROP CONSTRAINT "workspace_invitation_state",
    ADD CONSTRAINT "workspace_invitation_state" CHECK ("state" IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED', 'EXPIRED'));
CREATE INDEX "workspace_invitation_invitee_account_idx" ON "organizations"."workspace_invitation"("invitee_account_id") WHERE "state" = 'PENDING';

RESET ROLE;
COMMIT;
