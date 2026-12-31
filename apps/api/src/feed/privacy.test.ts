/** @jest-environment ./apps/api/test/feed/memory.mjs */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Posts, type Sql } from './repository.js';
import { FeedService } from './service.js';
import { create, type AudienceResolver } from './contracts.js';
import { write } from './operations.js';
import { FeedPrivacy, resolveRequestActor } from './privacy.js';
import { DraftService } from './draft-service.js';
import { PostTransfer } from './post-transfer.js';

// Every relationship snapshot must say who is blocked; these fixtures block nobody.
const noBlocks = { blockedPeople: [] as string[], blockedOffices: [] as string[] };
const user = () => ({ kind: 'active', intent: 'USER', accountId: randomUUID() }) as const;
const owner = user(),
  connection = user(),
  follower = user(),
  both = user(),
  unrelated = user(),
  pending = user(),
  blocked = user(),
  blocker = user(),
  suspended = user(),
  deactivated = user(),
  restricted = user(),
  employee = user(),
  former = user(),
  officeFollower = user(),
  admin = user(),
  outsider = user();
const office = randomUUID();
const guest = { kind: 'anonymous' } as const;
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
describe('Feed authorization with isolated verified contracts', () => {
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
    await db.exec(
      readFileSync(
        join(
          __dirname,
          '../../prisma/migrations/20261228000300_feed_poll_authorization/migration.sql',
        ),
        'utf8',
      ),
    );
  }, 30000);
  afterAll(async () => {
    await db?.close();
  });

  let activeMember = true;
  let officeGrant = true;
  let connectionActive = true;
  let follows = true;
  let revokedAuthor = false;
  let blockConnection = false;
  let visibleLink = true;
  const everyone = [
    owner,
    connection,
    follower,
    both,
    unrelated,
    pending,
    blocked,
    blocker,
    suspended,
    deactivated,
    restricted,
    employee,
    former,
    officeFollower,
    admin,
    outsider,
  ];
  const removed = new Set([suspended.accountId, deactivated.accountId]);
  const audience: AudienceResolver = {
    eligible: async (viewer) => {
      const personas = everyone.map((p) => p.accountId);
      const blockedPeople =
        viewer === blocked.accountId ||
        viewer === blocker.accountId ||
        (viewer === connection.accountId && blockConnection)
          ? [owner.accountId]
          : viewer === owner.accountId
            ? [
                blocked.accountId,
                blocker.accountId,
                ...(blockConnection ? [connection.accountId] : []),
              ]
            : [];
      return {
        ...noBlocks,
        publicAuthors: personas.filter(
          (id) => !removed.has(id) && !(revokedAuthor && id === owner.accountId),
        ),
        blockedPeople,
        connections:
          viewer === both.accountId || (viewer === connection.accountId && connectionActive)
            ? [owner.accountId]
            : [],
        following:
          viewer === both.accountId || (viewer === follower.accountId && follows)
            ? [owner.accountId]
            : [],
        offices: [office],
        memberships:
          (viewer === employee.accountId && activeMember) || viewer === admin.accountId
            ? [office]
            : [],
        followedOffices: viewer === officeFollower.accountId ? [office] : [],
        eligibleProjects: visibleLink ? ['public-project'] : [],
        ...(viewer === suspended.accountId
          ? { status: 'suspended' as const }
          : viewer === deactivated.accountId
            ? { status: 'deactivated' as const }
            : viewer === restricted.accountId
              ? {
                  status: 'restricted' as const,
                  denied: [
                    'publish',
                    'comment',
                    'react',
                    'repost',
                    'recommend',
                  ] as import('./privacy.js').FeedAction[],
                }
              : {}),
      };
    },
  };
  const feed = new FeedService(repo, audience, {
    officePost: async (account, id) =>
      id === office &&
      officeGrant &&
      ((account === employee.accountId && activeMember) || account === admin.accountId),
    linked: {
      permits: async (_actor, visibility, refs) =>
        visibleLink && visibility === 'Public' && refs.every((x) => x.id === 'public-project'),
      display: async (_viewer, refs) =>
        new Map(
          visibleLink
            ? refs.map(({ post, ref }) => [
                post + ':' + ref.kind + ':' + ref.id,
                { title: 'Public project' },
              ])
            : [],
        ),
    },
  });
  const publish = (visibility: string, text = 'privacy example') =>
    feed.publish(owner, create.parse({ requestId: randomUUID(), visibility, text }));
  test.each([
    ['Public', [owner, connection, follower, both, unrelated, pending, restricted]],
    ['Connections', [owner, connection, both]],
    ['Followers', [owner, follower, both]],
    ['Only Me', [owner]],
  ] as const)(
    'filters direct and list access for %s before pagination',
    async (visibility, allowed) => {
      const target = await publish(visibility);
      const people = [
        owner,
        connection,
        follower,
        both,
        unrelated,
        pending,
        restricted,
        blocked,
        blocker,
      ];
      for (const actor of people) {
        if (allowed.some((a) => a.accountId === actor.accountId)) {
          expect((await feed.read(actor, target.id)).items[0]?.id).toBe(target.id);
          expect(
            (await feed.read(actor, null, undefined, false, { search: 'privacy' })).items.some(
              (x) => x.id === target.id,
            ),
          ).toBe(true);
        } else {
          await expect(feed.read(actor, target.id)).rejects.toThrow('NOT_FOUND');
          expect(
            (await feed.read(actor, null, undefined, false, { search: 'privacy' })).items.some(
              (x) => x.id === target.id,
            ),
          ).toBe(false);
        }
      }
      for (const actor of [suspended, deactivated])
        await expect(feed.read(actor, target.id)).rejects.toThrow('FORBIDDEN');
      if (visibility === 'Public')
        expect((await feed.read(guest, target.id)).items).toHaveLength(1);
      else await expect(feed.read(guest, target.id)).rejects.toThrow('NOT_FOUND');
    },
  );
  test('follow direction, membership and blocks change on the next read', async () => {
    const followed = await publish('Followers', 'direction test');
    expect(
      (
        await feed.read(follower, null, undefined, false, {
          stream: 'following',
          search: 'direction test',
        })
      ).items[0]?.id,
    ).toBe(followed.id);
    expect(
      (
        await feed.read(connection, null, undefined, false, {
          stream: 'following',
          search: 'direction test',
        })
      ).items,
    ).toHaveLength(0);
    follows = false;
    try {
      await expect(feed.read(follower, followed.id)).rejects.toThrow('NOT_FOUND');
    } finally {
      follows = true;
    }
    const connected = await publish('Connections');
    connectionActive = false;
    try {
      await expect(feed.read(connection, connected.id)).rejects.toThrow('NOT_FOUND');
    } finally {
      connectionActive = true;
    }
    const shared = await publish('Public');
    blockConnection = true;
    try {
      await expect(feed.read(connection, shared.id)).rejects.toThrow('NOT_FOUND');
      await expect(
        feed.execute(connection, shared.id, write.parse({ action: 'reaction', kind: 'LIKE' })),
      ).rejects.toThrow();
      expect((await feed.read(unrelated, shared.id)).items).toHaveLength(1);
    } finally {
      blockConnection = false;
    }
    revokedAuthor = true;
    try {
      await expect(feed.read(unrelated, shared.id)).rejects.toThrow('NOT_FOUND');
    } finally {
      revokedAuthor = false;
    }
    expect((await feed.read(connection, shared.id)).items[0]?.createdAt).toBe(shared.createdAt);
  });
  test('guest, restricted, owner and no-provider mutation gates', async () => {
    const post = await publish('Public');
    expect(await feed.query(guest, post.id, { action: 'permissions' })).toMatchObject({
      react: false,
      reactors: false,
      comment: false,
      external: true,
    });
    await expect(feed.query(guest, post.id, { action: 'reactors' })).rejects.toThrow('FORBIDDEN');
    await expect(feed.read(guest, null, 'cursor')).rejects.toThrow('FORBIDDEN');
    for (const action of [
      { action: 'reaction', kind: 'LIKE' },
      { action: 'comment', requestId: randomUUID(), text: 'comment' },
      { action: 'repost', enabled: true },
    ])
      await expect(feed.execute(restricted, post.id, write.parse(action))).rejects.toThrow(
        'FORBIDDEN',
      );
    await expect(
      feed.publish(
        restricted,
        create.parse({ requestId: randomUUID(), text: 'restricted', visibility: 'Public' }),
      ),
    ).rejects.toThrow('FORBIDDEN');
    expect(await feed.query(owner, post.id, { action: 'permissions' })).toMatchObject({
      react: false,
      repost: false,
      edit: true,
      save: false,
    });
    const runtime = new FeedService(repo);
    await expect(runtime.read(connection, post.id)).rejects.toThrow('NOT_FOUND');
    await expect(runtime.read(guest, post.id)).rejects.toThrow('DEPENDENCY_UNAVAILABLE');
    expect(await resolveRequestActor({ resolve: async () => guest }, 'revoked')).toEqual({
      kind: 'inactive',
    });
    expect(await resolveRequestActor({ resolve: async () => guest }, undefined)).toEqual(guest);
  });
  test('membership and acting authority stay separate and leave a private audit', async () => {
    const team = await feed.publish(
      employee,
      create.parse({
        requestId: randomUUID(),
        text: 'office memo',
        office,
        visibility: 'Office Members',
      }),
    );
    expect(team.author).toEqual({ kind: 'office', id: office });
    expect(JSON.stringify(team)).not.toContain(employee.accountId);
    await expect(feed.read(former, team.id)).rejects.toThrow('NOT_FOUND');
    await expect(feed.read(officeFollower, team.id)).rejects.toThrow('NOT_FOUND');
    expect((await feed.read(admin, team.id)).items).toHaveLength(1);
    expect(
      (
        await db.query('SELECT employee_id FROM professional_network.feed_audit WHERE post_id=$1', [
          team.id,
        ])
      ).rows,
    ).toEqual([{ employee_id: employee.accountId }]);
    activeMember = false;
    try {
      await expect(feed.read(employee, team.id)).rejects.toThrow('NOT_FOUND');
      await expect(
        feed.change(employee, team.id, 1, { action: 'archive' }, office),
      ).rejects.toThrow('FORBIDDEN');
      expect((await feed.read(admin, team.id)).items).toHaveLength(1);
    } finally {
      activeMember = true;
    }
    officeGrant = false;
    try {
      await expect(
        feed.change(employee, team.id, 1, { action: 'archive' }, office),
      ).rejects.toThrow('FORBIDDEN');
    } finally {
      officeGrant = true;
    }
    const followerPost = await feed.change(
      employee,
      team.id,
      1,
      { action: 'visibility', visibility: 'Followers' },
      office,
    );
    expect(followerPost.version).toBe(2);
    expect((await feed.read(officeFollower, team.id)).items).toHaveLength(1);
  });
  test('linked objects fail closed and filtered projects hide revoked metadata', async () => {
    const input = create.parse({
      requestId: randomUUID(),
      text: 'project news',
      visibility: 'Public',
      links: [{ kind: 'project', id: 'public-project' }],
    });
    await expect(new FeedService(repo).publish(owner, input)).rejects.toThrow(
      'DEPENDENCY_UNAVAILABLE',
    );
    const post = await feed.publish(owner, input);
    expect((await feed.read(unrelated, post.id)).items[0]).toMatchObject({
      linked: [{ available: true, title: 'Public project' }],
    });
    expect(
      (await feed.read(unrelated, null, undefined, false, { stream: 'projects' })).items.map(
        (p) => p.id,
      ),
    ).toContain(post.id);
    visibleLink = false;
    try {
      const shown = (await feed.read(unrelated, post.id)).items[0];
      expect(shown).toMatchObject({ linked: [{ available: false }] });
      expect(JSON.stringify(shown)).not.toContain('public-project');
      expect(
        (await feed.read(unrelated, null, undefined, false, { stream: 'projects' })).items.map(
          (p) => p.id,
        ),
      ).not.toContain(post.id);
    } finally {
      visibleLink = true;
    }
  });
  test('poll definition edits serialize with voting and withdrawal cannot unlock', async () => {
    const post = await feed.publish(
      owner,
      create.parse({
        requestId: randomUUID(),
        visibility: 'Public',
        poll: { question: 'Initial?', options: ['A', 'B'] },
      }),
    );
    const payload = {
      action: 'edit-poll',
      version: 1,
      poll: { question: 'Edited?', options: ['A', 'C'], multiple: true, days: 14 },
    };
    await expect(feed.execute(connection, post.id, write.parse(payload))).rejects.toThrow(
      'FORBIDDEN',
    );
    expect(await feed.execute(owner, post.id, write.parse(payload))).toMatchObject({
      question: 'Edited?',
      version: 2,
      multiple: true,
    });
    expect(await feed.query(guest, post.id, { action: 'poll' })).toMatchObject({ voters: null });
    await feed.execute(connection, post.id, write.parse({ action: 'vote', choices: [1, 2] }));
    await feed.execute(connection, post.id, write.parse({ action: 'vote', choices: [] }));
    await expect(
      feed.execute(owner, post.id, write.parse({ ...payload, version: 4 })),
    ).rejects.toThrow('STATE_CONFLICT');
    await feed.execute(owner, post.id, write.parse({ action: 'close' }));
    expect(await feed.query(guest, post.id, { action: 'poll' })).toMatchObject({
      closed: true,
      voters: 0,
    });
  });
  test('an authorization change at commit rolls back a sensitive reaction', async () => {
    const post = await publish('Public');
    let calls = 0;
    const changing = new FeedService(repo, {
      eligible: async (viewer) => ({
        ...(await audience.eligible(viewer)),
        revision: String(++calls),
      }),
    });
    await expect(
      changing.execute(connection, post.id, write.parse({ action: 'reaction', kind: 'LIKE' })),
    ).rejects.toThrow('STATE_CONFLICT');
    expect(
      (
        await db.query(
          'SELECT count(*)::int n FROM professional_network.feed_post_reaction WHERE post_id=$1',
          [post.id],
        )
      ).rows,
    ).toEqual([{ n: 0 }]);
  });
  test('real Identity contract shape limits an otherwise eligible author', async () => {
    const post = await publish('Public');
    const activeAccounts = async (ids: readonly string[]) =>
      new Set(ids.filter((id) => id !== owner.accountId));
    const limited = new FeedService(
      repo,
      undefined,
      {},
      undefined,
      new FeedPrivacy(audience, { activeAccounts }),
    );
    await expect(limited.read(unrelated, post.id)).rejects.toThrow('NOT_FOUND');
    await expect(limited.read(owner, post.id)).rejects.toThrow('FORBIDDEN');
  });
  test('large Unicode post envelopes are isolated and bound to action and version', async () => {
    const drafts = new DraftService(repo, feed);
    const transfers = new PostTransfer(repo, feed);
    const id = randomUUID();
    async function stage(payload: object) {
      const transfer = randomUUID(),
        chars = Array.from(JSON.stringify(payload));
      const parts = [];
      while (chars.length) parts.push(chars.splice(0, 2200).join(''));
      for (const [part, body] of parts.entries())
        await drafts.chunk(owner, { transfer, part, body });
      return { transfer, parts: parts.length };
    }
    const text = '😀'.repeat(5000);
    const first = await stage({
      operation: 'publish',
      target: id,
      version: 0,
      payload: { requestId: id, text, visibility: 'Public' },
    });
    await expect(
      transfers.commit(connection, { ...first, operation: 'publish', target: id, version: 0 }),
    ).rejects.toThrow('STATE_CONFLICT');
    await expect(
      transfers.commit(owner, { ...first, operation: 'edit', target: id, version: 1 }),
    ).rejects.toThrow('STATE_CONFLICT');
    const created = await transfers.commit(owner, {
      ...first,
      operation: 'publish',
      target: id,
      version: 0,
    });
    const second = await stage({
      operation: 'edit',
      target: created.id,
      version: 1,
      payload: { text: 'ա'.repeat(5000) },
    });
    await expect(
      transfers.commit(owner, { ...second, operation: 'edit', target: created.id, version: 2 }),
    ).rejects.toThrow('STATE_CONFLICT');
    expect(
      await transfers.commit(owner, {
        ...second,
        operation: 'edit',
        target: created.id,
        version: 1,
      }),
    ).toMatchObject({ text: 'ա'.repeat(5000), version: 2 });
    await expect(
      transfers.commit(owner, { ...first, operation: 'publish', target: id, version: 0 }),
    ).rejects.toThrow();
  });
  test('a formerly authorized media link cannot bypass post visibility or blocks', async () => {
    const id = randomUUID(),
      asset = randomUUID();
    const output = {
      key: asset + '/job/master',
      variant: 'master',
      mime: 'image/webp',
      bytes: 4,
      digest: 'a'.repeat(64),
      width: 2,
      height: 2,
    };
    const media = new FeedService(
      repo,
      audience,
      {},
      {
        enqueue: async () => {},
        store: {
          durable: async () => true,
          append: async () => {},
          put: async () => {},
          removeExclusive: async () => {},
          async *read() {
            yield Buffer.from('fake');
          },
        },
      },
    );
    const post = await publish('Public', 'media policy fixture');
    await db.query(
      "INSERT INTO professional_network.feed_media(id,owner_id,owner_kind,request_id,mime,bytes,received,digest,state,outputs) VALUES($1,$2,'person',$3,'image/png',4,4,$4,'READY',$5::jsonb)",
      [asset, owner.accountId, id, 'a'.repeat(64), JSON.stringify([output])],
    );
    await db.query(
      "INSERT INTO professional_network.feed_item(post_id,position,kind,ref,metadata,is_primary) VALUES($1,0,'image',$2,'{}',false)",
      [post.id, asset],
    );
    expect((await media.delivery(connection, post.id, asset, 'master')).output.variant).toBe(
      'master',
    );
    blockConnection = true;
    try {
      await expect(media.delivery(connection, post.id, asset, 'master')).rejects.toThrow(
        'NOT_FOUND',
      );
    } finally {
      blockConnection = false;
    }
    await feed.change(owner, post.id, 1, { action: 'visibility', visibility: 'Only Me' });
    await expect(media.delivery(unrelated, post.id, asset, 'master')).rejects.toThrow('NOT_FOUND');
    expect(
      (await media.delivery(owner, post.id, asset, 'master', undefined, true)).output.variant,
    ).toBe('master');
  });
});
