BEGIN;
SET LOCAL ROLE mdz_owner_professional_network;
CREATE TABLE professional_network.feed_feedback_receipt (
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  post_id uuid NOT NULL REFERENCES professional_network.feed_post(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('hide','less','more','uninterested')),
  previous text CHECK(previous IN ('hide','less','more','uninterested')),
  applied boolean NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  undone boolean NOT NULL DEFAULT false,
  PRIMARY KEY(actor_id,request_id)
);
CREATE INDEX feed_feedback_receipt_post ON professional_network.feed_feedback_receipt(actor_id,post_id,created_at);
CREATE INDEX feed_feedback_receipt_expiry ON professional_network.feed_feedback_receipt(created_at);
GRANT SELECT,INSERT,UPDATE,DELETE ON professional_network.feed_preference,professional_network.feed_feedback,professional_network.feed_search,professional_network.feed_feedback_receipt TO mdz_api_professional_network;
GRANT SELECT,DELETE ON professional_network.feed_signal TO mdz_api_professional_network;
COMMIT;
