BEGIN;
SET LOCAL ROLE mdz_owner_professional_network;
ALTER TABLE professional_network.feed_draft
 ADD COLUMN created_at timestamptz(3) NOT NULL DEFAULT now(),
 ADD COLUMN disposition text NOT NULL DEFAULT 'active' CHECK(disposition IN ('active','deleted','expired')),
 ADD COLUMN warned_at timestamptz(3);
CREATE INDEX feed_draft_cursor ON professional_network.feed_draft(actor_kind,actor_id,updated_at,id);
CREATE TABLE professional_network.feed_draft_chunk(
 owner_id uuid NOT NULL,
 transfer_id uuid NOT NULL,
 part integer NOT NULL CHECK(part BETWEEN 0 AND 7),
 body text NOT NULL CHECK(octet_length(body)<=12000),
 created_at timestamptz(3) NOT NULL DEFAULT now(),
 PRIMARY KEY(owner_id,transfer_id,part)
);
CREATE INDEX feed_draft_chunk_expiry ON professional_network.feed_draft_chunk(created_at);
CREATE TABLE professional_network.feed_draft_event(
 draft_id uuid NOT NULL REFERENCES professional_network.feed_draft(id) ON DELETE CASCADE,
 version integer NOT NULL,
 kind text NOT NULL,
 actor_id uuid,
 at timestamptz(3) NOT NULL DEFAULT now(),
 PRIMARY KEY(draft_id,version,kind)
);
GRANT SELECT,INSERT,UPDATE ON professional_network.feed_draft TO mdz_api_professional_network;
GRANT SELECT,INSERT,DELETE ON professional_network.feed_draft_media,professional_network.feed_draft_chunk TO mdz_api_professional_network;
GRANT SELECT,INSERT ON professional_network.feed_draft_event TO mdz_api_professional_network;
COMMIT;
