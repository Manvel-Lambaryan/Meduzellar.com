-- Network relationships (follow, connection, connection request), message restrictions, and the
-- atomic removal of relationships when a block is created (Network <-> Messenger, Phase 02.1+04).
--
-- Cross-owner contract (ADR-014 requires each SECURITY DEFINER bridge to be reviewed). Exactly
-- two facts cross the boundary, and no role gets access to the other owner's tables:
--   mdz_owner_messenger            may EXECUTE professional_network.lock_pair and sever_pair
--   mdz_owner_professional_network may EXECUTE messenger.pair_blocked
-- Block and relationship writers of one pair take the same advisory lock, so a relationship can
-- never be written beside a block. Both new relationship tables start empty: there is no
-- legacy relationship to reconcile with existing blocks.
BEGIN;
SET LOCAL ROLE "mdz_owner_professional_network";

CREATE TABLE professional_network.follow (
  id uuid NOT NULL,
  follower_id uuid NOT NULL,
  followee_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  ended_at timestamptz(3),
  end_reason text,
  PRIMARY KEY (id),
  CONSTRAINT follow_not_self CHECK (follower_id <> followee_id),
  CONSTRAINT follow_end CHECK (
    (ended_at IS NULL) = (end_reason IS NULL) AND end_reason IN ('UNFOLLOWED','BLOCKED'))
);
CREATE UNIQUE INDEX follow_active_key ON professional_network.follow (follower_id, followee_id)
  WHERE ended_at IS NULL;
CREATE INDEX follow_followee_idx ON professional_network.follow (followee_id, follower_id)
  WHERE ended_at IS NULL;

CREATE TABLE professional_network.connection (
  id uuid NOT NULL,
  low_id uuid NOT NULL,
  high_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  ended_at timestamptz(3),
  end_reason text,
  PRIMARY KEY (id),
  CONSTRAINT connection_ordered CHECK (low_id < high_id),
  CONSTRAINT connection_end CHECK (
    (ended_at IS NULL) = (end_reason IS NULL) AND end_reason IN ('REMOVED','BLOCKED'))
);
CREATE UNIQUE INDEX connection_active_key ON professional_network.connection (low_id, high_id)
  WHERE ended_at IS NULL;
CREATE INDEX connection_high_idx ON professional_network.connection (high_id, low_id)
  WHERE ended_at IS NULL;

CREATE TABLE professional_network.connection_request (
  id uuid NOT NULL,
  requester_id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'PENDING',
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  decided_at timestamptz(3),
  PRIMARY KEY (id),
  CONSTRAINT connection_request_not_self CHECK (requester_id <> recipient_id),
  CONSTRAINT connection_request_state CHECK (
    state IN ('PENDING','ACCEPTED','DECLINED','CANCELLED')
    AND (state = 'PENDING') = (decided_at IS NULL))
);
-- One pending request per pair, whichever side asked.
CREATE UNIQUE INDEX connection_request_pending_key ON professional_network.connection_request
  ((LEAST(requester_id, recipient_id)), (GREATEST(requester_id, recipient_id)))
  WHERE state = 'PENDING';
CREATE INDEX connection_request_recipient_idx
  ON professional_network.connection_request (recipient_id, id) WHERE state = 'PENDING';
CREATE INDEX connection_request_requester_idx
  ON professional_network.connection_request (requester_id, id) WHERE state = 'PENDING';

CREATE TABLE professional_network.relationship_revision (
  account_id uuid NOT NULL,
  revision bigint NOT NULL,
  CONSTRAINT relationship_revision_pkey PRIMARY KEY (account_id),
  CONSTRAINT relationship_revision_positive CHECK (revision > 0)
);

-- The newest Feed actors are read by time to build a bounded audience.
CREATE INDEX feed_comment_created_idx ON professional_network.feed_comment (created_at);
CREATE INDEX feed_post_reaction_created_idx ON professional_network.feed_post_reaction (created_at);

-- Serialises every relationship write and block of one pair until commit. Callers take it
-- before any row lock.
CREATE FUNCTION professional_network.lock_pair(a uuid, b uuid) RETURNS void
LANGUAGE sql SET search_path = pg_catalog AS $$
  SELECT pg_advisory_xact_lock(
    hashtextextended('pair:' || LEAST(a, b)::text || ':' || GREATEST(a, b)::text, 0));
$$;

CREATE FUNCTION professional_network.sever_pair(a uuid, b uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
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

CREATE FUNCTION professional_network.raise_relationship_revision() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  row_data jsonb := to_jsonb(NEW);
  account uuid;
BEGIN
  FOR account IN
    SELECT DISTINCT value::uuid FROM jsonb_each_text(row_data)
     WHERE key IN ('follower_id','followee_id','low_id','high_id','requester_id','recipient_id')
     ORDER BY 1
  LOOP
    INSERT INTO professional_network.relationship_revision AS r (account_id, revision)
    VALUES (account, 1)
    ON CONFLICT (account_id) DO UPDATE SET revision = r.revision + 1;
  END LOOP;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION professional_network.lock_pair(uuid, uuid),
  professional_network.sever_pair(uuid, uuid),
  professional_network.raise_relationship_revision() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION professional_network.lock_pair(uuid, uuid)
  TO "mdz_api_professional_network", "mdz_owner_messenger";
GRANT EXECUTE ON FUNCTION professional_network.sever_pair(uuid, uuid) TO "mdz_owner_messenger";
GRANT USAGE ON SCHEMA professional_network TO "mdz_owner_messenger";

SET LOCAL ROLE "mdz_owner_messenger";

CREATE TABLE messenger.restriction (
  restrictor_account_id uuid NOT NULL,
  restricted_account_id uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT restriction_pkey PRIMARY KEY (restrictor_account_id, restricted_account_id),
  CONSTRAINT restriction_not_self CHECK (restrictor_account_id <> restricted_account_id)
);
CREATE INDEX restriction_restricted_idx
  ON messenger.restriction (restricted_account_id, restrictor_account_id);
GRANT SELECT, INSERT, DELETE ON messenger.restriction TO "mdz_api_messenger";

CREATE FUNCTION messenger.pair_blocked(a uuid, b uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT 1 FROM messenger.block x
                  WHERE (x.blocker_account_id = a AND x.blocked_account_id = b)
                     OR (x.blocker_account_id = b AND x.blocked_account_id = a));
$$;

-- In the blocking transaction: the block and the removal commit together or not at all.
CREATE FUNCTION messenger.sever_blocked_pair() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM professional_network.lock_pair(NEW.blocker_account_id, NEW.blocked_account_id);
  PERFORM professional_network.sever_pair(NEW.blocker_account_id, NEW.blocked_account_id);
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION messenger.pair_blocked(uuid, uuid), messenger.sever_blocked_pair()
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION messenger.pair_blocked(uuid, uuid)
  TO "mdz_owner_professional_network";
GRANT USAGE ON SCHEMA messenger TO "mdz_owner_professional_network";

CREATE TRIGGER block_sever_relationships AFTER INSERT ON messenger.block
FOR EACH ROW EXECUTE FUNCTION messenger.sever_blocked_pair();

SET LOCAL ROLE "mdz_owner_professional_network";

-- What the runtime asks before writing a relationship.
CREATE FUNCTION professional_network.pair_open(a uuid, b uuid) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT NOT messenger.pair_blocked(a, b);
$$;

-- The backstop: no active relationship row can be written beside a block, whatever the code does.
CREATE FUNCTION professional_network.refuse_blocked_relationship() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  row_data jsonb := to_jsonb(NEW);
  a uuid := COALESCE(row_data->>'follower_id', row_data->>'low_id', row_data->>'requester_id')::uuid;
  b uuid := COALESCE(row_data->>'followee_id', row_data->>'high_id', row_data->>'recipient_id')::uuid;
BEGIN
  IF row_data->>'ended_at' IS NOT NULL OR row_data->>'state' IN ('DECLINED','CANCELLED') THEN
    RETURN NEW;
  END IF;
  PERFORM professional_network.lock_pair(a, b);
  IF messenger.pair_blocked(a, b) THEN
    RAISE EXCEPTION 'relationship refused' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION professional_network.pair_open(uuid, uuid),
  professional_network.refuse_blocked_relationship() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION professional_network.pair_open(uuid, uuid)
  TO "mdz_api_professional_network";

CREATE TRIGGER follow_refuse_blocked BEFORE INSERT OR UPDATE ON professional_network.follow
FOR EACH ROW EXECUTE FUNCTION professional_network.refuse_blocked_relationship();
CREATE TRIGGER connection_refuse_blocked BEFORE INSERT OR UPDATE ON professional_network.connection
FOR EACH ROW EXECUTE FUNCTION professional_network.refuse_blocked_relationship();
CREATE TRIGGER connection_request_refuse_blocked
BEFORE INSERT OR UPDATE ON professional_network.connection_request
FOR EACH ROW EXECUTE FUNCTION professional_network.refuse_blocked_relationship();

CREATE TRIGGER follow_raise_revision AFTER INSERT OR UPDATE ON professional_network.follow
FOR EACH ROW EXECUTE FUNCTION professional_network.raise_relationship_revision();
CREATE TRIGGER connection_raise_revision AFTER INSERT OR UPDATE ON professional_network.connection
FOR EACH ROW EXECUTE FUNCTION professional_network.raise_relationship_revision();
CREATE TRIGGER connection_request_raise_revision
AFTER INSERT OR UPDATE ON professional_network.connection_request
FOR EACH ROW EXECUTE FUNCTION professional_network.raise_relationship_revision();

GRANT SELECT, INSERT ON professional_network.follow, professional_network.connection,
  professional_network.connection_request TO "mdz_api_professional_network";
GRANT UPDATE (ended_at, end_reason) ON professional_network.follow,
  professional_network.connection TO "mdz_api_professional_network";
GRANT UPDATE (state, decided_at) ON professional_network.connection_request
  TO "mdz_api_professional_network";
GRANT SELECT ON professional_network.relationship_revision TO "mdz_api_professional_network";

RESET ROLE;
COMMIT;
