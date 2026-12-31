/**
 * Marketplace M1 seller drafts: the real API over HTTP against a local PostgreSQL test database
 * and Redis (database 13). Prepare once with:
 *   pnpm --filter @meduzellar/api db:local reset meduzellar_test
 * then `pnpm --filter @meduzellar/api test:integration:marketplace`.
 */
/* global fetch -- Node 22 global, as used by the API at runtime */
/* global Buffer */
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { after, before, describe, test } from 'node:test';
import pg from 'pg';

const port = process.env.MDZ_TEST_DB_PORT ?? '5432';
const database = (role) => `postgresql://${role}@127.0.0.1:${port}/meduzellar_test`;
const mailbox = mkdtempSync(join(tmpdir(), 'mdz-market-'));
const origin = 'http://localhost:3000';

Object.assign(process.env, {
  NODE_ENV: 'test',
  IDENTITY_ENABLED: '1',
  MARKETPLACE_ENABLED: '1',
  MARKETPLACE_STORAGE_DIR: join(mailbox, 'files'),
  PLATFORM_PUBLIC_ORIGIN: origin,
  MDZ_DATABASE_LOCAL: '1',
  MDZ_DATABASE_IDENTITY_URL: database('mdz_api_identity'),
  MDZ_DATABASE_MARKETPLACE_URL: database('mdz_api_marketplace'),
  MDZ_DATABASE_API_OWNER_POOLS: '2',
  MDZ_DATABASE_OWNER_POOL_MAX: '3',
  MDZ_DATABASE_CONNECTION_LIMIT: '20',
  MDZ_DATABASE_API_REPLICAS: '1',
  MDZ_DATABASE_WORKER_CONNECTIONS: '0',
  MDZ_DATABASE_RESERVED_CONNECTIONS: '1',
  REDIS_URL: new URL('/13', process.env.MDZ_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379').href,
  IDENTITY_CODE_PEPPER: 'a1'.repeat(32),
  IDENTITY_DATA_KEY: 'b2'.repeat(32),
  EMAIL_ADAPTER: 'file',
  SMS_ADAPTER: 'none',
  IDENTITY_PHONE_REQUIRED: '0',
  IDENTITY_MAILBOX_DIR: mailbox,
  BREACHED_PASSWORD_CHECK: '0',
});

const require = createRequire(import.meta.url);
const { createApi } = require('../dist/server.js');
const Redis = require('ioredis').Redis;

let app;
let base;
let admin;
let visitors = 0;

/** One browser: its own cookie jar and client address. */
function browser() {
  const cookies = new Map();
  const ip = `10.8.${Math.floor(visitors / 250)}.${(visitors++ % 250) + 1}`;
  return async function call(method, path, { body, headers = {} } = {}) {
    const response = await fetch(`${base}/api/v1/${path}`, {
      method,
      headers: {
        Origin: origin,
        'X-Forwarded-For': ip,
        ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
        ...(cookies.size
          ? { Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') }
          : {}),
        ...headers,
      },
      ...(method === 'GET' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    for (const line of response.headers.getSetCookie()) {
      const [name, value] = line.split(';')[0].split('=');
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    const text = await response.text();
    // Pictures are not JSON; report them as plain text.
    const parsed = (() => {
      try {
        return JSON.parse(text);
      } catch {
        return text;
      }
    })();
    return { status: response.status, body: text ? parsed : null };
  };
}

function emailCode(address) {
  const directory = join(mailbox, 'email');
  const message = readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(join(directory, name), 'utf8')))
    .find((entry) => entry.to === address);
  return message.text.match(/\b\d{6}\b/)[0];
}

const password = 'correct horse battery';

async function account(intent, { activate = true } = {}) {
  const call = browser();
  const email = `p-${Date.now().toString(36)}-${visitors}@example.com`;
  const registered = await call('POST', 'auth/register', {
    body: { email, password, consentVersion: 1, ...(intent ? { intent } : {}) },
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.body));
  if (activate) {
    const verified = await call('POST', 'auth/email-verifications', {
      body: { code: emailCode(email) },
    });
    assert.equal(verified.status, 204, JSON.stringify(verified.body));
  }
  return { call, email };
}

const products = 'marketplace/seller/products';

function zip(files) {
  const locals = [];
  const central = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = Buffer.from(text);
    const label = Buffer.from(name);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(label.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(label.length, 28);
    entry.writeUInt32LE(offset, 42);
    locals.push(local, label, data);
    central.push(entry, label);
    offset += 30 + label.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length / 2, 8);
  end.writeUInt16LE(central.length / 2, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}
const cleanZip = zip({ 'README.md': '# Kit', 'src/index.js': 'export const a = 1;' });
const attach = (call, id, version, kind, content) =>
  call('POST', `${products}/${id}/${kind}`, {
    body: { data: content.toString('base64') },
    headers: { 'If-Match': String(version) },
  });
const draft = {
  title: 'Sapphire UI kit',
  type: 'templates',
  summary: 'Glass components',
  description: 'Buttons, cards and forms.',
  fields: ['software', 'design'],
  technologies: ['react', 'typescript'],
  priceMinor: 4900,
  details: {
    license: 'commercial',
    platforms: ['web'],
    demoUrl: 'https://demo.example.com',
    tags: ['ui'],
  },
};
const create = (call, body = draft) => call('POST', products, { body });
const save = (call, id, version, body) =>
  call('PATCH', `${products}/${id}`, { body, headers: { 'If-Match': String(version) } });

before(async () => {
  const redis = new Redis(process.env.REDIS_URL);
  await redis.flushdb();
  redis.disconnect();
  ({ app } = await createApi(process.env));
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
  admin = new pg.Client({
    connectionString: `postgresql://127.0.0.1:${port}/meduzellar_test`,
    user: process.env.MDZ_TEST_DB_ADMIN ?? process.env.USER ?? process.env.USERNAME,
  });
  await admin.connect();
});

after(async () => {
  await admin?.end();
  await app?.close();
  rmSync(mailbox, { recursive: true, force: true });
});

describe('draft details', () => {
  test('unknown keys and unsafe links are refused', async () => {
    const { call } = await account('USER');
    for (const details of [
      { owner: 'x' },
      { demoUrl: 'javascript:alert(1)' },
      { docsUrl: 'http://example.com' },
      { demoUrl: 'https://user:pass@example.com' },
      { platforms: ['amiga'] },
    ]) {
      assert.equal(
        (await create(call, { ...draft, details })).status,
        400,
        JSON.stringify(details),
      );
    }
    const made = await create(call);
    assert.deepEqual(made.body.details, draft.details);
  });
});

describe('review and catalog', () => {
  test('only an approved product is public, only a reviewer approves, edits withdraw it', async () => {
    const seller = await account('USER');
    const stranger = await account('USER');
    const made = (await create(seller.call)).body;
    const submit = (version) =>
      seller.call('POST', `${products}/${made.id}/submission`, {
        headers: { 'If-Match': String(version) },
      });
    const decide = (call, version, body) =>
      call('POST', `marketplace/review/products/${made.id}`, {
        body,
        headers: { 'If-Match': String(version) },
      });
    const visible = async () =>
      (await browser()('GET', 'marketplace/catalog')).body.items.some(
        (item) => item.id === made.id,
      );

    assert.equal((await submit(made.version)).status, 400); // no checked code yet
    const bad = await attach(
      seller.call,
      made.id,
      made.version,
      'package',
      zip({ '.env': 'A=1', 'key.js': `const k = 'AKIA${'A'.repeat(16)}';` }),
    );
    assert.equal(bad.body.accepted, false);
    assert.equal(JSON.stringify(bad.body).includes('AKIAAAAA'), false);
    const traversal = await attach(
      seller.call,
      made.id,
      made.version,
      'package',
      zip({ '../escape.js': 'x' }),
    );
    assert.equal(traversal.body.accepted, false);
    assert.equal(
      (await attach(stranger.call, made.id, made.version, 'package', cleanZip)).status,
      404,
    );
    const checked = (await attach(seller.call, made.id, made.version, 'package', cleanZip)).body;
    assert.equal(checked.accepted, true);

    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    const version = checked.product.version;
    assert.equal((await attach(seller.call, made.id, version, 'images', png)).status, 400);
    const webp = Buffer.alloc(30);
    webp.write('RIFF', 0);
    webp.writeUInt32LE(22, 4);
    webp.write('WEBPVP8 ', 8);
    webp.writeUInt32LE(10, 16);
    const pictured = (await attach(seller.call, made.id, version, 'images', webp)).body;
    assert.equal(pictured.images.length, 1);
    const picture = `marketplace/images/${made.id}/${pictured.images[0]}`;
    const fetchPicture = () => fetch(`${base}/api/v1/${picture}`).then((r) => r.status);
    assert.equal(await fetchPicture(), 404); // not public before approval

    const pending = (await submit(pictured.version)).body;
    assert.equal(pending.status, 'PENDING');
    assert.equal(await visible(), false);
    assert.equal((await browser()('GET', `marketplace/catalog/${made.id}`)).status, 404);
    assert.equal((await browser()('GET', 'marketplace/review/products')).status, 401);
    assert.equal(
      (await decide(stranger.call, pending.version, { decision: 'approve' })).status,
      403,
    );
    assert.equal((await decide(seller.call, pending.version, { decision: 'approve' })).status, 403);

    // The reviewer list is read at start-up, so restart with this account allowed.
    const me = (await stranger.call('GET', 'auth/account')).body.accountId;
    process.env.MARKETPLACE_REVIEWER_IDS = me;
    await app.close();
    ({ app } = await createApi(process.env));
    await app.listen(0, '127.0.0.1');
    base = `http://127.0.0.1:${app.getHttpServer().address().port}`;

    assert.equal((await decide(stranger.call, made.version, { decision: 'approve' })).status, 409);
    assert.equal(
      (await decide(stranger.call, pending.version, { decision: 'reject' })).status,
      400,
    );
    const live = (await decide(stranger.call, pending.version, { decision: 'approve' })).body;
    assert.equal(live.status, 'PUBLISHED');
    assert.equal(await visible(), true);
    const shown = (await browser()('GET', `marketplace/catalog/${made.id}`)).body;
    assert.equal(shown.title, draft.title);
    assert.equal(shown.package.sha256, checked.passport.sha256);
    assert.equal(await fetchPicture(), 200);
    assert.equal('ownerId' in shown || 'reviewNote' in shown, false);

    const reviews = `marketplace/catalog/${made.id}/reviews`;
    const rate = (call, body) => call('POST', reviews, { body });
    assert.equal((await rate(browser(), { rating: 5 })).status, 401);
    assert.equal((await rate(seller.call, { rating: 5 })).status, 403); // own product
    for (const body of [
      { rating: 0 },
      { rating: 6 },
      { rating: 4.5 },
      { rating: 5, authorId: me },
    ]) {
      assert.equal((await rate(stranger.call, body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await rate(stranger.call, { rating: 2, body: 'Weak' })).body.count, 1);
    const again = (await rate(stranger.call, { rating: 4, name: 'Ani', body: 'Better' })).body;
    assert.deepEqual([again.count, again.average, again.items[0].mine], [1, 4, true]);
    const anyone = (await browser()('GET', reviews)).body;
    assert.equal(anyone.items[0].mine, false);
    assert.equal(JSON.stringify(anyone).includes(me), false);
    const rated = (await browser()('GET', `marketplace/catalog/${made.id}`)).body;
    assert.deepEqual(rated.rating, { average: 4, count: 1 });

    const edited = (await save(seller.call, made.id, live.version, { title: 'Changed' })).body;
    assert.equal(edited.status, 'DRAFT');
    assert.equal(await visible(), false);
    assert.equal((await browser()('GET', reviews)).status, 404);
    assert.equal((await rate(stranger.call, { rating: 1 })).status, 404);
    const events = await admin.query(
      'SELECT action FROM marketplace.review_event WHERE product_id = $1 ORDER BY created_at',
      [made.id],
    );
    assert.deepEqual(
      events.rows.map((row) => row.action),
      ['SUBMITTED', 'APPROVED'],
    );
  });
});

describe('who may sell', () => {
  test('anonymous, inactive, Office and undecided accounts are refused', async () => {
    const anonymous = browser();
    assert.equal((await anonymous('GET', products)).status, 401);
    assert.equal((await create(anonymous)).status, 401);
    assert.equal((await anonymous('GET', 'marketplace/options')).body.types.length, 7);
    for (const [intent, options] of [['USER', { activate: false }], ['OFFICE'], [undefined]]) {
      const { call } = await account(intent, options);
      assert.equal((await call('GET', products)).status, 403);
      assert.equal((await create(call)).status, 403);
    }
  });
});

describe('product drafts', () => {
  test('creates, lists, reads and edits a draft', async () => {
    const { call } = await account('USER');
    const created = await create(call);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const { id, version, updatedAt, ...stored } = created.body;
    assert.deepEqual(stored, {
      ...draft,
      status: 'DRAFT',
      reviewNote: '',
      images: [],
      package: null,
      currency: 'USD',
    });
    assert.equal(version, 1);
    assert.ok(updatedAt);
    assert.deepEqual((await call('GET', products)).body.items, [created.body]);
    const edited = await save(call, id, 1, { priceMinor: null, technologies: [] });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    assert.equal(edited.body.version, 2);
    assert.equal(edited.body.priceMinor, null);
    assert.equal(edited.body.title, draft.title);
    assert.deepEqual((await call('GET', `${products}/${id}`)).body, edited.body);
  });

  test('another seller cannot see or change it', async () => {
    const owner = await account('USER');
    const other = await account('USER');
    const { id } = (await create(owner.call)).body;
    assert.equal((await other.call('GET', `${products}/${id}`)).status, 404);
    assert.equal((await save(other.call, id, 1, { title: 'Taken over' })).status, 404);
    assert.deepEqual((await other.call('GET', products)).body.items, []);
    assert.equal((await owner.call('GET', `${products}/${id}`)).body.title, draft.title);
    assert.equal((await owner.call('GET', `${products}/not-a-uuid`)).status, 404);
  });

  test('refuses bad input', async () => {
    const { call } = await account('USER');
    const bad = [
      { type: 'templates' },
      { title: 'No type' },
      { ...draft, title: '  a ' },
      { ...draft, type: 'weapon' },
      { ...draft, fields: ['exploring'] },
      { ...draft, technologies: ['react', 'react'] },
      { ...draft, priceMinor: -1 },
      { ...draft, priceMinor: 10.5 },
      { ...draft, status: 'PUBLISHED' },
      { ...draft, ownerId: '0193a000-0000-7000-8000-000000000001' },
      { ...draft, description: 'x'.repeat(4001) },
      { ...draft, summary: 'nul\u0000byte' },
    ];
    for (const body of bad) {
      assert.equal((await create(call, body)).status, 400, JSON.stringify(body).slice(0, 100));
    }
    const { id } = (await create(call)).body;
    assert.equal((await call('PATCH', `${products}/${id}`, { body: {} })).status, 428);
    const foreign = await call('POST', products, {
      body: draft,
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(foreign.status, 403);
    assert.equal((await call('GET', products)).body.items.length, 1);
  });

  test('a stale or concurrent save conflicts, and the draft limit holds', async () => {
    const { call } = await account('USER');
    const { id } = (await create(call)).body;
    const both = await Promise.all([
      save(call, id, 1, { title: 'First' }),
      save(call, id, 1, { title: 'Second' }),
    ]);
    assert.deepEqual(both.map((answer) => answer.status).sort(), [200, 409]);
    for (let count = 1; count < 49; count += 1) assert.equal((await create(call)).status, 201);
    const last = await Promise.all([create(call), create(call)]);
    assert.deepEqual(last.map((answer) => answer.status).sort(), [201, 409]);
  });
});

describe('Shop Basic (M4)', () => {
  const shop = 'marketplace/seller/shop';
  const open = (call, body) => call('POST', shop, { body });
  const patch = (call, version, body) =>
    call('PATCH', shop, { body, headers: { 'If-Match': String(version) } });
  const slugOf = () => `shop-${Date.now().toString(36)}-${visitors}`;

  test('only an active personal seller has a shop, and it starts closed', async () => {
    assert.equal((await browser()('GET', shop)).status, 401);
    const { call } = await account('USER');
    assert.deepEqual((await call('GET', shop)).body, { shop: null });
    const slug = slugOf();
    const made = await open(call, { slug, name: 'Sapphire Labs' });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.deepEqual(made.body, {
      slug,
      name: 'Sapphire Labs',
      tagline: '',
      about: '',
      theme: 'ocean',
      bannerStyle: 'aurora',
      cardStyle: 'classic',
      bannerTitle: '',
      bannerText: '',
      layout: 'classic',
      storefront: {
        categories: true,
        featured: true,
        featuredTitle: 'Featured products',
        highlights: [],
        promo: { enabled: false, title: '', text: '', button: '' },
      },
      bannerImage: null,
      published: false,
      version: 1,
    });
    assert.equal((await browser()('GET', `marketplace/shops/${slug}`)).status, 404);
  });

  test('refuses unsafe addresses, unknown fields and a second shop', async () => {
    const { call } = await account('USER');
    for (const body of [
      { slug: 'Upper', name: 'Shop' },
      { slug: 'ab', name: 'Shop' },
      { slug: 'a--b', name: 'Shop' },
      { slug: '-abc', name: 'Shop' },
      { slug: 'admin', name: 'Shop' },
      { slug: 'api', name: 'Shop' },
      { slug: 'has space', name: 'Shop' },
      { slug: slugOf(), name: 'Shop', theme: 'neon' },
      { slug: slugOf(), name: 'Shop', ownerId: '00000000-0000-4000-8000-000000000000' },
      { slug: slugOf(), name: 'Shop', version: 9 },
      { slug: slugOf(), name: 'Shop', published: 'yes' },
    ]) {
      assert.equal((await open(call, body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await open(call, { slug: slugOf(), name: 'One' })).status, 201);
    assert.equal((await open(call, { slug: slugOf(), name: 'Two' })).status, 409);
  });

  test('an address belongs to one shop', async () => {
    const first = await account('USER');
    const second = await account('USER');
    const slug = slugOf();
    assert.equal((await open(first.call, { slug, name: 'First' })).status, 201);
    const clash = await open(second.call, { slug, name: 'Second' });
    assert.equal(clash.status, 400);
    assert.deepEqual(clash.body.error?.fields ?? clash.body.fields, [
      { field: 'slug', code: 'taken' },
    ]);
    const mine = await open(second.call, { slug: slugOf(), name: 'Second' });
    assert.equal((await patch(second.call, mine.body.version, { slug })).status, 400);
  });

  test('a published shop lists only its own published products', async () => {
    const seller = await account('USER');
    const other = await account('USER');
    const slug = slugOf();
    const made = (await open(seller.call, { slug, name: 'Glass', tagline: 'UI kits' })).body;
    const publish = (id) =>
      admin.query(
        "UPDATE marketplace.product SET status = 'PUBLISHED', published_at = now() WHERE id = $1",
        [id],
      );
    const live = (await create(seller.call)).body;
    const hidden = (await create(seller.call, { ...draft, title: 'Unfinished draft' })).body;
    const foreign = (await create(other.call, { ...draft, title: 'Someone else' })).body;
    await publish(live.id);
    await publish(foreign.id);

    const stale = await patch(seller.call, 99, { published: true });
    assert.equal(stale.status, 409);
    const opened = await patch(seller.call, made.version, {
      published: true,
      theme: 'sunset',
      about: 'We make interfaces.',
      bannerStyle: 'waves',
      cardStyle: 'overlay',
      bannerTitle: 'Glass interfaces',
      bannerText: 'Made to be seen through.',
    });
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    assert.equal(opened.body.version, made.version + 1);

    const view = await browser()('GET', `marketplace/shops/${slug}`);
    assert.equal(view.status, 200);
    assert.deepEqual(view.body.shop, {
      slug,
      name: 'Glass',
      tagline: 'UI kits',
      about: 'We make interfaces.',
      theme: 'sunset',
      bannerStyle: 'waves',
      cardStyle: 'overlay',
      bannerTitle: 'Glass interfaces',
      bannerText: 'Made to be seen through.',
      layout: 'classic',
      storefront: {
        categories: true,
        featured: true,
        featuredTitle: 'Featured products',
        highlights: [],
        promo: { enabled: false, title: '', text: '', button: '' },
      },
      bannerImage: null,
    });
    assert.deepEqual(
      view.body.items.map((item) => item.id),
      [live.id],
    );
    assert.equal(
      view.body.items.some((item) => item.id === hidden.id),
      false,
    );
    // Nothing about who owns it, which version it is, or whether it is a draft.
    assert.equal(/owner|version|published|status/i.test(JSON.stringify(view.body.shop)), false);

    // Closing the shop takes the page down at once.
    assert.equal((await patch(seller.call, opened.body.version, { published: false })).status, 200);
    assert.equal((await browser()('GET', `marketplace/shops/${slug}`)).status, 404);
    assert.equal((await browser()('GET', 'marketplace/shops/NOT_A_SLUG!')).status, 404);
  });

  test('styles are chosen from the lists, and the banner picture is an owner upload', async () => {
    const seller = await account('USER');
    const other = await account('USER');
    const slug = slugOf();
    const made = (await open(seller.call, { slug, name: 'Banner Co' })).body;
    for (const body of [
      { bannerStyle: 'sparkle' },
      { cardStyle: 'neon' },
      { bannerTitle: 'x'.repeat(81) },
      { bannerText: 'x'.repeat(201) },
      { bannerImage: 'a'.repeat(64) },
    ]) {
      assert.equal(
        (await patch(seller.call, made.version, body)).status,
        400,
        JSON.stringify(body),
      );
    }
    const styled = await patch(seller.call, made.version, {
      bannerStyle: 'grid',
      cardStyle: 'list',
      bannerTitle: 'Hello',
      bannerText: 'Welcome in',
      published: true,
    });
    assert.equal(styled.status, 200, JSON.stringify(styled.body));
    assert.equal(styled.body.bannerStyle, 'grid');

    const webp = Buffer.alloc(30);
    webp.write('RIFF', 0);
    webp.writeUInt32LE(22, 4);
    webp.write('WEBPVP8 ', 8);
    webp.writeUInt32LE(10, 16);
    const banner = 'marketplace/seller/shop/banner';
    const send = (call, version, content) =>
      call('POST', banner, {
        body: { data: content.toString('base64') },
        headers: { 'If-Match': String(version) },
      });
    const png = Buffer.from('89504e470d0a1a0a', 'hex');
    assert.equal((await send(seller.call, styled.body.version, png)).status, 400);
    assert.equal((await send(other.call, 1, webp)).status, 404); // no shop of their own
    const put = await send(seller.call, styled.body.version, webp);
    assert.equal(put.status, 201, JSON.stringify(put.body));
    assert.match(put.body.bannerImage, /^[0-9a-f]{64}$/);
    assert.equal((await send(seller.call, styled.body.version, webp)).status, 409); // stale

    const url = `marketplace/shops/${slug}/banner/${put.body.bannerImage}`;
    assert.equal((await browser()('GET', url)).status, 200);
    assert.equal(
      (await browser()('GET', `marketplace/shops/${slug}/banner/${'0'.repeat(64)}`)).status,
      404,
    );
    const seen = (await browser()('GET', `marketplace/shops/${slug}`)).body.shop;
    assert.equal(seen.bannerImage, put.body.bannerImage);

    // A closed shop's picture is for its owner only.
    assert.equal((await patch(seller.call, put.body.version, { published: false })).status, 200);
    assert.equal((await browser()('GET', url)).status, 404);
    assert.equal((await other.call('GET', url)).status, 404);
    assert.equal((await seller.call('GET', url)).status, 200);

    const gone = await seller.call('DELETE', banner, { headers: { 'If-Match': '4' } });
    assert.equal(gone.status, 200, JSON.stringify(gone.body));
    assert.equal(gone.body.bannerImage, null);
  });

  test('the storefront layout keeps only the seller words and listed icons', async () => {
    const seller = await account('USER');
    const slug = slugOf();
    const made = (await open(seller.call, { slug, name: 'Store Co' })).body;
    assert.equal(made.layout, 'classic');
    assert.equal(made.storefront.highlights.length, 0);
    const good = {
      categories: true,
      featured: false,
      featuredTitle: 'Our picks',
      highlights: [{ icon: 'box', title: 'Fast delivery', text: 'Within a day' }],
      promo: { enabled: true, title: 'Spring', text: 'Fresh work', button: 'See it' },
    };
    for (const body of [
      { layout: 'tiles' },
      { storefront: { ...good, highlights: [{ icon: 'skull', title: 'x', text: '' }] } },
      { storefront: { ...good, highlights: Array(5).fill(good.highlights[0]) } },
      { storefront: { ...good, promo: { ...good.promo, link: 'https://example.com' } } },
      { storefront: { ...good, featuredTitle: 'x'.repeat(41) } },
      { storefront: { ...good, extra: true } },
    ]) {
      assert.equal(
        (await patch(seller.call, made.version, body)).status,
        400,
        JSON.stringify(body),
      );
    }
    const saved = await patch(seller.call, made.version, {
      layout: 'storefront',
      storefront: good,
      published: true,
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const seen = (await browser()('GET', `marketplace/shops/${slug}`)).body.shop;
    assert.equal(seen.layout, 'storefront');
    assert.deepEqual(seen.storefront, good);
  });

  test('the shop table cannot be deleted from by the API role', async () => {
    const { rows } = await admin.query(
      `SELECT has_table_privilege('mdz_api_marketplace', 'marketplace.shop', 'UPDATE') AS write,
              has_table_privilege('mdz_api_marketplace', 'marketplace.shop', 'DELETE') AS remove`,
    );
    assert.deepEqual(rows[0], { write: true, remove: false });
  });
});

describe('database least privilege (ADR-014)', () => {
  test('the marketplace role reaches only its own schema and cannot delete', async () => {
    const role = 'mdz_api_marketplace';
    const { rows } = await admin.query(
      `SELECT has_schema_privilege($1, 'identity', 'USAGE') AS identity,
              has_schema_privilege('mdz_api_identity', 'marketplace', 'USAGE') AS reverse,
              has_table_privilege($1, 'marketplace.product', 'UPDATE') AS write,
              has_table_privilege($1, 'marketplace.product', 'DELETE') AS remove`,
      [role],
    );
    assert.deepEqual(rows[0], { identity: false, reverse: false, write: true, remove: false });
  });
});
