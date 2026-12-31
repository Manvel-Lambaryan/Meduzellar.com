/** @jest-environment ./apps/api/test/feed/memory.mjs */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { create, type AudienceResolver } from './contracts.js';
import { FeedService } from './service.js';
import { Posts, type Sql } from './repository.js';
import { DiscoveryService } from './discovery.js';
import { pageRequest } from './discovery-contract.js';
import { read, write, type Query } from './operations.js';
import { FeedPrivacy, resolveRequestActor } from './privacy.js';
import { FeedNotifications } from './notifications.js';
import { DraftService, type OfficeDraftAccess } from './draft-service.js';
import { draftQuery } from './draft-contract.js';

// Every relationship snapshot must say who is blocked; these fixtures block nobody.
const noBlocks = { blockedPeople: [] as string[], blockedOffices: [] as string[] };

type Connection = {
  query(sql: string, values?: unknown[]): Promise<{ rows: unknown[]; affectedRows?: number }>;
};
interface MemoryDatabase extends Connection {
  exec(sql: string): Promise<unknown>;
  transaction<T>(operation: (connection: Connection) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
declare function createFeedDatabase(): MemoryDatabase;

const user = () => ({ kind: 'active', intent: 'USER', accountId: randomUUID() }) as const;
const author = user();
const viewer = user();
const control = user();
const people = [author, viewer, control].map(({ accountId }) => accountId);
const scope = {
  ...noBlocks,
  publicAuthors: people,
  connections: [],
  following: [],
  offices: [],
  followedOffices: [],
  memberships: [],
};

describe('Feed read authorization in isolated PostgreSQL-compatible storage', () => {
  let db: MemoryDatabase;
  let afterQuery: ((statement: string, connection: Connection) => Promise<void>) | undefined;
  const repo = {
    transaction: <T>(operation: (posts: Posts) => Promise<T>) =>
      db.transaction(async (connection) => {
        await connection.query('SET LOCAL ROLE mdz_api_professional_network');
        async function query(strings: TemplateStringsArray, args: unknown[]) {
          const statement = strings.reduce((sql, part, i) => sql + (i ? '$' + i : '') + part, '');
          const result = await connection.query(statement, args);
          await afterQuery?.(statement, connection);
          return result;
        }
        const sql: Sql = {
          async $queryRaw<T>(strings: TemplateStringsArray, ...args: unknown[]) {
            return (await query(strings, args)).rows as T;
          },
          async $executeRaw(strings, ...args) {
            return (await query(strings, args)).affectedRows ?? 0;
          },
        };
        return operation(new Posts(sql));
      }),
  };

  beforeAll(async () => {
    db = createFeedDatabase();
    await db.exec(
      'CREATE ROLE mdz_owner_professional_network; CREATE ROLE mdz_api_professional_network; CREATE SCHEMA professional_network AUTHORIZATION mdz_owner_professional_network; GRANT USAGE ON SCHEMA professional_network TO mdz_api_professional_network;',
    );
    for (const migration of [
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
        readFileSync(
          join(__dirname, '../../prisma/migrations', migration, 'migration.sql'),
          'utf8',
        ),
      );
    }
  }, 30000);
  afterAll(async () => db?.close());

  const publish = (feed: FeedService) =>
    feed.publish(
      author,
      create.parse({
        requestId: randomUUID(),
        text: 'Stage two authorization example',
        visibility: 'Public',
      }),
    );

  test('list, search, direct read, and ordinary engagement honor the read restriction', async () => {
    const feed = new FeedService(repo, {
      eligible: async (id) =>
        id === viewer.accountId ? { ...scope, status: 'restricted', denied: ['read'] } : scope,
    });
    const post = await publish(feed);
    expect(await feed.read(control, post.id)).toMatchObject({ items: [{ id: post.id }] });
    const results = await Promise.allSettled([
      feed.read(viewer, null),
      feed.read(viewer, null, undefined, false, { search: 'authorization example' }),
      feed.read(viewer, post.id),
      feed.query(viewer, post.id, { action: 'summary' }),
      feed.query(viewer, post.id, { action: 'permissions' }),
    ]);
    expect(results.map((result) => result.status)).toEqual(Array<string>(5).fill('rejected'));
  });

  test('direct post and ordinary engagement discard a response after its revision changes', async () => {
    let refreshes = 0;
    const audience: AudienceResolver = {
      eligible: async (id) =>
        id === viewer.accountId ? { ...scope, revision: String(++refreshes) } : scope,
    };
    const feed = new FeedService(repo, audience);
    const post = await publish(feed);
    await expect(feed.read(viewer, post.id)).rejects.toThrow('STATE_CONFLICT');
    await expect(feed.query(viewer, post.id, { action: 'summary' })).rejects.toThrow(
      'STATE_CONFLICT',
    );
  });

  test('a revoked request session cannot return a post or commit an engagement change', async () => {
    const feed = new FeedService(repo, { eligible: async () => scope });
    const post = await publish(feed);
    async function revokedActor() {
      let current = true;
      return resolveRequestActor(
        {
          async resolve() {
            if (!current) return { kind: 'anonymous' };
            current = false;
            return viewer;
          },
        },
        'fixture-session',
      );
    }
    await expect(feed.read(await revokedActor(), post.id)).rejects.toThrow('FORBIDDEN');
    await expect(
      feed.execute(
        await revokedActor(),
        post.id,
        write.parse({ action: 'reaction', kind: 'LIKE' }),
      ),
    ).rejects.toThrow('FORBIDDEN');
    expect(await feed.query(author, post.id, { action: 'summary' })).toMatchObject({
      reactions: { total: 0 },
    });
  });

  test('discard a recommendation window if a block arrives during ranking preparation', async () => {
    let blocked = false;
    const feed = new FeedService(repo, {
      eligible: async (id) =>
        id === viewer.accountId && blocked
          ? { ...scope, blockedPeople: [author.accountId], revision: 'blocked' }
          : { ...scope, revision: 'before-block' },
    });
    await publish(feed);
    let described = false;
    const discovery = new DiscoveryService(repo, feed, {
      async describe() {
        described = true;
        blocked = true;
        return new Map();
      },
      async interests() {
        return { topics: [], skills: [] };
      },
    });
    const request = pageRequest.parse({
      filters: { view: 'recommended', authors: [author.accountId] },
    });
    await expect(discovery.page(viewer, request)).rejects.toThrow('STATE_CONFLICT');
    expect(described).toBe(true);
    await expect(discovery.page(viewer, request)).resolves.toMatchObject({ items: [] });
  });

  test('Office draft listing rejects a permission downgrade during the request', async () => {
    const feed = new FeedService(repo);
    let checks = 0;
    const drafts = new DraftService(repo, feed, {
      async permissions() {
        return { edit: ++checks === 1, shared: true, share: false, quarantine: false };
      },
    });
    await expect(drafts.list(viewer, draftQuery.parse({ office: randomUUID() }))).rejects.toThrow(
      'STATE_CONFLICT',
    );
    expect(checks).toBe(2);
  });

  test('an incomplete Office draft grant cannot enable access', async () => {
    const incomplete = { edit: true } as Awaited<ReturnType<OfficeDraftAccess['permissions']>>;
    const drafts = new DraftService(repo, new FeedService(repo), {
      permissions: async () => incomplete,
    });
    await expect(drafts.list(viewer, draftQuery.parse({ office: randomUUID() }))).rejects.toThrow(
      'FORBIDDEN',
    );
  });

  test('revoked Office reaction authority rolls back the reaction even if the Office remains visible', async () => {
    const officeId = randomUUID();
    let checks = 0;
    const feed = new FeedService(
      repo,
      {
        eligible: async () => ({ ...scope, offices: [officeId] }),
      },
      { officeReaction: async () => ++checks === 1 },
    );
    const post = await publish(feed);
    await expect(
      feed.execute(
        viewer,
        post.id,
        write.parse({
          action: 'reaction',
          kind: 'LIKE',
          officeId,
        }),
      ),
    ).rejects.toThrow('FORBIDDEN');
    expect(checks).toBe(2);
    expect(await feed.query(author, post.id, { action: 'summary' })).toMatchObject({
      reactions: { total: 0 },
    });
  });

  test.each(['archive', 'delete', 'visibility'] as const)(
    'detects a post %s between selection and response',
    async (change) => {
      const feed = new FeedService(repo, { eligible: async () => scope });
      const post = await publish(feed);
      afterQuery = async (statement, connection) => {
        if (!statement.includes('WITH RECURSIVE access AS')) return;
        afterQuery = undefined;
        await connection.query(
          `UPDATE professional_network.feed_post SET state=$2,visibility=$3,version=version+1,
            archived_at=CASE WHEN $2='archived' THEN clock_timestamp() END,
            deleted_at=CASE WHEN $2='deleted' THEN clock_timestamp() END WHERE id=$1`,
          [
            post.id,
            change === 'visibility' ? 'active' : change === 'archive' ? 'archived' : 'deleted',
            change === 'visibility' ? 'Only Me' : 'Public',
          ],
        );
      };
      try {
        await expect(feed.read(viewer, post.id)).rejects.toThrow('STATE_CONFLICT');
      } finally {
        afterQuery = undefined;
      }
    },
  );

  test('three accounts retain independent authorization across visibility and both block directions', async () => {
    const a = author.accountId,
      b = viewer.accountId;
    const blockEdges = new Set<string>();
    const follows = new Set<string>();
    let connected = false;
    let revision = 0;
    const edge = (left: string, right: string) => left + ':' + right;
    const changeBlock = (left: string, right: string, enabled: boolean) => {
      if (enabled) {
        blockEdges.add(edge(left, right));
        follows.delete(edge(left, right));
        follows.delete(edge(right, left));
        connected = false;
      } else blockEdges.delete(edge(left, right));
      revision++;
    };
    const audience: AudienceResolver = {
      eligible: async (id) => ({
        ...scope,
        connections: connected && (id === a || id === b) ? [id === a ? b : a] : [],
        following: id ? people.filter((peer) => follows.has(edge(id, peer))) : [],
        blockedPeople: id
          ? people.filter(
              (peer) => blockEdges.has(edge(id, peer)) || blockEdges.has(edge(peer, id)),
            )
          : [],
        revision: String(revision),
      }),
    };
    const identity = {
      activeAccounts: async (ids: readonly string[]) =>
        new Set(ids.filter((id) => (people as string[]).includes(id))),
    };
    const feed = new FeedService(
      repo,
      undefined,
      {},
      {
        enqueue: async () => {},
        store: {
          durable: async () => true,
          append: async () => {},
          put: async () => {},
          removeExclusive: async () => {},
          async *read() {
            yield Buffer.from('test');
          },
        },
      },
      new FeedPrivacy(audience, identity),
    );
    const discovery = new DiscoveryService(repo, feed);
    const notice = new FeedNotifications(repo, feed);
    const post = await feed.publish(
      author,
      create.parse({
        requestId: randomUUID(),
        text: 'stage-two-acceptance',
        visibility: 'Public',
        poll: { question: 'Pick one', options: ['One', 'Two'] },
      }),
    );
    const asset = randomUUID();
    const digest = 'a'.repeat(64);
    await db.query(
      `INSERT INTO professional_network.feed_media
       (id,owner_id,owner_kind,request_id,mime,bytes,received,digest,state,outputs)
       VALUES($1,$2,'person',$3,'image/png',4,4,$4,'READY',$5::jsonb)`,
      [
        asset,
        a,
        randomUUID(),
        digest,
        JSON.stringify([
          {
            key: 'fixture/image',
            variant: 'master',
            mime: 'image/webp',
            bytes: 4,
            digest,
            width: 2,
            height: 2,
          },
        ]),
      ],
    );
    await db.query(
      `INSERT INTO professional_network.feed_item(post_id,position,kind,ref,metadata,is_primary)
        VALUES($1,0,'image',$2,'{}',false)`,
      [post.id, asset],
    );
    const latest = pageRequest.parse({
      filters: { view: 'latest', query: 'stage-two-acceptance' },
    });
    const recommended = pageRequest.parse({
      filters: { view: 'recommended', query: 'stage-two-acceptance' },
    });
    const opposite = await publishFor(viewer);
    async function publishFor(actor: typeof viewer) {
      return feed.publish(
        actor,
        create.parse({ requestId: randomUUID(), visibility: 'Public', text: 'opposite profile' }),
      );
    }
    await expect(feed.read(viewer, post.id)).resolves.toMatchObject({ items: [{ id: post.id }] });
    await expect(feed.read(control, post.id)).resolves.toMatchObject({ items: [{ id: post.id }] });
    await expect(discovery.page(viewer, recommended)).resolves.toMatchObject({
      items: [{ id: post.id }],
    });
    const cursor = (await discovery.page(viewer, latest)).pageCursor!;
    expect(cursor).toBeTruthy();
    await feed.execute(viewer, post.id, write.parse({ action: 'reaction', kind: 'LIKE' }));
    await feed.execute(
      viewer,
      post.id,
      write.parse({ action: 'comment', requestId: randomUUID(), text: 'A reader' }),
    );
    const comment = (
      await db.query('SELECT id FROM professional_network.feed_comment WHERE post_id=$1', [post.id])
    ).rows[0] as { id: string };
    await feed.execute(
      author,
      post.id,
      write.parse({
        action: 'comment',
        requestId: randomUUID(),
        parentId: comment.id,
        text: 'A reply',
      }),
    );
    await feed.execute(viewer, post.id, write.parse({ action: 'vote', choices: [1] }));
    await feed.execute(author, post.id, write.parse({ action: 'close' }));
    const wrapper = await feed.publish(
      viewer,
      create.parse({
        requestId: randomUUID(),
        visibility: 'Public',
        text: 'thoughts on the poll',
        originalId: post.id,
      }),
    );
    const sources = (await notice.pollCompletions()).map(({ source }) => source);
    expect(sources).not.toHaveLength(0);
    const queries: Query[] = [
      read.parse({ action: 'reactors' }),
      read.parse({ action: 'comments' }),
      read.parse({ action: 'thread', commentId: comment.id }),
      read.parse({ action: 'notification-thread', commentId: comment.id }),
      read.parse({ action: 'poll-results' }),
    ];
    const sees = async (actor: typeof viewer, allowed: boolean) => {
      expect((await feed.read(actor, null)).items.some(({ id }) => id === post.id)).toBe(allowed);
      expect((await discovery.page(actor, latest)).items.some(({ id }) => id === post.id)).toBe(
        allowed,
      );
      const checks = [
        feed.read(actor, post.id),
        feed.mediaList(actor, post.id),
        feed.delivery(actor, post.id, asset, 'master'),
        ...queries.map((query) => feed.query(actor, post.id, query)),
      ];
      const results = await Promise.allSettled(checks);
      for (const result of results) {
        expect(result.status).toBe(allowed ? 'fulfilled' : 'rejected');
        if (result.status === 'rejected')
          expect(result.reason).toMatchObject({ code: 'NOT_FOUND' });
      }
    };
    const visibleNotice = async () =>
      (await notice.prepare(viewer, sources)).some(({ target }) => target?.post === post.id);
    const visibility = (version: number, value: 'Public' | 'Only Me') =>
      feed.change(author, post.id, version, { action: 'visibility', visibility: value });

    await sees(viewer, true);
    expect(await visibleNotice()).toBe(true);
    await visibility(1, 'Only Me');
    await sees(viewer, false);
    await sees(control, false);
    await sees(author, true);
    expect(await feed.read(control, wrapper.id)).toMatchObject({ items: [{ original: null }] });
    expect(await visibleNotice()).toBe(false);
    const privateCursor = (await discovery.page(viewer, { ...latest, cursor })).items;
    expect(privateCursor.some(({ id }) => id === post.id)).toBe(false);
    await expect(
      feed.execute(viewer, post.id, write.parse({ action: 'repost', enabled: true })),
    ).rejects.toThrow('NOT_FOUND');
    await visibility(2, 'Public');
    await sees(viewer, true);
    await sees(control, true);
    expect(await feed.read(control, wrapper.id)).toMatchObject({
      items: [{ original: { id: post.id } }],
    });
    const beforeBlock = (await discovery.page(viewer, latest)).pageCursor!;
    changeBlock(b, a, true);
    await sees(viewer, false);
    await expect(feed.read(author, opposite.id)).rejects.toThrow('NOT_FOUND');
    await expect(discovery.page(viewer, { ...latest, cursor: beforeBlock })).rejects.toThrow(
      'STATE_CONFLICT',
    );
    expect(await visibleNotice()).toBe(false);
    await sees(control, true);
    changeBlock(b, a, false);
    await sees(viewer, true);
    changeBlock(a, b, true);
    await sees(viewer, false);
    changeBlock(b, a, true);
    changeBlock(a, b, false);
    await sees(viewer, false);
    changeBlock(b, a, false);
    await sees(viewer, true);
    expect(await visibleNotice()).toBe(true);

    const postFor = (visibility: 'Followers' | 'Connections') =>
      feed.publish(
        author,
        create.parse({
          requestId: randomUUID(),
          text: 'test relationship edge',
          visibility,
        }),
      );
    const connectionPost = await postFor('Connections');
    const followPost = await postFor('Followers');
    follows.add(edge(b, a));
    await expect(feed.read(viewer, followPost.id)).resolves.toBeDefined();
    await expect(feed.read(viewer, connectionPost.id)).rejects.toThrow('NOT_FOUND');
    connected = true;
    follows.add(edge(a, b)); // Accept adds both follows in this fixture.
    follows.delete(edge(b, a));
    await expect(feed.read(viewer, connectionPost.id)).resolves.toBeDefined();
    await expect(feed.read(viewer, followPost.id)).rejects.toThrow('NOT_FOUND');
    follows.add(edge(b, a));
    connected = false;
    await expect(feed.read(viewer, followPost.id)).resolves.toBeDefined();
    await expect(feed.read(viewer, connectionPost.id)).rejects.toThrow('NOT_FOUND');
    changeBlock(b, a, true);
    changeBlock(b, a, false);
    await expect(feed.read(viewer, followPost.id)).rejects.toThrow('NOT_FOUND');
    await sees(viewer, true);
  }, 30000);
});
