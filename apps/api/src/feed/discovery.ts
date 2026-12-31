import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { recheckRequestActor, scopeSnapshot } from './privacy.js';
import { openAudienceOf } from './open-audience.js';
import type { Actor } from '../identity/actor.js';
import { limits, present, type Row } from './contracts.js';
import { deny, type Criteria, type Scope } from './privacy.js';
import type { FeedService } from './service.js';
import type { FeedRepository, Page, Posts } from './repository.js';
import {
  rankSegment,
  ranking,
  fold,
  fresh,
  topics,
  type Candidate,
  type Weights,
} from './ranking.js';
import { type Control, type Filters, pageRequest, refreshRequest } from './discovery-contract.js';
import {
  feedback,
  feedbackReceipt,
  lockDiscovery,
  preferences,
  settings,
  updateSettings,
} from './discovery-store.js';

import {
  before,
  checkpoint,
  edge,
  packPlan,
  planItems,
  resume,
  type CursorState,
  type Item,
} from './discovery-cursor.js';

type Metadata = {
  authorName?: string;
  names?: string[];
  technologies?: string[];
  skills?: string[];
  language?: string;
  topics?: string[];
  followedProject?: boolean;
};
export interface DiscoveryMetadata {
  // Only authorized eligible candidates are passed. The adapter must recheck linked/profile access.
  describe(viewer: string, posts: readonly string[]): Promise<ReadonlyMap<string, Metadata>>;
  interests(viewer: string): Promise<{ topics: string[]; skills: string[] }>;
}
function mode(f: Filters) {
  return f.view === 'recommended' && !f.query && f.sort === 'relevant';
}
function criteria(f: Filters, owner: string, now: number): Criteria {
  return {
    ...(f.view === 'following' || f.view === 'projects'
      ? { stream: f.view }
      : mode(f)
        ? { stream: 'for-you' }
        : {}),
    hideFor: owner,
    types: f.types,
    authors: f.authors,
    authorKinds: f.authorKinds,
    formats: f.formats,
    from: f.from ?? null,
    to: new Date(Math.min(f.to ? Date.parse(f.to) : Infinity, now + 1)).toISOString(),
  };
}
const rankingPlanRevision = 3;
const topicKey = (tag: string) => (tag ? createHash('sha256').update(tag).digest('hex') : '');
async function assertScope(previous: Scope, current: Scope) {
  if (
    (previous.validUntil !== undefined && previous.validUntil <= Date.now()) ||
    scopeKey(previous) !== scopeKey(current)
  )
    deny('STATE_CONFLICT');
  await openAudienceOf(previous)?.verify();
}
function scopeKey(scope: Scope, filters?: Filters, version?: number) {
  const context = scopeSnapshot(scope);
  return createHash('sha256')
    .update(
      JSON.stringify(
        version === undefined
          ? [context, filters]
          : [context, filters, version, rankingPlanRevision],
      ),
    )
    .digest('hex');
}
/** The keyset position a bounded read stopped at. */
const resumed = (point: { date: Date; id: string; score?: number }) => ({
  at: point.date.toISOString(),
  id: point.id,
  ...(point.score === undefined ? {} : { score: point.score }),
});
type Quality = {
  post_id: string;
  reactions: number;
  comments: number;
};
async function quality(posts: Posts, owner: string, scope: Scope, ids: string[]) {
  if (!ids.length) return [];
  // Counts include only people this viewer may see.
  await posts.admitActors(scope, ids);
  return posts.sql.$queryRaw<Quality[]>`
 WITH RECURSIVE targets AS (SELECT value::uuid id FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)),
 hidden AS (
   SELECT c.id FROM professional_network.feed_comment c JOIN targets t ON t.id=c.post_id WHERE c.hidden
   UNION SELECT c.id FROM professional_network.feed_comment c JOIN hidden h ON h.id=c.parent_id JOIN targets t ON t.id=c.post_id
 ), comments AS (
   SELECT c.post_id,count(*)::int AS n
   FROM professional_network.feed_comment c JOIN targets t ON t.id=c.post_id
   WHERE NOT EXISTS(SELECT 1 FROM hidden h WHERE h.id=c.id)
     AND ((c.actor_kind='person' AND (c.actor_id=${owner}::uuid OR ${JSON.stringify(scope.publicAuthors)}::jsonb ? c.actor_id::text))
       OR (c.actor_kind='office' AND ${JSON.stringify(scope.offices)}::jsonb ? c.actor_id::text))
   GROUP BY c.post_id
 ), reactions AS (
   SELECT r.post_id,count(*)::int AS n
   FROM professional_network.feed_post_reaction r JOIN targets t ON t.id=r.post_id
   WHERE (r.actor_kind='person' AND (r.actor_id=${owner}::uuid OR ${JSON.stringify(scope.publicAuthors)}::jsonb ? r.actor_id::text))
       OR (r.actor_kind='office' AND ${JSON.stringify(scope.offices)}::jsonb ? r.actor_id::text)
   GROUP BY r.post_id
 )
 SELECT t.id post_id,coalesce(r.n,0) reactions,coalesce(c.n,0) comments
 FROM targets t LEFT JOIN reactions r ON r.post_id=t.id LEFT JOIN comments c ON c.post_id=t.id`;
}
function words(query: string) {
  return fold(query)
    .split(' ')
    .map((term) => term.replace(/^[#@]/, ''))
    .filter(Boolean);
}
function match(p: Row, meta: Metadata, f: Filters) {
  const tags = [...topics(p.body), ...(meta.topics ?? []).map(fold)];
  const any = (requested: string[], values: string[]) =>
    !requested.length || requested.some((x) => values.includes(fold(x)));
  const terms = words(f.query);
  const extra = [
    ...(meta.names ?? []),
    ...(meta.authorName ? [meta.authorName] : []),
    ...(meta.technologies ?? []),
    ...(meta.skills ?? []),
    ...tags,
  ].map(fold);
  const text = fold(p.body),
    names = [...(meta.names ?? []), ...(meta.authorName ? [meta.authorName] : [])].map(fold);
  const matches = terms.every((x) => text.includes(x) || extra.some((y) => y.includes(x)));
  return {
    matches:
      matches &&
      any(f.topics, tags) &&
      any(f.technologies, (meta.technologies ?? []).map(fold)) &&
      any(f.languages, meta.language ? [fold(meta.language)] : []),
    relevance: terms.reduce(
      (sum, x) =>
        sum +
        (text.includes(x) ? 1 : 0) +
        (tags.includes(x) ? 2 : 0) +
        (names.some((n) => n.startsWith(x)) ? 3 : 0),
      0,
    ),
    tags,
  };
}
export class DiscoveryService {
  constructor(
    private readonly repo: Pick<FeedRepository, 'transaction'>,
    private readonly feed: Pick<FeedService, 'discoveryScope'>,
    private readonly metadata?: DiscoveryMetadata,
    private readonly clock = Date.now,
    private readonly algorithm: { version: number; weights: Weights } = ranking,
  ) {}
  private async describe(owner: string, rows: Row[]) {
    return (
      (rows.length
        ? await this.metadata?.describe(
            owner,
            rows.map((p) => p.id),
          )
        : undefined) ?? new Map<string, Metadata>()
    );
  }
  private dbFilters(f: Filters): Criteria {
    return this.metadata ? {} : { words: words(f.query), topics: f.topics.map(fold) };
  }
  private async ranked(
    posts: Posts,
    owner: string,
    scope: Scope,
    f: Filters,
    candidates: Row[],
    state: CursorState,
    clock: number,
  ) {
    const now = state.at;
    const meta = await this.describe(owner, candidates);
    const matching = candidates
      .map((p) => {
        const m = meta.get(p.id) ?? {};
        return { p, m, match: match(p, m, f) };
      })
      .filter((x) => x.match.matches);
    if (!matching.length) return [];
    const counts = await quality(
      posts,
      owner,
      scope,
      matching.map((x) => x.p.id),
    );
    const stats = new Map(counts.map((x) => [x.post_id, x]));
    const prefs = await preferences(posts.sql, owner);
    const reset = Number(
      prefs.find((x) => x.kind === 'history' && x.subject.startsWith('reset:'))?.subject.slice(6) ??
        0,
    );
    const interests = (await this.metadata?.interests(owner)) ?? { topics: [], skills: [] };
    const focused = new Set(interests.topics.map(fold)),
      skills = new Set(interests.skills.map(fold));
    const weights = new Map(prefs.map((r) => [r.kind + ':' + r.subject, r.weight]));
    const subjects = [
      ...new Set(
        matching.flatMap(({ p, match }) => [
          'type:' + p.primary_kind,
          ...match.tags.map((tag) => 'topic:' + tag),
        ]),
      ),
    ];
    const feedback = await posts.rankingSignals(owner, scope, subjects, clock, reset);
    const signals = new Map(feedback.map(({ subject, strength }) => [subject, strength]));
    const negative = new Map(feedback.map((row) => [row.subject, row.negative]));
    const positive = new Map(feedback.map((row) => [row.subject, row.positive]));
    const following = new Set(scope.following),
      connections = new Set(scope.connections),
      followedOffices = new Set(scope.followedOffices);
    const topicHashes = new Map<string, string>();
    const input: Candidate[] = matching.map(({ p, m, match }) => {
      const q = stats.get(p.id);
      const primaryTag = match.tags[0];
      // Continuations need equality for diversity, not private hashtag text.
      if (primaryTag && !topicHashes.has(primaryTag))
        topicHashes.set(primaryTag, topicKey(primaryTag));
      const topic = primaryTag ? topicHashes.get(primaryTag)! : '';
      const subjects = ['type:' + p.primary_kind, ...match.tags.map((tag) => 'topic:' + tag)];
      const weight = (values: Map<string, number>) =>
        subjects.reduce((sum, subject) => sum + (values.get(subject) ?? 0), 0);
      return {
        id: p.id,
        author: p.author_kind + ':' + p.author_id,
        topic,
        type: p.primary_kind,
        created: +p.created_at,
        reactions: q?.reactions ?? 0,
        comments: q?.comments ?? 0,
        following:
          p.author_kind === 'person'
            ? following.has(p.author_id)
            : followedOffices.has(p.author_id),
        connection: p.author_kind === 'person' && connections.has(p.author_id),
        project: !!m.followedProject,
        interest: match.tags.some((t) => focused.has(t)),
        skills: !!m.skills?.some((s) => skills.has(fold(s))),
        preference: weight(weights) + weight(positive),
        negative: weight(negative),
        learned:
          Math.max(0, ...match.tags.map((tag) => signals.get('topic:' + tag) ?? 0)) +
          ranking.learnedTypeShare * (signals.get('type:' + p.primary_kind) ?? 0),
      };
    });

    return rankSegment(input, now, {
      weights: this.algorithm.weights,
      offset: state.picked ?? 0,
      prior: state.tail ?? [],
    }).map(({ id, reasons, author, topic }) => ({ id, reasons, author, topic }));
  }
  private async *scan(posts: Posts, owner: string, scope: Scope, where: Criteria) {
    let point: ReturnType<typeof before> = null;
    for (;;) {
      const rows = await posts.read(
        owner,
        scope,
        null,
        point,
        ranking.candidates,
        undefined,
        where,
      );
      if (rows.length) yield rows;
      if (rows.resume) point = rows.resume;
      else if (rows.length < ranking.candidates) break;
      else point = before(edge(rows.at(-1)!));
    }
  }
  private async ordered(
    posts: Posts,
    owner: string,
    scope: Scope,
    f: Filters,
    where: Criteria,
    state: CursorState,
    size: number,
  ): Promise<Page> {
    const order =
      f.sort === 'reactions' || f.sort === 'discussed'
        ? f.sort
        : f.sort === 'relevant' && words(f.query).length
          ? 'relevance'
          : undefined;
    if (!this.metadata) {
      if (f.technologies.length || f.languages.length) return [];
      return posts.read(owner, scope, null, before(state.edge), size + 1, undefined, {
        ...where,
        ...this.dbFilters(f),
        ...(order ? { order } : {}),
        ...(order && state.edge?.score !== undefined ? { scoreBefore: state.edge.score } : {}),
      });
    }
    const result: (Row & { order_score: number })[] = [];
    const compare = (a: number, ad: string, ai: string, b: number, bd: string, bi: string) =>
      b - a || bd.localeCompare(ad) || bi.localeCompare(ai);
    const bounds =
      !order && state.edge ? { to: new Date(+new Date(state.edge.at) + 1).toISOString() } : {};
    for await (const rows of this.scan(posts, owner, scope, { ...where, ...bounds })) {
      const meta = await this.describe(owner, rows);
      const matching = rows
        .map((p) => ({ p, m: match(p, meta.get(p.id) ?? {}, f) }))
        .filter((x) => x.m.matches);
      const counts =
        order === 'reactions' || order === 'discussed'
          ? await quality(
              posts,
              owner,
              scope,
              matching.map(({ p }) => p.id),
            )
          : [];
      const stats = new Map(
        counts.map((row) => [row.post_id, order === 'reactions' ? row.reactions : row.comments]),
      );
      for (const { p, m } of matching) {
        const score =
          order === 'relevance'
            ? m.relevance + fresh(+p.created_at, state.at) * 0.5
            : (stats.get(p.id) ?? 0);
        if (
          !state.edge ||
          compare(
            score,
            p.created_at.toISOString(),
            p.id,
            state.edge.score ?? 0,
            state.edge.at,
            state.edge.id,
          ) > 0
        )
          result.push({ ...p, order_score: score });
      }
      result.sort((a, b) =>
        compare(
          a.order_score,
          a.created_at.toISOString(),
          a.id,
          b.order_score,
          b.created_at.toISOString(),
          b.id,
        ),
      );
      result.length = Math.min(result.length, size + 1);
      if (!order && result.length > size) break;
    }
    return result;
  }
  async page(actor: Actor, input: z.infer<typeof pageRequest>, retain = true) {
    const f = input.filters,
      personalized = mode(f);
    const { owner, scope } = await this.feed.discoveryScope(actor, personalized);
    if (f.view === 'projects' && !scope.eligibleProjects) deny('DEPENDENCY_UNAVAILABLE');
    const now = this.clock(),
      size = input.weak ? limits.weakPage : limits.page;
    const version = personalized ? this.algorithm.version : undefined;
    const key = scopeKey(scope, f, version);
    return this.repo.transaction(async (posts) => {
      // Serialize retries of the same checkpoint across API instances.
      if (input.cursor)
        await posts.sql
          .$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${input.cursor},11))`;
      const state: CursorState = input.cursor
        ? await resume(posts.sql, owner, key, input.cursor, now)
        : { at: now };
      const where = criteria(f, owner, state.at);
      if (!input.cursor && input.anchor) {
        const [anchor] = await posts.read(owner, scope, input.anchor, null, 1, undefined, where);
        if (anchor) {
          const later = new Date(+anchor.created_at + 1).toISOString();
          where.to = later;
          state.at = Math.min(state.at, +anchor.created_at);
        }
      }
      const start = { ...state };
      const result: { row: Row; reasons: Item['reasons']; topic?: string }[] = [];
      const deliveredTail = (rows: typeof result) =>
        [
          ...(state.tail ?? []),
          ...rows.map(({ row, topic }) => ({
            author: row.author_kind + ':' + row.author_id,
            topic: topic ?? '',
          })),
        ].slice(-ranking.topicRun);
      let more: boolean;
      if (personalized) {
        let packed = state.plan
          ? ((await resume(posts.sql, owner, key + ':plan', state.plan, now, true)).packed ?? '')
          : '';
        const candidateWhere = { ...where, ...this.dbFilters(f) };
        let currentPlan: Map<string, { row: Row; topic: string }> | undefined;
        more = false;
        while (result.length <= size) {
          const chunk = planItems(packed, state.position ?? 0, size + 1 - result.length);
          if (!chunk.length) {
            if (state.exhausted) break;
            if (result.length === size && !this.metadata) {
              // A full page only needs to know whether another eligible segment
              // exists. Plan that segment on demand rather than delaying delivery.
              more = false;
              if (!f.technologies.length && !f.languages.length) {
                const next = await posts.read(
                  owner,
                  scope,
                  null,
                  before(state.edge),
                  1,
                  undefined,
                  candidateWhere,
                );
                more = next.length > 0 || !!next.resume;
              }
              delete state.plan;
              delete state.position;
              break;
            }
            const capacity = ranking.candidates * ranking.retrievalBatches;
            // The existing 1,000-row cap applies to the entire plan. One
            // read avoids repeating authorization and ordering for its halves.
            const candidates = await posts.read(
              owner,
              scope,
              null,
              before(state.edge),
              capacity,
              undefined,
              candidateWhere,
            );
            if (candidates.resume) state.edge = resumed(candidates.resume);
            else if (candidates.length) state.edge = edge(candidates.at(-1)!);
            state.exhausted = !candidates.resume && candidates.length < capacity;
            const chosen = await this.ranked(
              posts,
              owner,
              scope,
              f,
              candidates,
              {
                ...state,
                tail: deliveredTail(result),
                picked: (state.picked ?? 0) + result.length,
              },
              now,
            );
            if (!chosen.length) continue;
            const byId = new Map(candidates.map((row) => [row.id, row]));
            currentPlan = new Map(
              chosen.map(({ id, topic }) => [id, { row: byId.get(id)!, topic }]),
            );
            packed = packPlan(chosen);
            state.position = 0;
            if (retain)
              state.plan = await checkpoint(
                posts.sql,
                owner,
                key + ':plan',
                { at: state.at, packed },
                now,
                input.cursor,
              );
            continue;
          }
          let byId = currentPlan;
          if (!byId) {
            const rows = await posts.read(
              owner,
              scope,
              null,
              null,
              chunk.length,
              chunk.map(({ id }) => id),
              where,
            );
            const meta = await this.describe(owner, rows);
            byId = new Map(
              rows.flatMap((row) => {
                const matching = match(row, meta.get(row.id) ?? {}, f);
                return matching.matches
                  ? [[row.id, { row, topic: topicKey(matching.tags[0] ?? '') }] as const]
                  : [];
              }),
            );
          }
          for (const entry of chunk) {
            const eligible = byId.get(entry.id);
            if (eligible && result.length === size) {
              more = true;
              break;
            }
            state.position = (state.position ?? 0) + 1;
            if (eligible) result.push({ ...eligible, reasons: entry.reasons });
          }
          if (more) break;
        }
      } else {
        const sorted =
          f.sort === 'reactions' || f.sort === 'discussed' || (f.sort === 'relevant' && !!f.query);
        const rows = await this.ordered(
          posts,
          owner,
          scope,
          f,
          sorted ? { ...where, excluded: state.recent ?? [] } : where,
          state,
          size,
        );
        if (sorted)
          state.recent = [
            ...(state.recent ?? []),
            ...rows.slice(0, size).map((row) => row.id),
          ].slice(-ranking.window);
        for (const row of rows.slice(0, size)) result.push({ row, reasons: [] });
        const resume = 'resume' in rows ? rows.resume : undefined;
        more = rows.length > size || !!resume;
        if (rows.length > size) state.edge = edge(rows[size - 1]!, rows[size - 1]!.order_score);
        else if (resume) state.edge = resumed(resume);
      }
      const allowed =
        personalized && result.length
          ? new Map(
              (
                await posts.read(
                  owner,
                  scope,
                  null,
                  null,
                  result.length,
                  result.map(({ row }) => row.id),
                  { ...where, lockSelected: true },
                )
              ).map((row) => [row.id, row]),
            )
          : null;
      let delivered = result;
      if (allowed) {
        const meta = await this.describe(owner, [...allowed.values()]);
        delivered = result.flatMap(({ row, reasons }) => {
          const current = allowed.get(row.id);
          if (!current || current.version !== row.version) deny('STATE_CONFLICT');
          const matching = match(current, meta.get(current.id) ?? {}, f);
          if (!matching.matches) deny('STATE_CONFLICT');
          return [{ row: current, reasons, topic: topicKey(matching.tags[0] ?? '') }];
        });
      }
      if (personalized) {
        state.tail = deliveredTail(delivered);
        state.picked = (state.picked ?? 0) + delivered.length;
      }
      if (!allowed) await posts.assertCurrent(delivered.map(({ row }) => row));
      const pageCursor =
        retain && result.length
          ? (input.cursor ?? (await checkpoint(posts.sql, owner, key, start, now)))
          : null;
      const cursor =
        retain && more ? await checkpoint(posts.sql, owner, key, state, now, input.cursor) : null;
      const current = await this.feed.discoveryScope(actor, personalized);
      await assertScope(scope, current.scope);
      await recheckRequestActor(actor);
      return {
        pageCursor,
        items: delivered.map(({ row, reasons }) => ({
          ...present(row),
          reasons,
        })),
        cursor,
        asOf: new Date(state.at).toISOString(),
        freshForMs: ranking.fresh,
        windowLimit: ranking.window,
      };
    });
  }
  async refresh(actor: Actor, input: z.infer<typeof refreshRequest>) {
    const f = input.filters,
      { owner, scope } = await this.feed.discoveryScope(actor, mode(f));
    if (f.view === 'projects' && !scope.eligibleProjects) deny('DEPENDENCY_UNAVAILABLE');
    const where = { ...criteria(f, owner, this.clock()), ...this.dbFilters(f) };
    return this.repo.transaction(async (posts) => {
      const matchRows = async (rows: Row[]) => {
        if (!this.metadata && (f.languages.length || f.technologies.length)) return [];
        if (!this.metadata) return rows;
        const meta = await this.describe(owner, rows);
        return rows.filter((p) => match(p, meta.get(p.id) ?? {}, f).matches);
      };
      const loaded = input.loaded.length
        ? await matchRows(
            await posts.read(owner, scope, null, null, input.loaded.length, input.loaded, where),
          )
        : [];
      const freshWhere = { ...where, after: input.since, excluded: input.loaded };
      const pending: Row[] = [];
      // True when a bounded read could not look at everything newer.
      let more = false;
      if (this.metadata) {
        for await (const rows of this.scan(posts, owner, scope, freshWhere)) {
          pending.push(...(await matchRows(rows)).slice(0, ranking.window + 1 - pending.length));
          if (pending.length > ranking.window) break;
        }
      } else if (!f.technologies.length && !f.languages.length) {
        const newer = await posts.read(
          owner,
          scope,
          null,
          null,
          ranking.window + 1,
          undefined,
          freshWhere,
        );
        more = !!newer.resume;
        pending.push(...newer);
      }
      await posts.assertCurrent([...loaded, ...pending]);
      const current = await this.feed.discoveryScope(actor, mode(f));
      await assertScope(scope, current.scope);
      await recheckRequestActor(actor);
      return {
        eligible: loaded.map((p) => p.id),
        pending: Math.min(ranking.window, pending.length),
        capped: more || pending.length > ranking.window,
      };
    });
  }
  async suggestions(actor: Actor, f: Filters) {
    if (Array.from(fold(f.query)).length < 2) {
      await this.feed.discoveryScope(actor);
      return { items: [], authors: [] };
    }
    const page = await this.page(actor, { filters: f, weak: true }, false);
    const term = fold(f.query).replace(/^#/, '');
    const suggestionsFrom = (texts: string[]) =>
      [...new Set(texts.flatMap(topics).filter((value) => value.includes(term)))].slice(0, 8);
    if (!this.metadata || !page.items.length)
      return { items: suggestionsFrom(page.items.map((post) => post.text)), authors: [] };
    const { owner, scope } = await this.feed.discoveryScope(actor);
    return this.repo.transaction(async (posts) => {
      const rows = await posts.read(
        owner,
        scope,
        null,
        null,
        page.items.length,
        page.items.map((p) => p.id),
        { ...criteria(f, owner, this.clock()), lockSelected: true },
      );
      const versions = new Map(page.items.map((item) => [item.id, item.version]));
      if (rows.length !== versions.size || rows.some((row) => versions.get(row.id) !== row.version))
        deny('STATE_CONFLICT');
      const meta = await this.describe(owner, rows);
      const current = await this.feed.discoveryScope(actor);
      await assertScope(scope, current.scope);
      await recheckRequestActor(actor);
      const names = new Map<string, string>();
      for (const row of rows) {
        const name = meta.get(row.id)?.authorName;
        if (name && fold(name).includes(term.replace(/^@/, ''))) names.set(row.author_id, name);
      }
      return {
        items: suggestionsFrom(rows.map((row) => row.body)),
        authors: [...names].map(([id, name]) => ({ id, name })),
      };
    });
  }

  async settings(actor: Actor) {
    const { owner, scope } = await this.feed.discoveryScope(actor);
    return this.repo.transaction(async ({ sql }) => {
      const result = await settings(sql, owner);
      await assertScope(scope, (await this.feed.discoveryScope(actor)).scope);
      await recheckRequestActor(actor);
      return result;
    });
  }
  async control(actor: Actor, c: Control) {
    const { owner, scope } = await this.feed.discoveryScope(actor);
    return this.repo.transaction(async (posts) => {
      await lockDiscovery(posts.sql, owner);
      const current = await this.feed.discoveryScope(actor);
      await assertScope(scope, current.scope);
      const apply = async () => {
        if (c.action === 'feedback' || c.action === 'undo') {
          const id =
            c.action === 'feedback'
              ? c.post
              : (await feedbackReceipt(posts.sql, owner, c.request))?.post_id;
          if (
            !id ||
            !(
              await posts.read(owner, current.scope, id, null, 1, [id], {
                lockSelected: true,
              })
            ).length
          )
            deny('NOT_FOUND');
          return feedback(posts.sql, owner, c);
        }
        await updateSettings(posts.sql, owner, c);
        return settings(posts.sql, owner);
      };
      const result = await apply();
      await assertScope(scope, (await this.feed.discoveryScope(actor)).scope);
      await recheckRequestActor(actor);
      return result;
    });
  }
  async sweep() {
    return this.repo.transaction(async ({ sql }) => {
      const searches =
        await sql.$executeRaw`DELETE FROM professional_network.feed_search WHERE created_at<=clock_timestamp()-interval '30 days'`;
      const receipts =
        await sql.$executeRaw`DELETE FROM professional_network.feed_feedback_receipt WHERE created_at<=clock_timestamp()-interval '30 days'`;
      const cursors =
        await sql.$executeRaw`DELETE FROM professional_network.feed_cursor WHERE id IN (
          SELECT id FROM professional_network.feed_cursor WHERE expires_at<=clock_timestamp()
          ORDER BY expires_at LIMIT 1024 FOR UPDATE SKIP LOCKED
        )`;
      return { searches, receipts, cursors };
    });
  }
}
