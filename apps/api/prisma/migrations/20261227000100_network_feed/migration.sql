-- Development only. External UUIDs are opaque domain references.
BEGIN;
SET LOCAL ROLE mdz_owner_professional_network;

CREATE TABLE professional_network.feed_post (
  id uuid NOT NULL,
  author_kind text NOT NULL,
  author_id uuid NOT NULL,
  body text NOT NULL,
  primary_kind text NOT NULL,
  visibility text NOT NULL,
  comments text NOT NULL,
  downloads boolean NOT NULL,
  state text NOT NULL,
  version integer NOT NULL,
  content_version integer NOT NULL,
  pinned boolean NOT NULL,
  archived_at timestamptz(3),
  deleted_at timestamptz(3),
  updated_at timestamptz(3) NOT NULL,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (id),
  CHECK (author_kind IN ('person','office')),
  CHECK (visibility IN ('Public','Followers') OR (author_kind='person' AND visibility IN ('Only Me','Connections')) OR (author_kind='office' AND visibility='Office Members')),
  CHECK (comments IN ('Everyone','Connections','Followers','Connections or followers','Off')),
  CHECK (primary_kind IN ('text','media','project','repository','article','achievement','poll','thoughts')),
  CHECK (char_length(body)<=5000 AND (primary_kind<>'text' OR btrim(body)<>'')),
  CHECK (version>=content_version AND content_version>0),
  CHECK (state IN ('active','deleted','archived','removed') AND (state='active' OR NOT pinned) AND (state='deleted')=(deleted_at IS NOT NULL) AND (state='archived')=(archived_at IS NOT NULL))
);
CREATE INDEX feed_post_idx_0 ON professional_network.feed_post (created_at,id);
CREATE INDEX feed_post_idx_1 ON professional_network.feed_post (author_kind,author_id,state,created_at,id);
CREATE INDEX feed_post_idx_2 ON professional_network.feed_post (visibility,state,created_at,id);
CREATE INDEX feed_post_idx_3 ON professional_network.feed_post (state,deleted_at);
CREATE INDEX feed_post_idx_4 ON professional_network.feed_post (state,archived_at);

CREATE TABLE professional_network.feed_item (
  post_id uuid NOT NULL,
  position integer NOT NULL,
  kind text NOT NULL,
  ref text NOT NULL,
  metadata jsonb NOT NULL,
  is_primary boolean NOT NULL,
  PRIMARY KEY (post_id,position),
  CHECK (position>=0 AND ref<>'' AND kind IN ('image','video','project','repository','article','achievement','link','hashtag','mention')),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX feed_item_idx_0 ON professional_network.feed_item (post_id,kind,ref);
CREATE INDEX feed_item_idx_1 ON professional_network.feed_item (kind,ref);

CREATE TABLE professional_network.feed_comment (
  id uuid NOT NULL,
  post_id uuid NOT NULL,
  parent_id uuid,
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  body text NOT NULL,
  code text,
  hidden boolean NOT NULL,
  pin integer,
  version integer NOT NULL,
  updated_at timestamptz(3) NOT NULL,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (id),
  CHECK (actor_kind IN ('person','office')),
  CHECK (parent_id IS NULL OR parent_id<>id),
  CHECK (pin IS NULL OR (parent_id IS NULL AND NOT hidden AND pin BETWEEN 1 AND 3)),
  CHECK (char_length(body)<=2000 AND char_length(coalesce(code,''))<=5000),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION,
  CONSTRAINT feed_comment_idx_0 UNIQUE (post_id,id),
  FOREIGN KEY (post_id,parent_id) REFERENCES professional_network.feed_comment (post_id,id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX feed_comment_idx_1 ON professional_network.feed_comment (post_id,parent_id,created_at,id);
CREATE UNIQUE INDEX feed_comment_idx_2 ON professional_network.feed_comment (post_id,pin);
CREATE INDEX feed_comment_idx_3 ON professional_network.feed_comment (actor_kind,actor_id);

CREATE TABLE professional_network.feed_comment_image (
  comment_id uuid NOT NULL,
  position integer NOT NULL,
  ref uuid NOT NULL,
  PRIMARY KEY (comment_id,position),
  CHECK (position IN (1,2)),
  FOREIGN KEY (comment_id) REFERENCES professional_network.feed_comment (id) ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE TABLE professional_network.feed_post_reaction (
  post_id uuid NOT NULL,
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  kind text NOT NULL,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (post_id,actor_kind,actor_id),
  CHECK (actor_kind IN ('person','office')),
  CHECK (kind IN ('Like','Celebrate','Support','Love','Insightful','Funny')),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX feed_post_reaction_idx_0 ON professional_network.feed_post_reaction (actor_kind,actor_id);

CREATE TABLE professional_network.feed_comment_reaction (
  comment_id uuid NOT NULL,
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  kind text NOT NULL,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (comment_id,actor_kind,actor_id),
  CHECK (actor_kind IN ('person','office')),
  CHECK (kind IN ('Like','Celebrate','Support','Love','Insightful','Funny')),
  FOREIGN KEY (comment_id) REFERENCES professional_network.feed_comment (id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX feed_comment_reaction_idx_0 ON professional_network.feed_comment_reaction (actor_kind,actor_id);

CREATE TABLE professional_network.feed_repost (
  id uuid NOT NULL,
  post_id uuid NOT NULL,
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  kind text NOT NULL,
  wrapper_id uuid,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (id),
  CHECK (actor_kind IN ('person','office')),
  CHECK (kind IN ('simple','thoughts') AND (kind='simple')=(wrapper_id IS NULL) AND wrapper_id IS DISTINCT FROM post_id),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION,
  FOREIGN KEY (wrapper_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX feed_repost_idx_0 ON professional_network.feed_repost (wrapper_id);
CREATE INDEX feed_repost_idx_1 ON professional_network.feed_repost (post_id);

CREATE TABLE professional_network.feed_poll (
  post_id uuid NOT NULL,
  question text NOT NULL,
  multiple boolean NOT NULL,
  days integer NOT NULL,
  deadline timestamptz(3) NOT NULL,
  closed_at timestamptz(3),
  locked boolean NOT NULL,
  version integer NOT NULL,
  PRIMARY KEY (post_id),
  CHECK (days IN (1,3,7,14,30) AND char_length(question) BETWEEN 1 AND 200),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX feed_poll_mode ON professional_network.feed_poll(post_id,multiple);
CREATE INDEX feed_poll_idx_0 ON professional_network.feed_poll (deadline);

CREATE TABLE professional_network.feed_option (
  post_id uuid NOT NULL,
  position integer NOT NULL,
  label text NOT NULL,
  PRIMARY KEY (post_id,position),
  CHECK (position BETWEEN 1 AND 6 AND char_length(label) BETWEEN 1 AND 80),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_poll (post_id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX feed_option_idx_0 ON professional_network.feed_option (post_id,label);

CREATE TABLE professional_network.feed_vote (
  post_id uuid NOT NULL,
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  version integer NOT NULL,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (post_id,actor_kind,actor_id),
  CHECK (actor_kind IN ('person','office')),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_poll (post_id) ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE TABLE professional_network.feed_selection (
  multiple boolean NOT NULL,
  FOREIGN KEY (post_id,multiple) REFERENCES professional_network.feed_poll(post_id,multiple) ON DELETE CASCADE ON UPDATE NO ACTION,
  post_id uuid NOT NULL,
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  position integer NOT NULL,
  PRIMARY KEY (post_id,actor_kind,actor_id,position),
  CHECK (actor_kind IN ('person','office')),
  FOREIGN KEY (post_id,actor_kind,actor_id) REFERENCES professional_network.feed_vote (post_id,actor_kind,actor_id) ON DELETE CASCADE ON UPDATE NO ACTION,
  FOREIGN KEY (post_id,position) REFERENCES professional_network.feed_option (post_id,position) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE UNIQUE INDEX feed_single_choice ON professional_network.feed_selection(post_id,actor_kind,actor_id) WHERE NOT multiple;
CREATE INDEX feed_selection_idx_0 ON professional_network.feed_selection (post_id,position);

CREATE TABLE professional_network.feed_draft (
  id uuid NOT NULL,
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  employee_id uuid,
  scope text NOT NULL,
  payload jsonb NOT NULL,
  version integer NOT NULL,
  updated_at timestamptz(3) NOT NULL,
  expires_at timestamptz(3) NOT NULL,
  quarantine_until timestamptz(3),
  published_id uuid,
  PRIMARY KEY (id),
  CHECK (actor_kind IN ('person','office')),
  CHECK (version>0 AND expires_at>updated_at),
  CHECK (scope IN ('private','shared','quarantine') AND ((actor_kind='person' AND employee_id IS NULL AND scope='private') OR (actor_kind='office' AND employee_id IS NOT NULL))),
  CHECK ((scope='quarantine')=(quarantine_until IS NOT NULL) AND (quarantine_until IS NULL OR (quarantine_until<=expires_at AND quarantine_until<=updated_at+interval '30 days'))),
  FOREIGN KEY (published_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX feed_draft_idx_0 ON professional_network.feed_draft (actor_kind,actor_id,updated_at);
CREATE INDEX feed_draft_idx_1 ON professional_network.feed_draft (employee_id,scope);
CREATE INDEX feed_draft_idx_2 ON professional_network.feed_draft (expires_at);
CREATE INDEX feed_draft_idx_3 ON professional_network.feed_draft (quarantine_until);
CREATE UNIQUE INDEX feed_draft_idx_4 ON professional_network.feed_draft (published_id);

CREATE TABLE professional_network.feed_draft_media (
  draft_id uuid NOT NULL,
  ref uuid NOT NULL,
  bytes bigint NOT NULL,
  complete boolean NOT NULL,
  updated_at timestamptz(3) NOT NULL,
  PRIMARY KEY (draft_id,ref),
  CHECK (bytes>=0),
  FOREIGN KEY (draft_id) REFERENCES professional_network.feed_draft (id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX feed_draft_media_idx_0 ON professional_network.feed_draft_media (complete,updated_at);

CREATE TABLE professional_network.feed_preference (
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  kind text NOT NULL,
  subject text NOT NULL,
  weight integer NOT NULL,
  PRIMARY KEY (actor_kind,actor_id,kind,subject),
  CHECK (actor_kind IN ('person','office')),
  CHECK (kind IN ('topic','type','history') AND weight BETWEEN -1 AND 1)
);

CREATE TABLE professional_network.feed_feedback (
  post_id uuid NOT NULL,
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  kind text NOT NULL,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (post_id,actor_kind,actor_id,kind),
  CHECK (actor_kind IN ('person','office')),
  CHECK (kind IN ('hide','less','more','uninterested')),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX feed_feedback_idx_0 ON professional_network.feed_feedback (actor_kind,actor_id,kind);

CREATE TABLE professional_network.feed_signal (
  id uuid NOT NULL,
  post_id uuid NOT NULL,
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  kind text NOT NULL,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (id),
  CHECK (actor_kind IN ('person','office')),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX feed_signal_idx_0 ON professional_network.feed_signal (actor_kind,actor_id,created_at);

CREATE TABLE professional_network.feed_search (
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  term text NOT NULL,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (actor_kind,actor_id,term),
  CHECK (actor_kind IN ('person','office')),
  CHECK (char_length(term) BETWEEN 1 AND 200)
);
CREATE INDEX feed_search_idx_0 ON professional_network.feed_search (actor_kind,actor_id,created_at);
CREATE INDEX feed_search_idx_1 ON professional_network.feed_search (created_at);

CREATE TABLE professional_network.feed_translation (
  id uuid NOT NULL,
  post_id uuid NOT NULL,
  comment_id uuid,
  version integer NOT NULL,
  language text NOT NULL,
  ref uuid NOT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION,
  FOREIGN KEY (post_id,comment_id) REFERENCES professional_network.feed_comment (post_id,id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX feed_translation_idx_0 ON professional_network.feed_translation (post_id,comment_id,version,language);

CREATE TABLE professional_network.feed_audit (
  post_id uuid NOT NULL,
  version integer NOT NULL,
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  employee_id uuid,
  action text NOT NULL,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (post_id,version),
  CHECK (actor_kind IN ('person','office')),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION
);

CREATE TABLE professional_network.feed_request (
  actor_kind text NOT NULL,
  actor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  fingerprint text NOT NULL,
  post_id uuid NOT NULL,
  version integer NOT NULL,
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (actor_kind,actor_id,request_id),
  CHECK (actor_kind IN ('person','office')),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX feed_request_idx_0 ON professional_network.feed_request (post_id);

CREATE TABLE professional_network.feed_event (
  id uuid NOT NULL,
  post_id uuid NOT NULL,
  comment_id uuid,
  kind text NOT NULL,
  version integer NOT NULL,
  processed_at timestamptz(3),
  created_at timestamptz(3) NOT NULL,
  PRIMARY KEY (id),
  FOREIGN KEY (post_id) REFERENCES professional_network.feed_post (id) ON DELETE CASCADE ON UPDATE NO ACTION,
  FOREIGN KEY (post_id,comment_id) REFERENCES professional_network.feed_comment (post_id,id) ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX feed_event_idx_0 ON professional_network.feed_event (processed_at,created_at);
CREATE INDEX feed_event_idx_1 ON professional_network.feed_event (post_id,version);
CREATE UNIQUE INDEX feed_simple_repost ON professional_network.feed_repost(post_id,actor_kind,actor_id) WHERE kind='simple';
CREATE UNIQUE INDEX feed_primary_item ON professional_network.feed_item(post_id) WHERE is_primary;
CREATE UNIQUE INDEX feed_link ON professional_network.feed_item(post_id) WHERE kind='link';
GRANT SELECT, INSERT ON professional_network.feed_post, professional_network.feed_request, professional_network.feed_audit, professional_network.feed_event TO mdz_api_professional_network;
GRANT UPDATE (body, visibility, version, content_version, updated_at, deleted_at, archived_at, state, pinned) ON professional_network.feed_post TO mdz_api_professional_network;
COMMIT;
