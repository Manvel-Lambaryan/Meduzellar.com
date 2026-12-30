BEGIN;
SET LOCAL ROLE mdz_owner_professional_network;
-- One resumable session per asset. Binary data remains in private object storage.
CREATE TABLE professional_network.feed_media (
 id uuid PRIMARY KEY,
 owner_id uuid NOT NULL,
 owner_kind text NOT NULL CHECK(owner_kind IN ('person','office')),
 request_id uuid NOT NULL,
 mime text NOT NULL CHECK(mime IN ('image/jpeg','image/png','image/webp','video/webm','video/mp4')),
 bytes integer NOT NULL CHECK(bytes>0 AND bytes<=CASE WHEN mime LIKE 'image/%' THEN 20000000 ELSE 500000000 END),
 received integer NOT NULL DEFAULT 0 CHECK(received BETWEEN 0 AND bytes),
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
 state text NOT NULL CHECK(state IN ('CREATED','UPLOADING','UPLOADED','VALIDATING','PROCESSING','READY','FAILED','CANCELLED','EXPIRED')),
 job uuid,
 attempts integer NOT NULL DEFAULT 0,
 failure text,
 outputs jsonb,
 metadata jsonb NOT NULL DEFAULT '{}',
 touched timestamptz(3) NOT NULL DEFAULT now(),
 cleaned boolean NOT NULL DEFAULT false,
 UNIQUE(owner_kind,owner_id,request_id),
 CHECK (state NOT IN ('READY','VALIDATING','UPLOADED','PROCESSING','FAILED') OR received=bytes),
 CHECK (state<>'READY' OR (job IS NULL AND outputs IS NOT NULL AND jsonb_typeof(outputs)='array' AND jsonb_array_length(outputs)>0))
);
CREATE INDEX feed_media_due ON professional_network.feed_media(state,touched);
CREATE INDEX feed_comment_image_asset ON professional_network.feed_comment_image(ref);
CREATE INDEX feed_draft_media_asset ON professional_network.feed_draft_media(ref);
GRANT SELECT,INSERT ON professional_network.feed_media TO mdz_api_professional_network;
GRANT UPDATE(received,state,job,attempts,failure,outputs,metadata,touched,cleaned) ON professional_network.feed_media TO mdz_api_professional_network;
GRANT SELECT,INSERT,DELETE ON professional_network.feed_item TO mdz_api_professional_network;
GRANT UPDATE(downloads) ON professional_network.feed_post TO mdz_api_professional_network;
GRANT SELECT(ref) ON professional_network.feed_draft_media TO mdz_api_professional_network;
COMMIT;
