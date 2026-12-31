-- A block also removes the two people's Network notices, in its own transaction. Left behind,
-- a notice would be reused by a later, new follow or request and keep its old time and read
-- mark. The function gains one DELETE on its own module's table; owner and grants are kept.
BEGIN;
SET LOCAL ROLE "mdz_owner_professional_network";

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
  DELETE FROM professional_network.network_notice
   WHERE (recipient_id = a AND actor_id = b) OR (recipient_id = b AND actor_id = a);
END
$$;

RESET ROLE;
COMMIT;
