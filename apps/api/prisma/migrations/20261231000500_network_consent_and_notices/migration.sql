-- D10: showing the professional summary on Network is its own consent, off until the person
-- turns it on; the Messenger consent is not copied. Also the Network notices (new follower,
-- connection request, request accepted): ids and times only, names are resolved when read.
BEGIN;
SET LOCAL ROLE "mdz_owner_professional_network";

ALTER TABLE professional_network.professional_profile
  ADD COLUMN share_in_network boolean NOT NULL DEFAULT false;

CREATE TABLE professional_network.network_notice (
  id uuid NOT NULL,
  recipient_id uuid NOT NULL,
  actor_id uuid NOT NULL,
  kind text NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  read_at timestamptz(3),
  PRIMARY KEY (id),
  CONSTRAINT network_notice_kind CHECK (kind IN ('FOLLOW', 'CONNECTION_REQUEST', 'CONNECTION_ACCEPTED')),
  CONSTRAINT network_notice_not_self CHECK (recipient_id <> actor_id),
  CONSTRAINT network_notice_once UNIQUE (recipient_id, actor_id, kind)
);
CREATE INDEX network_notice_inbox_idx
  ON professional_network.network_notice (recipient_id, created_at DESC, id DESC);

GRANT SELECT, INSERT, DELETE ON professional_network.network_notice TO "mdz_api_professional_network";
GRANT UPDATE (created_at, read_at) ON professional_network.network_notice TO "mdz_api_professional_network";

RESET ROLE;
COMMIT;
