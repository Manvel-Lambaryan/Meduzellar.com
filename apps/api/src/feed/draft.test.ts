/** @jest-environment ./apps/api/test/feed/memory.mjs */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Posts, type Sql } from './repository.js';
import { FeedService } from './service.js';
import { FeedNotifications } from './notifications.js';
import { DraftService } from './draft-service.js';
import { draftBody } from './draft-contract.js';
const owner = { kind: 'active', intent: 'USER', accountId: randomUUID() } as const;
const other = { ...owner, accountId: randomUUID() };
const body = (text = 'private') =>
  draftBody.parse({
    text,
    tags: '',
    poll: null,
    audience: 'Connections',
    responses: 'Everyone',
    download: false,
    links: [],
    primary: 'text',
    missing: [],
  });
declare function createFeedDatabase(): MemoryDatabase;
type Connection = {
  query: (sql: string, args?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>;
};
interface MemoryDatabase extends Connection {
  exec: (sql: string) => Promise<unknown>;
  transaction<T>(fn: (conn: Connection) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
function adapter(conn: Connection): Sql {
  const run = (strings: TemplateStringsArray, args: unknown[]) =>
    conn.query(
      strings.reduce((sql, s, i) => sql + (i ? '$' + i : '') + s, ''),
      args,
    );
  return {
    async $queryRaw<T>(strings: TemplateStringsArray, ...args: unknown[]) {
      return (await run(strings, args)).rows as T;
    },
    async $executeRaw(strings, ...args) {
      return (await run(strings, args)).affectedRows ?? 0;
    },
  };
}
describe('isolated cloud drafts', () => {
  let db: MemoryDatabase;
  const repo = {
    transaction: <T>(work: (posts: Posts) => Promise<T>) =>
      db.transaction(async (conn) => {
        await conn.query('SET LOCAL ROLE mdz_api_professional_network');
        return work(new Posts(adapter(conn)));
      }),
  };
  beforeAll(async () => {
    db = createFeedDatabase();
    await db.exec(
      'CREATE ROLE mdz_owner_professional_network; CREATE ROLE mdz_api_professional_network; CREATE SCHEMA professional_network AUTHORIZATION mdz_owner_professional_network; GRANT USAGE ON SCHEMA professional_network TO mdz_api_professional_network;',
    );
    await db.exec(
      readFileSync(
        join(
          __dirname,
          '../../prisma/migrations/20261208000100_professional_profile/migration.sql',
        ),
        'utf8',
      ),
    );
    await db.query(
      "INSERT INTO professional_network.professional_profile(account_id,onboarding_state) VALUES ($1,'SKIPPED')",
      [owner.accountId],
    );
    await db.exec(
      readFileSync(
        join(__dirname, '../../prisma/migrations/20261227000100_network_feed/migration.sql'),
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        join(__dirname, '../../prisma/migrations/20261227000200_feed_engagement/migration.sql'),
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        join(__dirname, '../../prisma/migrations/20261228000100_feed_media/migration.sql'),
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        join(__dirname, '../../prisma/migrations/20261228000200_feed_drafts/migration.sql'),
        'utf8',
      ),
    );
  }, 30000);
  afterAll(async () => {
    await db?.close();
  });

  const feed = new FeedService(repo);
  const drafts = new DraftService(repo, feed);
  const save = (id: string, version = 0, text = 'private') =>
    drafts.save(owner, id, { version, body: body(text) });
  test('isolated migration and CRUD, conflict, search and unchanged retries', async () => {
    const id = randomUUID();
    expect(
      (await db.query('SELECT count(*)::int n FROM professional_network.professional_profile'))
        .rows,
    ).toEqual([{ n: 1 }]);
    const first = await save(id);
    await expect(drafts.get(other, id)).rejects.toThrow('NOT_FOUND');
    await expect(drafts.save(other, id, { version: 0, body: body('overwrite') })).rejects.toThrow();
    expect(await save(id, 0)).toEqual(first);
    expect(await drafts.list(owner, { search: 'private', order: 'newest' })).toMatchObject({
      items: [{ id, summary: 'private' }],
    });
    expect(await feed.read(owner, null)).toMatchObject({ items: [] });
    const results = await Promise.allSettled([save(id, 1, 'left'), save(id, 1, 'right')]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await expect(save(id, 1, 'unseen change')).rejects.toThrow('STATE_CONFLICT');
    await save(randomUUID(), 0, 'Keep both');
    await drafts.act(owner, id, { version: 2, action: 'delete', confirmed: true });
    expect(await save(id, 2, 'late retry')).toMatchObject({ state: 'deleted' });
    expect((await drafts.list(owner, { order: 'oldest' })).items.map((x) => x.summary)).toContain(
      'Keep both',
    );
    expect(draftBody.safeParse({ ...body(), text: '' }).success).toBe(false);
  });
  test('bounded transfer reconstructs full Unicode and rejects foreign or missing parts', async () => {
    const key = randomUUID(),
      transfer = randomUUID();
    const text = '😀'.repeat(5000);
    const json = JSON.stringify(body(text));
    const points = Array.from(json);
    const parts = [points.slice(0, 2700).join(''), points.slice(2700).join('')];
    await drafts.chunk(owner, { transfer, part: 0, body: parts[0]! });
    await expect(drafts.save(owner, key, { version: 0, transfer, parts: 2 })).rejects.toThrow();
    await drafts.chunk(owner, { transfer, part: 1, body: parts[1]! });
    await expect(drafts.save(other, key, { version: 0, transfer, parts: 2 })).rejects.toThrow();
    expect(await drafts.save(owner, key, { version: 0, transfer, parts: 2 })).toMatchObject({
      body: { text },
    });
  });
  test('atomic publication, retry receipt, archived target and rollback', async () => {
    const id = randomUUID();
    await save(id);
    const [a, b] = await Promise.all([
      drafts.act(owner, id, { version: 1, action: 'publish' }),
      drafts.act(owner, id, { version: 1, action: 'publish' }),
    ]);
    const post = 'postId' in a ? a.postId : undefined;
    expect(post).toBeTruthy();
    expect(b).toMatchObject({ state: 'published', postId: post });
    expect(
      (
        await db.query('SELECT count(*)::int n FROM professional_network.feed_post WHERE id=$1', [
          post,
        ])
      ).rows,
    ).toEqual([{ n: 1 }]);
    await feed.change(owner, post!, 1, { action: 'archive' });
    expect(await drafts.get(owner, id)).not.toHaveProperty('postId');
    const broken = randomUUID();
    await save(broken);
    const failing = new DraftService(repo, {
      read: feed.read.bind(feed),
      async publishIn(...args) {
        await feed.publishIn(...args);
        throw Error('rollback fixture');
      },
    });
    await expect(failing.act(owner, broken, { version: 1, action: 'publish' })).rejects.toThrow(
      'rollback fixture',
    );
    expect(await drafts.get(owner, broken)).toMatchObject({ state: 'active', version: 1 });
    expect(
      (
        await db.query(
          'SELECT count(*)::int n FROM professional_network.feed_request WHERE request_id=$1',
          [broken],
        )
      ).rows,
    ).toEqual([{ n: 0 }]);
  });
  test('draft warning is a private reference and becomes unavailable after Keep Draft', async () => {
    const feed = new FeedService(repo);
    const drafts = new DraftService(repo, feed);
    const notices = new FeedNotifications(repo, feed);
    const key = randomUUID();
    const saved = await drafts.save(owner, key, {
      version: 0,
      body: body('Confidential warning fixture'),
    });
    await db.query(
      "UPDATE professional_network.feed_draft SET expires_at=clock_timestamp()+interval '6 days' WHERE id=$1",
      [key],
    );
    expect(await drafts.sweep()).toMatchObject({ warned: 1 });
    expect(await drafts.sweep()).toMatchObject({ warned: 0 });
    const entries = (await notices.candidates('draft')).filter((n) => n.source.id === key);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.recipient).toBe(owner.accountId);
    const refs = entries.map((n) => n.source);
    const result = await notices.prepare(owner, refs);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ kind: 'draft', target: null, actor: null });
    expect(JSON.stringify(result)).not.toContain('Confidential warning fixture');
    expect(await notices.prepare(other, refs)).toEqual([]);
    const renewed = await drafts.act(owner, key, {
      action: 'keep',
      version: (saved as { version: number }).version,
    });
    expect(await notices.prepare(owner, refs)).toEqual([]);
    await drafts.act(owner, key, {
      action: 'delete',
      version: renewed.version!,
      confirmed: true,
    });
  });
  test('server clock warning, keep, exact expiration and idempotent cleanup', async () => {
    const id = randomUUID();
    await save(id);
    const age = async (days: number) =>
      db.query(
        'UPDATE professional_network.feed_draft SET updated_at=clock_timestamp()-make_interval(days=>$2::int),expires_at=clock_timestamp()+make_interval(days=>(60-$2::int)) WHERE id=$1',
        [id, days],
      );
    await age(52);
    expect(await drafts.get(owner, id)).toMatchObject({ warning: false });
    await age(53);
    expect(await drafts.get(owner, id)).toMatchObject({ warning: true });
    expect(await drafts.sweep()).toMatchObject({ warned: 1 });
    expect(await drafts.sweep()).toMatchObject({ warned: 0 });
    const before = await drafts.get(owner, id);
    expect(await save(id, 1)).toEqual(before);
    expect(await drafts.act(owner, id, { version: 1, action: 'keep' })).toMatchObject({
      warning: false,
      version: 2,
    });
    await age(59);
    expect(await drafts.get(owner, id)).toMatchObject({ state: 'active' });
    await age(60);
    expect(await drafts.get(owner, id)).toMatchObject({ state: 'expired' });
    expect(await drafts.sweep()).toMatchObject({ expired: 1 });
    expect(await drafts.sweep()).toMatchObject({ expired: 0 });
  });
  test('reference accounting deduplicates media and protects unfinished drafts', async () => {
    const media = randomUUID();
    await db.query(
      "INSERT INTO professional_network.feed_media(id,owner_id,owner_kind,request_id,mime,bytes,digest,state) VALUES($1,$2,'person',$3,'image/png',10,$4,'CREATED')",
      [media, owner.accountId, randomUUID(), '0'.repeat(64)],
    );
    const a = randomUUID(),
      b = randomUUID();
    for (const id of [a, b])
      await drafts.save(owner, id, { version: 0, body: { ...body(), media: [media] } });
    expect((await drafts.list(owner, { order: 'newest' })).usage.bytes).toBe(10);
    expect(await drafts.get(owner, a)).toMatchObject({ media: [{ state: 'CREATED' }] });
    await expect(drafts.act(owner, a, { version: 1, action: 'publish' })).rejects.toThrow();
    await drafts.act(owner, a, { version: 1, action: 'delete', confirmed: true });
    expect((await drafts.list(owner, { order: 'newest' })).usage.bytes).toBe(10);
    await db.query(
      "UPDATE professional_network.feed_media SET touched=now()-interval '25 hours' WHERE id=$1",
      [media],
    );
    expect(await drafts.get(owner, b)).toMatchObject({
      state: 'active',
      media: [{ state: 'EXPIRED' }],
    });
    await drafts.act(owner, b, { version: 1, action: 'delete', confirmed: true });
    expect((await drafts.list(owner, { order: 'newest' })).usage.bytes).toBe(0);
  });
  test('50-draft boundary, stable pagination and publishing at capacity', async () => {
    const client = { ...owner, accountId: randomUUID() };
    const add = (id: string) => drafts.save(client, id, { version: 0, body: body() });
    await db.query(
      "INSERT INTO professional_network.feed_draft(id,actor_kind,actor_id,scope,payload,version,updated_at,expires_at) SELECT gen_random_uuid(),'person',$1,'private',$2::jsonb,1,now(),now()+interval '60 days' FROM generate_series(1,49)",
      [client.accountId, JSON.stringify(body())],
    );
    const a = randomUUID(),
      b = randomUUID(),
      race = await Promise.all([add(a), add(b)]);
    expect(race.filter((x) => x.state === 'draft-limit')).toHaveLength(1);
    const first = await drafts.list(client, { order: 'newest' });
    expect(first.usage).toMatchObject({ count: 50, warning: true });
    expect(first.items).toHaveLength(20);
    const second = await drafts.list(client, { order: 'newest', cursor: first.cursor! });
    expect(second.items.some((x) => first.items.some((y) => x.id === y.id))).toBe(false);
    await drafts.act(client, race[0]?.state === 'active' ? a : b, {
      version: 1,
      action: 'publish',
    });
    expect((await drafts.list(client, { order: 'newest' })).usage.count).toBe(49);
  });
  test('Office private and shared authority, revocation, quarantine and transfer', async () => {
    const office = randomUUID();
    let revoked = false;
    const officeDrafts = new DraftService(repo, feed, {
      permissions: async (employee, workspace) =>
        workspace !== office
          ? null
          : employee === owner.accountId
            ? revoked
              ? null
              : { edit: true, shared: true, share: true, quarantine: false }
            : employee === other.accountId
              ? { edit: true, shared: true, share: false, quarantine: true }
              : null,
    });
    const shared = randomUUID(),
      privateId = randomUUID(),
      payload = { ...body(), audience: 'Office Members' as const };
    for (const key of [shared, privateId])
      await officeDrafts.save(owner, key, { version: 0, office, body: payload });
    await expect(officeDrafts.get(other, privateId, office)).rejects.toThrow('NOT_FOUND');
    await officeDrafts.act(owner, shared, { version: 1, office, action: 'share', confirmed: true });
    expect(await officeDrafts.get(other, shared, office)).toMatchObject({ scope: 'shared' });
    revoked = true;
    await expect(officeDrafts.get(owner, privateId, office)).rejects.toThrow('FORBIDDEN');
    expect(await officeDrafts.quarantine(office, owner.accountId)).toBe(1);
    expect(await officeDrafts.get(other, privateId, office)).toMatchObject({ scope: 'quarantine' });
    expect(
      (
        await db.query(
          "SELECT quarantine_until<=expires_at ok, quarantine_until<=updated_at+interval '30 days' bounded FROM professional_network.feed_draft WHERE id=$1",
          [privateId],
        )
      ).rows,
    ).toEqual([{ ok: true, bounded: true }]);
    await officeDrafts.act(other, privateId, {
      version: 2,
      office,
      action: 'transfer',
      confirmed: true,
      employee: other.accountId,
    });
    expect(await officeDrafts.get(other, privateId, office)).toMatchObject({ scope: 'private' });
    await expect(drafts.get(other, privateId, office)).rejects.toThrow('FORBIDDEN');
  });
  test('at 5 GB text stays editable, excess media rolls back', async () => {
    const client = { ...owner, accountId: randomUUID() };
    const media: string[] = [];
    for (let i = 0; i < 11; i++) {
      const id = randomUUID();
      media.push(id);
      await db.query(
        "INSERT INTO professional_network.feed_media(id,owner_id,owner_kind,request_id,mime,bytes,digest,state) VALUES ($1,$2,'person',$3,'video/webm',500000000,$4,'CREATED')",
        [id, client.accountId, randomUUID(), '0'.repeat(64)],
      );
    }
    const ids = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    for (const [i, id] of ids.entries())
      await drafts.save(client, id, {
        version: 0,
        body: { ...body(), media: media.slice(i * 3, Math.min(10, i * 3 + 3)) },
      });
    expect((await drafts.list(client, { order: 'newest' })).usage).toMatchObject({
      bytes: 5000000000,
      remainingBytes: 0,
      warning: true,
    });
    await drafts.save(client, ids[3]!, {
      version: 1,
      body: { ...body('text edit'), media: [media[9]!] },
    });
    await expect(
      drafts.save(client, ids[3]!, {
        version: 2,
        body: { ...body('too large'), media: [media[9]!, media[10]!] },
      }),
    ).rejects.toThrow('STATE_CONFLICT');
    expect(await drafts.get(client, ids[3]!)).toMatchObject({
      version: 2,
      body: { text: 'text edit', media: [media[9]] },
    });
  });
  test('Office count limits include shared drafts and isolate employee quota', async () => {
    const office = randomUUID(),
      employee = randomUUID();
    const service = new DraftService(repo, feed, {
      permissions: async () => ({ edit: true, shared: true, share: true, quarantine: true }),
    });
    const payload = { ...body(), audience: 'Office Members' as const };
    await db.query(
      "INSERT INTO professional_network.feed_draft(id,actor_kind,actor_id,employee_id,scope,payload,version,updated_at,expires_at) SELECT gen_random_uuid(),'office',$1,$2,'private',$3::jsonb,1,now(),now()+interval '60 days' FROM generate_series(1,20)",
      [office, owner.accountId, JSON.stringify(payload)],
    );
    expect(
      await service.save(owner, randomUUID(), { version: 0, office, body: payload }),
    ).toMatchObject({ state: 'draft-limit' });
    await db.query(
      "INSERT INTO professional_network.feed_draft(id,actor_kind,actor_id,employee_id,scope,payload,version,updated_at,expires_at) SELECT gen_random_uuid(),'office',$1,$2,'shared',$3::jsonb,1,now(),now()+interval '60 days' FROM generate_series(1,179)",
      [office, employee, JSON.stringify(payload)],
    );
    expect(
      await service.save(other, randomUUID(), { version: 0, office, body: payload }),
    ).toMatchObject({ state: 'active' });
    expect(
      await service.save(other, randomUUID(), { version: 0, office, body: payload }),
    ).toMatchObject({ state: 'draft-limit' });
    expect((await service.list(other, { office, order: 'newest' })).usage).toMatchObject({
      count: 200,
      countLimit: 200,
    });
  });
});
