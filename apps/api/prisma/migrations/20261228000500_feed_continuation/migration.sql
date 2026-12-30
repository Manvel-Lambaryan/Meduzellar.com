BEGIN;
SET LOCAL ROLE mdz_owner_professional_network;

CREATE TABLE professional_network.feed_cursor (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL,
  context text NOT NULL,
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object' AND octet_length(state::text) <= 32768),
  expires_at timestamptz(3) NOT NULL
);
CREATE INDEX feed_cursor_expires ON professional_network.feed_cursor(expires_at);
CREATE INDEX feed_cursor_owner_context ON professional_network.feed_cursor(owner_id,context);
GRANT SELECT, INSERT, UPDATE, DELETE ON professional_network.feed_cursor TO mdz_api_professional_network;
COMMIT;
