/** @jest-environment ./apps/api/test/feed/memory.mjs */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Posts, type Sql } from './repository.js';
import { FeedService } from './service.js';
import { type AudienceResolver } from './contracts.js';
import { DiscoveryService } from './discovery.js';
import { FeedPrivacy, type Scope } from './privacy.js';
import { packPlan, planItems, type Item } from './discovery-cursor.js';
import { pageRequest, refreshRequest } from './discovery-contract.js';
import { decayed, fresh, rank, ranking, type Candidate } from './ranking.js';

// Every relationship snapshot must say who is blocked; these fixtures block nobody.
const noBlocks = { blockedPeople: [] as string[], blockedOffices: [] as string[] };
declare function createFeedDatabase(): MemoryDatabase;
type Connection = {
  query: (sql: string, args?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>;
};
interface MemoryDatabase extends Connection {
  exec: (sql: string) => Promise<unknown>;
  transaction<T>(fn: (conn: Connection) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
function adapter(conn: Connection, measured?: () => void): Sql {
  const run = (strings: TemplateStringsArray, args: unknown[]) => {
    measured?.();
    return conn.query(
      strings.reduce((sql, s, i) => sql + (i ? '$' + i : '') + s, ''),
      args,
    );
  };
  return {
    async $queryRaw<T>(strings: TemplateStringsArray, ...args: unknown[]) {
      return (await run(strings, args)).rows as T;
    },
    async $executeRaw(strings, ...args) {
      return (await run(strings, args)).affectedRows ?? 0;
    },
  };
}

const now = Date.parse('2026-12-28T12:00:00Z');
const candidate = (i: number, bucket = i % 3): Candidate => ({
  id: String(i),
  author: String(i % 13),
  topic: String(i % 17),
  type: 'text',
  created: now - i,
  following: bucket === 0,
  connection: false,
  project: false,
  interest: false,
  skills: bucket === 1,
  preference: 0,
  negative: 0,
  learned: 0,
  reactions: 0,
  comments: 0,
});

test('deterministic 70/20/10 mix when inventory permits, with bounded cold-start fallback', () => {
  const pool = Array.from({ length: 300 }, (_, i) => candidate(i));
  const actual = rank(pool, now);
  expect(actual.map((p) => p.bucket)).toEqual(
    Array.from({ length: 10 }, () => ranking.distribution).flat(),
  );
  expect(rank([...pool].reverse(), now)).toEqual(actual);
  expect(new Set(actual.map((p) => p.id)).size).toBe(100);
  const cold = rank([candidate(0, 2), candidate(0, 2), candidate(1, 2)], now);
  expect(cold.map((p) => p.reasons)).toEqual([['Discovery'], ['Discovery']]);
});

test('author and topic variety persists across a page boundary', () => {
  const common = Array.from({ length: 25 }, (_, i) => ({
    ...candidate(i, 0),
    author: 'one',
    topic: 'common',
  }));
  const alternatives = Array.from({ length: 25 }, (_, i) => candidate(i + 30, 0));
  const actual = rank([...common, ...alternatives], now);
  for (let i = 0; i < 30; i++) {
    expect(new Set(actual.slice(i, i + 3).map((p) => p.author)).size).toBeGreaterThan(1);
    expect(new Set(actual.slice(i, i + 4).map((p) => p.topic)).size).toBeGreaterThan(1);
  }
});

test('freshness and learning decay, explicit preference outweighs raw popularity', () => {
  expect(fresh(now - ranking.freshHalfLife, now)).toBe(0.5);
  expect(decayed(1, ranking.learnedHalfLife)).toBe(0.5);
  expect(decayed(1, ranking.signalRetention + 1)).toBe(0);
  const popular = { ...candidate(0, 2), reactions: 1e9, comments: 1e9 };
  const explicit = { ...candidate(1, 2), preference: 1 };
  const [first, second] = rank([popular, explicit], now);
  expect(first?.reasons).toEqual(['Interest']);
  expect(second?.score).toBeLessThanOrEqual(ranking.weights.fresh + ranking.weights.engagement);
});

const actor = () => ({ kind: 'active', intent: 'USER', accountId: randomUUID() }) as const;
describe('discovery on the Feed migration chain', () => {
  let db: MemoryDatabase;
  let statements = 0;
  const owner = actor(),
    viewer = actor(),
    stranger = actor();
  let blocked = false;
  let hasFollow = true;
  const relationships: AudienceResolver = {
    eligible: async (id) => ({
      ...noBlocks,
      publicAuthors: [owner.accountId, viewer.accountId],
      connections: [],
      following: id === viewer.accountId && hasFollow ? [owner.accountId] : [],
      offices: [],
      followedOffices: [],
      memberships: [],
      eligibleProjects: [],
      blockedPeople: id === viewer.accountId && blocked ? [owner.accountId] : [],
    }),
  };
  const repo = {
    transaction: <T>(work: (posts: Posts) => Promise<T>) =>
      db.transaction(async (conn) => {
        await conn.query('SET LOCAL ROLE mdz_api_professional_network');
        return work(new Posts(adapter(conn, () => statements++)));
      }),
  };
  const feed = new FeedService(repo, relationships);
  const time = () => now;
  const service = new DiscoveryService(
    repo,
    feed,
    {
      async interests() {
        return { topics: ['backend'], skills: ['typescript'] };
      },
      async describe(_viewer, ids) {
        return new Map(
          ids.map((id) => [id, { language: 'hy', names: ['Aram'], technologies: ['PostgreSQL'] }]),
        );
      },
    },
    time,
  );
  const page = (patch = {}, cursor?: string, weak = false) =>
    service.page(viewer, pageRequest.parse({ filters: patch, cursor, weak }));
  const add = async (text: string, age: number, visibility = 'Public') => {
    const id = randomUUID();
    await db.query(
      `INSERT INTO professional_network.feed_post
      (id,author_kind,author_id,body,primary_kind,visibility,comments,downloads,state,version,content_version,pinned,updated_at,created_at)
      VALUES ($1,'person',$2,$3,'text',$4,'Everyone',false,'active',1,1,true,$5,$6)`,
      [
        id,
        owner.accountId,
        text,
        visibility,
        new Date(now).toISOString(),
        new Date(now - age).toISOString(),
      ],
    );
    return id;
  };
  beforeAll(async () => {
    db = createFeedDatabase();
    await db.exec(
      'CREATE ROLE mdz_owner_professional_network; CREATE ROLE mdz_api_professional_network; CREATE SCHEMA professional_network AUTHORIZATION mdz_owner_professional_network; GRANT USAGE ON SCHEMA professional_network TO mdz_api_professional_network;',
    );
    for (const file of [
      '20261208000100_professional_profile',
      '20261227000100_network_feed',
      '20261227000200_feed_engagement',
      '20261228000100_feed_media',
      '20261228000200_feed_drafts',
      '20261228000300_feed_poll_authorization',
      '20261228000400_feed_discovery',
      '20261228000500_feed_continuation',
    ]) {
      await db.exec(
        readFileSync(join(__dirname, '../../prisma/migrations', file, 'migration.sql'), 'utf8'),
      );
    }
    for (let i = 1; i <= 13; i++)
      await add('Համակարգ backend система Cafe\u0301 #Backend ' + i, i * 1000);
    await add('Private backend', 200, 'Only Me');
    await add('Followers only', 250, 'Followers');
  }, 30000);
  afterAll(async () => db?.close());

  test('normalizes multilingual search, intersects filter groups and keeps stable cursors', async () => {
    const filter = {
      query: 'համակարգ BACKEND СИСТЕМА CAFÉ @aram',
      topics: ['other', 'backend'],
      languages: ['hy'],
      technologies: ['postgresql'],
      formats: ['text'],
      sort: 'latest',
      from: new Date(now - 13000).toISOString(),
      to: new Date(now - 1000).toISOString(),
    };
    const first = await page(filter);
    expect(first.items).toHaveLength(10);
    expect(first.items[0]?.text).toMatch(/ 2$/);
    expect(first.cursor).toBeTruthy();
    const next = await page(filter, first.cursor!);
    expect(next.items.map((p) => p.text.split(' ').at(-1))).toEqual(['12', '13']);
    expect(await page(filter, first.cursor!)).toEqual(next);
    expect((await page(filter, undefined, true)).items).toHaveLength(5);
    expect((await page({ ...filter, authorKinds: ['office'] })).items).toEqual([]);
    expect(
      (await service.suggestions(viewer, pageRequest.parse({ filters: { query: 'back' } }).filters))
        .items,
    ).toContain('backend');
    await expect(
      service.page(stranger, pageRequest.parse({ filters: filter, cursor: first.cursor })),
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
  });

  test('cursor invalidates on blocking and follower access changes, fallback is own-content only', async () => {
    const filter = { view: 'following' };
    const first = await page(filter);
    expect(first.items[0]?.text).toBe('Followers only');
    expect(first.cursor).toBeTruthy();
    hasFollow = false;
    try {
      await expect(page(filter, first.cursor!)).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
      expect((await page(filter)).items).toEqual([]);
    } finally {
      hasFollow = true;
    }
    blocked = true;
    try {
      expect((await page({ query: 'backend' })).items).toEqual([]);
    } finally {
      blocked = false;
    }
    const closed = new DiscoveryService(repo, new FeedService(repo), undefined, time);
    expect(
      (await closed.page(viewer, pageRequest.parse({ filters: { view: 'latest' } }))).items,
    ).toEqual([]);
    await expect(
      closed.page({ kind: 'inactive' }, pageRequest.parse({ filters: {} })),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('restrictions on the read action apply to every discovery surface', async () => {
    const denied = new DiscoveryService(
      repo,
      new FeedService(repo, {
        eligible: async (id) => ({
          ...(await relationships.eligible(id)),
          status: 'restricted',
          denied: ['read'],
        }),
      }),
      undefined,
      time,
    );
    await expect(
      denied.page(viewer, pageRequest.parse({ filters: { view: 'latest' } })),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      denied.suggestions(viewer, pageRequest.parse({ filters: { query: 'a' } }).filters),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(denied.settings(viewer)).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  test('eligible refresh is scoped without altering the current page snapshot', async () => {
    const initial = await page({ view: 'latest' });
    const id = await add('Fresh public discovery', 100);
    await add('Fresh private discovery', 90, 'Only Me');
    const refresh = await service.refresh(
      viewer,
      refreshRequest.parse({
        filters: { view: 'latest', query: 'discovery' },
        since: new Date(now - 150).toISOString(),
        loaded: initial.items.map((p) => p.id),
      }),
    );
    expect(refresh).toEqual({ eligible: [], pending: 1, capped: false });
    expect(initial.items.some((p) => p.id === id)).toBe(false);
    expect((await page({ view: 'latest' })).items[0]?.id).toBe(id);
  });

  test('private preferences and bounded history, clear, disable, and expiration', async () => {
    await service.control(viewer, {
      action: 'preference',
      kind: 'topic',
      subject: 'Backend',
      weight: 1,
    });
    expect((await service.settings(viewer)).preferences).toEqual([
      { kind: 'topic', subject: 'backend', weight: 1 },
    ]);
    for (let i = 0; i < 22; i++) {
      await service.control(viewer, { action: 'search', term: 'search ' + i });
    }
    expect((await service.settings(viewer)).history).toHaveLength(20);
    expect((await service.settings(stranger)).history).toEqual([]);
    await service.control(viewer, { action: 'forget', term: 'search 21' });
    expect((await service.settings(viewer)).history).toHaveLength(19);
    await db.query(
      "UPDATE professional_network.feed_search SET created_at=clock_timestamp()-interval '31 days'",
    );
    expect((await service.sweep()).searches).toBe(19);
    await service.control(viewer, { action: 'history', enabled: false });
    await service.control(viewer, { action: 'search', term: 'private search' });
    expect(await service.settings(viewer)).toMatchObject({ enabled: false, history: [] });
    await service.control(viewer, { action: 'reset' });
    expect(await service.settings(viewer)).toMatchObject({ enabled: false, preferences: [] });
  });

  test('feedback is retry-safe, viewer-private, and expires; reset preserves actual engagement', async () => {
    const post = (await page({ query: 'fresh public' })).items[0]!.id;
    const request = randomUUID();
    const cmd = { action: 'feedback', kind: 'hide', post, request } as const;
    expect(await service.control(viewer, cmd)).toEqual({ request, undo: true });
    expect(await service.control(viewer, cmd)).toEqual({ request, undo: true });
    expect((await page({ query: 'fresh public' })).items).toEqual([]);
    await expect(service.control(stranger, { action: 'undo', request })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await service.control(viewer, { action: 'undo', request })).toEqual({ undone: true });
    expect((await page({ query: 'fresh public' })).items[0]?.id).toBe(post);
    const expired = randomUUID();
    await service.control(viewer, { ...cmd, kind: 'more', request: expired });
    await service.control(viewer, { ...cmd, kind: 'less', request: randomUUID() });
    await service.control(viewer, { ...cmd, kind: 'uninterested', request: randomUUID() });
    await db.query(
      "UPDATE professional_network.feed_feedback_receipt SET created_at=clock_timestamp()-interval '16 seconds' WHERE request_id=$1",
      [expired],
    );
    await expect(
      service.control(viewer, { action: 'undo', request: expired }),
    ).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    await db.query(
      "INSERT INTO professional_network.feed_post_reaction(post_id,actor_kind,actor_id,kind,created_at) VALUES($1,'person',$2,'Like',clock_timestamp())",
      [post, viewer.accountId],
    );
    await service.control(viewer, { action: 'reset' });
    expect(
      (
        await db.query(
          'SELECT post_id FROM professional_network.feed_post_reaction WHERE post_id=$1',
          [post],
        )
      ).rows,
    ).toHaveLength(1);
  });
  test('independent reproduction: a reaction outside the first 1000 influences a current result', async () => {
    const topic = 'phase73outside';
    const source = await add('Historical #' + topic, 10000);
    const target = await add('Current #' + topic, 1);
    await db.query("UPDATE professional_network.feed_post SET primary_kind='article' WHERE id=$1", [
      source,
    ]);
    await db.query(
      `INSERT INTO professional_network.feed_post
      (id,author_kind,author_id,body,primary_kind,visibility,comments,downloads,state,version,content_version,pinned,updated_at,created_at)
      SELECT gen_random_uuid(),'person',$1,'Filler '||i,'text','Public','Everyone',false,'active',1,1,false,
       $2::timestamptz,$2::timestamptz-make_interval(secs=>i/1000.0)
      FROM generate_series(2,5001) g(i)`,
      [owner.accountId, new Date(now).toISOString()],
    );
    const newcomer = actor();
    const rankingFeed = new FeedService(repo, relationships);
    const api = new DiscoveryService(repo, rankingFeed, undefined, time);
    const result = async () =>
      (await api.page(newcomer, pageRequest.parse({ filters: {} }))).items.find(
        (p) => p.id === target,
      );
    try {
      expect((await result())?.reasons).not.toContain('Similar content');
      await db.query(
        "INSERT INTO professional_network.feed_post_reaction(post_id,actor_kind,actor_id,kind,created_at) VALUES ($1,'person',$2,'Like',$3)",
        [source, newcomer.accountId, new Date(now - 1000).toISOString()],
      );
      const after = await result();
      process.stderr.write(
        'Historical reproduction reasons ' + JSON.stringify(after?.reasons) + '\n',
      );
      expect(after?.reasons).toContain('Similar content');
      await db.query('DELETE FROM professional_network.feed_post_reaction WHERE post_id=$1', [
        source,
      ]);
      expect((await result())?.reasons).not.toContain('Similar content');
      const comment = randomUUID();
      await db.query(
        `INSERT INTO professional_network.feed_comment (id,post_id,actor_kind,actor_id,body,hidden,version,updated_at,created_at)
        VALUES($1,$2,'person',$3,'Synthetic reply',false,1,$4,$4)`,
        [comment, source, newcomer.accountId, new Date(now - 1000).toISOString()],
      );
      expect((await result())?.reasons).toContain('Similar content');
      await db.query('DELETE FROM professional_network.feed_comment WHERE id=$1', [comment]);
      expect((await result())?.reasons).not.toContain('Similar content');
      await db.query(
        `INSERT INTO professional_network.feed_repost (id,post_id,actor_kind,actor_id,kind,created_at)
        VALUES(gen_random_uuid(),$1,'person',$2,'simple',$3)`,
        [source, newcomer.accountId, new Date(now - 1000).toISOString()],
      );
      expect((await result())?.reasons).toContain('Similar content');
      await db.query('DELETE FROM professional_network.feed_repost WHERE post_id=$1', [source]);
      expect((await result())?.reasons).not.toContain('Similar content');
      await db.query(
        "DELETE FROM professional_network.feed_post WHERE body LIKE 'Filler %' AND substring(body from '[0-9]+')::int > 600",
      );
      await db.query("UPDATE professional_network.feed_post SET primary_kind='text' WHERE id=$1", [
        source,
      ]);
      await db.query(
        "INSERT INTO professional_network.feed_post_reaction(post_id,actor_kind,actor_id,kind,created_at) VALUES ($1,'person',$2,'Like',$3)",
        [source, newcomer.accountId, new Date(now - 1000).toISOString()],
      );
      expect((await result())?.reasons).toContain('Similar content');
    } finally {
      await db.query(
        "DELETE FROM professional_network.feed_post WHERE id IN ($1,$2) OR body LIKE 'Filler %'",
        [source, target],
      );
    }
  }, 30000);

  test('measures the bounded database discovery path with synthetic rows', async () => {
    const authors = Array.from({ length: 16 }, (_, i) =>
      i === 0 ? owner.accountId : randomUUID(),
    );
    const benchFeed = new FeedService(repo, {
      eligible: async () => ({
        ...noBlocks,
        publicAuthors: authors,
        following: authors.slice(0, 6),
        connections: authors.slice(6, 12),
        offices: [],
        followedOffices: [],
        memberships: [],
        blockedPeople: authors.slice(14),
      }),
    });
    const discovery = new DiscoveryService(repo, benchFeed, undefined, time);
    let prior = 0;
    for (const size of [100, 1000, 10000]) {
      await db.query(
        `INSERT INTO professional_network.feed_post
        (id,author_kind,author_id,body,primary_kind,visibility,comments,downloads,state,version,content_version,pinned,updated_at,created_at)
        SELECT gen_random_uuid(),'person',($3::uuid[])[1+i%16],'Fixture #'||(i%22)||' topic','text',
        CASE WHEN i%9=0 THEN 'Only Me' ELSE 'Public' END,'Everyone',false,'active',1,1,false,
        $4::timestamptz,$4::timestamptz-make_interval(secs => i)
        FROM generate_series($1::int,$2::int) AS g(i)`,
        [prior + 1, size, authors, new Date(now).toISOString()],
      );
      prior = size;
      const read = async (options: unknown) => {
        const before = statements,
          started = performance.now();
        const result = await discovery.page(viewer, pageRequest.parse(options));
        return {
          result,
          time: (performance.now() - started).toFixed(1),
          calls: statements - before,
        };
      };
      const ranked = await read({ filters: {} });
      const search = await read({
        filters: { query: 'fixture', topics: ['4', '5', '6'], sort: 'latest' },
      });
      const next = await read({ filters: {}, cursor: ranked.result.cursor });
      expect(ranked.result.items).toHaveLength(10);
      expect(search.result.items.length).toBeGreaterThan(0);
      expect(new Set([...ranked.result.items, ...next.result.items].map((x) => x.id)).size).toBe(
        20,
      );
      // A cold start may read two batches and persist a plan plus its page checkpoints.
      expect(ranked.calls).toBeLessThanOrEqual(10);
      expect(next.calls).toBeLessThanOrEqual(6);
      process.stderr.write(
        `PGlite | ${size} synthetic rows | ranked ${ranked.time}ms/${ranked.calls} queries | search+filters ${search.time}ms/${search.calls} | cursor ${next.time}ms/${next.calls}\n`,
      );
      if (size === 10000) {
        const latest = await read({ filters: { view: 'latest', sort: 'latest' } });
        const cases = {
          recommended: { filters: {} },
          continuation: { filters: {}, cursor: ranked.result.cursor },
          latest: { filters: { view: 'latest', sort: 'latest' } },
          latestContinuation: {
            filters: { view: 'latest', sort: 'latest' },
            cursor: latest.result.cursor,
          },
          filtered: { filters: { query: 'fixture', topics: ['4', '5', '6'], sort: 'latest' } },
        };
        for (const [name, input] of Object.entries(cases)) {
          const samples: number[] = [];
          let calls = 0;
          for (let iteration = 0; iteration < 23; iteration++) {
            const sample = await read(input);
            expect(sample.result.items.length).toBeGreaterThan(0);
            if (iteration >= 3) {
              samples.push(Number(sample.time));
              calls += sample.calls;
            }
          }
          samples.sort((a, b) => a - b);
          process.stderr.write(
            'Phase 07.3 representative ' +
              JSON.stringify({
                name,
                min: samples[0],
                median: (samples[9]! + samples[10]!) / 2,
                p95: samples[18],
                max: samples[19],
                queries: calls / 20,
                rss: process.memoryUsage().rss,
              }) +
              '\n',
          );
        }
      }
    }
  }, 120000);
  test('continues both streams beyond one thousand and finds sparse older matches globally', async () => {
    const base = new Date(now - 200000).toISOString();
    const rows = await db.query(
      `INSERT INTO professional_network.feed_post
      (id,author_kind,author_id,body,primary_kind,visibility,comments,downloads,state,version,content_version,pinned,updated_at,created_at)
      SELECT gen_random_uuid(),'person',$1,
       'Phase 07.1 roster '||i||CASE WHEN i IN (501,1000,5000,10000) THEN ' Needle ԲԱՌ #Tools' ELSE '' END,
       'text','Public','Everyone',false,'active',1,1,false,$2::timestamptz,$2::timestamptz-make_interval(secs=>i)
       FROM generate_series(1,10000) g(i) RETURNING id,body`,
      [owner.accountId, base],
    );
    const seeded = rows.rows as { id: string; body: string }[];
    const old = seeded.find((p) => p.body.includes('10000 Needle'))!.id;
    const query = { view: 'latest', query: 'needle բառ', topics: ['tools'] };
    const native = () => new DiscoveryService(repo, feed, undefined, time);
    const run = (filters: unknown, cursor?: string | null, instance = native()) =>
      instance.page(viewer, pageRequest.parse({ filters, cursor: cursor ?? undefined }));
    const startSparse = performance.now(),
      sparseQueries = statements;
    const found = await run(query);
    process.stderr.write(
      `Sparse Unicode search: ${(performance.now() - startSparse).toFixed(1)}ms/${statements - sparseQueries} queries\n`,
    );
    expect(found.items.map((x) => x.text.match(/roster (\d+)/)![1])).toEqual([
      '501',
      '1000',
      '5000',
      '10000',
    ]);
    expect(found.cursor).toBeNull();
    await db.query(
      "INSERT INTO professional_network.feed_post_reaction(post_id,actor_kind,actor_id,kind,created_at) VALUES ($1,'person',$2,'Like',clock_timestamp())",
      [old, viewer.accountId],
    );
    await db.query(
      "INSERT INTO professional_network.feed_comment(id,post_id,actor_kind,actor_id,body,hidden,version,created_at,updated_at) VALUES(gen_random_uuid(),$1,'person',$2,'visible',false,1,clock_timestamp(),clock_timestamp())",
      [old, viewer.accountId],
    );
    for (const sort of ['reactions', 'discussed', 'relevant']) {
      const sorted = await run({ ...query, sort });
      expect(sorted.items).toHaveLength(4);
      if (sort !== 'relevant') expect(sorted.items[0]?.id).toBe(old);
    }
    const recent = await native().refresh(
      viewer,
      refreshRequest.parse({
        filters: query,
        since: new Date(now - 11_000_000).toISOString(),
        loaded: [old],
      }),
    );
    expect(recent).toEqual({ eligible: [old], pending: 3, capped: false });
    expect(
      await native().refresh(
        viewer,
        refreshRequest.parse({
          filters: query,
          since: new Date(now - 11_000_000).toISOString(),
          loaded: [old],
        }),
      ),
    ).toEqual(recent);
    const cap = await native().refresh(
      viewer,
      refreshRequest.parse({
        filters: { view: 'latest', query: 'roster' },
        since: new Date(now - 11_000_000).toISOString(),
      }),
    );
    expect(cap).toEqual({ eligible: [], pending: 100, capped: true });
    for (const filter of [
      { view: 'latest', query: 'phase 07.1 roster' },
      { view: 'recommended' },
    ]) {
      const ids = new Set<string>();
      let cursor: string | null = null;
      const samples: string[] = [];
      for (let step = 1; step <= 101; step++) {
        const start = performance.now(),
          before = statements;
        const response = await run(filter, cursor);
        expect(response.items).toHaveLength(10);
        for (const row of response.items) {
          expect(ids.has(row.id)).toBe(false);
          ids.add(row.id);
        }
        cursor = response.cursor;
        expect(cursor).toBeTruthy();
        if ([1, 2, 10, 11, 50, 100, 101].includes(step))
          samples.push(
            step + '=' + (performance.now() - start).toFixed(1) + 'ms/' + (statements - before),
          );
      }
      expect(ids.size).toBe(1010);
      process.stderr.write(`Continuation ${filter.view} | ${samples.join(', ')}\n`);
    }
    const original = await run({ view: 'recommended' });
    await db.query(
      `INSERT INTO professional_network.feed_cursor(id,owner_id,context,state,expires_at)
      SELECT gen_random_uuid(),$1,'independent-'||i,'{"at":0}'::jsonb,$2::timestamptz FROM generate_series(1,260) g(i)`,
      [viewer.accountId, new Date(now + 1000).toISOString()],
    );
    expect((await run({ view: 'recommended' }, original.cursor)).items).toHaveLength(10);
    const expired = new DiscoveryService(repo, feed, undefined, () => now + ranking.ttl + 1);
    await expect(run({ view: 'recommended' }, original.cursor, expired)).rejects.toMatchObject({
      code: 'STATE_CONFLICT',
    });
    const restored = await expired.page(
      viewer,
      pageRequest.parse({ filters: { view: 'latest' }, anchor: old }),
    );
    expect(restored.items[0]?.id).toBe(old);
    const countQuery = refreshRequest.parse({
      filters: query,
      since: new Date(now - 11_000_000).toISOString(),
      loaded: [old],
    });
    const gone = seeded.find((p) => p.body.includes('5000 Needle'))!.id;
    const madePrivate = seeded.find((p) => p.body.includes('1000 Needle'))!.id;
    await db.query(
      "UPDATE professional_network.feed_post SET state='deleted', deleted_at=clock_timestamp(), pinned=false WHERE id=$1",
      [gone],
    );
    await db.query("UPDATE professional_network.feed_post SET visibility='Only Me' WHERE id=$1", [
      madePrivate,
    ]);
    expect((await native().refresh(viewer, countQuery)).pending).toBe(1);
    blocked = true;
    try {
      expect(await native().refresh(viewer, countQuery)).toEqual({
        eligible: [],
        pending: 0,
        capped: false,
      });
    } finally {
      blocked = false;
    }
    const [size] = (
      await db.query(
        "SELECT count(*)::int n,round(avg(pg_column_size(state)))::int average,max(pg_column_size(state))::int maximum FROM professional_network.feed_cursor WHERE context NOT LIKE 'independent-%'",
      )
    ).rows;
    process.stderr.write('Cursor state bytes ' + JSON.stringify(size) + '\n');
  }, 90000);

  test('hide and undo preserve continuation and old explicit feedback remains effective', async () => {
    const api = new DiscoveryService(repo, feed, undefined, time);
    const requestPage = (q: object, cursor?: string) =>
      api.page(viewer, pageRequest.parse({ filters: q, cursor }));
    const f = { view: 'recommended' };
    const first = await requestPage(f);
    const candidate = first.items[0]!.id,
      request = randomUUID();
    await api.control(viewer, { action: 'feedback', kind: 'hide', post: candidate, request });
    const second = await requestPage(f, first.cursor!);
    expect(second.items.some((r) => r.id === candidate)).toBe(false);
    expect((await requestPage(f, first.pageCursor!)).items.some((r) => r.id === candidate)).toBe(
      false,
    );
    await api.control(viewer, { action: 'undo', request });
    expect((await requestPage(f, second.cursor!)).items).toHaveLength(10);
    expect((await requestPage(f, first.pageCursor!)).items.some((r) => r.id === candidate)).toBe(
      true,
    );
    const old = await add('Old feedback source #distinct', 15_000_000);
    await add('Recent similar topic #distinct', 3);
    await api.control(viewer, {
      action: 'feedback',
      kind: 'more',
      post: old,
      request: randomUUID(),
    });
    const relevant = (await requestPage(f)).items.find((item) =>
      item.text.startsWith('Recent similar'),
    );
    expect(relevant?.reasons).toContain('Interest');
    await api.control(viewer, { action: 'reset' });
    const reset = (await requestPage({ ...f, topics: ['distinct'] })).items.find((item) =>
      item.text.startsWith('Recent similar'),
    );
    expect(reset?.reasons).not.toContain('Interest');
  }, 30000);
  test.each([1000, 2510])(
    'fully exhausts a clustered %i-row inventory with no lost or repeated posts',
    async (total) => {
      const kind = total === 1000 ? 'article' : 'achievement';
      const core = Math.floor(total * 0.7),
        related = Math.floor(total * 0.2);
      const relatedAuthor = randomUUID(),
        discoveryAuthor = randomUUID();
      const create = await db.query(
        `INSERT INTO professional_network.feed_post
      (id,author_kind,author_id,body,primary_kind,visibility,comments,downloads,state,version,content_version,pinned,updated_at,created_at)
      SELECT gen_random_uuid(),'person',CASE WHEN i<=$1 THEN $2::uuid WHEN i<=$1+$3 THEN $4::uuid ELSE $5::uuid END,
      'Cluster '||i||' #topic'||(i%23),$6,'Public','Everyone',false,'active',1,1,false,$7::timestamptz,$7::timestamptz-make_interval(secs=>i)
      FROM generate_series(1,$8::int) g(i) RETURNING id,author_id`,
        [
          core,
          owner.accountId,
          related,
          relatedAuthor,
          discoveryAuthor,
          kind,
          new Date(now).toISOString(),
          total,
        ],
      );
      const expected = new Map(
        (create.rows as { id: string; author_id: string }[]).map((row) => [
          row.id,
          row.author_id === owner.accountId ? 0 : row.author_id === relatedAuthor ? 1 : 2,
        ]),
      );
      // Give each group multiple eligible authors for the distribution experiment.
      const authors = Array.from({ length: 24 }, () => randomUUID());
      await db.query(
        `UPDATE professional_network.feed_post
       SET author_id = (${'$'}1::uuid[])[(CASE author_id WHEN $2::uuid THEN 0 WHEN $3::uuid THEN 8 ELSE 16 END)+1+(substring(body from '[0-9]+')::int%8)]
       WHERE primary_kind=$4`,
        [authors, owner.accountId, relatedAuthor, kind],
      );
      const clusterFeed = new FeedService(repo, {
        eligible: async () => ({
          ...noBlocks,
          publicAuthors: authors,
          following: authors.slice(0, 8),
          connections: [],
          offices: [],
          followedOffices: [],
          memberships: [],
        }),
      });
      const metadata = {
        async describe(_viewer: string, ids: readonly string[]) {
          return new Map(
            ids.map((id) => [id, expected.get(id) === 1 ? { skills: ['engineering'] } : {}]),
          );
        },
        async interests() {
          return { topics: [], skills: ['engineering'] };
        },
      };
      const seen = new Set<string>(),
        distribution = [0, 0, 0],
        start = performance.now(),
        before = statements;
      let cursor: string | null = null;
      const measurements: unknown[] = [];
      let previousAuthor = '',
        previousTopic = '',
        authorRun = 0,
        topicRun = 0,
        maxAuthor = 0,
        maxTopic = 0;
      for (let page = 0; page < Math.ceil(total / 10); page++) {
        const service = new DiscoveryService(repo, clusterFeed, metadata, time);
        const response: Awaited<ReturnType<DiscoveryService['page']>> = await service.page(
          viewer,
          pageRequest.parse({ filters: { types: [kind] }, cursor: cursor ?? undefined }),
        );
        expect(response.items.length).toBe(10);
        for (const row of response.items) {
          expect(seen.has(row.id)).toBe(false);
          seen.add(row.id);
          const postTopic = row.text.split('#')[1]!;
          const postAuthor = row.author.id;
          authorRun = postAuthor === previousAuthor ? authorRun + 1 : 1;
          topicRun = postTopic === previousTopic ? topicRun + 1 : 1;
          previousAuthor = postAuthor;
          previousTopic = postTopic;
          maxAuthor = Math.max(maxAuthor, authorRun);
          maxTopic = Math.max(maxTopic, topicRun);
          const group = expected.get(row.id)!;
          distribution[group] = distribution[group]! + 1;
        }
        cursor = response.cursor;
        if ([10, 50, 100, 200, 500, total].includes(seen.size))
          measurements.push([seen.size, ...distribution]);
        if (seen.size === 100 && total === 1000) expect(distribution).toEqual([70, 20, 10]);
        if (page + 1 < Math.ceil(total / 10)) expect(cursor).toBeTruthy();
      }
      expect(cursor).toBeNull();
      expect(seen).toEqual(new Set(expected.keys()));
      expect(maxAuthor).toBeLessThanOrEqual(2);
      expect(maxTopic).toBeLessThanOrEqual(3);
      process.stderr.write(
        `Cluster SQL ${total} ${JSON.stringify(measurements)} ${statements - before} queries ${(performance.now() - start).toFixed(0)}ms max ${maxAuthor}/${maxTopic}\n`,
      );
    },
    120000,
  );

  test('personalized versions reject incompatible checkpoints and chronology remains compatible', async () => {
    const a = new DiscoveryService(repo, feed, undefined, time, {
      version: 1,
      weights: {
        following: 3,
        connection: 2,
        project: 3,
        interest: 2,
        skills: 1,
        preference: 2,
        negative: 2,
        engagement: 0.75,
        fresh: 1.5,
        learned: 1.5,
      },
    });
    const b = new DiscoveryService(repo, feed, undefined, time);
    const request = (service: DiscoveryService, view: string, cursor?: string, anchor?: string) =>
      service.page(viewer, pageRequest.parse({ filters: { view }, cursor, anchor }));
    const old = await request(a, 'recommended');
    await expect(request(b, 'recommended', old.cursor!)).rejects.toMatchObject({
      code: 'STATE_CONFLICT',
    });
    const recovered = await request(b, 'recommended', undefined, old.items[0]!.id);
    expect(recovered.items.some((p) => p.id === old.items[0]!.id)).toBe(true);
    const current = await request(b, 'recommended');
    const secondTime = new DiscoveryService(repo, feed, undefined, () => now + 20 * 60_000);
    const continued = await request(secondTime, 'recommended', current.cursor!);
    const laterTime = new DiscoveryService(repo, feed, undefined, () => now + 35 * 60_000);
    expect((await request(laterTime, 'recommended', continued.cursor!)).items).toHaveLength(10);
    const latest = await request(a, 'latest');
    const [left, right] = await Promise.all([
      request(b, 'latest', latest.cursor!),
      request(b, 'latest', latest.cursor!),
    ]);
    expect(left).toEqual(right);
    await db.query(
      "UPDATE professional_network.feed_cursor SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [latest.cursor],
    );
    expect((await b.sweep()).cursors).toBeGreaterThan(0);
    expect(
      (
        await db.query('SELECT id FROM professional_network.feed_cursor WHERE id=$1', [
          latest.cursor,
        ])
      ).rows,
    ).toEqual([]);
  });

  test('older explicit feedback survives 505 other actions and respects edits, access, reset and undo', async () => {
    const key = 'persistentTopic';
    const source = await add('Old choice #' + key, 20_000_000);
    const target = await add('Current item #' + key, 1);
    const api = new DiscoveryService(repo, feed, undefined, time);
    const check = async (topic = key) =>
      (await api.page(viewer, pageRequest.parse({ filters: { topics: [topic] } }))).items.find(
        (p) => p.id === target,
      )?.reasons ?? [];
    const first = randomUUID();
    await api.control(viewer, { action: 'feedback', kind: 'more', post: source, request: first });
    await db.query(
      `WITH created AS (
      INSERT INTO professional_network.feed_post
      (id,author_kind,author_id,body,primary_kind,visibility,comments,downloads,state,version,content_version,pinned,updated_at,created_at)
      SELECT gen_random_uuid(),'person',$1,'Others #unrelated','text','Public','Everyone',false,'active',1,1,false,$3::timestamptz,$3::timestamptz-make_interval(secs=>i)
      FROM generate_series(1,505) g(i) RETURNING id
      ) INSERT INTO professional_network.feed_feedback SELECT id,'person',$2,'less',clock_timestamp()+interval '1 second' FROM created`,
      [owner.accountId, viewer.accountId, new Date(now).toISOString()],
    );
    expect(await check()).toContain('Interest');
    await db.query(
      "UPDATE professional_network.feed_post SET body='Changed #different' WHERE id=$1",
      [source],
    );
    expect(await check()).not.toContain('Interest');
    await db.query(
      "UPDATE professional_network.feed_post SET body=$2,visibility='Only Me' WHERE id=$1",
      [source, 'Old choice #' + key],
    );
    expect(await check()).not.toContain('Interest');
    await db.query("UPDATE professional_network.feed_post SET visibility='Public' WHERE id=$1", [
      source,
    ]);
    const second = randomUUID();
    await api.control(viewer, {
      action: 'feedback',
      kind: 'uninterested',
      post: source,
      request: second,
    });
    await expect(api.control(viewer, { action: 'undo', request: first })).rejects.toMatchObject({
      code: 'STATE_CONFLICT',
    });
    await api.control(viewer, { action: 'undo', request: second });
    expect(await check()).toContain('Interest');
    await api.control(viewer, { action: 'reset' });
    expect(await check()).not.toContain('Interest');
  }, 30000);
  test.each(['reactions', 'discussed', 'relevant'] as const)(
    'bounds duplicate results when %s changes during search',
    async (sort) => {
      const term = 'dynamic' + sort;
      const ids: string[] = [];
      for (let i = 0; i < 24; i++) ids.push(await add(term + ' row ' + i, 2000 + i));
      const old = ids.at(-1)!,
        moved = ids.at(-2)!,
        comment = randomUUID();
      const reaction =
        "INSERT INTO professional_network.feed_post_reaction(post_id,actor_kind,actor_id,kind,created_at) VALUES($1,'person',$2,'Like',clock_timestamp())";
      const commentSql =
        "INSERT INTO professional_network.feed_comment(id,post_id,actor_kind,actor_id,body,hidden,version,created_at,updated_at) VALUES($1,$2,'person',$3,'eligible',false,1,clock_timestamp(),clock_timestamp())";
      if (sort === 'reactions') await db.query(reaction, [old, viewer.accountId]);
      if (sort === 'discussed') await db.query(commentSql, [comment, old, viewer.accountId]);
      if (sort === 'relevant')
        await db.query('UPDATE professional_network.feed_post SET body=$2 WHERE id=$1', [
          old,
          '#' + term + ' row',
        ]);
      const api = new DiscoveryService(repo, feed, undefined, time);
      const filters = { view: 'latest', query: term, sort };
      const run = (cursor?: string) => api.page(viewer, pageRequest.parse({ filters, cursor }));
      const first = await run();
      expect(first.items[0]?.id).toBe(old);
      if (sort === 'reactions') {
        await db.query('DELETE FROM professional_network.feed_post_reaction WHERE post_id=$1', [
          old,
        ]);
        await db.query(reaction, [moved, viewer.accountId]);
      }
      if (sort === 'discussed') {
        await db.query('UPDATE professional_network.feed_comment SET hidden=true WHERE id=$1', [
          comment,
        ]);
        await db.query(commentSql, [randomUUID(), moved, viewer.accountId]);
      }
      if (sort === 'relevant') {
        await db.query('UPDATE professional_network.feed_post SET body=$2 WHERE id=$1', [
          old,
          term + ' plain',
        ]);
        await db.query('UPDATE professional_network.feed_post SET body=$2 WHERE id=$1', [
          moved,
          '#' + term + ' row',
        ]);
      }
      const privateId = ids[10]!,
        deletedId = ids[11]!;
      await db.query("UPDATE professional_network.feed_post SET visibility='Only Me' WHERE id=$1", [
        privateId,
      ]);
      await db.query(
        "UPDATE professional_network.feed_post SET state='deleted',deleted_at=clock_timestamp(),pinned=false WHERE id=$1",
        [deletedId],
      );
      const result = await run(first.cursor!);
      expect(result.items.some((p) => first.items.some((prior) => prior.id === p.id))).toBe(false);
      expect(result.items.some((p) => [privateId, deletedId, moved].includes(p.id))).toBe(false);
      expect((await run()).items[0]?.id).toBe(moved);
      if (sort === 'discussed') {
        await db.query('DELETE FROM professional_network.feed_comment WHERE post_id=$1', [moved]);
        expect((await run()).items[0]?.id).not.toBe(moved);
      }
    },
  );
  test('dataset J revalidates Office membership, blocking, visibility and current post availability', async () => {
    const office = randomUUID();
    let member = true,
      block = false;
    const runtime = new DiscoveryService(
      repo,
      new FeedService(repo, {
        eligible: async () => ({
          ...noBlocks,
          publicAuthors: block ? [] : [owner.accountId],
          connections: [],
          following: block ? [] : [owner.accountId],
          offices: [office],
          followedOffices: [],
          memberships: member ? [office] : [],
        }),
      }),
      undefined,
      time,
    );
    const created = await db.query(
      `INSERT INTO professional_network.feed_post
      (id,author_kind,author_id,body,primary_kind,visibility,comments,downloads,state,version,content_version,pinned,updated_at,created_at)
      SELECT gen_random_uuid(),CASE WHEN i%3=0 THEN 'office' ELSE 'person' END,
       CASE WHEN i%3=0 THEN $1::uuid ELSE $2::uuid END,'Permission fixture '||i,'media',
       CASE WHEN i%3=0 THEN 'Office Members' WHEN i%5=0 THEN 'Only Me' ELSE 'Public' END,
       'Everyone',false,'active',1,1,false,$3::timestamptz,$3::timestamptz-make_interval(secs=>i)
       FROM generate_series(1,36) g(i) RETURNING id,visibility,body`,
      [office, owner.accountId, new Date(now).toISOString()],
    );
    const run = (cursor?: string) =>
      runtime.page(viewer, pageRequest.parse({ filters: { types: ['media'] }, cursor }));
    const first = await run();
    expect(first.items).toHaveLength(10);
    const toHide = (created.rows as { id: string; visibility: string }[])
      .reverse()
      .find((p) => p.visibility === 'Public' && !first.items.some((r) => r.id === p.id))!;
    await db.query("UPDATE professional_network.feed_post SET visibility='Only Me' WHERE id=$1", [
      toHide.id,
    ]);
    const seen = new Set(first.items.map((row) => row.id));
    let cursor = first.cursor;
    let lastReturned = first.items.at(-1)!;
    while (cursor) {
      const result = await run(cursor);
      for (const row of result.items) {
        expect(seen.has(row.id)).toBe(false);
        seen.add(row.id);
        lastReturned = row;
      }
      cursor = result.cursor;
      if (cursor) {
        const [record] = (
          await db.query('SELECT state FROM professional_network.feed_cursor WHERE id=$1', [cursor])
        ).rows as { state: { tail: { author: string; topic: string }[] } }[];
        expect(record?.state.tail.at(-1)?.author).toBe(
          lastReturned.author.kind + ':' + lastReturned.author.id,
        );
      }
    }
    expect(seen.size).toBe(30);
    expect(seen.has(toHide.id)).toBe(false);
    member = false;
    await expect(run(first.cursor!)).rejects.toMatchObject({ code: 'STATE_CONFLICT' });
    expect((await run()).items.every((row) => row.visibility === 'Public')).toBe(true);
    block = true;
    expect((await run()).items).toEqual([]);
    process.stderr.write(
      'Dataset J ' +
        JSON.stringify({
          eligibleBefore: 31,
          firstTenCore: first.items.filter((p) => p.visibility === 'Public').length,
          eligibleAfterVisibility: 30,
          missing: 0,
          duplicate: 0,
          afterBlockAndRevocation: 0,
        }) +
        '\n',
    );
  });
  describe('account-scoped behavioral aggregates', () => {
    const topic = 'phase73history';
    const subject = 'topic:' + topic;
    let source: string;
    const account = actor();
    const iso = (age: number) => new Date(now - age).toISOString();
    const insertReaction = (age: number, by = account.accountId, post = source) =>
      db.query(
        "INSERT INTO professional_network.feed_post_reaction(post_id,actor_kind,actor_id,kind,created_at) VALUES($1,'person',$2,'Like',$3) ON CONFLICT(post_id,actor_kind,actor_id) DO UPDATE SET created_at=excluded.created_at",
        [post, by, iso(age)],
      );
    const insertComment = async (
      age: number,
      parent: string | null = null,
      hidden = false,
      by = account.accountId,
    ) => {
      const id = randomUUID();
      await db.query(
        `INSERT INTO professional_network.feed_comment(id,post_id,parent_id,actor_kind,actor_id,body,hidden,version,created_at,updated_at)
        VALUES ($1,$2,$3,'person',$4,'Synthetic', $5,1,$6,$6)`,
        [id, source, parent, by, hidden, iso(age)],
      );
      return id;
    };
    async function strengths(list = [subject], reset = 0, scope?: Scope, by = account.accountId) {
      const eligible = scope ?? (await new FeedPrivacy(relationships).scope(by));
      const rows = await repo.transaction((posts) =>
        posts.rankingSignals(by, eligible, list, now, reset),
      );
      return new Map(rows.map(({ subject, strength }) => [subject, strength]));
    }
    beforeEach(async () => {
      source = await add('Historical #' + topic + ' #' + topic, ranking.signalRetention + 1000);
    });
    afterEach(async () => {
      await db.query('DELETE FROM professional_network.feed_post WHERE id=$1', [source]);
    });

    test.each([
      ['fresh', 0, 0.5],
      ['half life', ranking.learnedHalfLife, 0.25],
      ['at inclusive cutoff', ranking.signalRetention, decayed(0.5, ranking.signalRetention)],
      ['older than cutoff', ranking.signalRetention + 1, 0],
      ['future', -1, 0],
    ] as const)('%s contributes only its eligible decayed score', async (_name, age, expected) => {
      await insertReaction(age);
      expect((await strengths()).get(subject) ?? 0).toBeCloseTo(expected, 10);
    });

    test('reset suppresses older and equal-time actions and accepts a later action', async () => {
      await insertReaction(2000);
      expect((await strengths([subject], now - 2000)).get(subject)).toBeUndefined();
      expect((await strengths([subject], now - 1000)).get(subject)).toBeUndefined();
      await insertReaction(999);
      expect((await strengths([subject], now - 1000)).get(subject)).toBeCloseTo(
        decayed(0.5, 999),
        10,
      );
    });

    test('reaction, two comments and simple repost retain each latest strength without join or topic multiplication', async () => {
      await insertReaction(0);
      const latest = await insertComment(0);
      await insertComment(ranking.learnedHalfLife);
      await db.query(
        "INSERT INTO professional_network.feed_repost(id,post_id,actor_kind,actor_id,kind,created_at) VALUES(gen_random_uuid(),$1,'person',$2,'simple',$3)",
        [source, account.accountId, iso(0)],
      );
      const signals = await strengths([subject, 'type:text']);
      expect(signals.get(subject)).toBeCloseTo(2.1, 10);
      expect(signals.get('type:text')).toBeCloseTo(2.1, 10);
      await db.query('DELETE FROM professional_network.feed_comment WHERE id=$1', [latest]);
      expect((await strengths()).get(subject)).toBeCloseTo(1.8, 10);
      await db.query('DELETE FROM professional_network.feed_repost WHERE post_id=$1', [source]);
      expect((await strengths()).get(subject)).toBeCloseTo(0.8, 10);
      await db.query('DELETE FROM professional_network.feed_post_reaction WHERE post_id=$1', [
        source,
      ]);
      expect((await strengths()).get(subject)).toBeCloseTo(0.3, 10);
    });

    test('hidden parent suppresses descendants, unhide restores only eligible replies, delete cascades', async () => {
      const parent = await insertComment(0, null, true, owner.accountId);
      const child = await insertComment(0, parent);
      expect((await strengths()).get(subject)).toBeUndefined();
      await db.query('UPDATE professional_network.feed_comment SET hidden=false WHERE id=$1', [
        parent,
      ]);
      expect((await strengths()).get(subject)).toBeCloseTo(0.6, 10);
      await db.query('DELETE FROM professional_network.feed_comment WHERE id=$1', [parent]);
      expect(
        (await db.query('SELECT id FROM professional_network.feed_comment WHERE id=$1', [child]))
          .rows,
      ).toHaveLength(0);
      expect((await strengths()).get(subject)).toBeUndefined();
    });

    test.each(['archived', 'deleted', 'removed'] as const)(
      '%s source removes its learned influence',
      async (state) => {
        await insertReaction(0);
        expect((await strengths()).get(subject)).toBeCloseTo(0.5, 10);
        await db.query(
          `UPDATE professional_network.feed_post SET state=$2,
        archived_at=CASE WHEN $2='archived' THEN clock_timestamp() END,
        deleted_at=CASE WHEN $2='deleted' THEN clock_timestamp() END,pinned=false WHERE id=$1`,
          [source, state],
        );
        expect((await strengths()).get(subject)).toBeUndefined();
      },
    );

    test('edits follow current topics and only the acting account learns', async () => {
      await insertReaction(0);
      expect(
        (await strengths([subject], 0, undefined, stranger.accountId)).get(subject),
      ).toBeUndefined();
      expect((await strengths()).get(subject)).toBeCloseTo(0.5, 10);
      await db.query(
        "UPDATE professional_network.feed_post SET body='Updated #newSignal' WHERE id=$1",
        [source],
      );
      const after = await strengths([subject, 'topic:newsignal']);
      expect(after.get(subject)).toBeUndefined();
      expect(after.get('topic:newsignal')).toBeCloseTo(0.5, 10);
    });

    test('lost connection, either-direction block snapshot, Only Me and unauthorized links remove influence', async () => {
      await insertReaction(0);
      const base = await new FeedPrivacy(relationships).scope(account.accountId);
      const connected = { ...base, connections: [owner.accountId] };
      await db.query(
        "UPDATE professional_network.feed_post SET visibility='Connections' WHERE id=$1",
        [source],
      );
      expect((await strengths([subject], 0, connected)).get(subject)).toBeCloseTo(0.5, 10);
      expect((await strengths()).get(subject)).toBeUndefined();
      await db.query("UPDATE professional_network.feed_post SET visibility='Public' WHERE id=$1", [
        source,
      ]);
      const blockedScope = await new FeedPrivacy({
        eligible: async () => ({ ...connected, blockedPeople: [owner.accountId] }),
      }).scope(account.accountId);
      expect((await strengths([subject], 0, blockedScope)).get(subject)).toBeUndefined();
      await db.query("UPDATE professional_network.feed_post SET visibility='Only Me' WHERE id=$1", [
        source,
      ]);
      expect((await strengths([subject], 0, connected)).get(subject)).toBeUndefined();
      await db.query("UPDATE professional_network.feed_post SET visibility='Public' WHERE id=$1", [
        source,
      ]);
      await db.query(
        "INSERT INTO professional_network.feed_item(post_id,position,kind,ref,metadata,is_primary) VALUES($1,0,'project','unauthorized-fixture','{}',false)",
        [source],
      );
      expect((await strengths()).get(subject)).toBeUndefined();
    });

    test('restricted Office content stays excluded and Office access revocation removes the public signal', async () => {
      const office = randomUUID(),
        base = await new FeedPrivacy(relationships).scope(account.accountId);
      const member = { ...base, offices: [office], memberships: [office] };
      await db.query(
        "UPDATE professional_network.feed_post SET author_kind='office',author_id=$2,visibility='Office Members' WHERE id=$1",
        [source, office],
      );
      await insertReaction(0);
      expect((await strengths([subject], 0, member)).get(subject)).toBeUndefined();
      await db.query("UPDATE professional_network.feed_post SET visibility='Public' WHERE id=$1", [
        source,
      ]);
      expect((await strengths([subject], 0, member)).get(subject)).toBeCloseTo(0.5, 10);
      expect((await strengths([subject], 0, base)).get(subject)).toBeUndefined();
    });

    test('more than 500 unrelated newer interactions do not truncate a sparse relevant subject', async () => {
      await insertReaction(5000);
      await db.query(
        `WITH posts AS (
        INSERT INTO professional_network.feed_post
        (id,author_kind,author_id,body,primary_kind,visibility,comments,downloads,state,version,content_version,pinned,updated_at,created_at)
        SELECT gen_random_uuid(),'person',$1,'Noise73 #irrelevant','article','Public','Everyone',false,'active',1,1,false,$2::timestamptz,$2::timestamptz
        FROM generate_series(1,1800) RETURNING id
      ) INSERT INTO professional_network.feed_post_reaction(post_id,actor_kind,actor_id,kind,created_at)
        SELECT id,'person',$3,'Like',$2::timestamptz FROM posts`,
        [owner.accountId, iso(0), account.accountId],
      );
      try {
        const count = statements,
          started = performance.now();
        const signals = await strengths();
        expect(signals.size).toBe(1);
        expect(signals.get(subject)).toBeCloseTo(decayed(0.5, 5000), 10);
        expect(statements - count).toBe(1);
        process.stderr.write(
          `Historical aggregates 1801 interactions ${(performance.now() - started).toFixed(2)}ms/1 query\n`,
        );
      } finally {
        await db.query(
          "DELETE FROM professional_network.feed_post WHERE body='Noise73 #irrelevant'",
        );
      }
    });
  });

  test('maximum compact ranking plan fits PostgreSQL JSONB and rejects malformed encoding', async () => {
    const reasons: Item['reasons'] = [
      'Following',
      'Connection',
      'Interest',
      'Similar content',
      'Skills',
      'Followed project',
      'Discovery',
    ];
    const items: Item[] = Array.from({ length: 1000 }, (_, i) => ({
      id: randomUUID(),
      reasons: [reasons[i % 7]!, reasons[(i + 3) % 7]!, reasons[(i + 5) % 7]!],
    }));
    const packed = packPlan(items);
    expect(planItems(packed, 0, 1000)).toEqual(items);
    expect(planItems(packed, 500, 5)).toEqual(items.slice(500, 505));
    expect(() => planItems(packed, 1001, 1)).toThrow('STATE_CONFLICT');
    expect(() => planItems('@@@@', 0, 1)).toThrow('STATE_CONFLICT');
    expect(() => packPlan([...items, items[0]!])).toThrow('STATE_CONFLICT');
    const fixtureState = JSON.stringify({ at: now, packed, parent: randomUUID() });
    const [size] = (
      await db.query('SELECT octet_length(($1::jsonb)::text)::int bytes', [fixtureState])
    ).rows as { bytes: number }[];
    expect(Buffer.byteLength(fixtureState)).toBeLessThan(30000);
    expect(size?.bytes).toBeLessThan(32768);
    process.stderr.write(
      JSON.stringify({ planBytes: Buffer.byteLength(fixtureState), databaseBytes: size?.bytes }) +
        '\n',
    );
  });
  test('traverses 5000 stable Latest results through weak and normal pages', async () => {
    const rows = await db.query(
      `INSERT INTO professional_network.feed_post
      (id,author_kind,author_id,body,primary_kind,visibility,comments,downloads,state,version,content_version,pinned,updated_at,created_at)
      SELECT gen_random_uuid(),'person',$1,'Traversal '||i,'repository','Public','Everyone',false,'active',1,1,false,
        $2::timestamptz,$2::timestamptz-make_interval(secs=>i)
      FROM generate_series(1,5000) g(i) RETURNING id`,
      [owner.accountId, new Date(now).toISOString()],
    );
    const expected = new Set((rows.rows as { id: string }[]).map(({ id }) => id));
    const api = new DiscoveryService(repo, feed, undefined, time);
    const seen = new Set<string>();
    const filters = { view: 'latest', sort: 'latest', types: ['repository'] };
    let cursor: string | undefined;
    let pageCount = 0;
    do {
      const weak = pageCount < 2;
      const result = await api.page(viewer, pageRequest.parse({ filters, cursor, weak }));
      expect(result.items.length).toBe(weak ? 5 : 10);
      for (const { id } of result.items) {
        expect(seen.has(id)).toBe(false);
        seen.add(id);
      }
      cursor = result.cursor ?? undefined;
      pageCount++;
      expect(pageCount).toBeLessThanOrEqual(501);
    } while (cursor);
    expect(seen).toEqual(expected);
    expect(pageCount).toBe(501);
  }, 120000);
});

test.each([100, 1000, 10000])('synthetic ranking for %i input posts', (size) => {
  const pool = Array.from({ length: size }, (_, i) => ({
    ...candidate(i),
    reactions: (i * 17) % 120,
    comments: (i * 13) % 33,
    created: now - i * 50000,
  }));
  const samples = Array.from({ length: 5 }, () => {
    const start = performance.now();
    const rows = rank(pool, now);
    const elapsed = performance.now() - start;
    expect(new Set(rows.map((x) => x.id)).size).toBe(100);
    return elapsed;
  }).sort((a, b) => a - b);
  process.stderr.write(
    `Ranking only | ${size} synthetic posts | median ${samples[2]!.toFixed(2)}ms\n`,
  );
});
