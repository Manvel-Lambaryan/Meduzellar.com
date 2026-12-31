/**
 * Network <-> Messenger over HTTP against the real application (two instances), PostgreSQL 17
 * and Redis. Prepare once with:
 *   pnpm --filter @meduzellar/api db:local reset meduzellar_test
 */
import { Buffer } from 'node:buffer';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { after, before, describe, test } from 'node:test';
import { URL } from 'node:url';
import pg from 'pg';

const dbPort = process.env.MDZ_TEST_DB_PORT ?? '5432';
const redisUrl = (() => {
  const url = new URL(process.env.MDZ_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379');
  url.pathname = '/12';
  return url.href;
})();
const origin = 'http://localhost:3499';
const mailbox = mkdtempSync(path.join(tmpdir(), 'mz-net-mail-'));
const db = (role) => `postgresql://${role}@127.0.0.1:${dbPort}/meduzellar_test`;

const environment = {
  NODE_ENV: 'test',
  IDENTITY_ENABLED: '1',
  MESSENGER_ENABLED: '1',
  PROFESSIONAL_PROFILE_ENABLED: '1',
  MESSENGER_KEK: 'c3'.repeat(32),
  PLATFORM_PUBLIC_ORIGIN: origin,
  MDZ_DATABASE_LOCAL: '1',
  MDZ_DATABASE_IDENTITY_URL: db('mdz_api_identity'),
  MDZ_DATABASE_MESSENGER_URL: db('mdz_api_messenger'),
  MDZ_DATABASE_PROFESSIONAL_NETWORK_URL: db('mdz_api_professional_network'),
  MDZ_DATABASE_API_OWNER_POOLS: '3',
  // The default deployment: one connection per owner.
  MDZ_DATABASE_OWNER_POOL_MAX: '1',
  MDZ_DATABASE_CONNECTION_LIMIT: '30',
  MDZ_DATABASE_API_REPLICAS: '2',
  MDZ_DATABASE_WORKER_CONNECTIONS: '0',
  MDZ_DATABASE_RESERVED_CONNECTIONS: '1',
  REDIS_URL: redisUrl,
  IDENTITY_CODE_PEPPER: 'a1'.repeat(32),
  IDENTITY_DATA_KEY: 'b2'.repeat(32),
  EMAIL_ADAPTER: 'file',
  SMS_ADAPTER: 'none',
  IDENTITY_PHONE_REQUIRED: '0',
  IDENTITY_MAILBOX_DIR: mailbox,
  BREACHED_PASSWORD_CHECK: '0',
};
Object.assign(process.env, environment);

const require = createRequire(import.meta.url);
const { createApi } = require('../dist/server.js');
const { NetworkCandidateAccess } = require('../dist/feed/candidate-provider.js');
const { RateLimits, connectRedis } = require('../dist/identity/protection.js');
const { RelationshipService } = require('../dist/professional-network/relationships.service.js');

const apps = [];
const bases = [];
let admin;

before(async () => {
  const redis = connectRedis(redisUrl);
  await redis.flushdb();
  redis.disconnect();
  admin = new pg.Client({ connectionString: `postgresql://127.0.0.1:${dbPort}/meduzellar_test` });
  await admin.connect();
  for (let n = 0; n < 2; n++) {
    const { app } = await createApi({ ...environment });
    await app.listen(0, '127.0.0.1');
    apps.push(app);
    bases.push((await app.getUrl()).replace('[::1]', '127.0.0.1'));
  }
});

after(async () => {
  for (const app of apps) await app.close();
  await admin?.end();
});

// ─── people ───────────────────────────────────────────────────────────────────

let ip = 0;
async function call(who, method, route, body, instance = 0, extra = {}) {
  const response = await globalThis.fetch(`${bases[instance]}/api/v1/${route}`, {
    method,
    headers: {
      origin,
      'content-type': 'application/json',
      'x-forwarded-for': who?.ip ?? '10.77.0.1',
      ...(who?.cookie ? { cookie: who.cookie } : {}),
      ...extra,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Not every answer has a body.
  }
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .filter((value) => !value.endsWith('='))
    .join('; ');
  return { status: response.status, json, cookie };
}

const mailCode = (address) =>
  readdirSync(path.join(mailbox, 'email'))
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(path.join(mailbox, 'email', file), 'utf8')))
    .find((message) => message.to === address)
    .text.match(/\b\d{6}\b/)[0];

/** A real account that signed up over HTTP, with a session cookie and a Messenger profile. */
async function signUp(name = `Person ${randomUUID().slice(0, 8)}`, { discoverable = true } = {}) {
  ip += 1;
  const who = { ip: `10.77.${Math.floor(ip / 250)}.${ip % 250}`, name };
  const email = `net-${randomUUID()}@example.com`;
  const registered = await call(who, 'POST', 'auth/register', {
    email,
    password: 'correct horse battery',
    consentVersion: 1,
    intent: 'USER',
  });
  assert.ok(registered.status < 300, `register ${registered.status}`);
  who.cookie = registered.cookie;
  const verified = await call(who, 'POST', 'auth/email-verifications', { code: mailCode(email) });
  assert.ok(verified.status < 300, `verify ${verified.status}`);
  who.cookie = verified.cookie || who.cookie;
  const saved = await call(who, 'PUT', 'messenger/profile', {
    username: `n${randomUUID().replaceAll('-', '').slice(0, 16)}`,
    displayName: name,
    discoverable,
    showLastSeen: true,
  });
  assert.equal(saved.status, 200);
  who.id = saved.json.profile.accountId;
  who.email = email;
  return who;
}

/** ACTIVE accounts with public profiles, written directly: for graphs too large to sign up. */
async function seed(count) {
  const ids = Array.from({ length: count }, () => randomUUID());
  await admin.query(
    `INSERT INTO identity.account (id, email_canonical, email_display, state, onboarding_intent,
       email_verified_at, consent_version, consent_at)
     SELECT i, 's-' || i || '@example.com', 's-' || i || '@example.com', 'ACTIVE', 'USER',
            now(), 1, now() FROM unnest($1::uuid[]) i`,
    [ids],
  );
  await admin.query(
    `INSERT INTO messenger.profile (account_id, username, display_name)
     SELECT i, 's' || substr(replace(i::text, '-', ''), 1, 19), 'Seeded' FROM unnest($1::uuid[]) i`,
    [ids],
  );
  return ids;
}
/** One post per author, the first author's newest. */
const seedPosts = async (authors, { secondsAgo = 0 } = {}) =>
  (
    await admin.query(
      `INSERT INTO professional_network.feed_post (id, author_kind, author_id, body,
         primary_kind, visibility, comments, downloads, state, version, content_version, pinned,
         updated_at, created_at)
       SELECT gen_random_uuid(), 'person', a.id, 'seeded post', 'text', 'Public', 'Everyone',
              false, 'active', 1, 1, false, now(), now() - make_interval(secs => ($2 + a.n)::int)
         FROM unnest($1::uuid[]) WITH ORDINALITY a(id, n)
       RETURNING id::text, author_id::text AS author`,
      [authors, secondsAgo],
    )
  ).rows;
const clearFeed = () =>
  admin.query('TRUNCATE professional_network.feed_post, professional_network.feed_cursor CASCADE');
const followAll = (viewer, ids) =>
  admin.query(
    `INSERT INTO professional_network.follow (id, follower_id, followee_id)
     SELECT gen_random_uuid(), $1, x FROM unnest($2::uuid[]) x`,
    [viewer.id, ids],
  );
/** Blocks written as the data they are; the database triggers do the rest. */
const seedBlocks = (pairs) =>
  admin.query(
    `INSERT INTO messenger.block (blocker_account_id, blocked_account_id)
     SELECT a, b FROM unnest($1::uuid[], $2::uuid[]) AS t(a, b)`,
    [pairs.map((p) => p[0]), pairs.map((p) => p[1])],
  );

const block = (who, whom, instance) =>
  call(who, 'POST', 'messenger/blocks', { accountId: whom.id }, instance);
const unblock = (who, whom) => call(who, 'DELETE', `messenger/blocks/${whom.id}`);
const feed = (who, query = '') => call(who, 'GET', `network/feed/posts${query}`);
const discovery = (who, filters, cursor) =>
  call(who, 'POST', 'network/feed/discovery/page', { filters, ...(cursor ? { cursor } : {}) });
const publish = async (who, extra = {}) => {
  const answer = await call(who, 'POST', 'network/feed/posts', {
    requestId: randomUUID(),
    text: `post ${randomUUID()}`,
    visibility: 'Public',
    ...extra,
  });
  assert.ok(answer.status < 300, `publish ${answer.status} ${JSON.stringify(answer.json)}`);
  return answer.json;
};

/** Every post a traversal reaches, and how many times it was listed. */
async function traverse(read, limit = 2000) {
  const seen = [];
  let cursor;
  for (let page = 0; page < limit; page++) {
    const answer = await read(cursor);
    assert.equal(answer.status, 200, JSON.stringify(answer.json));
    assert.ok(answer.json.items.length <= 100);
    seen.push(...answer.json.items.map((item) => item.id));
    cursor = answer.json.nextCursor ?? answer.json.cursor;
    if (!cursor) return seen;
  }
  throw new Error('Traversal did not end');
}
const latest = (who) => (cursor) =>
  feed(who, cursor ? `?cursor=${encodeURIComponent(cursor)}` : '');
const view = (who, name) => (cursor) => discovery(who, { view: name }, cursor);
const same = (actual, expected) => {
  assert.equal(actual.length, new Set(actual).size, 'no post is listed twice');
  assert.deepEqual([...actual].sort(), [...expected].sort());
};

// ─── database boundary (F-01) ─────────────────────────────────────────────────

async function as(role, run) {
  const client = new pg.Client({ connectionString: db(role) });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}
const denied = { code: '42501' };

describe('database boundary between Messenger and Professional Network', () => {
  test('bridge functions are closed to PUBLIC and pin search_path with pg_temp last', async () => {
    const { rows } = await admin.query(
      `SELECT n.nspname || '.' || p.proname AS name, p.prosecdef AS definer, p.proconfig AS config,
              pg_get_userbyid(p.proowner) AS owner,
              COALESCE((SELECT bool_or(a.grantee = 0) FROM aclexplode(p.proacl) a), true) AS public
         FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname IN ('messenger', 'professional_network') ORDER BY 1`,
    );
    assert.equal(rows.length, 8);
    for (const row of rows) {
      assert.deepEqual(row.config, ['search_path=pg_catalog, pg_temp'], row.name);
      assert.equal(row.public, false, `${row.name} is not executable by PUBLIC`);
      assert.equal(row.owner, `mdz_owner_${row.name.split('.')[0]}`, row.name);
    }
    assert.equal(rows.filter((row) => row.definer).length, 7);
  });

  test('the runtime roles can neither run the bridge nor reach the other schema', async () => {
    const [a, b] = [randomUUID(), randomUUID()];
    await as('mdz_api_messenger', async (client) => {
      for (const sql of [
        `SELECT professional_network.sever_pair('${a}','${b}')`,
        `SELECT messenger.pair_blocked('${a}','${b}')`,
        'SELECT * FROM professional_network.follow',
        'DELETE FROM professional_network.connection',
        'ALTER TABLE messenger.block DISABLE TRIGGER block_sever_relationships',
        'UPDATE messenger.block_revision SET revision = 1',
      ])
        await assert.rejects(client.query(sql), denied, sql);
    });
    await as('mdz_api_professional_network', async (client) => {
      for (const sql of [
        `SELECT professional_network.sever_pair('${a}','${b}')`,
        `SELECT messenger.pair_blocked('${a}','${b}')`,
        'SELECT * FROM messenger.block',
        'CREATE TEMPORARY TABLE shadow (id int)',
        'UPDATE professional_network.relationship_revision SET revision = 1',
      ])
        await assert.rejects(client.query(sql), denied, sql);
    });
  });

  test('sever_pair leaves an unblocked pair alone, even for the role allowed to run it', async () => {
    const [a, b] = await seed(2);
    await followAll({ id: a }, [b]);
    await admin.query('BEGIN');
    await admin.query('SET LOCAL ROLE mdz_owner_messenger');
    await admin.query('SELECT professional_network.sever_pair($1, $2)', [a, b]);
    await admin.query('COMMIT');
    const { rows } = await admin.query(
      'SELECT ended_at FROM professional_network.follow WHERE follower_id = $1',
      [a],
    );
    assert.deepEqual(rows, [{ ended_at: null }]);
  });

  test('pointing an existing block at another pair removes that pair’s relationships', async () => {
    const [a, b, c] = await seed(3);
    await followAll({ id: a }, [c]);
    await as('mdz_api_messenger', async (client) => {
      await client.query(
        'INSERT INTO messenger.block (blocker_account_id, blocked_account_id) VALUES ($1, $2)',
        [a, b],
      );
      await client.query(
        'UPDATE messenger.block SET blocked_account_id = $2 WHERE blocker_account_id = $1',
        [a, c],
      );
    });
    const { rows } = await admin.query(
      'SELECT end_reason FROM professional_network.follow WHERE follower_id = $1',
      [a],
    );
    assert.deepEqual(rows, [{ end_reason: 'BLOCKED' }]);
  });
});

// ─── candidate access at runtime (F-02) ───────────────────────────────────────

describe('Feed reads go through candidate access', () => {
  const real = NetworkCandidateAccess.prototype.resolve;
  const stub = (answer) => (NetworkCandidateAccess.prototype.resolve = answer);
  after(() => stub(real));

  test('a real request authorizes its authors there, in batches of at most 100', async () => {
    await clearFeed();
    const viewer = await signUp();
    const authors = await seed(150);
    await seedPosts(authors);
    const batches = [];
    stub(function (request, signal) {
      batches.push(request.candidates.length);
      assert.equal(request.viewer.accountId, viewer.id);
      return real.call(this, request, signal);
    });
    assert.equal((await feed(viewer)).json.items.length, 10);
    assert.equal((await discovery(viewer, { view: 'latest' })).status, 200);
    assert.equal((await discovery(viewer, { view: 'recommended' })).status, 200);
    stub(real);
    assert.ok(batches.length >= 3);
    assert.ok(batches.every((size) => size <= 100));
  });

  test('no answer, a partial or incomplete one, or a changed one shows nothing', async () => {
    await clearFeed();
    const viewer = await signUp();
    const posts = await seedPosts(await seed(3));
    const complete = async function (request, signal) {
      return real.call(this, request, signal);
    };
    const cases = [
      [503, async () => ({ kind: 'unavailable' })],
      [503, async () => ({ kind: 'partial', unresolved: [] })],
      [503, async () => ({ kind: 'complete', facts: 'malformed' })],
      [409, async () => ({ kind: 'stale' })],
      [
        503,
        async () => {
          throw new Error('down');
        },
      ],
      [
        503,
        async function (request, signal) {
          const answer = await complete.call(this, request, signal);
          return { ...answer, facts: answer.facts.slice(1) };
        },
      ],
      [
        503,
        async function (request, signal) {
          const answer = await complete.call(this, request, signal);
          return { ...answer, facts: answer.facts.map((f) => ({ ...f, id: randomUUID() })) };
        },
      ],
    ];
    for (const [status, answer] of cases) {
      stub(answer);
      for (const response of [
        await feed(viewer),
        await feed(viewer, `/${posts[0].id}`),
        await discovery(viewer, { view: 'latest' }),
      ]) {
        assert.equal(response.status, status);
        assert.equal(response.json.items, undefined);
        assert.ok(!JSON.stringify(response.json).includes('seeded post'));
      }
    }
    stub(real);
    assert.equal((await feed(viewer)).json.items.length, 3);
  });

  test('two viewers never share a decision', async () => {
    await clearFeed();
    const [author, friend, stranger] = [await signUp(), await signUp(), await signUp()];
    const post = await publish(author, { visibility: 'Connections' });
    await call(friend, 'POST', `network/relationships/${author.id}/connection-request`, {});
    await call(author, 'POST', `network/relationships/${friend.id}/connection-request/accept`, {});
    const [mine, theirs] = await Promise.all([
      feed(friend, `/${post.id}`),
      feed(stranger, `/${post.id}`),
    ]);
    assert.equal(mine.status, 200);
    assert.equal(theirs.status, 404);
  });
});

// ─── large graphs (F-03) ──────────────────────────────────────────────────────

describe('account state in Feed audiences', () => {
  test('a suspended author is gone, and a suspended viewer is refused', async () => {
    await clearFeed();
    const [author, viewer] = [await signUp(), await signUp()];
    const post = await publish(author);
    const listed = async () => (await feed(viewer)).json.items?.map((item) => item.id);
    assert.deepEqual(await listed(), [post.id]);
    await admin.query(`UPDATE identity.account SET state = 'SUSPENDED' WHERE id = $1`, [author.id]);
    assert.deepEqual(await listed(), []);
    await admin.query(`UPDATE identity.account SET state = 'ACTIVE' WHERE id = $1`, [author.id]);
    await admin.query(`UPDATE identity.account SET state = 'SUSPENDED' WHERE id = $1`, [viewer.id]);
    assert.ok((await feed(viewer)).status >= 400);
  });
});

describe('audiences far beyond 1000 identities', () => {
  for (const size of [1001, 1500, 3000])
    test(`${size} authors: every permitted post is reachable, no other`, async () => {
      await clearFeed();
      const viewer = await signUp();
      const authors = await seed(size);
      const posts = await seedPosts(authors);
      // Every 15th blocked by the viewer, every 17th blocks the viewer; the oldest stays open.
      const blocked = authors.filter((_, i) => i % 15 === 3 && i < size - 1);
      const blocking = authors.filter((_, i) => i % 17 === 5 && i % 15 !== 3 && i < size - 1);
      await followAll(viewer, authors);
      await seedBlocks([
        ...blocked.map((id) => [viewer.id, id]),
        ...blocking.map((id) => [id, viewer.id]),
      ]);
      const hidden = new Set([...blocked, ...blocking]);
      const expected = posts.filter((post) => !hidden.has(post.author)).map((post) => post.id);
      assert.ok(expected.includes(posts.find((post) => post.author === authors.at(-1)).id));

      same(await traverse(latest(viewer)), expected);
      if (size !== 1500) return;
      same(await traverse(view(viewer, 'recommended')), expected);
      same(await traverse(view(viewer, 'latest')), expected);
      same(await traverse(view(viewer, 'following')), expected);
      // Projects has no approved eligibility source: refused, as before.
      assert.equal((await discovery(viewer, { view: 'projects' })).status, 503);
    });

  test('a read that hits its work bound continues from where it stopped', async () => {
    await clearFeed();
    const viewer = await signUp();
    const hidden = await seed(1250);
    const open = await seed(15);
    await seedPosts(hidden);
    const visible = await seedPosts(open, { secondsAgo: 5000 });
    await seedBlocks(hidden.map((id) => [id, viewer.id]));
    const first = await feed(viewer);
    assert.equal(first.status, 200);
    assert.deepEqual(first.json.items, []);
    assert.ok(first.json.nextCursor, 'there is more to look at');
    const expected = visible.map((post) => post.id);
    same(await traverse(latest(viewer)), expected);
    same(await traverse(view(viewer, 'latest')), expected);
    same(await traverse(view(viewer, 'recommended')), expected);
  });

  test('a block during paging takes the author out; a discovery cursor is refused', async () => {
    await clearFeed();
    const viewer = await signUp();
    const author = await signUp();
    await seedPosts(await seed(30));
    for (let n = 0; n < 3; n++) await seedPosts([author.id], { secondsAgo: 1000 + n });
    const first = await feed(viewer);
    const ranked = await discovery(viewer, { view: 'latest' });
    assert.ok(ranked.json.cursor);
    assert.equal((await block(author, viewer)).status, 204);
    const rest = await traverse((cursor) => latest(viewer)(cursor ?? first.json.nextCursor));
    const { rows } = await admin.query(
      'SELECT id::text FROM professional_network.feed_post WHERE author_id = $1',
      [author.id],
    );
    assert.ok(rows.every((row) => !rest.includes(row.id)));
    assert.equal((await discovery(viewer, { view: 'latest' }, ranked.json.cursor)).status, 409);
  });
});

// ─── other paths to a person’s content (F-05, F-06) ───────────────────────────

describe('blocking across profile listing, comments and polls', () => {
  test('a person’s post listing is empty across a block, either way', async () => {
    await clearFeed();
    const [author, viewer] = [await signUp(), await signUp()];
    const post = await publish(author);
    const listing = async () =>
      (await discovery(viewer, { view: 'latest', authors: [author.id] })).json.items.map(
        (item) => item.id,
      );
    assert.deepEqual(await listing(), [post.id]);
    for (const [who, whom] of [
      [viewer, author],
      [author, viewer],
    ]) {
      await block(who, whom);
      assert.deepEqual(await listing(), []);
      assert.equal((await feed(viewer, `/${post.id}`)).status, 404);
      await unblock(who, whom);
      assert.deepEqual(await listing(), [post.id]);
    }
  });

  test('a poll is closed to a blocked person; totals stay anonymous counts', async () => {
    await clearFeed();
    const [author, voter, viewer] = [await signUp(), await signUp(), await signUp()];
    const post = await publish(author, {
      text: 'vote',
      poll: { question: 'Which?', options: ['A', 'B'], days: 7, multiple: false },
    });
    const engagement = `network/feed/posts/${post.id}/engagement`;
    const vote = (who) => call(who, 'POST', engagement, { action: 'vote', choices: [1] });
    const results = (who) => call(who, 'GET', `${engagement}?action=poll`);
    assert.ok((await vote(voter)).status < 300);
    assert.ok((await vote(viewer)).status < 300);
    await block(voter, viewer);
    // The voter is blocked with the viewer, not with the author: the anonymous total is unchanged.
    const seen = await results(viewer);
    assert.equal(seen.json.voters, 2);
    assert.ok(!JSON.stringify(seen.json).includes(voter.id));
    await block(author, viewer);
    assert.equal((await results(viewer)).status, 404);
    assert.equal((await vote(viewer)).status, 404);
  });

  test('blocking a voter changes no totals, and unblocking adds nothing (D11)', async () => {
    await clearFeed();
    const [a, b, c] = [await signUp(), await signUp(), await signUp()];
    const post = await publish(a, {
      text: 'vote',
      poll: { question: 'Which?', options: ['A', 'B'], days: 7, multiple: false },
    });
    const engagement = `network/feed/posts/${post.id}/engagement`;
    const vote = (who, choice) =>
      call(who, 'POST', engagement, { action: 'vote', choices: [choice] });
    assert.ok((await vote(b, 1)).status < 300);
    assert.ok((await vote(c, 2)).status < 300);
    const totals = async (who) => {
      const { json } = await call(who, 'GET', `${engagement}?action=poll`);
      return [json.voters, json.options.map((o) => [o.votes, o.percent])];
    };
    const [seenByAuthor, seenByVoter] = [await totals(a), await totals(c)];
    const ballots = async () =>
      (
        await admin.query(
          `SELECT count(*)::int AS n FROM professional_network.feed_vote WHERE post_id = $1`,
          [post.id],
        )
      ).rows[0].n;
    for (const [who, whom] of [
      [a, b],
      [b, a],
    ]) {
      await block(who, whom);
      assert.deepEqual(await totals(a), seenByAuthor);
      assert.deepEqual(await totals(c), seenByVoter);
      assert.equal(await ballots(), 2);
    }
    await unblock(a, b);
    assert.deepEqual(await totals(a), seenByAuthor, 'the other direction still blocks');
    await unblock(b, a);
    assert.deepEqual(await totals(a), seenByAuthor);
    assert.equal(await ballots(), 2);
  });

  test('a new commenter is visible, and hidden from the person they block', async () => {
    await clearFeed();
    const [author, commenter, viewer] = [await signUp(), await signUp(), await signUp()];
    const post = await publish(author);
    const engagement = `network/feed/posts/${post.id}/engagement`;
    const answer = await call(commenter, 'POST', engagement, {
      action: 'comment',
      text: 'a first comment',
      requestId: randomUUID(),
    });
    assert.ok(answer.status < 300, JSON.stringify(answer.json));
    const comments = async () =>
      JSON.stringify((await call(viewer, 'GET', `${engagement}?action=comments`)).json);
    assert.ok((await comments()).includes('a first comment'));
    await block(commenter, viewer);
    assert.ok(!(await comments()).includes('a first comment'));
  });
});

// ─── people in Network (profiles and author names) ────────────────────────────

describe('search and sharing are limited per account across instances', () => {
  const statuses = async (times, request) => {
    const seen = [];
    for (let i = 0; i < times; i++) seen.push((await request(i % 2)).status);
    return seen;
  };

  test('30 shares and 90 searches a minute, however the requests are spread', async () => {
    const [a, b] = [await signUp(), await signUp()];
    const share = () => ({ shareId: randomUUID(), postId: randomUUID(), recipients: [b.id] });
    const shares = await statuses(31, (i) => call(a, 'POST', 'network/shares', share(), i));
    assert.deepEqual([shares.slice(0, 30).every((n) => n === 200), shares[30]], [true, 429]);
    const searches = await statuses(91, (i) =>
      call(a, 'GET', 'network/people/search?q=nobody', undefined, i),
    );
    assert.deepEqual([searches.slice(0, 90).every((n) => n === 200), searches[90]], [true, 429]);
  });
});

describe('a relationship change racing a block', () => {
  test('whichever wins, no follow, request or connection survives between the two', async () => {
    const [a, b] = [await signUp(), await signUp()];
    const act = (who, whom, action) =>
      call(who, 'POST', `network/relationships/${whom.id}${action}`, {});
    for (let round = 0; round < 8; round++) {
      await act(b, a, '/connection-request');
      const answers = await Promise.all([
        act(a, b, '/follow'),
        act(a, b, '/connection-request/accept'),
        block(a, b),
        act(b, a, '/follow'),
        block(b, a),
      ]);
      assert.ok(
        answers.every((answer) => answer.status < 500),
        `no server error: ${answers.map((answer) => answer.status)}`,
      );
      const { rows } = await admin.query(
        `SELECT
           (SELECT count(*) FROM professional_network.follow
             WHERE ended_at IS NULL AND follower_id IN ($1, $2) AND followee_id IN ($1, $2))::int AS follows,
           (SELECT count(*) FROM professional_network.connection
             WHERE ended_at IS NULL AND low_id IN ($1, $2) AND high_id IN ($1, $2))::int AS connections,
           (SELECT count(*) FROM professional_network.connection_request
             WHERE state = 'PENDING' AND requester_id IN ($1, $2) AND recipient_id IN ($1, $2))::int AS requests`,
        [a.id, b.id],
      );
      assert.deepEqual(rows[0], { follows: 0, connections: 0, requests: 0 });
      await unblock(a, b);
      await unblock(b, a);
    }
  });
});

describe('people as Network shows them', () => {
  const profile = (who, whom) => call(who, 'GET', `network/people/${whom.id}`);
  const cards = (who, ids) => call(who, 'GET', `network/people?ids=${ids.join(',')}`);

  test('needs a session; answers public fields only', async () => {
    const [viewer, other] = [await signUp(), await signUp('Ada Lovelace')];
    assert.equal((await profile(null, other)).status, 401);
    assert.equal((await call(viewer, 'GET', 'network/people/not-an-id')).status, 400);
    const answer = await profile(viewer, other);
    assert.equal(answer.status, 200);
    assert.equal(answer.json.displayName, 'Ada Lovelace');
    assert.equal(answer.json.canMessage, true);
    assert.deepEqual(Object.keys(answer.json).sort(), [
      'accountId',
      'accountType',
      'blockedByMe',
      'canMessage',
      'displayName',
      'professional',
      'relationship',
      'self',
      'title',
      'username',
    ]);
    assert.ok(!JSON.stringify(answer.json).includes(other.email));
    assert.equal((await profile(viewer, viewer)).json.self, true);
    const batch = await cards(viewer, [other.id, randomUUID()]);
    assert.deepEqual(
      batch.json.items.map((item) => item.accountId),
      [other.id],
    );
    const tooMany = Array.from({ length: 101 }, () => randomUUID());
    assert.equal((await cards(viewer, tooMany)).status, 400);
  });

  test('the professional summary appears only when its owner shares it', async () => {
    const [viewer, other] = [await signUp(), await signUp()];
    assert.equal((await profile(viewer, other)).json.professional, null);
    const status = (await call(other, 'GET', 'network/taxonomy')).json.statuses[0].code;
    const save = (patch, version) =>
      call(other, 'PATCH', 'network/me/profile', patch, 0, { 'if-match': String(version) });
    const { version } = (await call(other, 'GET', 'network/me/profile')).json;
    // D10: Messenger's consent says nothing about Network.
    const saved = await save({ status, shareInMessenger: true }, version);
    assert.ok(saved.status < 300, `${saved.status} ${JSON.stringify(saved.json)}`);
    assert.equal((await profile(viewer, other)).json.professional, null);
    assert.ok((await save({ shareInNetwork: true }, saved.json.version)).status < 300);
    const shown = (await profile(viewer, other)).json;
    assert.equal(shown.professional.status.code, status);
    assert.equal(shown.title, shown.professional.status.label);
  });

  test('private, suspended and blocking people are all just not found', async () => {
    const viewer = await signUp();
    const hidden = await signUp('Hidden', { discoverable: false });
    assert.equal((await profile(viewer, hidden)).status, 404);
    await call(hidden, 'POST', `network/relationships/${viewer.id}/follow`, {});
    assert.equal((await profile(viewer, hidden)).status, 200, 'a relationship makes them known');

    const gone = await signUp();
    await admin.query(`UPDATE identity.account SET state = 'SUSPENDED' WHERE id = $1`, [gone.id]);
    assert.equal((await profile(viewer, gone)).status, 404);
    assert.deepEqual((await cards(viewer, [gone.id])).json.items, []);

    const them = await signUp();
    await block(them, viewer);
    assert.equal((await profile(viewer, them)).status, 404);
    assert.deepEqual((await cards(viewer, [them.id])).json.items, []);
    const missing = await profile(viewer, { id: randomUUID() });
    assert.deepEqual(
      (await profile(viewer, them)).json.error.code,
      missing.json.error.code,
      'indistinguishable from nobody',
    );
  });

  test('whom I blocked stays reachable to unblock, whether or not they blocked me too', async () => {
    const [viewer, other] = [await signUp(), await signUp()];
    await block(viewer, other);
    const mine = (await profile(viewer, other)).json;
    await block(other, viewer);
    assert.deepEqual((await profile(viewer, other)).json, mine);
    assert.equal(mine.blockedByMe, true);
    assert.equal(mine.relationship, null);
    assert.equal(mine.canMessage, false);
    assert.equal((await unblock(viewer, other)).status, 204);
    assert.equal((await profile(viewer, other)).status, 404, 'their block still stands');
  });
});

// ─── profile to conversation ──────────────────────────────────────────────────

describe('opening a conversation from a profile', () => {
  const open = (who, whom, instance) =>
    call(who, 'POST', 'conversations', { peerAccountId: whom.id }, instance);

  test('many clicks, from both people, on two instances, make one conversation', async () => {
    const [a, b] = [await signUp(), await signUp()];
    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, i) =>
        i % 2 ? open(a, b, i % 4 === 1 ? 0 : 1) : open(b, a, i % 4 === 0 ? 0 : 1),
      ),
    );
    for (const answer of answers) assert.ok(answer.status < 300, JSON.stringify(answer.json));
    assert.equal(new Set(answers.map((answer) => answer.json.conversation.id)).size, 1);
    const { rows } = await admin.query(
      `SELECT count(*)::int AS n FROM messenger.conversation WHERE pair_key = $1`,
      [[a.id, b.id].sort().join(':')],
    );
    assert.equal(rows[0].n, 1);
  });

  test('refused for self, across a block and past a restriction; history is reused', async () => {
    const [a, b, c] = [await signUp(), await signUp(), await signUp()];
    assert.equal((await open(a, a)).status, 400);
    const existing = (await open(a, b)).json.conversation.id;
    await block(b, a);
    assert.equal((await open(a, c)).status < 300, true);
    assert.equal((await open(a, b)).json.conversation.id, existing, 'history stays reachable');
    await block(c, b);
    assert.equal((await open(b, c)).status, 403);
    await call(a, 'POST', 'messenger/restrictions', { accountId: b.id });
    const sent = await call(b, 'POST', `conversations/${existing}/messages`, {
      clientMessageId: randomUUID(),
      text: 'no',
    });
    assert.equal(sent.status, 403);
  });
});

// ─── rate limit across instances (F-16) ───────────────────────────────────────

describe('relationship changes are limited per account across instances', () => {
  test('60 a minute in total, however the requests are spread', async () => {
    const [actor, other, target] = [await signUp(), await signUp(), await signUp()];
    const follow = (who, instance) =>
      call(who, 'POST', `network/relationships/${target.id}/follow`, {}, instance);
    const answers = await Promise.all(Array.from({ length: 70 }, (_, i) => follow(actor, i % 2)));
    assert.equal(answers.filter((answer) => answer.status === 200).length, 60);
    assert.equal(answers.filter((answer) => answer.status === 429).length, 10);
    assert.equal((await follow(actor, 1)).status, 429);
    assert.equal((await follow(other, 1)).status, 200, 'another account is unaffected');
  });

  test('without its counter store a change is refused, not waved through', async () => {
    const redis = connectRedis('redis://127.0.0.1:1');
    const service = new RelationshipService(
      { withOwner: async () => assert.fail('nothing may be written') },
      { activeAccounts: async () => assert.fail('nothing may be read') },
      new RateLimits(Buffer.from('a1'.repeat(32), 'hex'), redis),
    );
    try {
      await assert.rejects(service.follow(randomUUID(), randomUUID()), {
        code: 'DEPENDENCY_UNAVAILABLE',
      });
    } finally {
      redis.disconnect();
    }
  });
});

// ─── posts shared into private conversations ─────────────────────────────────

const share = (who, post, recipients, extra = {}, instance) =>
  call(
    who,
    'POST',
    'network/shares',
    {
      shareId: randomUUID(),
      postId: post.id,
      recipients: recipients.map((r) => r.id),
      ...extra,
    },
    instance,
  );
const sharedPosts = async (who, posts) => {
  const answer = await call(
    who,
    'GET',
    `network/feed/shared-posts?ids=${posts.map((p) => p.id).join(',')}`,
  );
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
  return answer.json.items;
};
const history = async (who, conversationId) =>
  (await call(who, 'GET', `conversations/${conversationId}/messages`)).json.items;
const posts = async (who, conversationId) =>
  (await history(who, conversationId)).filter((message) => message.kind === 'post');
const change = (who, post, method, route, body) =>
  call(who, method, `network/feed/posts/${post.id}${route}`, body, 0, {
    'if-match': `"${post.version}"`,
  });

describe('sharing a post into private conversations', () => {
  test('reaches each person as a reference and their own comment, encrypted', async () => {
    const [author, sender, one, two] = [
      await signUp(),
      await signUp(),
      await signUp(),
      await signUp(),
    ];
    const post = await publish(author, { text: 'the original words' });
    const shareId = randomUUID();
    const sent = await share(sender, post, [one, two, one], { shareId, text: 'look at this' });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    assert.deepEqual(
      sent.json.results.map((r) => [r.accountId, r.status]),
      [
        [one.id, 'sent'],
        [two.id, 'sent'],
      ],
    );
    const { conversationId } = sent.json.results[0];
    const [message] = await posts(one, conversationId);
    assert.deepEqual(message.post, { id: post.id });
    assert.equal(message.text, 'look at this');
    assert.ok(!JSON.stringify(await history(one, conversationId)).includes('original words'));
    const { rows } = await admin.query(`SELECT ciphertext FROM messenger.message WHERE id = $1`, [
      message.id,
    ]);
    assert.ok(!rows[0].ciphertext.includes(Buffer.from(post.id)), 'the reference is sealed');

    // A retry of the same share, from two tabs at once on both instances: still one message.
    const again = await Promise.all(
      [0, 1, 0, 1].map((instance) =>
        share(sender, post, [one, two], { shareId, text: 'look at this' }, instance),
      ),
    );
    for (const answer of again)
      assert.ok(
        answer.json.results.every((r) => r.status === 'sent'),
        JSON.stringify(answer.json),
      );
    assert.equal((await posts(one, conversationId)).length, 1);
  });

  test('concurrent first shares make one conversation and one message', async () => {
    const [sender, recipient] = [await signUp(), await signUp()];
    const post = await publish(sender);
    const shareId = randomUUID();
    const answers = await Promise.all(
      Array.from({ length: 6 }, (_, i) => share(sender, post, [recipient], { shareId }, i % 2)),
    );
    const results = answers.map((a) => a.json.results[0]);
    assert.ok(
      results.every((r) => r.status === 'sent'),
      JSON.stringify(results),
    );
    assert.equal(new Set(results.map((r) => r.conversationId)).size, 1);
    assert.equal((await posts(recipient, results[0].conversationId)).length, 1);
  });

  test('refusals are per person, look alike and take nothing back from the others', async () => {
    const [sender, fine, blocking, restricting] = [
      await signUp(),
      await signUp(),
      await signUp(),
      await signUp(),
    ];
    const post = await publish(sender);
    await block(blocking, sender);
    assert.equal(
      (await call(restricting, 'POST', 'messenger/restrictions', { accountId: sender.id })).status,
      204,
    );
    const nobody = { id: randomUUID() };
    const { results } = (await share(sender, post, [blocking, restricting, nobody, fine])).json;
    assert.deepEqual(
      results.map((r) => [r.status, r.reason ?? null]),
      [
        ['failed', 'unavailable'],
        ['failed', 'unavailable'],
        ['failed', 'unavailable'],
        ['sent', null],
      ],
    );
    const { rows } = await admin.query(
      `SELECT count(*)::int AS n FROM messenger.message WHERE sender_account_id = $1`,
      [sender.id],
    );
    assert.equal(rows[0].n, 1);
    const search = await call(sender, 'GET', `messenger/people?q=${fine.name.slice(-8)}&for=share`);
    assert.deepEqual(
      search.json.items.map((p) => p.accountId),
      [fine.id],
    );
    const refused = await call(
      sender,
      'GET',
      `messenger/people?q=${restricting.name.slice(-8)}&for=share`,
    );
    assert.deepEqual(refused.json.items, [], 'not offered as a recipient');
  });

  test('only what the sender may pass on, and only as a valid request', async () => {
    const [author, sender, recipient] = [await signUp(), await signUp(), await signUp()];
    const secret = await publish(author, { visibility: 'Only Me' });
    const closed = await publish(author, { visibility: 'Connections' });
    for (const [who, post] of [
      [author, secret],
      [sender, secret],
      [sender, closed],
      [sender, { id: randomUUID() }],
    ]) {
      const answer = await share(who, post, [recipient]);
      assert.equal(answer.json.results[0].reason, 'post_unavailable', JSON.stringify(answer.json));
    }
    const open = await publish(author);
    assert.equal((await share(null, open, [recipient])).status, 401);
    assert.equal((await share(sender, open, [])).status, 400);
    assert.equal((await share(sender, open, [sender])).status, 400);
    const many = Array.from({ length: 11 }, () => ({ id: randomUUID() }));
    assert.equal((await share(sender, open, many)).status, 400);
    assert.equal((await share(sender, open, [recipient], { extra: 1 })).status, 400);
  });

  test('a preview follows the post: access, edits, deletion and blocks, per viewer', async () => {
    const [author, sender, follower, stranger] = [
      await signUp(),
      await signUp(),
      await signUp(),
      await signUp(),
    ];
    for (const who of [sender, follower])
      await call(who, 'POST', `network/relationships/${author.id}/follow`, {});
    let post = await publish(author, { text: 'followers only', visibility: 'Followers' });
    const results = (await share(sender, post, [follower, stranger])).json.results;
    assert.deepEqual(
      results.map((r) => r.status),
      ['sent', 'sent'],
    );
    // Receiving it grants nothing.
    assert.deepEqual(await sharedPosts(stranger, [post]), [{ id: post.id, state: 'unavailable' }]);
    let [seen] = await sharedPosts(follower, [post]);
    assert.equal(seen.state, 'available');
    assert.equal(seen.excerpt, 'followers only');
    assert.deepEqual(seen.author, { kind: 'person', id: author.id });
    assert.equal(seen.edited, false);

    const edited = await change(author, post, 'PATCH', '', { text: 'x'.repeat(300) });
    assert.ok(edited.status < 300, `${edited.status} ${JSON.stringify(edited.json)}`);
    post = { ...post, version: edited.json.version };
    [seen] = await sharedPosts(follower, [post]);
    assert.equal(seen.excerpt, 'x'.repeat(200));
    assert.equal(seen.truncated, true);
    assert.equal(seen.edited, true);

    await block(author, follower);
    assert.deepEqual(await sharedPosts(follower, [post]), [{ id: post.id, state: 'unavailable' }]);
    await unblock(author, follower);

    assert.equal((await sharedPosts(sender, [post]))[0].state, 'available');
    const removed = await change(author, post, 'DELETE', '');
    assert.ok(removed.status < 300, `${removed.status} ${JSON.stringify(removed.json)}`);
    for (const who of [sender, author])
      assert.deepEqual(await sharedPosts(who, [post]), [{ id: post.id, state: 'unavailable' }]);
  });

  test('picture and poll posts preview a reference to the first picture and the question', async () => {
    const [author, viewer] = [await signUp(), await signUp()];
    const poll = await publish(author, {
      text: 'vote',
      poll: { question: 'Which one?', options: ['A', 'B'], days: 7, multiple: false },
    });
    const pictured = await publish(author);
    const media = [randomUUID(), randomUUID()];
    for (const [position, id] of media.entries()) {
      await admin.query(
        `INSERT INTO professional_network.feed_media
           (id, owner_id, owner_kind, request_id, mime, bytes, received, digest, state, outputs)
         VALUES ($1, $2, 'person', gen_random_uuid(), 'image/png', 1, 1, repeat('a', 64),
                 'READY', '[{"variant":"thumbnail"}]')`,
        [id, author.id],
      );
      await admin.query(
        `INSERT INTO professional_network.feed_item (post_id, position, kind, ref, metadata, is_primary)
         VALUES ($1, $2, 'image', $3, '{}', false)`,
        [pictured.id, position + 10, id],
      );
    }
    const [first, second] = await sharedPosts(viewer, [pictured, poll]);
    assert.deepEqual(first.media, { kind: 'image', id: media[0], count: 2 });
    assert.equal(second.pollQuestion, 'Which one?');
    assert.ok(!('options' in second), 'no options or totals in a preview');
    const many = Array.from({ length: 51 }, () => randomUUID()).join(',');
    assert.equal((await call(viewer, 'GET', `network/feed/shared-posts?ids=${many}`)).status, 400);
  });

  test('search finds what was written with a post, and a post message is not forwarded', async () => {
    const [sender, recipient, other] = [await signUp(), await signUp(), await signUp()];
    const post = await publish(sender);
    const { conversationId } = (await share(sender, post, [recipient], { text: 'quarterly plan' }))
      .json.results[0];
    const found = await call(recipient, 'POST', 'messenger/search', { q: 'quarterly' });
    assert.equal(found.status, 200, JSON.stringify(found.json));
    assert.ok(JSON.stringify(found.json).includes(post.id));
    const byReference = await call(recipient, 'POST', 'messenger/search', { q: 'network.feed' });
    assert.ok(!JSON.stringify(byReference.json).includes(post.id));
    const [message] = await posts(recipient, conversationId);
    const target = await call(recipient, 'POST', 'conversations', { peerAccountId: other.id });
    const forwarded = await call(recipient, 'POST', 'messages/forward', {
      messages: [{ messageId: message.id, clientMessageId: randomUUID() }],
      conversationIds: [target.json.conversation.id],
    });
    assert.equal(forwarded.status, 409, JSON.stringify(forwarded.json));
  });
});

// ─── two separate consents (D10) ─────────────────────────────────────────────

describe('a failed share leaves nothing behind (F-49)', () => {
  const pair = (a, b) => [a.id, b.id].sort().join(':');
  /** Everything a first share could leave: rows of the pair, and events announced since. */
  const traces = async (a, b) =>
    (
      await admin.query(
        `SELECT
           (SELECT count(*) FROM messenger.conversation WHERE pair_key = $1)::int AS conversations,
           (SELECT count(*) FROM messenger.message m JOIN messenger.conversation c
              ON c.id = m.conversation_id WHERE c.pair_key = $1)::int AS messages,
           (SELECT count(*) FROM messenger.conversation_member WHERE account_id = $2)::int AS members`,
        [pair(a, b), b.id],
      )
    ).rows[0];
  const announced = async () =>
    (
      await admin.query(
        `SELECT count(*)::int AS n FROM messenger.outbox_event
          WHERE type IN ('conversation.created', 'message.created')`,
      )
    ).rows[0].n;
  const nothing = { conversations: 0, messages: 0, members: 0 };
  const open = async (who, whom) =>
    (await call(who, 'POST', 'conversations', { peerAccountId: whom.id })).json.conversation.id;
  const say = (who, conversationId, text) =>
    call(who, 'POST', `conversations/${conversationId}/messages`, {
      clientMessageId: randomUUID(),
      text,
    });
  /** Spends `count` of the sender's 30 sends per 10 seconds. */
  const spend = async (who, count) => {
    const buddy = await signUp();
    const conversationId = await open(who, buddy);
    for (let i = 0; i < count; i += 1) {
      const sent = await say(who, conversationId, `filler ${i}`);
      assert.ok(sent.status < 300, `filler ${sent.status}`);
    }
  };
  /** Makes one kind of row impossible to write while `body` runs. */
  const failing = async (table, condition, body) => {
    await admin.query(`CREATE FUNCTION public.f49_fail() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN RAISE EXCEPTION 'injected'; END $$`);
    await admin.query(`CREATE TRIGGER f49_fail BEFORE INSERT ON ${table}
      FOR EACH ROW ${condition} EXECUTE FUNCTION public.f49_fail()`);
    try {
      return await body();
    } finally {
      await admin.query('DROP FUNCTION public.f49_fail() CASCADE');
    }
  };
  const result = async (answer) => (await answer).json.results[0];

  test('the send limit: no conversation, message or event; the retry delivers once', async () => {
    const [sender, recipient] = [await signUp(), await signUp()];
    const post = await publish(sender);
    await spend(sender, 30);
    const before = await announced();
    const shareId = randomUUID();
    const refused = await result(share(sender, post, [recipient], { shareId }));
    assert.deepEqual([refused.status, refused.reason], ['failed', 'rate_limited']);
    assert.deepEqual(await traces(sender, recipient), nothing);
    assert.equal(await announced(), before);
    await sleep(10_500);
    const sent = await result(share(sender, post, [recipient], { shareId }));
    assert.equal(sent.status, 'sent');
    assert.deepEqual(await traces(sender, recipient), {
      conversations: 1,
      messages: 1,
      members: 1,
    });
  });

  for (const [name, table, condition] of [
    ['the message cannot be stored', 'messenger.message', ''],
    ['its event cannot be stored', 'messenger.outbox_event', "WHEN (NEW.type = 'message.created')"],
  ])
    test(`${name}: the new conversation is rolled back with it`, async () => {
      const [sender, recipient] = [await signUp(), await signUp()];
      const post = await publish(sender);
      const before = await announced();
      const failed = await failing(table, condition, () =>
        result(share(sender, post, [recipient])),
      );
      assert.deepEqual([failed.status, failed.reason], ['failed', 'retry']);
      assert.deepEqual(await traces(sender, recipient), nothing);
      assert.equal(await announced(), before);
    });

  test('an existing conversation, empty or not, survives a failed share', async () => {
    const [sender, recipient] = [await signUp(), await signUp()];
    const post = await publish(sender);
    const conversationId = await open(sender, recipient);
    const failed = await failing('messenger.message', '', () =>
      result(share(sender, post, [recipient])),
    );
    assert.equal(failed.status, 'failed');
    assert.deepEqual(await traces(sender, recipient), {
      conversations: 1,
      messages: 0,
      members: 1,
    });
    assert.equal((await result(share(sender, post, [recipient]))).conversationId, conversationId);
  });

  test('every refusal of a first share leaves no conversation', async () => {
    const [sender, author, blocked, blocker, restricted, closed, gone] = [
      await signUp(),
      await signUp(),
      await signUp(),
      await signUp(),
      await signUp(),
      await signUp(),
      await signUp(),
    ];
    const post = await publish(sender);
    const hidden = await publish(author, { visibility: 'Only Me' });
    await block(sender, blocked);
    await block(blocker, sender);
    await call(restricted, 'POST', 'messenger/restrictions', { accountId: sender.id });
    await admin.query(
      `UPDATE messenger.profile SET allow_new_chats = 'NOBODY' WHERE account_id = $1`,
      [closed.id],
    );
    await admin.query(`UPDATE identity.account SET state = 'SUSPENDED' WHERE id = $1`, [gone.id]);
    const before = await announced();
    const people = [blocked, blocker, restricted, closed, gone, { id: randomUUID() }];
    const answer = await share(sender, post, people);
    assert.ok(
      answer.json.results.every((r) => r.status === 'failed' && r.reason === 'unavailable'),
      JSON.stringify(answer.json),
    );
    for (const unshareable of [hidden, { id: randomUUID() }])
      assert.equal((await result(share(sender, unshareable, [author]))).reason, 'post_unavailable');
    for (const person of [...people, author])
      assert.equal((await traces(sender, person)).conversations, 0);
    assert.equal(await announced(), before);
  });

  test('a deleted post: refused, and no conversation', async () => {
    const [sender, recipient] = [await signUp(), await signUp()];
    const post = await publish(sender);
    assert.ok((await change(sender, post, 'DELETE', '')).status < 300);
    assert.equal((await result(share(sender, post, [recipient]))).reason, 'post_unavailable');
    assert.deepEqual(await traces(sender, recipient), nothing);
  });

  test('the limit reached part way: those sent keep theirs, the rest get no conversation', async () => {
    const [sender, ...people] = [await signUp(), await signUp(), await signUp(), await signUp()];
    const post = await publish(sender);
    await spend(sender, 28);
    const { results } = (await share(sender, post, people)).json;
    assert.deepEqual(
      results.map((r) => r.status),
      ['sent', 'sent', 'failed'],
    );
    assert.equal(results[2].reason, 'rate_limited');
    assert.deepEqual(await traces(sender, people[2]), nothing);
    assert.equal((await traces(sender, people[0])).messages, 1);
  });

  test('a block committing while the share is being written wins', async () => {
    const [sender, recipient] = [await signUp(), await signUp()];
    const post = await publish(sender);
    const other = new pg.Client({
      connectionString: `postgresql://127.0.0.1:${dbPort}/meduzellar_test`,
    });
    await other.connect();
    try {
      await other.query('BEGIN');
      await other.query(
        `SELECT 1 FROM messenger.profile WHERE account_id IN ($1, $2)
          ORDER BY account_id FOR UPDATE`,
        [sender.id, recipient.id],
      );
      await other.query(
        `INSERT INTO messenger.block (blocker_account_id, blocked_account_id) VALUES ($1, $2)`,
        [recipient.id, sender.id],
      );
      // The share passes every earlier check (the block is not yet visible) and then waits.
      const pending = result(share(sender, post, [recipient]));
      await sleep(500);
      await other.query('COMMIT');
      assert.equal((await pending).reason, 'unavailable');
    } finally {
      await other.end();
    }
    assert.deepEqual(await traces(sender, recipient), nothing);
  });

  test('first shares and a first message at once: one conversation, nothing lost', async () => {
    for (let round = 0; round < 3; round += 1) {
      const [sender, recipient] = [await signUp(), await signUp()];
      const post = await publish(sender);
      const typed = async () => {
        const conversationId = await open(recipient, sender);
        return say(recipient, conversationId, 'typed meanwhile');
      };
      const [first, second, message] = await Promise.all([
        result(share(sender, post, [recipient], {}, 0)),
        result(share(sender, post, [recipient], {}, 1)),
        typed(),
      ]);
      assert.deepEqual([first.status, second.status], ['sent', 'sent']);
      assert.ok(message.status < 300, `message ${message.status}`);
      assert.equal(first.conversationId, second.conversationId);
      const { rows } = await admin.query(
        `SELECT m.sequence::int AS n FROM messenger.message m
          WHERE m.conversation_id = $1 ORDER BY m.sequence`,
        [first.conversationId],
      );
      assert.deepEqual(
        rows.map((row) => row.n),
        [1, 2, 3],
      );
      assert.equal((await traces(sender, recipient)).conversations, 1);
    }
  });
});

describe('professional details: Messenger and Network are chosen separately', () => {
  test('all four combinations, and withdrawing either takes effect at once', async () => {
    const [viewer, owner] = [await signUp(), await signUp()];
    const status = (await call(owner, 'GET', 'network/taxonomy')).json.statuses[0].code;
    let { version } = (await call(owner, 'GET', 'network/me/profile')).json;
    const save = async (patch) => {
      const saved = await call(owner, 'PATCH', 'network/me/profile', patch, 0, {
        'if-match': String(version),
      });
      assert.ok(saved.status < 300, `${saved.status} ${JSON.stringify(saved.json)}`);
      version = saved.json.version;
      return saved.json;
    };
    assert.equal((await save({ status })).shareInNetwork, false, 'off until chosen');
    for (const [messengerOn, networkOn] of [
      [true, false],
      [false, true],
      [true, true],
      [false, false],
    ]) {
      await save({ shareInMessenger: messengerOn, shareInNetwork: networkOn });
      const messenger = await call(viewer, 'GET', `messenger/people/${owner.id}`);
      assert.equal(messenger.status, 200);
      const inMessenger = messenger.json.person;
      const inNetwork = (await call(viewer, 'GET', `network/people/${owner.id}`)).json;
      const card = (await call(viewer, 'GET', `network/people?ids=${owner.id}`)).json.items[0];
      assert.equal(inMessenger.professional !== null, messengerOn, 'Messenger');
      assert.equal(inNetwork.professional !== null, networkOn, 'Network profile');
      assert.equal(card.title !== null, networkOn, 'Network author card');
    }
  });
});

// ─── notices ─────────────────────────────────────────────────────────────────

describe('Network notices', () => {
  const notices = async (who) => (await call(who, 'GET', 'network/people/notices')).json;
  const relate = (who, whom, method, action) =>
    call(
      who,
      method,
      `network/relationships/${whom.id}${action}`,
      method === 'DELETE' ? undefined : {},
    );

  test('a follow, a request and its acceptance are told once, to the right person', async () => {
    const [a, b] = [await signUp(), await signUp()];
    await relate(a, b, 'POST', '/follow');
    await relate(a, b, 'DELETE', '/follow');
    await relate(a, b, 'POST', '/follow');
    let inbox = await notices(b);
    assert.deepEqual(
      inbox.items.map((n) => [n.kind, n.actor.accountId, n.read]),
      [['FOLLOW', a.id, false]],
    );
    assert.equal(inbox.unread, 1);
    assert.deepEqual((await notices(a)).items, []);

    const marked = await call(b, 'POST', 'network/people/notices/read', {
      through: new Date().toISOString(),
    });
    assert.equal(marked.status, 204);
    await relate(a, b, 'DELETE', '/follow');
    await relate(a, b, 'POST', '/follow');
    assert.equal((await notices(b)).unread, 0, 'following again does not nag');

    await relate(a, b, 'POST', '/connection-request');
    assert.equal((await notices(b)).items[0].kind, 'CONNECTION_REQUEST');
    await relate(a, b, 'DELETE', '/connection-request');
    assert.ok(!(await notices(b)).items.some((n) => n.kind === 'CONNECTION_REQUEST'));
    await relate(a, b, 'POST', '/connection-request');
    await relate(b, a, 'POST', '/connection-request/accept');
    assert.ok(!(await notices(b)).items.some((n) => n.kind === 'CONNECTION_REQUEST'));
    inbox = await notices(a);
    assert.deepEqual(
      inbox.items.map((n) => n.kind),
      ['CONNECTION_ACCEPTED'],
    );
  });

  test('unblocking brings back no notice about what the block removed', async () => {
    const [a, b, c] = [await signUp(), await signUp(), await signUp()];
    await relate(a, b, 'POST', '/follow');
    await relate(a, b, 'POST', '/connection-request');
    await relate(c, b, 'POST', '/follow');
    await block(b, a);
    await unblock(b, a);
    const inbox = await notices(b);
    assert.deepEqual(
      inbox.items.map((n) => [n.kind, n.actor.accountId]),
      [['FOLLOW', c.id]],
    );
    assert.equal(inbox.unread, 1);
  });

  test('after an unblock a new request or follow is new: unread, with its own time (F-50)', async () => {
    for (const readFirst of [false, true]) {
      const [a, b] = [await signUp(), await signUp()];
      await relate(a, b, 'POST', '/connection-request');
      await relate(a, b, 'POST', '/follow');
      if (readFirst)
        await call(b, 'POST', 'network/people/notices/read', { through: new Date().toISOString() });
      await block(b, a);
      await unblock(b, a);
      const [{ since }] = (await admin.query('SELECT now() AS since')).rows;
      await relate(a, b, 'POST', '/follow');
      await relate(a, b, 'POST', '/connection-request');
      const inbox = await notices(b);
      assert.deepEqual(
        inbox.items.map((n) => [n.kind, n.read, new Date(n.createdAt) >= since]).sort(),
        [
          ['CONNECTION_REQUEST', false, true],
          ['FOLLOW', false, true],
        ],
        `read before the block: ${readFirst}`,
      );
    }
  });

  test('nothing is shown about, or written for, a blocked or suspended person', async () => {
    const [a, b, c] = [await signUp(), await signUp(), await signUp()];
    await relate(a, b, 'POST', '/follow');
    await relate(c, b, 'POST', '/follow');
    await block(a, b);
    await admin.query(`UPDATE identity.account SET state = 'SUSPENDED' WHERE id = $1`, [c.id]);
    const inbox = await notices(b);
    assert.deepEqual([inbox.items, inbox.unread], [[], 0]);
    await relate(a, b, 'POST', '/follow');
    const { rows } = await admin.query(
      `SELECT count(*)::int AS n FROM professional_network.network_notice
        WHERE recipient_id = $1 AND actor_id = $2`,
      [b.id, a.id],
    );
    assert.equal(rows[0].n, 0, 'the block removed it and the refused follow added nothing');
  });
});

// ─── finding people ──────────────────────────────────────────────────────────

describe('Network people search', () => {
  test('any script, discoverable only, never across a block, paged without repeats', async () => {
    const viewer = await signUp();
    const tag = randomUUID()
      .replace(/[^a-f]/g, 'q')
      .slice(0, 8);
    const find = (q, cursor) =>
      call(
        viewer,
        'GET',
        `network/people/search?q=${encodeURIComponent(q)}${cursor ? `&cursor=${cursor}` : ''}`,
      );
    const armenian = await signUp(`Անի ${tag}`);
    const russian = await signUp(`Мария ${tag}`);
    const hidden = await signUp(`Hidden ${tag}`, { discoverable: false });
    const blocking = await signUp(`Blocking ${tag}`);
    await block(blocking, viewer);
    const found = (await find(`  ${tag.toUpperCase()}  `)).json.items.map((p) => p.accountId);
    assert.deepEqual(found.sort(), [armenian.id, russian.id].sort());
    assert.ok(!found.includes(hidden.id));
    for (const q of ['անի', 'МАРИЯ'])
      assert.ok((await find(`${q} ${tag}`)).json.items.length === 1, q);
    assert.ok(!JSON.stringify((await find(tag)).json).includes(armenian.email));
    assert.equal((await find('')).status, 400);

    const ids = await seed(45);
    await admin.query(
      `UPDATE messenger.profile SET display_name = $2 || ' ' || substr(account_id::text, 1, 6)
        WHERE account_id = ANY($1::uuid[])`,
      [ids, `Zed${tag}`],
    );
    const all = [];
    let cursor;
    do {
      const page = (await find(`zed${tag}`, cursor)).json;
      assert.ok(page.items.length <= 20);
      all.push(...page.items.map((p) => p.accountId));
      cursor = page.nextCursor;
    } while (cursor);
    assert.equal(all.length, 45);
    assert.equal(new Set(all).size, 45);
  });
});
