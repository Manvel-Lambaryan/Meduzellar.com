import type { Criteria } from './privacy.js';
import { audienceBatch, openAudienceOf, type OpenAudience } from './open-audience.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { OwnerDatabaseService } from '../owner-database.service.js';
import { IdentityError } from '../identity/errors.js';
import { limits, type Row, type AudienceResolver, type decode } from './contracts.js';
import { ranking } from './ranking.js';

export interface Sql {
  $queryRaw<T>(strings: TemplateStringsArray, ...args: unknown[]): Promise<T>;
  $executeRaw(strings: TemplateStringsArray, ...args: unknown[]): Promise<number>;
}

class ReadClause {
  constructor(
    readonly strings: TemplateStringsArray,
    readonly args: unknown[],
  ) {}
}
function clause(strings: TemplateStringsArray, ...args: unknown[]) {
  return new ReadClause(strings, args);
}
function executeRead<T>(sql: Sql, query: ReadClause) {
  const strings = [''];
  const args: unknown[] = [];
  function append(part: ReadClause) {
    strings[strings.length - 1] += part.strings[0]!;
    for (const [index, arg] of part.args.entries()) {
      if (arg instanceof ReadClause) append(arg);
      else {
        args.push(arg);
        strings.push('');
      }
      strings[strings.length - 1] += part.strings[index + 1]!;
    }
  }
  append(query);
  return sql.$queryRaw<T>(Object.assign(strings, { raw: [...strings] }), ...args);
}

/** How well a post's text matches the searched words. It depends on the post alone. */
function relevance(words: readonly string[]) {
  return clause`(
   SELECT COALESCE(sum(1 + CASE WHEN EXISTS(
     SELECT 1 FROM (SELECT (regexp_matches(lower(normalize(p.body,NFKC)), '#([[:alnum:]_]+)', 'g'))[1] tag LIMIT 5) tags WHERE tag=word
   ) THEN 2 ELSE 0 END),0) FROM jsonb_array_elements_text(${JSON.stringify(words)}::jsonb) AS term(word))`;
}

export class FeedRepository {
  constructor(private readonly database: OwnerDatabaseService) {}
  private readonly current = new AsyncLocalStorage<Sql>();

  /**
   * For reads made on behalf of a request: on the request's own transaction when it has one.
   * Asking the pool for a second connection from inside a transaction would starve it (the
   * default owner pool holds one connection).
   */
  read<T>(work: (sql: Sql) => Promise<T>): Promise<T> {
    const open = this.current.getStore();
    return open ? work(open) : this.database.withOwner('professional_network', work);
  }

  transaction<T>(operation: (posts: Posts) => Promise<T>) {
    return this.database.withOwner('professional_network', (client) =>
      client.$transaction((tx) => this.current.run(tx, () => operation(new Posts(tx)))),
    );
  }
}

type Audience = Awaited<ReturnType<AudienceResolver['eligible']>>;
/** `resume` is set when a read stopped at its work bound: continue after that point. */
export type Page = (Row & { order_score: number })[] & {
  resume?: { date: Date; id: string; score?: number };
};
/** Candidate batches one newest-first read may judge. */
export const maxCandidateBatches = 10;
/** The most people a score-ordered search judges before it refuses. */
export const maxScoredPeople = 10_000;
type CandidateRow = {
  id: string;
  author: string;
  version: number;
  created: Date;
  score?: number;
};
const candidate = (row: CandidateRow) => ({
  id: row.id,
  author: { kind: 'person' as const, id: row.author },
  resourceRevision: String(row.version),
  created: row.created,
  score: row.score,
});
export class Posts {
  constructor(readonly sql: Sql) {}
  async assertCurrent(rows: readonly Pick<Row, 'id' | 'version'>[]) {
    const versions = new Map<string, number>();
    for (const row of rows) {
      const prior = versions.get(row.id);
      if (prior !== undefined && prior !== row.version) throw new IdentityError('STATE_CONFLICT');
      versions.set(row.id, row.version);
    }
    if (!versions.size) return;
    const locked = await this.sql.$queryRaw<{ id: string; version: number }[]>`
      SELECT p.id,p.version FROM professional_network.feed_post p
      WHERE p.state='active' AND p.id IN (
        SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify([...versions.keys()])}::jsonb)
      )
      ORDER BY p.id FOR SHARE OF p`;
    if (
      locked.length !== versions.size ||
      locked.some((row) => versions.get(row.id) !== row.version)
    )
      throw new IdentityError('STATE_CONFLICT');
  }
  async read(
    viewer: string | null,
    scope: Audience,
    one: string | null,
    cursor: ReturnType<typeof decode>,
    take: number,
    ids?: string[],
    criteria: Criteria = {},
  ): Promise<Page> {
    const query = (rows?: string[], limit = take) =>
      this.readQuery<Row & { order_score: number }>(
        viewer,
        scope,
        one,
        cursor,
        limit,
        rows,
        criteria,
      );
    const audience = openAudienceOf(scope);
    if (!audience || !viewer) return query(ids);
    if (one || ids) {
      await audience.posts(await this.candidatesById(one ? [one] : ids!));
      return query(ids);
    }
    if (criteria.order === 'reactions' || criteria.order === 'discussed') {
      // These scores count only visible people, so everyone behind them is judged first.
      await this.admitMatching(viewer, audience, criteria);
      return query();
    }
    // Newest or most relevant first: judge one batch of candidates at a time until full.
    const found: Page = [];
    let point = cursor && { ...cursor, score: criteria.scoreBefore };
    for (let batch = 1; found.length < take; batch++) {
      const candidates = await this.candidates(viewer, criteria, point);
      if (!candidates.length) break;
      await audience.posts(candidates);
      found.push(
        ...(await query(
          candidates.map((c) => c.id),
          take - found.length,
        )),
      );
      if (candidates.length < audienceBatch) break;
      const last = candidates.at(-1)!;
      point = { date: last.created, id: last.id, score: last.score };
      // The work of one read is bounded. What is left is continued from `resume`, not lost.
      if (batch === maxCandidateBatches && found.length < take) {
        found.resume = {
          date: point.date,
          id: point.id,
          ...(criteria.order ? { score: point.score! } : {}),
        };
        break;
      }
    }
    return found;
  }
  /** Judges everyone who acted on these posts, before comments or reactions are shown. */
  async admitActors(scope: Audience, posts: readonly string[]) {
    const audience = openAudienceOf(scope);
    if (!audience || !posts.length) return;
    const key = JSON.stringify(posts);
    const actors = await this.sql.$queryRaw<Array<{ id: string }>>`
      WITH wanted AS (SELECT value::uuid AS id FROM jsonb_array_elements_text(${key}::jsonb))
      SELECT actor_id::text AS id FROM professional_network.feed_comment
       WHERE actor_kind='person' AND post_id IN (SELECT id FROM wanted)
      UNION
      SELECT actor_id::text FROM professional_network.feed_post_reaction
       WHERE actor_kind='person' AND post_id IN (SELECT id FROM wanted)
      UNION
      SELECT r.actor_id::text FROM professional_network.feed_comment_reaction r
        JOIN professional_network.feed_comment c ON c.id=r.comment_id
       WHERE r.actor_kind='person' AND c.post_id IN (SELECT id FROM wanted)
      UNION
      SELECT actor_id::text FROM professional_network.feed_repost
       WHERE actor_kind='person' AND post_id IN (SELECT id FROM wanted)`;
    await audience.people(actors.map((row) => row.id));
  }
  /** Judges one person who is about to be named or addressed. */
  async admitPeople(scope: Audience, ids: readonly string[]) {
    await openAudienceOf(scope)?.people(ids);
  }
  private async candidatesById(ids: readonly string[]) {
    const rows = await this.sql.$queryRaw<CandidateRow[]>`
      SELECT id::text AS id, author_id::text AS author, version, created_at AS created
        FROM professional_network.feed_post
       WHERE state='active' AND author_kind='person'
         AND id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))`;
    return rows.map(candidate);
  }
  /**
   * The next posts that could be visible, newest first. Only cheap narrowing happens here;
   * what may be shown is decided by the authorized query over these ids.
   */
  private async candidates(
    viewer: string,
    c: Criteria,
    cursor: (NonNullable<ReturnType<typeof decode>> & { score?: number | undefined }) | null,
  ) {
    const score = c.order === 'relevance' ? relevance(c.words ?? []) : clause`0`;
    const rows = await executeRead<CandidateRow[]>(
      this.sql,
      clause`
      SELECT * FROM (
      SELECT p.id::text AS id, p.author_id::text AS author, p.version, p.created_at AS created,
             ${score}::float8 AS score
        FROM professional_network.feed_post p
       WHERE p.state='active' AND p.author_kind='person'
         AND (p.visibility<>'Only Me' OR p.author_id=${viewer}::uuid)
         AND (${c.stream !== 'following'}::boolean OR EXISTS(
               SELECT 1 FROM professional_network.follow f
                WHERE f.follower_id=${viewer}::uuid AND f.followee_id=p.author_id AND f.ended_at IS NULL))
         AND (${!c.authors?.length}::boolean OR ${JSON.stringify(c.authors ?? [])}::jsonb ? p.author_id::text)
         AND (${!c.types?.length}::boolean OR ${JSON.stringify(c.types ?? [])}::jsonb ? p.primary_kind)
         AND NOT (${JSON.stringify(c.excluded ?? [])}::jsonb ? p.id::text)
         AND (${c.from ?? null}::timestamptz IS NULL OR p.created_at>=${c.from ?? null}::timestamptz)
         AND (${c.to ?? null}::timestamptz IS NULL OR p.created_at<${c.to ?? null}::timestamptz)
         AND (${c.after ?? null}::timestamptz IS NULL OR p.created_at>${c.after ?? null}::timestamptz)
         AND (${c.search ?? ''}='' OR strpos(lower(normalize(p.body,NFKC)),lower(normalize(${c.search ?? ''},NFKC)))>0)
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(${JSON.stringify(c.words ?? [])}::jsonb) AS term(word)
               WHERE strpos(lower(normalize(p.body,NFKC)),term.word)=0)
         AND (${!!c.order}::boolean OR ${cursor?.date.toISOString() ?? null}::timestamptz IS NULL OR
              (p.created_at,p.id)<(${cursor?.date.toISOString() ?? null}::timestamptz,${cursor?.id ?? null}::uuid))
      ) matching
       WHERE ${cursor?.score ?? null}::float8 IS NULL OR (score,created,id::uuid)<(
             ${cursor?.score ?? null}::float8,${cursor?.date.toISOString() ?? null}::timestamptz,${cursor?.id ?? null}::uuid)
       ORDER BY score DESC, created DESC, id::uuid DESC LIMIT ${audienceBatch}`,
    );
    return rows.map(candidate);
  }
  private async admitMatching(viewer: string, audience: OpenAudience, c: Criteria) {
    // Score orders read every match anyway. Ids are judged a batch at a time, never more
    // than `maxScoredPeople`: beyond it the request fails rather than rank a partial set.
    const words = JSON.stringify(c.words ?? []);
    const engaged = c.order === 'reactions' || c.order === 'discussed';
    let after: string | null = null;
    for (let seen = 0; ;) {
      const people: Array<{ id: string }> = await this.sql.$queryRaw<Array<{ id: string }>>`
        WITH matching AS (
          SELECT p.id, p.author_id FROM professional_network.feed_post p
           WHERE p.state='active' AND p.author_kind='person'
             AND (p.visibility<>'Only Me' OR p.author_id=${viewer}::uuid)
             AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(${words}::jsonb) AS term(word)
                   WHERE strpos(lower(normalize(p.body,NFKC)),term.word)=0)
        )
        SELECT id::text AS id FROM (
          SELECT author_id AS id FROM matching
          UNION
          SELECT r.actor_id FROM professional_network.feed_post_reaction r JOIN matching m ON m.id=r.post_id
           WHERE ${engaged}::boolean AND r.actor_kind='person'
          UNION
          SELECT k.actor_id FROM professional_network.feed_comment k JOIN matching m ON m.id=k.post_id
           WHERE ${engaged}::boolean AND k.actor_kind='person'
        ) people
        WHERE ${after}::uuid IS NULL OR id > ${after}::uuid
        ORDER BY id LIMIT ${audienceBatch}`;
      await audience.people(people.map((row) => row.id));
      seen += people.length;
      if (people.length < audienceBatch) return;
      if (seen >= maxScoredPeople) throw new IdentityError('DEPENDENCY_UNAVAILABLE');
      after = people.at(-1)!.id;
    }
  }
  async rankingSignals(
    viewer: string,
    scope: Audience,
    subjects: string[],
    now: number,
    reset: number,
  ) {
    const audience = openAudienceOf(scope);
    if (audience) {
      // Learning reads only posts the viewer acted on; their authors are judged first.
      const authors = await this.sql.$queryRaw<Array<{ id: string }>>`
        SELECT DISTINCT p.author_id::text AS id FROM professional_network.feed_post p
         WHERE p.state='active' AND p.author_kind='person' AND p.id IN (
           SELECT post_id FROM professional_network.feed_post_reaction WHERE actor_kind='person' AND actor_id=${viewer}::uuid
           UNION SELECT post_id FROM professional_network.feed_comment WHERE actor_kind='person' AND actor_id=${viewer}::uuid
           UNION SELECT post_id FROM professional_network.feed_repost WHERE actor_kind='person' AND actor_id=${viewer}::uuid
           UNION SELECT post_id FROM professional_network.feed_feedback WHERE actor_kind='person' AND actor_id=${viewer}::uuid)`;
      await audience.people(authors.map((row) => row.id));
    }
    return this.readQuery<{
      subject: string;
      strength: number;
      positive: number;
      negative: number;
    }>(viewer, scope, null, null, 0, undefined, {}, { subjects, now, reset });
  }
  private async readQuery<T>(
    viewer: string | null,
    scope: Audience,
    one: string | null,
    cursor: ReturnType<typeof decode>,
    take: number,
    ids: string[] | undefined,
    criteria: Criteria,
    learning?: { subjects: string[]; now: number; reset: number },
  ) {
    // Use one authorized keyset query for feed eligibility and structured filters.
    // Keep the owner-only path on the composite author index while third-party access is closed.
    const privateScope = scope.publicAuthors.length === 0 && scope.offices.length === 0;
    const readers = JSON.stringify(scope);
    const hidden = criteria.hideFor
      ? clause`AND NOT EXISTS(SELECT 1 FROM professional_network.feed_feedback f WHERE f.post_id=p.id AND f.actor_kind='person' AND f.actor_id=${criteria.hideFor ?? null}::uuid AND f.kind='hide')`
      : clause``;
    const score =
      criteria.order === 'reactions'
        ? clause`(
   SELECT count(*) FROM professional_network.feed_post_reaction r WHERE r.post_id=p.id AND
     ((r.actor_kind='person' AND (r.actor_id=${viewer}::uuid OR permitted->'publicAuthors' ? r.actor_id::text))
       OR (r.actor_kind='office' AND permitted->'offices' ? r.actor_id::text)))`
        : criteria.order === 'discussed'
          ? clause`(
   WITH RECURSIVE hidden(id) AS (
     SELECT c.id FROM professional_network.feed_comment c WHERE c.post_id=p.id AND c.hidden
     UNION
     SELECT c.id FROM professional_network.feed_comment c JOIN hidden h ON c.parent_id=h.id WHERE c.post_id=p.id
   )
   SELECT count(*) FROM professional_network.feed_comment c WHERE c.post_id=p.id AND NOT EXISTS(SELECT 1 FROM hidden h WHERE h.id=c.id) AND
     ((c.actor_kind='person' AND (c.actor_id=${viewer}::uuid OR permitted->'publicAuthors' ? c.actor_id::text))
       OR (c.actor_kind='office' AND permitted->'offices' ? c.actor_id::text)))`
          : criteria.order === 'relevance'
            ? relevance(criteria.words ?? [])
            : clause`0`;
    const words = criteria.words ?? [];
    const normalized =
      words.length || criteria.topics?.length
        ? clause`CROSS JOIN LATERAL (SELECT lower(normalize(p.body,NFKC)) AS body OFFSET 0) text_search`
        : clause``;
    const matchesWords = words.length
      ? clause`AND NOT EXISTS (SELECT 1 FROM unnest(ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(words)}::jsonb))) AS term(word) WHERE strpos(text_search.body,term.word)=0)`
      : clause``;
    const matchesTopics = criteria.topics?.length
      ? clause`AND EXISTS (SELECT 1 FROM (SELECT (regexp_matches(text_search.body, '#([[:alnum:]_]+)', 'g'))[1] tag LIMIT 5) tags WHERE ${JSON.stringify(criteria.topics)}::jsonb ? tag)`
      : clause``;
    // Keep one latest eligible action per kind and source. Restrict actor
    // and timestamp before expanding comments or joining authorized posts.
    const learnedActions = learning
      ? clause`
      , bounds AS MATERIALIZED (
        SELECT ${viewer}::uuid AS viewer, ${new Date(learning.now).toISOString()}::timestamptz AS at,
          ${new Date(learning.now - ranking.signalRetention).toISOString()}::timestamptz AS cutoff,
          ${new Date(learning.reset).toISOString()}::timestamptz AS reset
      ), own_comments AS MATERIALIZED (
        SELECT c.id,c.post_id,c.created_at FROM professional_network.feed_comment c CROSS JOIN bounds b
        WHERE c.actor_kind='person' AND c.actor_id=b.viewer
          AND c.created_at>=b.cutoff AND c.created_at>b.reset AND c.created_at<=b.at
      ), hidden_comments(post_id,id) AS (
        SELECT c.post_id,c.id FROM professional_network.feed_comment c
        JOIN (SELECT DISTINCT post_id FROM own_comments) touched USING(post_id)
        WHERE c.hidden
        UNION
        SELECT c.post_id,c.id FROM professional_network.feed_comment c
        JOIN hidden_comments h ON h.post_id=c.post_id AND h.id=c.parent_id
      ), own_actions AS (
        SELECT r.post_id,max(r.created_at) AS at,${ranking.strengths.reaction}::float8 AS strength,false AS repost
        FROM professional_network.feed_post_reaction r CROSS JOIN bounds b
        WHERE r.actor_kind='person' AND r.actor_id=b.viewer
          AND r.created_at>=b.cutoff AND r.created_at>b.reset AND r.created_at<=b.at
        GROUP BY r.post_id
        UNION ALL
        SELECT c.post_id,max(c.created_at),${ranking.strengths.comment}::float8,false
        FROM own_comments c WHERE NOT EXISTS(SELECT 1 FROM hidden_comments h WHERE h.id=c.id AND h.post_id=c.post_id)
        GROUP BY c.post_id
        UNION ALL
        SELECT r.post_id,max(r.created_at),${ranking.strengths.repost}::float8,true
        FROM professional_network.feed_repost r CROSS JOIN bounds b
        WHERE r.kind='simple' AND r.actor_kind='person' AND r.actor_id=b.viewer
          AND r.created_at>=b.cutoff AND r.created_at>b.reset AND r.created_at<=b.at
        GROUP BY r.post_id
      ), learned_sources AS MATERIALIZED (
        SELECT post_id,
          coalesce(sum(value) FILTER (WHERE NOT repost),0) AS strength,
          coalesce(sum(value) FILTER (WHERE repost),0) AS repost_strength
        FROM (
          SELECT a.post_id,a.repost,a.strength * power(2::float8, -extract(epoch FROM b.at-a.at)::float8 / ${ranking.learnedHalfLife / 1000}::float8) AS value
          FROM own_actions a CROSS JOIN bounds b
        ) decayed GROUP BY post_id
      ), signal_posts AS MATERIALIZED (
        SELECT post_id FROM learned_sources
        UNION
        SELECT post_id FROM professional_network.feed_feedback
        WHERE actor_kind='person' AND actor_id=${viewer}::uuid AND kind<>'hide'
      )`
      : clause``;
    const learningFilter = learning
      ? clause`
      AND p.author_id<>${viewer}::uuid AND p.visibility<>'Only Me'
      AND (p.author_kind<>'office' OR p.visibility='Public')
      AND NOT (${JSON.stringify(scope.excludedRecommendationAuthors ?? [])}::jsonb ? p.author_id::text)
      AND NOT EXISTS(SELECT 1 FROM professional_network.feed_feedback f WHERE f.post_id=p.id
        AND f.actor_kind='person' AND f.actor_id=${viewer}::uuid AND f.kind='hide')
      AND NOT EXISTS(SELECT 1 FROM professional_network.feed_item i WHERE i.post_id=p.id
        AND i.kind IN ('project','repository','article','achievement'))`
      : clause``;
    const learnedSelection = learning
      ? clause`
      SELECT item.subject,sum(s.strength + CASE WHEN p.visibility='Public' THEN s.repost_strength ELSE 0 END)::float8 AS strength,0::float8 AS positive,0::float8 AS negative
      FROM eligible p JOIN learned_sources s ON s.post_id=p.id
      CROSS JOIN LATERAL (
        SELECT DISTINCT 'topic:'||tag AS subject FROM (
          SELECT (regexp_matches(lower(normalize(p.body,NFKC)), '#([[:alnum:]_]+)', 'g'))[1] tag LIMIT 5
        ) tags
        UNION ALL SELECT 'type:'||p.primary_kind
      ) item
      WHERE ${JSON.stringify(learning.subjects)}::jsonb ? item.subject ${learningFilter}
        AND (s.strength>0 OR (p.visibility='Public' AND s.repost_strength>0))
      GROUP BY item.subject`
      : clause``;
    const signalJoin = learning ? clause`JOIN signal_posts s ON s.post_id=p.id` : clause``;
    const selection = learning
      ? clause`
      , all_signals AS (
        ${learnedSelection}
        UNION ALL
      SELECT item.subject,0::float8 AS strength,
        count(*) FILTER (WHERE f.kind='more')::float8 AS positive,
        COALESCE(sum(CASE f.kind WHEN 'less' THEN 0.5 WHEN 'uninterested' THEN 1 ELSE 0 END),0)::float8 AS negative
      FROM eligible p
      JOIN professional_network.feed_feedback f ON f.post_id=p.id AND f.actor_kind='person' AND f.actor_id=${viewer}::uuid AND f.kind<>'hide'
      CROSS JOIN LATERAL (
        WITH tags AS (SELECT DISTINCT tag FROM (
          SELECT (regexp_matches(lower(normalize(p.body,NFKC)), '#([[:alnum:]_]+)', 'g'))[1] tag LIMIT 5
        ) extracted)
        SELECT 'topic:'||tag subject FROM tags
        UNION ALL SELECT 'type:'||p.primary_kind WHERE f.kind<>'uninterested' AND NOT EXISTS(SELECT 1 FROM tags)
      ) item
      WHERE ${JSON.stringify(learning.subjects)}::jsonb ? item.subject
      GROUP BY item.subject
      )
      SELECT subject,sum(strength)::float8 strength,sum(positive)::float8 positive,sum(negative)::float8 negative
      FROM all_signals GROUP BY subject`
      : clause`
      , scored AS (
        SELECT p.*, ${score}::float8 order_score FROM eligible p CROSS JOIN access
      )
      SELECT * FROM scored
      WHERE (${criteria.scoreBefore ?? null}::float8 IS NULL OR (order_score,created_at,id)<(
        ${criteria.scoreBefore ?? null}::float8,${cursor?.date.toISOString() ?? null}::timestamptz,${cursor?.id ?? null}::uuid))
      ORDER BY order_score DESC,created_at DESC,id DESC LIMIT ${take}`;
    return executeRead<T[]>(
      this.sql,
      clause`
 WITH RECURSIVE access AS (SELECT ${readers}::jsonb AS permitted) ${learnedActions}, eligible AS (
 SELECT p.id,p.author_kind,p.author_id,p.body,p.downloads,p.comments,p.primary_kind,p.visibility,p.state,p.version,p.content_version,p.created_at,p.updated_at,p.deleted_at,p.pinned
 FROM professional_network.feed_post p ${signalJoin} CROSS JOIN access ${normalized}
 WHERE p.state='active' AND p.primary_kind IN ('text','thoughts','poll','media','project','repository','article','achievement')
 AND (${criteria.search ?? ''}='' OR strpos(lower(normalize(p.body,NFKC)),lower(normalize(${criteria.search ?? ''},NFKC)))>0)
 AND (${criteria.stream !== 'for-you'}::boolean OR NOT (coalesce(permitted->'excludedRecommendationAuthors','[]'::jsonb) ? p.author_id::text))
 AND (${criteria.stream !== 'following'}::boolean OR (p.author_kind='person' AND (permitted->'following') ? p.author_id::text)
      OR (p.author_kind='office' AND (permitted->'followedOffices') ? p.author_id::text)
      OR EXISTS(SELECT 1 FROM professional_network.feed_item i WHERE i.post_id=p.id AND i.kind='project' AND (permitted->'followedProjects') ? i.ref))
 AND (${criteria.stream !== 'projects'}::boolean OR EXISTS(SELECT 1 FROM professional_network.feed_item i WHERE i.post_id=p.id AND i.kind='project' AND (permitted->'eligibleProjects') ? i.ref))
 AND NOT (${JSON.stringify(criteria.excluded ?? [])}::jsonb ? p.id::text)
 ${hidden} ${matchesWords} ${matchesTopics}
 AND (${!criteria.types?.length}::boolean OR ${JSON.stringify(criteria.types ?? [])}::jsonb ? p.primary_kind)
 AND (${!criteria.authors?.length}::boolean OR ${JSON.stringify(criteria.authors ?? [])}::jsonb ? p.author_id::text)
 AND (${!criteria.authorKinds?.length}::boolean OR ${JSON.stringify(criteria.authorKinds ?? [])}::jsonb ? p.author_kind)
 AND (${criteria.from ?? null}::timestamptz IS NULL OR p.created_at>=${criteria.from ?? null}::timestamptz)
 AND (${criteria.to ?? null}::timestamptz IS NULL OR p.created_at<${criteria.to ?? null}::timestamptz)
 AND (${criteria.after ?? null}::timestamptz IS NULL OR p.created_at>${criteria.after ?? null}::timestamptz)
 AND (${!criteria.formats?.length}::boolean OR (
   (${JSON.stringify(criteria.formats ?? [])}::jsonb ? 'text' AND p.primary_kind='text' AND NOT EXISTS(SELECT 1 FROM professional_network.feed_item i WHERE i.post_id=p.id))
   OR EXISTS(SELECT 1 FROM professional_network.feed_item i WHERE i.post_id=p.id AND i.kind IN ('image','video') AND ${JSON.stringify(criteria.formats ?? [])}::jsonb ? i.kind)
   OR (${JSON.stringify(criteria.formats ?? [])}::jsonb ? 'combined' AND ((p.body<>'' AND EXISTS(SELECT 1 FROM professional_network.feed_item i WHERE i.post_id=p.id)) OR (SELECT count(DISTINCT kind) FROM professional_network.feed_item i WHERE i.post_id=p.id)>1))
 ))
 AND (${!ids}::boolean OR p.id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(ids ?? [])}::jsonb)))
 AND (NOT ${privateScope}::boolean OR (p.author_kind='person' AND p.author_id=${viewer}::uuid))
 AND (${one}::uuid IS NULL OR p.id=${one}::uuid)
 AND (${!!criteria.order}::boolean OR ${cursor?.date.toISOString() ?? null}::timestamptz IS NULL OR (p.created_at,p.id)<(${cursor?.date.toISOString() ?? null}::timestamptz,${cursor?.id ?? null}::uuid))
 AND ((p.author_kind='person' AND p.author_id=${viewer}::uuid)
 OR (p.author_kind='person' AND (permitted->'publicAuthors') ? p.author_id::text AND
 (p.visibility='Public' OR (${viewer}::uuid IS NOT NULL AND (
 (p.visibility='Connections' AND (permitted->'connections') ? p.author_id::text)
 OR (p.visibility='Followers' AND (permitted->'following') ? p.author_id::text)))))
 OR (p.author_kind='office' AND (permitted->'offices') ? p.author_id::text AND
 (p.visibility='Public' OR (${viewer}::uuid IS NOT NULL AND (
 (p.visibility='Followers' AND (permitted->'followedOffices') ? p.author_id::text)
 OR (p.visibility IN ('Followers','Office Members') AND (permitted->'memberships') ? p.author_id::text))))))
 ORDER BY p.created_at DESC, p.id DESC
 LIMIT CASE WHEN ${!criteria.order && !learning}::boolean THEN ${take}::integer ELSE NULL END
 ${criteria.lockSelected && ids && !learning ? clause`FOR SHARE OF p` : clause``}
 ) ${selection}`,
    );
  }
  async owned(owner: string, id: string, kind: 'person' | 'office' = 'person') {
    const [row] = await this.sql.$queryRaw<
      Row[]
    >`SELECT * FROM professional_network.feed_post WHERE id=${id}::uuid AND author_id=${owner}::uuid AND author_kind=${kind} AND primary_kind IN ('text','thoughts','poll','media','project','repository','article','achievement') AND state<>'removed' FOR UPDATE`;
    if (!row) throw new IdentityError('NOT_FOUND');
    return row;
  }
  async replay(owner: string, key: string, kind: 'person' | 'office' = 'person') {
    // Serialize identical creation keys before the read under READ COMMITTED.
    await this.sql
      .$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtextextended(${kind + owner + key},0))`;
    const [old] = await this.sql.$queryRaw<
      { fingerprint: string; post_id: string; version: number }[]
    >`SELECT fingerprint,post_id,version FROM professional_network.feed_request WHERE actor_kind=${kind} AND actor_id=${owner}::uuid AND request_id=${key}::uuid`;
    return old;
  }
  async insert(
    owner: string,
    key: string,
    fingerprint: string,
    text: string,
    visibility: Row['visibility'],
    kind = 'text',
    identity: 'person' | 'office' = 'person',
  ) {
    const id = randomUUID();
    const [row] = await this.sql.$queryRaw<Row[]>`INSERT INTO professional_network.feed_post
 (id,author_kind,author_id,body,primary_kind,visibility,comments,downloads,state,version,content_version,pinned,updated_at,created_at)
 VALUES (${id}::uuid,${identity},${owner}::uuid,${text},${kind},${visibility},'Everyone',false,'active',1,1,false,now(),now()) RETURNING *`;
    if (!row) throw new IdentityError('STATE_CONFLICT');
    await this.sql
      .$executeRaw`INSERT INTO professional_network.feed_request(actor_kind,actor_id,request_id,fingerprint,post_id,version,created_at) VALUES (${identity},${owner}::uuid,${key}::uuid,${fingerprint},${id}::uuid,1,now())`;
    return row;
  }
  async update(p: Row) {
    const [changed] = await this.sql.$queryRaw<
      Row[]
    >`UPDATE professional_network.feed_post SET body=${p.body},visibility=${p.visibility},state=${p.state},content_version=${p.content_version}::int,
 version=version+1,updated_at=clock_timestamp(),pinned=CASE WHEN ${p.state}='active' THEN pinned ELSE false END,
 archived_at=CASE WHEN ${p.state}='archived' THEN clock_timestamp() END,
 deleted_at=CASE WHEN ${p.state}='deleted' THEN clock_timestamp() END
 WHERE id=${p.id}::uuid AND author_kind=${p.author_kind} AND author_id=${p.author_id}::uuid AND version=${p.version}
 AND (state<>'deleted' OR deleted_at>clock_timestamp()-make_interval(hours=>${limits.recoveryDays * 24}::int))
 RETURNING *`;
    if (!changed) throw new IdentityError('STATE_CONFLICT');
    return changed;
  }
  async record(p: Row, action: string, employee?: string) {
    await this.sql
      .$executeRaw`INSERT INTO professional_network.feed_audit(post_id,version,actor_kind,actor_id,employee_id,action,created_at) VALUES (${p.id}::uuid,${p.version}::int,${p.author_kind},${p.author_id}::uuid,${employee ?? null}::uuid,${action},now())`;
    await this.sql
      .$executeRaw`INSERT INTO professional_network.feed_event(id,post_id,kind,version,created_at) VALUES (${randomUUID()}::uuid,${p.id}::uuid,${action},${p.version}::int,now())`;
  }
}
