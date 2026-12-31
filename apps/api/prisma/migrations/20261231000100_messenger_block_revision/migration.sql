-- The freshness of block decisions (MA-DEC Option C, Network <-> Messenger).
-- One counter per account, raised for BOTH parties in the transaction that adds or removes a
-- block, so a decision read with an older counter is known to be stale. Rows are never
-- deleted: a counter only grows. No row means no block has ever involved the account.
BEGIN;
SET LOCAL ROLE "mdz_owner_messenger";

CREATE TABLE "messenger"."block_revision" (
    "account_id" UUID NOT NULL,
    "revision" BIGINT NOT NULL,

    CONSTRAINT "block_revision_pkey" PRIMARY KEY ("account_id"),
    CONSTRAINT "block_revision_positive" CHECK ("revision" > 0)
);

-- SECURITY DEFINER with a fixed search_path: the runtime role can read the counters but has
-- no way to write or rewind them. Accounts are raised in id order, so that two mutations of
-- the same pair cannot deadlock.
CREATE FUNCTION "messenger"."raise_block_revision"() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
    pair UUID[] := ARRAY[]::UUID[];
    account UUID;
BEGIN
    IF TG_OP <> 'DELETE' THEN
        pair := pair || NEW."blocker_account_id" || NEW."blocked_account_id";
    END IF;
    IF TG_OP <> 'INSERT' THEN
        pair := pair || OLD."blocker_account_id" || OLD."blocked_account_id";
    END IF;
    FOR account IN SELECT DISTINCT id FROM unnest(pair) AS id ORDER BY id LOOP
        INSERT INTO "messenger"."block_revision" AS r ("account_id", "revision")
        VALUES (account, 1)
        ON CONFLICT ("account_id") DO UPDATE SET "revision" = r."revision" + 1;
    END LOOP;
    RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION "messenger"."raise_block_revision"() FROM PUBLIC;

CREATE TRIGGER "block_raise_revision"
AFTER INSERT OR UPDATE OR DELETE ON "messenger"."block"
FOR EACH ROW EXECUTE FUNCTION "messenger"."raise_block_revision"();

GRANT SELECT ON "messenger"."block_revision" TO "mdz_api_messenger";

RESET ROLE;
COMMIT;
