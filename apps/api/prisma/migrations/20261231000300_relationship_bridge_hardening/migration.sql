-- Security review of the Network <-> Messenger database bridge (20261231000200).
--  1. Every function of the bridge names pg_temp last: left out of search_path, the temporary
--     schema is searched first, also inside a SECURITY DEFINER function.
--  2. sever_pair acts only on a pair that is blocked. EXECUTE on it is not a licence to end
--     anyone's relationships.
--  3. The runtime role may UPDATE a block's accounts, so the removal also runs when an
--     existing row is pointed at another pair, not only when a row is inserted.
-- Grants and owners are unchanged.
BEGIN;
SET LOCAL ROLE "mdz_owner_professional_network";

ALTER FUNCTION professional_network.lock_pair(uuid, uuid) SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION professional_network.pair_open(uuid, uuid) SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION professional_network.raise_relationship_revision()
  SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION professional_network.refuse_blocked_relationship()
  SET search_path = pg_catalog, pg_temp;

CREATE OR REPLACE FUNCTION professional_network.sever_pair(a uuid, b uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF NOT messenger.pair_blocked(a, b) THEN
    RETURN;
  END IF;
  UPDATE professional_network.follow SET ended_at = now(), end_reason = 'BLOCKED'
   WHERE ended_at IS NULL
     AND ((follower_id = a AND followee_id = b) OR (follower_id = b AND followee_id = a));
  UPDATE professional_network.connection SET ended_at = now(), end_reason = 'BLOCKED'
   WHERE ended_at IS NULL AND low_id = LEAST(a, b) AND high_id = GREATEST(a, b);
  UPDATE professional_network.connection_request SET state = 'CANCELLED', decided_at = now()
   WHERE state = 'PENDING'
     AND ((requester_id = a AND recipient_id = b) OR (requester_id = b AND recipient_id = a));
END
$$;

SET LOCAL ROLE "mdz_owner_messenger";

ALTER FUNCTION messenger.pair_blocked(uuid, uuid) SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION messenger.raise_block_revision() SET search_path = pg_catalog, pg_temp;
ALTER FUNCTION messenger.sever_blocked_pair() SET search_path = pg_catalog, pg_temp;

DROP TRIGGER block_sever_relationships ON messenger.block;
CREATE TRIGGER block_sever_relationships
AFTER INSERT OR UPDATE OF blocker_account_id, blocked_account_id ON messenger.block
FOR EACH ROW EXECUTE FUNCTION messenger.sever_blocked_pair();

RESET ROLE;
COMMIT;
