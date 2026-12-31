-- 01.R.3 (owner approval 2026-12-30): the relay leases an event and marks it published only
-- after publishing it. Development only. Additive and nullable: published and pending rows
-- need no backfill, and code that does not know the column keeps working.
BEGIN;
SET LOCAL ROLE "mdz_owner_messenger";

ALTER TABLE "messenger"."outbox_event" ADD COLUMN "claimed_until" TIMESTAMPTZ(3);

RESET ROLE;
COMMIT;
