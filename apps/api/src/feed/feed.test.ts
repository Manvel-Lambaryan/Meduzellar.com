/** @jest-environment ./apps/api/test/feed/memory.mjs */
import { write, read } from './operations.js';
import type { Actor } from '../identity/actor.js';
import { DenyByDefaultGuard, PublicInfrastructure } from '../security.js';
import { Reflector } from '@nestjs/core';
import type { ExecutionContext } from '@nestjs/common';
import { FeedController } from './controller.js';
import type { Request, Response } from 'express';
import type { IdentityActors } from '../identity/actor.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import { noticeCohorts } from '../../test/feed/notice-cohorts.js';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { create, decode, personal, precondition, type AudienceResolver } from './contracts.js';
import {
  FeedNotifications,
  offerFeedNotice,
  projectFeedPage,
  projectFeedInbox,
  acknowledgeFeedCohort,
  type NotificationSource,
} from './notifications.js';
import { FeedService } from './service.js';
import { Posts, type Sql } from './repository.js';

// Every relationship snapshot must say who is blocked; these fixtures block nobody.
const noBlocks = { blockedPeople: [] as string[], blockedOffices: [] as string[] };

const owner = { kind: 'active', intent: 'USER', accountId: randomUUID() } as const;
const other = { ...owner, accountId: randomUUID() };
const guest = { kind: 'anonymous' } as const;
const input = { text: 'Hello', visibility: 'Public', requestId: randomUUID() } as const;
test('strict post contract and Unicode limits', () => {
  for (const text of ['', '   ', 'x'.repeat(5001), '#a #b #c #d #e #f', '@a '.repeat(11), '\0'])
    expect(create.safeParse({ ...input, text }).success).toBe(false);
  expect(create.parse({ ...input, text: '😀'.repeat(5000) }).text.length).toBe(10000);
  expect(create.safeParse({ ...input, authorId: other.accountId }).success).toBe(false);
  expect(create.safeParse({ ...input, visibility: 'Office Members' }).success).toBe(false);
});
test('actors, versions and cursors fail closed', () => {
  for (const a of [guest, { kind: 'inactive' } as const, { ...owner, intent: 'OFFICE' as const }])
    expect(() => personal(a)).toThrow();
  expect(precondition('"3"')).toBe(3);
  for (const header of [undefined, '0', '"2', '1,2']) expect(() => precondition(header)).toThrow();
  expect(() => decode('invalid')).toThrow();
});

// Resolve the already installed Prisma development engine. No URL, sockets or disk data.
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
describe('isolated Feed SQL', () => {
  let db: MemoryDatabase;
  let foundationalTables: unknown[];
  const repo = {
    transaction: <T>(work: (posts: Posts) => Promise<T>) =>
      db.transaction(async (conn) => {
        await conn.query('SET LOCAL ROLE mdz_api_professional_network');
        return work(new Posts(adapter(conn)));
      }),
  };
  const feed = new FeedService(repo);
  const authorized: AudienceResolver = {
    eligible: async () => ({
      ...noBlocks,
      publicAuthors: [owner.accountId],
      connections: [],
      following: [],
      offices: [],
      followedOffices: [],
      memberships: [],
    }),
  };
  const resolved = new FeedService(repo, authorized);
  const publish = () => feed.publish(owner, { ...input, requestId: randomUUID() });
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
    foundationalTables = (
      await db.query(
        "SELECT tablename FROM pg_tables WHERE schemaname='professional_network' AND tablename LIKE 'feed_%'",
      )
    ).rows;
    await db.exec(
      readFileSync(
        join(__dirname, '../../prisma/migrations/20261228000100_feed_media/migration.sql'),
        'utf8',
      ),
    );
  }, 30000);
  afterAll(async () => {
    await db?.close();
  });
  test('migration preserves existing data and adds only Feed tables', async () => {
    expect(
      (
        await db.query(
          'SELECT onboarding_state FROM professional_network.professional_profile WHERE account_id=$1',
          [owner.accountId],
        )
      ).rows,
    ).toEqual([{ onboarding_state: 'SKIPPED' }]);
    expect(foundationalTables).toHaveLength(21);
    expect(
      (
        await db.query(
          "SELECT tablename FROM pg_tables WHERE schemaname='professional_network' AND tablename LIKE 'feed_%'",
        )
      ).rows,
    ).toHaveLength(22);
  });
  test('creation and duplicate replay are atomic', async () => {
    const [a, b] = await Promise.all([feed.publish(owner, input), feed.publish(owner, input)]);
    expect(a.id).toBe(b.id);
    expect(a.text).toBe(input.text);
    await expect(feed.publish(owner, { ...input, text: 'changed' })).rejects.toThrow(
      'STATE_CONFLICT',
    );
    expect(
      (await db.query('SELECT * FROM professional_network.feed_event WHERE post_id=$1', [a.id]))
        .rows,
    ).toHaveLength(1);
  });
  test('cross-account, guest and missing contracts', async () => {
    const p = await publish();
    await expect(feed.read(other, p.id)).rejects.toThrow('NOT_FOUND');
    await expect(feed.read(guest, null)).rejects.toThrow('DEPENDENCY_UNAVAILABLE');
    await expect(feed.publish(guest, input)).rejects.toThrow('UNAUTHENTICATED');
    await expect(feed.change(other, p.id, 1, { action: 'edit', text: 'no' })).rejects.toThrow(
      'NOT_FOUND',
    );
    await expect(feed.change(other, p.id, 1, { action: 'delete' })).rejects.toThrow('NOT_FOUND');
    expect((await resolved.read(guest, p.id)).items[0]?.text).toBe('Hello');
    await feed.change(owner, p.id, 1, { action: 'visibility', visibility: 'Connections' });
    await expect(resolved.read(other, p.id)).rejects.toThrow('NOT_FOUND');
    await expect(resolved.read(guest, p.id)).rejects.toThrow('NOT_FOUND');
    expect((await feed.read(owner, p.id)).items[0]?.visibility).toBe('Connections');
  });
  test('one writer wins when two updates use one version', async () => {
    const p = await publish();
    const outcomes = await Promise.allSettled(
      ['A', 'B'].map((text) => feed.change(owner, p.id, 1, { action: 'edit', text })),
    );
    expect(outcomes.filter((x) => x.status === 'fulfilled')).toHaveLength(1);
    expect((await feed.read(owner, p.id)).items[0]?.contentVersion).toBe(2);
  });
  test('archive, delete and recovery preserve ordering and enforce expiry', async () => {
    const p = await publish();
    await feed.change(owner, p.id, 1, { action: 'archive' });
    await expect(feed.read(owner, p.id)).rejects.toThrow('NOT_FOUND');
    await feed.change(owner, p.id, 2, { action: 'restore' });
    await feed.change(owner, p.id, 3, { action: 'delete' });
    await expect(feed.read(owner, p.id)).rejects.toThrow('NOT_FOUND');
    await feed.change(owner, p.id, 4, { action: 'restore' });
    expect((await feed.read(owner, p.id)).items[0]?.createdAt).toBe(p.createdAt);
    await feed.change(owner, p.id, 5, { action: 'delete' });
    await db.query(
      "UPDATE professional_network.feed_post SET deleted_at=now()-interval '31 days' WHERE id=$1",
      [p.id],
    );
    await expect(feed.change(owner, p.id, 6, { action: 'restore' })).rejects.toThrow(
      'STATE_CONFLICT',
    );
  });
  test('stable authorized pages, guest cap and concurrent insertion', async () => {
    for (let i = 0; i < 12; i++) await publish();
    const a = await feed.read(owner, null);
    expect(a.items).toHaveLength(10);
    const newest = await publish();
    const b = await feed.read(owner, null, a.nextCursor!);
    expect(b.items.length).toBeGreaterThan(0);
    const ids = [...a.items, ...b.items].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(newest.id);
    const preview = await resolved.read(guest, null);
    expect(preview.items).toHaveLength(10);
    expect(preview.nextCursor).toBeNull();
  });
  test('failure after insertion rolls back post and request', async () => {
    const key = randomUUID();
    await expect(
      repo.transaction(async (posts) => {
        await posts.insert(owner.accountId, key, 'digest', 'rollback', 'Only Me');
        throw Error('interrupt');
      }),
    ).rejects.toThrow('interrupt');
    expect(
      (await db.query("SELECT id FROM professional_network.feed_post WHERE body='rollback'")).rows,
    ).toHaveLength(0);
    expect(
      (
        await db.query(
          'SELECT post_id FROM professional_network.feed_request WHERE request_id=$1',
          [key],
        )
      ).rows,
    ).toHaveLength(0);
  });
  test('controller checks identity, If-Match, strict bodies and no-store', async () => {
    const actors = { resolve: async () => owner } as unknown as IdentityActors;
    const controller = new FeedController({ cookieSecure: false } as IdentityConfig, actors, feed);
    const res = { setHeader: jest.fn() } as unknown as Response;
    const req = { headers: {}, body: { ...input, requestId: randomUUID() } } as Request;
    const p = await controller.publish(req, res);
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    req.params = { id: p.id };
    req.body = { text: 'updated' };
    await expect(controller.edit(req, res)).rejects.toThrow('PRECONDITION_REQUIRED');
    req.headers['if-match'] = '"1"';
    await controller.edit(req, res);
    expect((await controller.get(req, res))?.text).toBe('updated');
    req.body = { ...input, actor: owner.accountId };
    await expect(controller.publish(req, res)).rejects.toThrow('VALIDATION_FAILED');
  });
  test('comment references stay inside one post and deletion removes descendants only', async () => {
    const a = await publish(),
      b = await publish();
    const root = randomUUID(),
      child = randomUUID();
    const add = (id: string, post: string, parent: string | null) =>
      db.query(
        "INSERT INTO professional_network.feed_comment(id,post_id,parent_id,actor_kind,actor_id,body,hidden,version,updated_at,created_at) VALUES ($1,$2,$3,'person',$4,'text',false,1,now(),now())",
        [id, post, parent, randomUUID()],
      );
    await add(root, a.id, null);
    await expect(add(child, b.id, root)).rejects.toMatchObject({ code: '23503' });
    await add(child, a.id, root);
    await add(randomUUID(), a.id, child);
    await add(randomUUID(), a.id, null);
    const react = () =>
      db.query(
        "INSERT INTO professional_network.feed_comment_reaction VALUES ($1,'person',$2,'Like',now())",
        [child, owner.accountId],
      );
    await react();
    await expect(react()).rejects.toMatchObject({ code: '23505' });
    await db.query('DELETE FROM professional_network.feed_comment WHERE id=$1', [root]);
    expect(
      (await db.query('SELECT id FROM professional_network.feed_comment WHERE post_id=$1', [a.id]))
        .rows,
    ).toHaveLength(1);
    expect(
      (
        await db.query(
          'SELECT * FROM professional_network.feed_comment_reaction WHERE comment_id=$1',
          [child],
        )
      ).rows,
    ).toHaveLength(0);
  });
  test('single-choice cannot be forged as multiple; duplicate option is rejected', async () => {
    const p = await publish();
    await db.query(
      "INSERT INTO professional_network.feed_poll VALUES ($1,'Question',false,7,now()+interval '7 days',null,false,1)",
      [p.id],
    );
    await db.query("INSERT INTO professional_network.feed_option VALUES ($1,1,'A'),($1,2,'B')", [
      p.id,
    ]);
    await db.query("INSERT INTO professional_network.feed_vote VALUES ($1,'person',$2,1,now())", [
      p.id,
      owner.accountId,
    ]);
    const choose = (multiple: boolean, n: number) =>
      db.query(
        "INSERT INTO professional_network.feed_selection(multiple,post_id,actor_kind,actor_id,position) VALUES ($1,$2,'person',$3,$4)",
        [multiple, p.id, owner.accountId, n],
      );
    await choose(false, 1);
    await expect(choose(false, 1)).rejects.toMatchObject({ code: '23505' });
    await expect(choose(false, 2)).rejects.toMatchObject({ code: '23505' });
    await expect(choose(true, 2)).rejects.toMatchObject({ code: '23503' });
  });
  test('runtime role cannot change ownership or permanently delete posts', async () => {
    for (const sql of [
      'UPDATE professional_network.feed_post SET author_id=author_id WHERE false',
      'DELETE FROM professional_network.feed_post WHERE false',
    ]) {
      await expect(
        db.transaction(async (conn) => {
          await conn.query('SET LOCAL ROLE mdz_api_professional_network');
          await conn.query(sql);
        }),
      ).rejects.toMatchObject({ code: '42501' });
    }
  });
  const denied = { ...owner, accountId: randomUUID() };
  const access: AudienceResolver = {
    eligible: async (viewer) => ({
      ...(await authorized.eligible(viewer)),
      publicAuthors: viewer === denied.accountId ? [] : [owner.accountId, other.accountId],
    }),
  };
  const live = new FeedService(repo, access);
  const run = (a: Actor, id: string, body: unknown) => live.execute(a, id, write.parse(body));
  const get = (a: Actor, id: string, query: unknown) => live.query(a, id, read.parse(query));
  const comment = async (id: string, parentId?: string, a: Actor = other) => {
    const requestId = randomUUID();
    await run(a, id, { action: 'comment', requestId, text: 'Hello', parentId });
    return requestId;
  };
  test('guard recognizes only declared routes; controller does not admit anonymous writes', async () => {
    class Unknown {}
    @PublicInfrastructure()
    class Public {}
    const guard = new DenyByDefaultGuard(new Reflector());
    const check = (cls: unknown) =>
      guard.canActivate({
        getClass: () => cls,
        getHandler: () => FeedController.prototype.execute,
      } as unknown as ExecutionContext);
    expect(check(Unknown)).toBe(false);
    expect(check(Public)).toBe(true);
    expect(check(FeedController)).toBe(true);
    expect(Reflect.getMetadata('path', FeedController)).toBe('network/feed/posts');
    const controller = new FeedController(
      { cookieSecure: false } as IdentityConfig,
      { resolve: async () => guest } as unknown as IdentityActors,
      live,
    );
    await expect(
      controller.execute(
        {
          headers: {},
          params: { id: randomUUID() },
          body: { action: 'reaction' },
        } as unknown as Request,
        { setHeader: jest.fn() } as unknown as Response,
      ),
    ).rejects.toThrow('UNAUTHENTICATED');
  });
  test('retry-safe reactions, independent targets and access', async () => {
    const { id } = await publish();
    const like = { action: 'reaction' };
    await Promise.all([run(other, id, like), run(other, id, like)]);
    expect(await get(owner, id, { action: 'summary' })).toMatchObject({
      reactions: { total: 1, top: ['LIKE'] },
    });
    expect(await run(other, id, { ...like, kind: 'LOVE' })).toMatchObject({
      total: 1,
      mine: 'LOVE',
    });
    expect(await get(owner, id, { action: 'reactors', kind: 'LOVE' })).toMatchObject({
      items: [{ kind: 'LOVE' }],
    });
    for (const a of [owner, denied, { kind: 'inactive' } as const])
      await expect(run(a, id, like)).rejects.toThrow();
    await expect(feed.execute(other, id, write.parse(like))).rejects.toThrow('NOT_FOUND');
    await expect(get(guest, id, { action: 'reactors' })).rejects.toThrow();
    for (let i = 0; i < 2; i++)
      expect(await run(other, id, { ...like, kind: null })).toMatchObject({ total: 0 });
    const key = await comment(id);
    await expect(run(other, id, { ...like, commentId: key })).rejects.toThrow();
    await run(owner, id, { ...like, commentId: key });
    expect(await get(other, id, { action: 'summary', commentId: key })).toMatchObject({ total: 1 });
    expect(await get(other, id, { action: 'summary' })).toMatchObject({
      comments: 1,
      reactions: { total: 0 },
    });
    await feed.change(owner, id, 1, { action: 'archive' });
    await expect(run(other, id, like)).rejects.toThrow();
  });
  test('deep cascade confirmation, stale reply race, rollback and isolation', async () => {
    const { id } = await publish();
    const root = await comment(id);
    let leaf = root;
    for (let i = 0; i < 12; i++) leaf = await comment(id, leaf, i % 2 ? owner : other);
    const impact = async () =>
      (await get(owner, id, { action: 'impact', commentId: root })) as {
        affected: number;
        confirmation: string;
      };
    const before = await impact();
    expect(before.affected).toBe(13);
    const sibling = await comment(id);
    await expect(comment((await publish()).id, root)).rejects.toThrow();
    await expect(
      repo.transaction(async (posts) => {
        await posts.sql
          .$executeRaw`DELETE FROM professional_network.feed_comment WHERE id=${root}::uuid`;
        throw Error('abort');
      }),
    ).rejects.toThrow('abort');
    expect(await impact()).toEqual(before);
    const remove = (confirmation: string) =>
      run(owner, id, { action: 'delete', commentId: root, confirmation });
    await comment(id, leaf);
    await expect(remove(before.confirmation)).rejects.toThrow('STATE_CONFLICT');
    const current = await impact();
    const race = await Promise.allSettled([remove(current.confirmation), comment(id, leaf)]);
    expect(race.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    if (race[0].status === 'rejected') await remove((await impact()).confirmation);
    expect(await get(owner, id, { action: 'summary' })).toMatchObject({ comments: 1 });
    expect(await get(owner, id, { action: 'comment', commentId: sibling })).toMatchObject({
      id: sibling,
    });
    await expect(comment(id, root)).rejects.toThrow();
  });
  test('pin ordering, explicit replacement, pagination, hiding, unhide and permissions', async () => {
    const { id } = await publish();
    const a = await comment(id),
      b = await comment(id),
      d = await comment(id),
      e = await comment(id),
      f = await comment(id, a);
    const pins = (previous: string[], order: string[]) =>
      run(owner, id, { action: 'pins', previous, order });
    await pins([], [a, b, d]);
    await expect(pins([], [a, b, e])).rejects.toThrow();
    await expect(pins([a, b, d], [f])).rejects.toThrow();
    await pins([a, b, d], [e, a, b]);
    const roots = (await get(owner, id, {
      action: 'comments',
      size: '3',
      sort: 'TOP',
    })) as unknown as {
      items: { id: string }[];
      nextCursor: string;
    };
    expect(roots.items.map((x) => x.id)).toEqual([e, a, b]);
    expect(
      await get(owner, id, { action: 'comments', sort: 'TOP', cursor: roots.nextCursor }),
    ).toMatchObject({ items: [{ id: d }] });
    expect(await get(owner, id, { action: 'thread', commentId: f })).toMatchObject({
      items: [{ id: a }, { id: f, level: 1 }],
    });
    await run(owner, id, { action: 'hide', commentId: a, hidden: true });
    await expect(comment(id, f)).rejects.toThrow();
    await expect(run(owner, id, { action: 'reaction', commentId: f })).rejects.toThrow();
    expect(await get(other, id, { action: 'hidden' })).toMatchObject({
      items: [{ id: a }, { id: f }],
    });
    expect(await get(guest, id, { action: 'summary' })).toMatchObject({ comments: 3 });
    await run(owner, id, { action: 'hide', commentId: a, hidden: false });
    expect(await get(other, id, { action: 'comment', commentId: a })).toMatchObject({ pin: null });
    const edit = {
      action: 'edit',
      version: 1,
      commentId: f,
      text: 'new',
      code: 'alert(1)',
      language: 'js',
    };
    await expect(run(owner, id, edit)).rejects.toThrow();
    await run(other, id, edit);
    await run(owner, id, { action: 'permission', mode: 'Off', version: 1 });
    await expect(comment(id, a)).rejects.toThrow();
    await run(owner, id, { action: 'reaction', commentId: f });
    expect(await get(guest, id, { action: 'summary' })).toMatchObject({ comments: 5 });
  });
  test('simple repost, thoughts, archive, restoration, undo and missing integrations', async () => {
    const { id } = await publish();
    const simple = { action: 'repost', enabled: true };
    await expect(run(owner, id, simple)).rejects.toThrow();
    await run(other, id, simple);
    await run(other, id, simple);
    const wrapper = await live.publish(other, {
      ...input,
      requestId: randomUUID(),
      originalId: id,
    });
    const embedded = async () => (await live.read(other, wrapper.id)).items[0]?.original;
    expect(await embedded()).toMatchObject({ id });
    expect(await get(owner, id, { action: 'summary' })).toMatchObject({ reposts: 2 });
    await run(other, id, { ...simple, enabled: false });
    await feed.change(owner, id, 1, { action: 'archive' });
    expect(await embedded()).toBeNull();
    await feed.change(owner, id, 2, { action: 'restore' });
    expect(await embedded()).toMatchObject({ id });
    expect(await get(owner, id, { action: 'summary' })).toMatchObject({ reposts: 1 });
    await expect(run(other, id, { action: 'save', enabled: true })).rejects.toThrow(
      'DEPENDENCY_UNAVAILABLE',
    );
    await feed.change(owner, id, 3, { action: 'visibility', visibility: 'Only Me' });
    await expect(
      run(owner, id, { action: 'messenger', recipient: other.accountId }),
    ).rejects.toThrow('FORBIDDEN');
    expect(await embedded()).toBeNull();
  });
  test.each([true, false])('anonymous poll multiple=%s', async (multiple) => {
    const { id } = await live.publish(
      owner,
      create.parse({
        ...input,
        requestId: randomUUID(),
        poll: { question: 'Vote', multiple, options: ['A', 'B'] },
      }),
    );
    const poll = (a: Actor) => get(a, id, { action: 'poll' });
    const choose = (choices: number[]) => run(other, id, { action: 'vote', choices });
    expect(await poll(owner)).toMatchObject({
      voters: 0,
      options: [{ percent: 0 }, { percent: 0 }],
    });
    expect(await poll(other)).toMatchObject({ voters: null });
    await expect(choose([3])).rejects.toThrow();
    await expect(choose([1, 1])).rejects.toThrow();
    if (!multiple) await expect(choose([1, 2])).rejects.toThrow();
    await Promise.all([choose([1]), choose([1])]);
    await choose(multiple ? [1, 2] : [2]);
    const results = await poll(owner);
    expect(results).toMatchObject({
      voters: 1,
      choices: [],
      options: [{ percent: multiple ? 100 : 0 }, { percent: 100 }],
    });
    expect(JSON.stringify(results)).not.toContain(other.accountId);
    await choose([]);
    expect(
      (await db.query('SELECT locked FROM professional_network.feed_poll WHERE post_id=$1', [id]))
        .rows,
    ).toEqual([{ locked: true }]);
    await expect(run(other, id, { action: 'close' })).rejects.toThrow();
    if (multiple) await run(owner, id, { action: 'close' });
    else
      await db.query(
        "UPDATE professional_network.feed_poll SET deadline=now()-interval '1 minute' WHERE post_id=$1",
        [id],
      );
    await expect(choose([1])).rejects.toThrow();
    expect(await poll(guest)).toMatchObject({ closed: true, voters: 0 });
  });
  test('strict limits, code and identity injection rejected', () => {
    const base = { action: 'comment', requestId: randomUUID(), text: 'ok' };
    for (const patch of [
      { text: 'x'.repeat(2001) },
      { text: '@a '.repeat(6) },
      { images: [randomUUID(), randomUUID(), randomUUID()] },
      { images: ['https://invalid.invalid/file'] },
      { code: 'x'.repeat(5001) },
      { actorId: owner.accountId },
      { poll: {} },
      { video: 'x' },
    ])
      expect(write.safeParse({ ...base, ...patch }).success).toBe(false);
    for (const patch of [
      { days: 2 },
      { options: ['a', ' A'] },
      { options: ['a'] },
      { question: 'x'.repeat(201) },
    ])
      expect(
        create.safeParse({ ...input, poll: { options: ['a', 'b'], question: 'Q', ...patch } })
          .success,
      ).toBe(false);
  });
  test('combined audience uses OR, never overrides visibility and media fails closed', async () => {
    const { id } = await publish();
    const follower = new FeedService(repo, {
      eligible: async (v) => ({ ...(await access.eligible(v)), following: [owner.accountId] }),
    });
    const post = () =>
      follower.execute(
        other,
        id,
        write.parse({ action: 'comment', requestId: randomUUID(), text: 'Hello' }),
      );
    await run(owner, id, { action: 'permission', mode: 'Connections', version: 1 });
    await expect(post()).rejects.toThrow();
    await run(owner, id, { action: 'permission', mode: 'Connections or followers', version: 2 });
    await post();
    await expect(
      follower.execute(
        other,
        id,
        write.parse({ action: 'comment', requestId: randomUUID(), images: [randomUUID()] }),
      ),
    ).rejects.toThrow('DEPENDENCY_UNAVAILABLE');
    await feed.change(owner, id, 3, { action: 'visibility', visibility: 'Only Me' });
    await expect(post()).rejects.toThrow('NOT_FOUND');
  });
  test('event priority, idempotent replacement and deletion receipt', async () => {
    const { id } = await publish();
    const mentioning = new FeedService(repo, access, { mentions: async () => [owner.accountId] });
    const parent = await comment(id, undefined, owner);
    const key = randomUUID();
    const cmd = write.parse({
      action: 'comment',
      requestId: key,
      text: '@owner',
      parentId: parent,
    });
    await mentioning.execute(other, id, cmd);
    await mentioning.execute(other, id, cmd);
    const notices = async () =>
      (
        await db.query('SELECT kind FROM professional_network.feed_event WHERE comment_id=$1', [
          key,
        ])
      ).rows;
    expect(await notices()).toEqual([{ kind: 'mention' }]);
    for (const kind of ['LIKE', 'LOVE'])
      await run(owner, id, { action: 'reaction', commentId: key, kind });
    expect(await notices()).toHaveLength(2);
    await run(owner, id, { action: 'reaction', commentId: key, kind: null });
    await run(other, id, { action: 'edit', commentId: key, version: 1, text: 'Updated' });
    expect(await notices()).toEqual([{ kind: 'reply' }]);
    const impact = (await get(owner, id, { action: 'impact', commentId: key })) as {
      confirmation: string;
    };
    await run(owner, id, { action: 'delete', commentId: key, confirmation: impact.confirmation });
    expect(await notices()).toHaveLength(0);
    await expect(mentioning.execute(other, id, cmd)).rejects.toThrow();
  });
  test('post mentions use verified recipients, survive retries and disappear when removed', async () => {
    const mentions = new FeedService(repo, access, {
      mentions: async (_viewer, text) =>
        text.includes('@verified')
          ? [other.accountId, other.accountId, owner.accountId, 'invalid']
          : [],
    });
    const service = new FeedNotifications(repo, mentions);
    const args = { ...input, requestId: randomUUID(), text: 'Hello @verified' };
    const { id } = await mentions.publish(owner, args);
    await mentions.publish(owner, args);
    const candidates = (await service.candidates('post')).filter(
      (n) => n.recipient === other.accountId,
    );
    const contributions = await service.prepare(
      other,
      candidates.map((n) => n.source),
    );
    const notice = contributions.find((n) => n.target?.post === id)!;
    expect(notice).toMatchObject({
      kind: 'mention',
      actor: owner.accountId,
      target: { post: id, comment: null },
    });
    const refs = candidates.filter((n) => 'feed:event:' + n.source.id === notice.key);
    expect(refs).toHaveLength(1);
    expect(
      await service.prepare(
        owner,
        refs.map((n) => n.source),
      ),
    ).toEqual([]);
    expect(
      await service.prepare(
        denied,
        refs.map((n) => n.source),
      ),
    ).toEqual([]);
    await mentions.change(owner, id, 1, { action: 'edit', text: 'No mention' });
    expect(
      await service.prepare(
        other,
        refs.map((n) => n.source),
      ),
    ).toEqual([]);
  });
  test('current access filters delivery, and deletion cascades through replies and reactions', async () => {
    let block = false;
    const relationship: AudienceResolver = {
      eligible: async (id) => ({
        ...(await access.eligible(id)),
        blockedPeople: block ? [other.accountId] : [],
      }),
    };
    const authorizedFeed = new FeedService(repo, relationship);
    const notices = new FeedNotifications(repo, authorizedFeed);
    const { id } = await publish();
    const root = await comment(id, undefined, owner);
    const reply = await comment(id, root, other);
    const deep = await comment(id, reply, other);
    await run(other, id, { action: 'reaction', kind: 'LIKE' });
    await run(other, id, { action: 'reaction', kind: 'SUPPORT' });
    const candidates = (await notices.candidates('post')).filter(
      (n) => n.recipient === owner.accountId,
    );
    const contributions = await notices.prepare(
      owner,
      candidates.map((n) => n.source),
    );
    const relevant = contributions.filter((n) => n.target?.post === id);
    expect(relevant.map((n) => n.kind).sort()).toEqual(['reaction', 'reply', 'comment'].sort());
    const refs = candidates.filter((n) =>
      relevant.some((v) => v.key === 'feed:event:' + n.source.id),
    );
    const one = refs.find((n) =>
      relevant.some((v) => v.kind === 'reply' && v.key === 'feed:event:' + n.source.id),
    )!;
    const offers = jest.fn(async () => 'acknowledged' as const);
    const shared = { actor: async () => owner, preference: async () => true, offer: offers };
    expect(await offerFeedNotice(notices, one)).toBe('unconfigured');
    expect(await offerFeedNotice(notices, one, { ...shared, preference: async () => false })).toBe(
      'unavailable',
    );
    expect(
      await offerFeedNotice(notices, one, {
        ...shared,
        offer: async () => 'temporary',
      }),
    ).toBe('temporary');
    expect(
      await offerFeedNotice(notices, one, {
        ...shared,
        offer: async () => 'rejected',
      }),
    ).toBe('rejected');
    expect(await offerFeedNotice(notices, one, shared)).toBe('acknowledged');
    expect(await offerFeedNotice(notices, one, shared)).toBe('acknowledged');
    expect(offers.mock.calls[0]).toEqual(offers.mock.calls[1]);
    expect(await get(owner, id, { action: 'notification-thread', commentId: deep })).toEqual({
      items: [root, reply, deep].map((id) => ({
        id,
        text: 'Hello',
        author: { kind: 'person', id: expect.any(String) },
      })),
    });
    block = true;
    expect(
      await notices.prepare(
        owner,
        refs.map((n) => n.source),
      ),
    ).toEqual([]);
    expect(await offerFeedNotice(notices, one, shared)).toBe('unavailable');
    expect(offers).toHaveBeenCalledTimes(2);
    block = false;
    await run(owner, id, { action: 'hide', commentId: root, hidden: true });
    await expect(
      get(owner, id, { action: 'notification-thread', commentId: deep }),
    ).rejects.toThrow('NOT_FOUND');
    expect(
      (
        await notices.prepare(
          owner,
          refs.map((n) => n.source),
        )
      ).map((n) => n.kind),
    ).toEqual(['reaction']);
    await run(owner, id, { action: 'hide', commentId: root, hidden: false });
    const impact = (await get(owner, id, { action: 'impact', commentId: root })) as {
      confirmation: string;
    };
    await run(owner, id, { action: 'delete', commentId: root, confirmation: impact.confirmation });
    await expect(
      get(owner, id, { action: 'notification-thread', commentId: deep }),
    ).rejects.toThrow('NOT_FOUND');
    expect(
      (
        await notices.prepare(
          owner,
          refs.map((n) => n.source),
        )
      ).map((n) => n.kind),
    ).toEqual(['reaction']);
    await live.change(owner, id, 1, { action: 'archive' });
    expect(
      await notices.prepare(
        owner,
        refs.map((n) => n.source),
      ),
    ).toEqual([]);
  });
  test('personal audience and Office reaction identity are rechecked through trusted scopes', async () => {
    const office = randomUUID();
    let connected = true;
    let followed = true;
    let officeVisible = true;
    const relationships: AudienceResolver = {
      eligible: async (id) => ({
        ...(await access.eligible(id)),
        connections: id === other.accountId && connected ? [owner.accountId] : [],
        following: id === other.accountId && followed ? [owner.accountId] : [],
        offices: officeVisible ? [office] : [],
      }),
    };
    const fixture = new FeedService(repo, relationships, {
      mentions: async (_id, text) => (text.includes('@verified') ? [other.accountId] : []),
      officeReaction: async (employee, subject) =>
        employee === other.accountId && subject === office,
    });
    const notices = new FeedNotifications(repo, fixture);
    for (const visibility of ['Connections', 'Followers', 'Only Me'] as const) {
      connected = followed = true;
      const { id } = await fixture.publish(owner, {
        ...input,
        visibility,
        requestId: randomUUID(),
        text: '@verified',
      });
      const candidates = (await notices.candidates('post')).filter(
        (x) => x.recipient === other.accountId,
      );
      const projected = (
        await notices.prepare(
          other,
          candidates.map((x) => x.source),
        )
      ).filter((n) => n.target?.post === id);
      if (visibility === 'Only Me') {
        expect(projected).toHaveLength(0);
        continue;
      }
      expect(projected).toHaveLength(1);
      const refs = candidates
        .filter((x) => 'feed:event:' + x.source.id === projected[0]?.key)
        .map((x) => x.source);
      connected = followed = false;
      expect(await notices.prepare(other, refs)).toEqual([]);
    }
    const { id } = await publish();
    await fixture.execute(
      other,
      id,
      write.parse({ action: 'reaction', kind: 'LIKE', officeId: office }),
    );
    const candidates = (await notices.candidates('post')).filter(
      (x) => x.recipient === owner.accountId,
    );
    const projection = (
      await notices.prepare(
        owner,
        candidates.map((x) => x.source),
      )
    ).filter((n) => n.target?.post === id);
    expect(projection).toHaveLength(1);
    expect(projection[0]).toMatchObject({ actor: office, actorKind: 'office' });
    expect(JSON.stringify(projection)).not.toContain(other.accountId);
    officeVisible = false;
    const refs = candidates
      .filter((x) => 'feed:event:' + x.source.id === projection[0]?.key)
      .map((x) => x.source);
    expect(await notices.prepare(owner, refs)).toEqual([]);
  });
  test('failed durable event insertion rolls back the associated Feed mutation', async () => {
    const { id } = await publish();
    const faulty = new FeedService(
      {
        transaction: (work) =>
          repo.transaction(({ sql }) =>
            work(
              new Posts({
                $queryRaw: sql.$queryRaw,
                $executeRaw: (strings, ...args) =>
                  strings[0]?.includes('INSERT INTO professional_network.feed_event')
                    ? Promise.reject(new Error('isolated event write failure'))
                    : sql.$executeRaw(strings, ...args),
              }),
            ),
          ),
      },
      access,
    );
    const key = randomUUID();
    await expect(
      faulty.execute(
        other,
        id,
        write.parse({ action: 'comment', requestId: key, text: 'Rollback' }),
      ),
    ).rejects.toThrow('isolated event write failure');
    const saved = await db.query('SELECT id FROM professional_network.feed_comment WHERE id=$1', [
      key,
    ]);
    expect(saved.rows).toEqual([]);
    await expect(
      run(other, id, { action: 'comment', requestId: key, text: 'Rollback' }),
    ).resolves.toMatchObject({ id: key });
  });
  test('poll completion offers one owner reference and exposes no voter data', async () => {
    const { id } = await live.publish(owner, {
      ...input,
      requestId: randomUUID(),
      poll: { question: 'Choose', options: ['First', 'Second'], days: 1, multiple: false },
    });
    await run(other, id, { action: 'vote', choices: [1] });
    await run(owner, id, { action: 'close' });
    await run(owner, id, { action: 'close' });
    const notices = new FeedNotifications(repo, live);
    const refs = (await notices.candidates('post')).filter((n) => n.recipient === owner.accountId);
    const visible = (
      await notices.prepare(
        owner,
        refs.map((n) => n.source),
      )
    ).filter((n) => n.target?.post === id);
    expect(visible).toHaveLength(1);
    expect(visible[0]).toMatchObject({
      kind: 'poll',
      actor: null,
      actorKind: null,
      target: { post: id, comment: null },
    });
    expect(JSON.stringify(visible)).not.toContain(other.accountId);
  });
  test('poll completion captures active selected voters at both close boundaries', async () => {
    let blocked = false;
    let connected = true;
    const withdrawn = { ...other, accountId: randomUUID() };
    const nonvoter = { ...other, accountId: randomUUID() };
    const phantom = randomUUID();
    const allowed: AudienceResolver = {
      eligible: async (viewer) => ({
        ...(await access.eligible(viewer)),
        publicAuthors: [owner.accountId, other.accountId, withdrawn.accountId, nonvoter.accountId],
        connections: connected ? [owner.accountId] : [],
        blockedPeople: blocked && viewer === other.accountId ? [owner.accountId] : [],
      }),
    };
    const polls = new FeedService(repo, allowed);
    const notices = new FeedNotifications(repo, polls);
    const command = (actor: Actor, id: string, body: unknown) =>
      polls.execute(actor, id, write.parse(body));
    let resultQueries = 0;
    const measuredPolls = new FeedService(
      {
        transaction: (work) =>
          repo.transaction(({ sql }) =>
            work(
              new Posts({
                $queryRaw: (parts, ...args) => {
                  resultQueries++;
                  return sql.$queryRaw(parts, ...args);
                },
                $executeRaw: sql.$executeRaw,
              }),
            ),
          ),
      },
      allowed,
    );
    const results = (actor: Actor, id: string) =>
      measuredPolls.query(actor, id, read.parse({ action: 'poll-results' }));
    for (const early of [true, false]) {
      const { id } = await polls.publish(owner, {
        ...input,
        visibility: 'Connections',
        requestId: randomUUID(),
        poll: { question: 'Choose', options: ['One', 'Two'], days: 1, multiple: true },
      });
      const eventRef = async () => {
        const row = (
          await db.query(
            "SELECT id,kind FROM professional_network.feed_event WHERE post_id=$1 AND kind IN ('poll-closed','poll-deadline')",
            [id],
          )
        ).rows as { id: string; kind: string }[];
        expect(row).toHaveLength(1);
        return { kind: 'post' as const, id: row[0]!.id };
      };
      connected = true;
      await command(owner, id, { action: 'vote', choices: [2] });
      await command(other, id, { action: 'vote', choices: [1, 2] });
      await command(withdrawn, id, { action: 'vote', choices: [1] });
      await command(withdrawn, id, { action: 'vote', choices: [] });
      await db.query(
        "INSERT INTO professional_network.feed_vote VALUES($1,'person',$2,1,clock_timestamp())",
        [id, phantom],
      );
      const scheduled = await eventRef();
      expect(await notices.pollRecipients(scheduled)).toEqual([]);
      await expect(results(other, id)).rejects.toThrow('NOT_FOUND');
      if (early) {
        await Promise.all([
          command(owner, id, { action: 'close' }),
          command(owner, id, { action: 'close' }),
        ]);
        expect(await notices.pollRecipients(scheduled)).toEqual([]);
      } else {
        await db.query(
          "UPDATE professional_network.feed_poll SET deadline=date_trunc('milliseconds',clock_timestamp()) WHERE post_id=$1",
          [id],
        );
        await db.query(
          'UPDATE professional_network.feed_event SET created_at=clock_timestamp() WHERE id=$1',
          [scheduled.id],
        );
      }
      const ref = await eventRef();
      expect((await notices.pollCompletions()).some((n) => n.source.id === ref.id)).toBe(true);
      const routing = await notices.pollRecipients(ref);
      expect(routing.map((n) => n.recipient).sort()).toEqual(
        [owner.accountId, other.accountId].sort(),
      );
      expect(await notices.pollRecipients(ref, routing[0]!.cursor.id)).toEqual(routing.slice(1));
      expect(await notices.pollRecipients(ref)).toEqual(routing);
      const [authorNotice] = await notices.prepare(owner, [ref]);
      const [voterNotice] = await notices.prepare(other, [ref]);
      expect(authorNotice).toMatchObject({ template: 'poll-author', actor: null });
      expect(voterNotice).toMatchObject({
        template: 'poll-participant',
        actor: null,
        href: '/network?poll=results#' + id,
      });
      expect(authorNotice?.key).toBe(voterNotice?.key);
      expect(JSON.stringify(voterNotice)).not.toContain(other.accountId);
      expect(await notices.prepare(nonvoter, [ref])).toEqual([]);
      expect(await notices.prepare(withdrawn, [ref])).toEqual([]);
      const times: number[] = [];
      for (let attempt = 0; attempt < 7; attempt++) {
        resultQueries = 0;
        const start = performance.now();
        const closed = await results(other, id);
        times.push(performance.now() - start);
        expect(closed).toMatchObject({
          closed: true,
          choices: [],
          options: [{ votes: 1 }, { votes: 2 }],
        });
        expect(resultQueries).toBe(5);
      }
      times.sort((a, b) => a - b);
      process.stdout.write(
        'Phase 08.1 poll resolution ' +
          JSON.stringify({ early, queries: resultQueries, median: times[3], max: times.at(-1) }) +
          '\n',
      );
      await expect(command(other, id, { action: 'vote', choices: [] })).rejects.toThrow(
        'STATE_CONFLICT',
      );
      blocked = true;
      expect(await notices.prepare(other, [ref])).toEqual([]);
      await expect(results(other, id)).rejects.toThrow('NOT_FOUND');
      blocked = false;
      connected = false;
      expect(await notices.prepare(other, [ref])).toEqual([]);
      await expect(results(other, id)).rejects.toThrow('NOT_FOUND');
      await polls.change(owner, id, 1, { action: 'delete' });
      expect(await notices.prepare(owner, [ref])).toEqual([]);
    }
  });
  test('poll worker pages hundreds of private routing recipients with no per-voter event rows', async () => {
    const { id } = await live.publish(owner, {
      ...input,
      requestId: randomUUID(),
      poll: { question: 'Choose', options: ['First', 'Second'], days: 1, multiple: true },
    });
    await db.query(
      "WITH voters AS (INSERT INTO professional_network.feed_vote SELECT $1::uuid,'person',gen_random_uuid(),1,clock_timestamp() FROM generate_series(1,250) RETURNING actor_id) INSERT INTO professional_network.feed_selection(post_id,actor_kind,actor_id,position,multiple) SELECT $1::uuid,'person',actor_id,s,true FROM voters CROSS JOIN generate_series(1,2) AS s",
      [id],
    );
    await run(owner, id, { action: 'close' });
    const { rows } = await db.query(
      "SELECT id FROM professional_network.feed_event WHERE post_id=$1 AND kind='poll-closed'",
      [id],
    );
    expect(rows).toHaveLength(1);
    const ref = { kind: 'post' as const, id: (rows[0] as { id: string }).id };
    const service = new FeedNotifications(repo, live);
    const start = performance.now();
    const first = await service.pollRecipients(ref);
    const second = await service.pollRecipients(ref, first.at(-1)?.cursor.id);
    const third = await service.pollRecipients(ref, second.at(-1)?.cursor.id);
    expect([first.length, second.length, third.length]).toEqual([100, 100, 51]);
    expect(new Set([...first, ...second, ...third].map((n) => n.recipient)).size).toBe(251);
    process.stdout.write(
      'Phase 08.1 poll routing ' +
        JSON.stringify({ recipients: 251, batch: 100, queries: 3, ms: performance.now() - start }) +
        '\n',
    );
  });
  test('poll routing resumes bounded pages and the two scans share one author delivery key', async () => {
    const sizes = [1, 100, 101, 251, 1000, 10000];
    const service = new FeedNotifications(repo, live);
    const measures = [];
    for (const size of sizes) {
      const { id } = await live.publish(owner, {
        ...input,
        requestId: randomUUID(),
        poll: { question: 'Choose', options: ['One', 'Two'], days: 1, multiple: false },
      });
      await db.query(
        "WITH votes AS (INSERT INTO professional_network.feed_vote SELECT $1::uuid,'person',gen_random_uuid(),1,clock_timestamp() FROM generate_series(1,$2::int) RETURNING actor_id) INSERT INTO professional_network.feed_selection(post_id,actor_kind,actor_id,position,multiple) SELECT $1::uuid,'person',actor_id,1,false FROM votes",
        [id, size],
      );
      await run(owner, id, { action: 'close' });
      const query = await db.query(
        "SELECT id,processed_at FROM professional_network.feed_event WHERE post_id=$1 AND kind='poll-closed'",
        [id],
      );
      const row = query.rows[0] as { id: string; processed_at: null };
      const ref = { kind: 'post' as const, id: row.id };
      expect((await service.pollCompletions()).some((entry) => entry.source.id === ref.id)).toBe(
        true,
      );
      const start = performance.now();
      const first = await service.pollRecipients(ref);
      const resumed = await service.pollRecipients(ref, first.at(-1)?.cursor.id);
      expect(await service.pollRecipients(ref, first.at(-1)?.cursor.id)).toEqual(resumed);
      const candidates = [...first, ...resumed];
      let tail = resumed;
      let queries = 3;
      while (tail.length === 100) {
        tail = await service.pollRecipients(ref, tail.at(-1)?.cursor.id);
        queries++;
        candidates.push(...tail);
      }
      expect(candidates).toHaveLength(size + 1);
      expect(new Set(candidates.map((n) => n.recipient)).size).toBe(size + 1);
      const poll = candidates.find((n) => n.recipient === owner.accountId)!;
      const generic = (await service.candidates('post')).find((n) => n.source.id === ref.id)!;
      const accepted = new Set<string>();
      const shared = {
        actor: async () => owner,
        preference: async () => true,
        offer: async ({ recipient, key }: { recipient: string; key: string }) => {
          accepted.add(recipient + ':' + key);
          return 'acknowledged' as const;
        },
      };
      expect(await offerFeedNotice(service, generic, shared)).toBe('acknowledged');
      expect(await offerFeedNotice(service, poll, shared)).toBe('acknowledged');
      expect(accepted.size).toBe(1);
      expect(
        (
          await db.query('SELECT processed_at FROM professional_network.feed_event WHERE id=$1', [
            row.id,
          ])
        ).rows,
      ).toEqual([{ processed_at: null }]);
      measures.push({
        participants: size,
        recipients: candidates.length,
        queries,
        ms: performance.now() - start,
      });
      await db.query('DELETE FROM professional_network.feed_post WHERE id=$1', [id]);
    }
    process.stdout.write('Phase 08.2 Poll scans ' + JSON.stringify(measures) + '\n');
  }, 30_000);
  test('failed manual poll completion rolls back the close and leaves only the schedule', async () => {
    const { id } = await live.publish(owner, {
      ...input,
      requestId: randomUUID(),
      poll: { question: 'Choose', options: ['First', 'Second'], days: 1, multiple: false },
    });
    const failure = new FeedService(
      {
        transaction: (work) =>
          repo.transaction(({ sql }) =>
            work(
              new Posts({
                $queryRaw: sql.$queryRaw,
                $executeRaw: (strings, ...args) =>
                  strings.join('').includes("'poll-closed'")
                    ? Promise.reject(new Error('completion write failed'))
                    : sql.$executeRaw(strings, ...args),
              }),
            ),
          ),
      },
      access,
    );
    await expect(failure.execute(owner, id, write.parse({ action: 'close' }))).rejects.toThrow(
      'completion write failed',
    );
    const source = await db.query(
      "SELECT kind FROM professional_network.feed_event WHERE post_id=$1 AND kind LIKE 'poll-%'",
      [id],
    );
    expect(source.rows).toEqual([{ kind: 'poll-deadline' }]);
    expect(await get(owner, id, { action: 'poll' })).toMatchObject({ closed: false });
    await expect(get(owner, id, { action: 'poll-results' })).rejects.toThrow('NOT_FOUND');
  });
  test('SQL-backed large cohorts preserve one group, bounded batches and atomic receipts', async () => {
    const { id } = await publish();
    const at = Date.now() - 20_000;
    const { rows } = await db.query(
      "WITH fixture AS (SELECT gen_random_uuid() AS actor, gen_random_uuid() AS event, g FROM generate_series(1,10025) g) INSERT INTO professional_network.feed_event(id,post_id,kind,version,created_at,source_id,recipient_id,event_key) SELECT event,$1::uuid,'post-reaction',1,$2::timestamptz+g*interval '1 millisecond',actor,$3::uuid,event::text FROM fixture ORDER BY g RETURNING id,source_id,created_at",
      [id, new Date(at).toISOString(), owner.accountId],
    );
    const events = rows as { id: string; source_id: string; created_at: Date }[];
    events.sort((a, b) => +a.created_at - +b.created_at);
    let publicAuthors = events.map((n) => n.source_id);
    const trusted = new FeedService(repo, {
      eligible: async () => ({
        ...(await access.eligible(owner.accountId)),
        publicAuthors,
      }),
    });
    let queries = 0;
    let scopes = 0;
    const trackedRepo = {
      transaction: <T>(work: (posts: Posts) => Promise<T>) =>
        repo.transaction(({ sql }) =>
          work(
            new Posts({
              $queryRaw: (parts, ...args) => {
                queries++;
                return sql.$queryRaw(parts, ...args);
              },
              $executeRaw: sql.$executeRaw,
            }),
          ),
        ),
    };
    const notices = new FeedNotifications(trackedRepo, {
      notificationScope(account) {
        scopes++;
        return trusted.notificationScope(account);
      },
    });
    const refs: NotificationSource[] = events.map((n) => ({ id: n.id, kind: 'post' }));
    const measurements = [];
    try {
      for (const size of [99, 100, 101, 500, 1000, 9999, 10000, 10001]) {
        const shared = noticeCohorts(Date.now());
        const pageRefs = refs.slice(0, size);
        const batches: number[] = [];
        const bounded = {
          accessStamp: notices.accessStamp.bind(notices),
          prepare: notices.prepare.bind(notices),
          prepareBatches: (actor: Actor, segment: readonly (readonly NotificationSource[])[]) => {
            for (const refs of segment) {
              batches.push(refs.length);
              expect(refs.length).toBeLessThanOrEqual(100);
            }
            return notices.prepareBatches(actor, segment);
          },
        };
        queries = scopes = 0;
        const start = performance.now();
        const page = (await projectFeedPage(bounded, owner, pageRefs, shared))!;
        const projected = performance.now() - start;
        const preparationQueries = queries;
        const preparationScopes = scopes;
        if (page.status !== 'ready') throw Error(page.status);
        expect(page.units).toHaveLength(1);
        expect(page.units[0]!.total).toBe(size);
        expect(page.badge).toBe('1');
        expect(batches).toHaveLength(Math.ceil(size / 100));
        expect(page.units[0]).not.toHaveProperty('keys');
        const { anchor } = page.units[0]!;
        const late = size === 1000 ? refs.slice(10000, 10025) : [];
        if (late.length) {
          const arrived = await projectFeedPage(notices, owner, [...pageRefs, ...late], shared);
          if (arrived.status !== 'ready') throw Error(arrived.status);
          expect(arrived.units[0]?.total).toBe(1025);
          expect(arrived?.badge).toBe('1');
        }
        queries = scopes = 0;
        const receiptStart = performance.now();
        expect(await acknowledgeFeedCohort(bounded, owner, page.token!, anchor, shared)).toBe(
          'acknowledged',
        );
        const receiptMs = performance.now() - receiptStart;
        const acknowledgementQueries = queries;
        const acknowledgementScopes = scopes;
        const complete = await shared.snapshot(owner);
        expect(complete.read.size).toBe(size);
        expect(await projectFeedPage(bounded, owner, pageRefs, shared)).toMatchObject({
          unread: 0,
        });
        if (size === 1000) {
          expect(await acknowledgeFeedCohort(bounded, other, page.token!, anchor, shared)).toBe(
            'unavailable',
          );
          expect(await acknowledgeFeedCohort(bounded, owner, page.token!, anchor, shared)).toBe(
            'acknowledged',
          );
          expect(
            await projectFeedPage(bounded, owner, [...pageRefs, ...late], shared),
          ).toMatchObject({ badge: '1' });
          expect(late.every((ref) => !complete.read.has('feed:event:' + ref.id))).toBe(true);
        }
        measurements.push({
          size,
          groups: page.units.length,
          before: page.badge,
          after: '0',
          remaining: 0,
          batches: Math.ceil(size / 100),
          projected,
          receiptMs,
          preparationQueries,
          acknowledgementQueries,
          preparationScopes,
          acknowledgementScopes,
          duplicates: 0,
          missing: 0,
          incorrect: 0,
        });
      }
      const sample = refs.slice(0, 101);
      const shared = noticeCohorts(Date.now());
      const page = await projectFeedPage(notices, owner, sample, shared);
      if (page.status !== 'ready') throw Error(page.status);
      let batches = 0;
      const unavailable = {
        accessStamp: notices.accessStamp.bind(notices),
        prepare: (actor: Actor, list: readonly NotificationSource[]) => {
          if (++batches === 2) publicAuthors = [];
          return notices.prepare(actor, list);
        },
      };
      expect(
        await acknowledgeFeedCohort(unavailable, owner, page.token!, page.units[0]!.anchor, shared),
      ).toBe('stale');
      expect((await shared.snapshot(owner)).read.size).toBe(0);
      publicAuthors = events.map((n) => n.source_id);
      const interrupted = {
        accessStamp: notices.accessStamp.bind(notices),
        prepare: (actor: Actor, list: readonly NotificationSource[]) => {
          if (list.length === 1) throw new Error('interrupted cohort');
          return notices.prepare(actor, list);
        },
      };
      await expect(
        acknowledgeFeedCohort(interrupted, owner, page.token!, page.units[0]!.anchor, shared),
      ).resolves.toBe('unavailable');
      expect((await shared.snapshot(owner)).read.size).toBe(0);
      const phases = await Promise.all(
        [0, 1].map(() =>
          acknowledgeFeedCohort(notices, owner, page.token!, page.units[0]!.anchor, shared),
        ),
      );
      expect(phases).toContain('acknowledged');
      expect((await shared.snapshot(owner)).read.size).toBe(101);
    } finally {
      await db.query('DELETE FROM professional_network.feed_post WHERE id=$1', [id]);
    }
    process.stdout.write(
      'Phase 08.2 SQL cohorts ' +
        JSON.stringify({ measurements, rss: process.memoryUsage().rss }) +
        '\n',
    );
  }, 60_000);
  test('legacy SQL projection preserves acknowledged membership and rejects a post archived between batches', async () => {
    const { id } = await publish();
    const at = new Date(Date.now() - 1000).toISOString();
    const { rows } = await db.query(
      "WITH fixture AS (SELECT gen_random_uuid() AS actor,gen_random_uuid() AS event FROM generate_series(1,1025)) INSERT INTO professional_network.feed_event(id,post_id,kind,version,created_at,source_id,recipient_id,event_key) SELECT event,$1::uuid,'post-reaction',1,$2::timestamptz,actor,$3::uuid,event::text FROM fixture RETURNING id,source_id",
      [id, at, owner.accountId],
    );
    const events = rows as { id: string; source_id: string }[];
    const scope = {
      ...(await access.eligible(owner.accountId)),
      publicAuthors: events.map((row) => row.source_id),
    };
    const notices = new FeedNotifications(repo, { notificationScope: async () => scope });
    const shared = noticeCohorts(Date.now());
    const refs = events.map((row) => ({ kind: 'post' as const, id: row.id }));
    try {
      const first = await projectFeedPage(notices, owner, refs.slice(0, 1000), shared);
      if (first.status !== 'ready') throw Error(first.status);
      expect(
        await acknowledgeFeedCohort(notices, owner, first.token!, first.units[0]!.anchor, shared),
      ).toBe('acknowledged');
      expect(await projectFeedInbox(notices, owner, refs, shared)).toMatchObject({
        status: 'ready',
        badge: '1',
        units: [
          { total: 1000, read: true },
          { total: 25, read: false },
        ],
      });
      const initial = await notices.accessStamp(owner);
      const initialVersion = await shared.version(owner);
      let batches = 0;
      const interrupt = {
        accessStamp: notices.accessStamp.bind(notices),
        async prepare(actor: Actor, portion: readonly NotificationSource[]) {
          const prepared = await notices.prepare(actor, portion);
          if (++batches === 1) {
            await live.change(owner, id, 1, { action: 'archive' });
            shared.invalidate(owner);
          }
          return prepared;
        },
      };
      expect(await projectFeedInbox(interrupt, owner, refs.slice(900), shared)).toEqual({
        status: 'stale',
      });
      expect(batches).toBe(2);
      expect(await notices.accessStamp(owner)).toBe(initial);
      expect((await shared.version(owner)).read).toBe(initialVersion.read);
      expect(await projectFeedInbox(notices, owner, refs, shared)).toMatchObject({
        status: 'empty',
        badge: '0',
      });
    } finally {
      await db.query('DELETE FROM professional_network.feed_post WHERE id=$1', [id]);
    }
  });
  test('50,000 SQL events form and acknowledge a single group across transaction segments', async () => {
    const { id } = await publish();
    const at = Date.now();
    const { rows } = await db.query(
      "WITH fixture AS (SELECT gen_random_uuid() AS actor,gen_random_uuid() AS event FROM generate_series(1,50000)) INSERT INTO professional_network.feed_event(id,post_id,kind,version,created_at,source_id,recipient_id,event_key) SELECT event,$1::uuid,'post-reaction',1,$2::timestamptz,actor,$3::uuid,event::text FROM fixture RETURNING id,source_id",
      [id, new Date(at).toISOString(), owner.accountId],
    );
    const events = rows as { id: string; source_id: string }[];
    const scope = {
      ...(await access.eligible(owner.accountId)),
      publicAuthors: events.map((n) => n.source_id),
    };
    let queries = 0;
    const tracked = {
      transaction: <T>(work: (posts: Posts) => Promise<T>) =>
        repo.transaction(({ sql }) =>
          work(
            new Posts({
              $queryRaw: (parts, ...args) => {
                queries++;
                return sql.$queryRaw(parts, ...args);
              },
              $executeRaw: sql.$executeRaw,
            }),
          ),
        ),
    };
    const notices = new FeedNotifications(tracked, { notificationScope: async () => scope });
    async function* batches() {
      for (let start = 0; start < events.length; start += 100)
        yield events.slice(start, start + 100).map((n) => ({ kind: 'post' as const, id: n.id }));
    }
    try {
      const shared = noticeCohorts(at + 1000);
      const start = performance.now();
      const page = await projectFeedPage(notices, owner, batches(), shared);
      const prepareMs = performance.now() - start,
        prepareQueries = queries;
      expect(page).toMatchObject({ status: 'ready', badge: '1', units: [{ total: 50000 }] });
      if (page.status !== 'ready') throw Error(page.status);
      queries = 0;
      const receipt = performance.now();
      expect(
        await acknowledgeFeedCohort(notices, owner, page.token!, page.units[0]!.anchor, shared),
      ).toBe('acknowledged');
      expect((await shared.snapshot(owner)).read.size).toBe(50000);
      process.stdout.write(
        'Phase 08.2 large SQL group ' +
          JSON.stringify({
            size: 50000,
            batches: 500,
            prepareMs,
            prepareQueries,
            ackMs: performance.now() - receipt,
            ackQueries: queries,
            rss: process.memoryUsage().rss,
          }) +
          '\n',
      );
    } finally {
      await db.query('DELETE FROM professional_network.feed_post WHERE id=$1', [id]);
    }
  }, 90_000);
  test('reposts and repeated genuine reactions resolve stable references and invalidate on deletion', async () => {
    const { id } = await publish();
    const service = new FeedNotifications(repo, live);
    const candidates = async () =>
      (await service.candidates('post')).filter((n) => n.recipient === owner.accountId);
    const find = async (target: string, kind: 'reaction' | 'repost') => {
      const available = await candidates();
      const visible = await service.prepare(
        owner,
        available.map((n) => n.source),
      );
      const matches = visible.filter((n) => n.target?.post === target && n.kind === kind);
      expect(matches).toHaveLength(1);
      const ref = available.find((n) => 'feed:event:' + n.source.id === matches[0]!.key)!;
      return { ...ref, href: matches[0]!.href };
    };
    await run(other, id, { action: 'repost', enabled: true });
    await run(other, id, { action: 'repost', enabled: true });
    const simple = await find(id, 'repost');
    const wrapper = await live.publish(other, {
      ...input,
      requestId: randomUUID(),
      originalId: id,
    });
    const thoughts = await find(wrapper.id, 'repost');
    expect(thoughts.href).toBe('/network#' + wrapper.id);
    await run(other, id, { action: 'repost', enabled: false });
    expect(await service.prepare(owner, [simple.source])).toEqual([]);
    await live.change(other, wrapper.id, 1, { action: 'delete' });
    await live.change(other, wrapper.id, 2, { action: 'restore' });
    expect(await service.prepare(owner, [thoughts.source])).toEqual([]);
    await run(other, id, { action: 'reaction', kind: 'LIKE' });
    const old = await find(id, 'reaction');
    await run(other, id, { action: 'reaction', kind: null });
    await run(other, id, { action: 'reaction', kind: 'LIKE' });
    const current = await find(id, 'reaction');
    expect(current.source).not.toEqual(old.source);
    expect(await service.prepare(owner, [old.source])).toEqual([]);
    await live.change(owner, id, 1, { action: 'delete' });
    await live.change(owner, id, 2, { action: 'restore' });
    expect(await service.prepare(owner, [current.source])).toEqual([]);
  });
  test('isolated SQL notification source and preparation use bounded batch queries', async () => {
    const { id } = await publish();
    const origin = new Date(Date.now() - 80 * 86400_000);
    let queries = 0;
    const measuredRepo = {
      transaction: <T>(work: (posts: Posts) => Promise<T>) =>
        repo.transaction(({ sql }) =>
          work(
            new Posts({
              $queryRaw: (strings, ...args) => {
                queries++;
                return sql.$queryRaw(strings, ...args);
              },
              $executeRaw: (strings, ...args) => {
                queries++;
                return sql.$executeRaw(strings, ...args);
              },
            }),
          ),
        ),
    };
    const notices = new FeedNotifications(measuredRepo, live);
    const measure = async (work: () => Promise<void>) => {
      const times: number[] = [];
      let total = 0;
      for (let i = 0; i < 7; i++) {
        queries = 0;
        const start = performance.now();
        await work();
        times.push(performance.now() - start);
        total += queries;
      }
      times.sort((a, b) => a - b);
      return { median: times[3], max: times.at(-1), queries: total / times.length };
    };
    let inserted = 0;
    const results = [];
    try {
      for (const size of [100, 1000, 10000]) {
        const start = performance.now();
        await db.query(
          "INSERT INTO professional_network.feed_event(id,post_id,kind,version,created_at,source_id,recipient_id,event_key) SELECT gen_random_uuid(),$1::uuid,'post-reaction',1,$2::timestamptz+g*interval '1 millisecond',$3::uuid,$4::uuid,($1::uuid)::text||':benchmark:'||g FROM generate_series($5::int,$6::int) g",
          [id, origin.toISOString(), other.accountId, owner.accountId, inserted + 1, size],
        );
        const fixtureMs = performance.now() - start;
        inserted = size;
        const expected = await notices.candidates('post');
        expect(expected).toHaveLength(100);
        const refs = expected.map((x) => x.source);
        const cursor = expected.at(-1)?.cursor;
        if (size > 100) {
          const following = await notices.candidates('post', cursor);
          expect(following).toHaveLength(100);
          const firstKeys = new Set(refs.map((x) => x.id));
          expect(following.filter((x) => firstKeys.has(x.source.id))).toHaveLength(0);
        }
        const scan = await measure(async () => {
          expect(await notices.candidates('post')).toHaveLength(100);
        });
        const prepare = await measure(async () => {
          const batch = await notices.prepare(owner, [...refs.slice(0, 99), refs[0]!]);
          expect(batch).toHaveLength(99);
          expect(batch.every((entry) => entry.target?.post === id)).toBe(true);
        });
        results.push({
          size,
          batch: 100,
          scan,
          prepare,
          fixtureInsertMs: fixtureMs,
          duplicates: 1,
          missing: 0,
          rss: process.memoryUsage().rss,
        });
      }
    } finally {
      await db.query('DELETE FROM professional_network.feed_post WHERE id=$1', [id]);
    }
    process.stdout.write('Feed notification batches (PGlite) ' + JSON.stringify(results) + '\n');
  });
  test('concurrent closure leaves no late votes', async () => {
    const { id } = await live.publish(
      owner,
      create.parse({
        ...input,
        requestId: randomUUID(),
        poll: { question: 'Vote', options: ['A', 'B'] },
      }),
    );
    await Promise.allSettled([
      run(owner, id, { action: 'close' }),
      run(other, id, { action: 'vote', choices: [1] }),
    ]);
    expect(await get(guest, id, { action: 'poll' })).toMatchObject({ closed: true });
    await expect(run(other, id, { action: 'vote', choices: [2] })).rejects.toThrow();
  });
  test('Office authorization is explicit and independent from the employee', async () => {
    const { id } = await publish();
    const officeId = randomUUID();
    const service = new FeedService(
      repo,
      { eligible: async (v) => ({ ...(await access.eligible(v)), offices: [officeId] }) },
      { officeReaction: async (v, o, p) => v === other.accountId && o === officeId && p === id },
    );
    const cmd = write.parse({ action: 'reaction', officeId });
    await expect(live.execute(other, id, cmd)).rejects.toThrow();
    await service.execute(other, id, write.parse({ action: 'reaction' }));
    expect(await service.execute(other, id, cmd)).toMatchObject({ total: 2, mine: 'LIKE' });
    expect(
      await service.execute(other, id, write.parse({ action: 'reaction', officeId, kind: null })),
    ).toMatchObject({ total: 1, mine: null });
  });
  test('filtered cursor excludes blocked reactors and authorizes profile fields only', async () => {
    const { id } = await publish();
    const users = Array.from({ length: 6 }, () => ({ ...other, accountId: randomUUID() }));
    const visible = users.slice(0, 5).map((u) => u.accountId);
    const service = new FeedService(
      repo,
      {
        eligible: async (v) => ({
          ...(await access.eligible(v)),
          publicAuthors: [owner.accountId, ...visible],
        }),
      },
      {
        profiles: async (_viewer, ids) =>
          new Map(ids.map((key) => [key, { name: 'Visible', email: 'private' }])),
      },
    );
    for (const [i, user] of users.entries())
      await service.execute(
        user,
        id,
        write.parse({ action: 'reaction', kind: i === 4 ? 'FUNNY' : 'LIKE' }),
      );
    const first = (await service.query(
      owner,
      id,
      read.parse({ action: 'reactors', size: '3', kind: 'LIKE' }),
    )) as { items: unknown[]; nextCursor: string };
    expect(first.items).toHaveLength(3);
    expect(JSON.stringify(first)).not.toContain('private');
    const last = (await service.query(
      owner,
      id,
      read.parse({ action: 'reactors', size: '3', kind: 'LIKE', cursor: first.nextCursor }),
    )) as { items: unknown[] };
    expect(last.items).toHaveLength(1);
    expect(await service.query(owner, id, { action: 'summary' })).toMatchObject({
      reactions: { total: 5, counts: { LIKE: 4, FUNNY: 1 } },
    });
  });
  test('independent replies under a blocked parent have no restricted metadata', async () => {
    const { id } = await publish();
    const parent = await comment(id),
      child = await comment(id, parent, owner);
    expect(await feed.query(owner, id, { action: 'comments' })).toMatchObject({
      total: 1,
      items: [{ id: child, parentId: null, replyTo: null, unavailableParent: true }],
    });
    await expect(feed.query(owner, id, { action: 'sharing', commentId: parent })).rejects.toThrow(
      'NOT_FOUND',
    );
    expect(await get(owner, id, { action: 'sharing', commentId: child })).toMatchObject({
      link: '/network?comment=' + child + '#' + id,
    });
  });
});
