/**
 * Messenger (MA-DEC-022) integration tests against the local PostgreSQL 17 test database and
 * Redis (database 13), with real Identity accounts and sessions. Prepare once with:
 *   pnpm --filter @meduzellar/api db:local reset meduzellar_test
 */
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { URL } from 'node:url';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';
import pg from 'pg';

// The local services by default; MDZ_TEST_DB_PORT and MDZ_TEST_REDIS_URL select others.
const dbPort = process.env.MDZ_TEST_DB_PORT ?? '5432';
const testRedisUrl = (database) => {
  const url = new URL(process.env.MDZ_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379');
  url.pathname = `/${database}`;
  return url.href;
};

Object.assign(process.env, {
  MDZ_DATABASE_LOCAL: '1',
  MDZ_DATABASE_IDENTITY_URL: `postgresql://mdz_api_identity@127.0.0.1:${dbPort}/meduzellar_test`,
  MDZ_DATABASE_MESSENGER_URL: `postgresql://mdz_api_messenger@127.0.0.1:${dbPort}/meduzellar_test`,
  // Shared professional summaries on person cards (MA-DEC-034).
  MDZ_DATABASE_PROFESSIONAL_NETWORK_URL: `postgresql://mdz_api_professional_network@127.0.0.1:${dbPort}/meduzellar_test`,
  MDZ_DATABASE_API_OWNER_POOLS: '3',
  // One connection per owner, as in the default deployment: a nested second
  // connection request inside an open transaction fails here instead of passing.
  MDZ_DATABASE_OWNER_POOL_MAX: '1',
  MDZ_DATABASE_CONNECTION_LIMIT: '20',
  MDZ_DATABASE_API_REPLICAS: '1',
  MDZ_DATABASE_WORKER_CONNECTIONS: '0',
  MDZ_DATABASE_RESERVED_CONNECTIONS: '1',
});

const require = createRequire(import.meta.url);
const { OwnerDatabaseService } = require('../dist/owner-database.service.js');
const { IdentityStore } = require('../dist/identity/store.js');
const { Sessions } = require('../dist/identity/sessions.js');
const { RateLimits, connectRedis } = require('../dist/identity/protection.js');
const { IdentityService } = require('../dist/identity/identity.service.js');
const { IdentityAccess } = require('../dist/identity/access.js');
const { CookieJar, IdentityController } = require('../dist/identity/identity.controller.js');
const { MemoryMailbox } = require('../dist/notifications/messaging.js');
const { readIdentityConfig } = require('../dist/identity/identity.config.js');
const { MessengerStore } = require('../dist/messenger/store.js');
const { MessengerService } = require('../dist/messenger/messenger.service.js');
const {
  MessageInteractions,
  pinLimits,
  searchLimits,
} = require('../dist/messenger/interactions.js');
const { schemas } = require('../dist/messenger/rules.js');
const { ProfileService } = require('../dist/professional-network/profile.service.js');
const { MessageContent } = require('../dist/messenger/content.js');
const { MessengerLimits } = require('../dist/messenger/limits.js');
const { OutboxRelay } = require('../dist/messenger/relay.js');
const { MessengerGateway, Presence, SocketTickets } = require('../dist/messenger/realtime.js');
const { LocalVoiceStorage } = require('../dist/messenger/voice.js');
const { CallService, readCallsConfig } = require('../dist/messenger/calls.js');
const { MediaService, galleryLimits } = require('../dist/messenger/media.js');
const { readMediaConfig } = require('../dist/messenger/media.config.js');
const { LocalMediaStorage } = require('../dist/messenger/media-storage.js');
const { DevelopmentTestScanner } = require('../dist/messenger/media-scan.js');
const { mediaLimits } = require('../dist/messenger/media-types.js');
const { MessengerController } = require('../dist/messenger/messenger.controller.js');
const { eicar, mp4, pdf, wav, zip } = require('./media-fixtures.cjs');
const sharp = require('sharp');
const { existsSync, mkdtempSync, readdirSync, readFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');

const voiceDir = mkdtempSync(path.join(tmpdir(), 'mz-voice-it-'));

const email = new MemoryMailbox();
let database;
let redis;
let identity;
let sessions;
let access;
let messenger;
let interactions;
let store;
let presence;
let admin;
let identityConfig;
const events = [];
const sink = {
  toAccount: (accountId, event, payload) => events.push({ accountId, event, payload }),
};

let counter = Math.floor(Math.random() * 400000);
const ctx = () => ({ ip: `10.9.0.${(counter % 250) + 1}`, userAgent: 'it', correlationId: 'it' });
const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const is = (code, reason) => (error) =>
  error?.code === code && (reason === undefined || error.reason === reason);

/** A real ACTIVE account with a FULL session, and (optionally) a Messenger profile. */
async function user({ profile = true, name, givenName, familyName, intent } = {}) {
  counter += 1;
  const address = `msg-${unique()}@example.com`;
  const phone = `+37491${String(counter).padStart(6, '0').slice(-6)}`;
  const registered = await identity.register(
    {
      email: address,
      phone,
      password: 'correct horse battery',
      consentVersion: 1,
      ...(givenName ? { givenName } : {}),
      ...(familyName ? { familyName } : {}),
      ...(intent ? { intent } : {}),
    },
    ctx(),
  );
  const pending = await sessions.resolve(registered.session.token);
  const code = email.last(address, 'EMAIL_VERIFY').text.match(/\b\d{6}\b/)[0];
  const done = await identity.verifyEmail(pending, code, ctx());
  const principal = await access.fromToken(done.session.token);
  assert.ok(principal, 'a FULL session resolves to a principal');
  const username = `u${unique()}`.slice(0, 20);
  if (profile)
    await messenger.saveProfile(principal, {
      username,
      displayName: name ?? `Person ${username}`,
      discoverable: true,
      showLastSeen: true,
    });
  return { principal, token: done.session.token, username, email: address, phone };
}

/** A minimal Express request/response pair for calling a controller method directly. */
function http(token) {
  const headers = new Map();
  const req = {
    headers: { cookie: `${new CookieJar(identityConfig).names.session()}=${token}` },
    ip: '10.9.9.9',
  };
  const res = {
    locals: {},
    statusCode: 200,
    setHeader: (name, value) => headers.set(name.toLowerCase(), value),
    getHeader: (name) => headers.get(name.toLowerCase()),
    append: (name, value) => headers.set(name.toLowerCase(), value),
    status(code) {
      this.statusCode = code;
      return this;
    },
  };
  return { req, res };
}

/**
 * The Messenger gateway on a recording stand-in for the Socket.IO server: rooms, local sockets
 * and server-to-server events, enough to observe typing and cache behaviour.
 */
function gatewayWith(localSockets) {
  const emitted = [];
  const serverSide = [];
  const gateway = new MessengerGateway(new SocketTickets(redis), presence, access, messenger);
  gateway.server = {
    to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }) }),
    in: (rooms) => ({
      local: {
        fetchSockets: async () =>
          localSockets.filter((socket) =>
            [rooms].flat().includes(`account:${socket.data.accountId}`),
          ),
      },
    }),
    serverSideEmit: (event, ids) => serverSide.push({ event, ids }),
    on: () => {},
    // No Redis adapter here: nothing to wait for before publishing.
    sockets: { adapter: {} },
  };
  return { gateway, emitted, serverSide };
}

const fakeSocket = (principal) => ({
  id: `s-${unique()}`,
  data: {
    accountId: principal.accountId,
    sessionId: principal.sessionId,
    typing: { windowStart: Date.now(), count: 0 },
    targets: new Map(),
  },
});

before(async () => {
  const config = readIdentityConfig({
    IDENTITY_CODE_PEPPER: 'a1'.repeat(32),
    IDENTITY_DATA_KEY: 'b2'.repeat(32),
    REDIS_URL: testRedisUrl(13),
    SMS_ADAPTER: 'none',
    IDENTITY_PHONE_REQUIRED: '1',
  });
  identityConfig = config;
  redis = connectRedis(config.redisUrl);
  await redis.flushdb();
  database = new OwnerDatabaseService();
  const identityStore = new IdentityStore(database);
  sessions = new Sessions(identityStore, redis);
  identity = new IdentityService(
    config,
    identityStore,
    sessions,
    new RateLimits(config.codePepper, undefined),
    { verify: async () => {} },
    { isBreached: async () => false },
    email,
    { send: async () => {} },
  );
  access = new IdentityAccess(new CookieJar(config), sessions, identityStore);
  store = new MessengerStore(database);
  presence = new Presence(redis);
  messenger = new MessengerService(
    store,
    new MessageContent(Buffer.from('c3'.repeat(32), 'hex'), 'it-1'),
    access,
    new MessengerLimits(redis),
    presence,
    new ProfileService(database),
    new LocalVoiceStorage(voiceDir),
  );
  interactions = new MessageInteractions(messenger);
  admin = new pg.Client({ connectionString: `postgresql://127.0.0.1:${dbPort}/meduzellar_test` });
  await admin.connect();
});

after(async () => {
  await database?.onModuleDestroy();
  await admin?.end();
  redis?.disconnect();
});

describe('profiles and people search', () => {
  test('search finds discoverable people by username or name prefix, never self, no private data', async () => {
    const me = await user();
    const other = await user({ name: 'Ani Hakobyan' });
    const hidden = await user();
    await messenger.saveProfile(hidden.principal, {
      username: hidden.username,
      displayName: 'Ani Hidden',
      discoverable: false,
      showLastSeen: true,
    });
    const byUsername = await messenger.searchPeople(me.principal, { q: other.username });
    assert.deepEqual(byUsername.items, [
      {
        accountId: other.principal.accountId,
        username: other.username,
        displayName: 'Ani Hakobyan',
      },
    ]);
    const self = await messenger.searchPeople(me.principal, { q: me.username });
    assert.equal(self.items.length, 0, 'the caller is never a result');
    const notDiscoverable = await messenger.searchPeople(me.principal, { q: hidden.username });
    assert.equal(notDiscoverable.items.length, 0);
    const serialized = JSON.stringify(byUsername);
    assert.ok(!serialized.includes(other.email) && !serialized.includes(other.phone));
    // LIKE wildcards are literal: "%" does not match everyone.
    const wildcard = await messenger.searchPeople(me.principal, { q: '%%%' });
    assert.equal(wildcard.items.length, 0);
  });

  test('a person card shows only public details, presence only to contacts (MA-DEC-034)', async () => {
    const me = await user();
    const office = await user({ name: 'Acme Office', intent: 'OFFICE' });
    const card = await messenger.person(me.principal, office.principal.accountId);
    assert.deepEqual(card, {
      accountId: office.principal.accountId,
      username: office.username,
      displayName: 'Acme Office',
      accountType: 'OFFICE',
      presence: null,
      professional: null,
      conversationId: null,
      blockedByMe: false,
    });
    const serialized = JSON.stringify(card);
    assert.ok(!serialized.includes(office.email) && !serialized.includes(office.phone));

    // A conversation makes them contacts: presence appears, offline with no last seen yet.
    const conversation = await messenger.openPrivate(me.principal, office.principal.accountId);
    const contact = await messenger.person(me.principal, office.principal.accountId);
    assert.equal(contact.conversationId, conversation.id);
    assert.deepEqual(contact.presence, { online: false, lastSeenAt: null });
    await presence.connect(office.principal.accountId, `s-${unique()}`);
    assert.deepEqual((await messenger.person(me.principal, office.principal.accountId)).presence, {
      online: true,
      lastSeenAt: null,
    });
  });

  test('a person card is 404 for self, hidden, blocking or missing people', async () => {
    const me = await user();
    const hidden = await user();
    await messenger.saveProfile(hidden.principal, {
      username: hidden.username,
      displayName: 'Hidden Person',
      discoverable: false,
      showLastSeen: false,
    });
    const notFound = is('NOT_FOUND');
    await assert.rejects(messenger.person(me.principal, me.principal.accountId), notFound);
    await assert.rejects(messenger.person(me.principal, hidden.principal.accountId), notFound);
    await assert.rejects(messenger.person(me.principal, randomUUID()), notFound);
    const noProfile = await user({ profile: false });
    await assert.rejects(messenger.person(me.principal, noProfile.principal.accountId), notFound);

    // Someone who blocked me is invisible, even with a shared conversation.
    const blocker = await user();
    await messenger.openPrivate(me.principal, blocker.principal.accountId);
    await messenger.setBlock(blocker.principal, me.principal.accountId, true);
    await assert.rejects(messenger.person(me.principal, blocker.principal.accountId), notFound);

    // Someone I blocked stays visible from our conversation, without presence or details.
    const blocked = await user();
    await messenger.openPrivate(me.principal, blocked.principal.accountId);
    await messenger.setBlock(me.principal, blocked.principal.accountId, true);
    const card = await messenger.person(me.principal, blocked.principal.accountId);
    assert.equal(card.blockedByMe, true);
    assert.equal(card.presence, null);
    assert.equal(card.professional, null);
    // A mutual block hides them too: they blocked me as well.
    await messenger.setBlock(blocked.principal, me.principal.accountId, true);
    await assert.rejects(messenger.person(me.principal, blocked.principal.accountId), notFound);
    // Without a conversation, a person I blocked is not found (as in search).
    const stranger = await user();
    await messenger.setBlock(me.principal, stranger.principal.accountId, true);
    await assert.rejects(messenger.person(me.principal, stranger.principal.accountId), notFound);
  });

  test('who may start a chat or call is enforced by the server (MA-DEC-039)', async () => {
    const me = await user();
    const quiet = await user();
    const forbidden = (reason) => is('FORBIDDEN', reason);
    // Unknown settings and values are refused, never stored.
    assert.equal(schemas.settings.safeParse({ allowCalls: 'FRIENDS' }).success, false);
    assert.equal(schemas.settings.safeParse({ allowNewChats: 'NOBODY' }).success, true);

    const profile = await messenger.saveSettings(quiet.principal, {
      allowNewChats: 'NOBODY',
      allowCalls: 'NOBODY',
    });
    assert.deepEqual([profile.allowNewChats, profile.allowCalls], ['NOBODY', 'NOBODY']);
    await assert.rejects(
      messenger.openPrivate(me.principal, quiet.principal.accountId),
      forbidden('NOT_ACCEPTING_CHATS'),
    );
    // A chat that the person starts themself still works, and so do existing chats.
    const conversation = await messenger.openPrivate(quiet.principal, me.principal.accountId);
    const reopened = await messenger.openPrivate(me.principal, quiet.principal.accountId);
    assert.equal(reopened.id, conversation.id);
    await messenger.send(me.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'hi',
    });

    // Calls: NOBODY refuses everyone; CONTACTS needs the callee to have written here.
    await assert.rejects(
      messenger.callParties(me.principal, conversation.id),
      forbidden('CALLS_NOT_ALLOWED'),
    );
    await messenger.saveSettings(quiet.principal, { allowCalls: 'CONTACTS' });
    await assert.rejects(
      messenger.callParties(me.principal, conversation.id),
      forbidden('CALLS_NOT_ALLOWED'),
    );
    await messenger.send(quiet.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'hello back',
    });
    const parties = await messenger.callParties(me.principal, conversation.id);
    assert.equal(parties.callee.accountId, quiet.principal.accountId);
    // The callee's own calls are not limited by their own setting.
    await messenger.saveSettings(me.principal, { allowCalls: 'EVERYONE' });
    assert.ok(await messenger.callParties(quiet.principal, conversation.id));
  });

  test('a person sees the people they blocked and their own storage use', async () => {
    const me = await user();
    const first = await user();
    const second = await user();
    await messenger.setBlock(me.principal, first.principal.accountId, true);
    await messenger.setBlock(me.principal, second.principal.accountId, true);
    const blocked = await messenger.blockedPeople(me.principal);
    assert.deepEqual(
      blocked.map((person) => person.accountId).sort(),
      [first.principal.accountId, second.principal.accountId].sort(),
    );
    assert.ok(blocked.every((person) => person.username && person.blockedAt));
    // Their own list is theirs: the blocked people see nothing of it.
    assert.deepEqual(await messenger.blockedPeople(first.principal), []);
    await messenger.setBlock(me.principal, first.principal.accountId, false);
    assert.equal((await messenger.blockedPeople(me.principal)).length, 1);
    const usage = await messenger.storageUsage(me.principal);
    assert.equal(usage.totalBytes, 0);
  });

  test('professional details appear only after their owner switches sharing on', async () => {
    const me = await user();
    const pro = await user({ name: 'Pro Person', intent: 'USER' });
    const profiles = new ProfileService(database);
    const saved = await profiles.save(pro.principal.accountId, 0, {
      status: 'professional',
      categories: ['software'],
      specializations: [{ code: 'backend-developer', level: 'senior', primary: true }],
      skills: ['typescript'],
      openToWork: true,
    });
    assert.equal(saved.shareInMessenger, false, 'sharing is off by default');
    const before = await messenger.person(me.principal, pro.principal.accountId);
    assert.equal(before.professional, null);
    assert.equal(before.accountType, 'INDIVIDUAL');

    await profiles.save(pro.principal.accountId, saved.version, { shareInMessenger: true });
    const after = await messenger.person(me.principal, pro.principal.accountId);
    assert.deepEqual(after.professional, {
      status: { code: 'professional', label: 'Professional' },
      specializations: [
        {
          code: 'backend-developer',
          label: 'Backend Developer',
          level: { code: 'senior', label: 'Senior' },
          primary: true,
        },
      ],
      skills: [{ code: 'typescript', label: 'TypeScript' }],
    });
    // Work preferences and availability are never shared.
    assert.ok(!JSON.stringify(after).includes('openToWork'));
  });

  test('usernames are unique', async () => {
    const first = await user();
    const second = await user();
    await assert.rejects(
      messenger.saveProfile(second.principal, {
        username: first.username,
        displayName: 'Copy',
        discoverable: true,
        showLastSeen: true,
      }),
      is('STATE_CONFLICT', 'USERNAME_TAKEN'),
    );
  });

  test('a RESTRICTED session (pending account) is not a principal', async () => {
    const registered = await identity.register(
      {
        email: `pending-${unique()}@example.com`,
        phone: `+37493${String(++counter).padStart(6, '0').slice(-6)}`,
        password: 'correct horse battery',
        consentVersion: 1,
      },
      ctx(),
    );
    assert.equal(await access.fromToken(registered.session.token), null);
  });
});

/** A name no earlier run used: a random CJK character, then a random suffix. */
const rareLetter = () => String.fromCodePoint(0x4e00 + Math.floor(Math.random() * 20000));
const search = (principal, q, cursor) =>
  messenger.searchPeople(principal, { q: q.normalize('NFC').toLowerCase(), cursor });
const profileOf = (accountId) =>
  admin
    .query(
      'SELECT username, display_name, discoverable FROM messenger.profile WHERE account_id = $1',
      [accountId],
    )
    .then((result) => result.rows[0] ?? null);

describe('people discovery (MA-DEC-027)', () => {
  test('an ACTIVE account with a name gets a discoverable profile once; without a name, none', async () => {
    const named = await user({ profile: false, givenName: 'Աննա', familyName: 'Հակոբյան' });
    const nameless = await user({ profile: false });
    assert.equal(await profileOf(named.principal.accountId), null, 'nothing before provisioning');
    // Two at once (a sign-in and the start-up catch-up) still make one profile.
    const results = await Promise.all([
      messenger.ensureProfile(named.principal.accountId),
      messenger.ensureProfile(named.principal.accountId),
    ]);
    assert.deepEqual(results.sort(), [false, true]);
    const profile = await profileOf(named.principal.accountId);
    assert.equal(profile.display_name, 'Աննա Հակոբյան');
    assert.match(profile.username, /^anna_hakobyan(_\d+)?$/);
    assert.equal(profile.discoverable, true);
    assert.equal(await messenger.ensureProfile(named.principal.accountId), false, 'idempotent');
    assert.equal(await messenger.ensureProfile(nameless.principal.accountId), false);
    assert.equal(await profileOf(nameless.principal.accountId), null, 'chooses their own later');
    // The same base name twice gets two different usernames.
    const twin = await user({ profile: false, givenName: 'Աննա', familyName: 'Հակոբյան' });
    assert.equal(await messenger.ensureProfile(twin.principal.accountId), true);
    assert.notEqual((await profileOf(twin.principal.accountId)).username, profile.username);
  });

  test('the start-up catch-up provisions every earlier ACTIVE account with a name', async () => {
    const earlier = await user({ profile: false, givenName: 'Catchup', familyName: unique() });
    assert.equal(await profileOf(earlier.principal.accountId), null);
    await messenger.provisionMissingProfiles(50);
    assert.ok(await profileOf(earlier.principal.accountId));
    assert.equal(await messenger.provisionMissingProfiles(50), 0, 'nothing left the second time');
  });

  test('a sign-in tells Messenger at once; getProfile also provisions on first use', async () => {
    const person = await user({ profile: false, givenName: 'Signin', familyName: unique() });
    const seen = [];
    const stop = access.onAccountActive(async (accountId) => {
      seen.push(accountId);
      await messenger.ensureProfile(accountId);
    });
    try {
      const controller = new IdentityController(identityConfig, identity, null, sessions, access);
      const { req, res } = http('');
      await controller.signIn(req, res, { email: person.email, password: 'correct horse battery' });
      assert.deepEqual(seen, [person.principal.accountId]);
      await sleep(200);
      assert.ok(await profileOf(person.principal.accountId), 'created in the background');
    } finally {
      stop();
    }
    const late = await user({ profile: false, givenName: 'Late', familyName: unique() });
    const view = await messenger.getProfile(late.principal);
    assert.equal(view.displayName.startsWith('Late '), true);
    // A failed sign-in, or a pending account, never triggers provisioning.
    const pending = await identity.register(
      {
        email: `msg-${unique()}@example.com`,
        phone: `+37493${String(counter + 7)
          .padStart(6, '0')
          .slice(-6)}`,
        password: 'correct horse battery',
        consentVersion: 1,
        givenName: 'Pending',
      },
      ctx(),
    );
    assert.notEqual(pending.session.kind, 'FULL');
  });

  // 01.R.4: must hold under a `C` database locale too, where plain lower() folds ASCII only.
  test('Armenian and Russian names are found in any letter case', async () => {
    const me = await user();
    const hy = await user({ name: 'Մարտիրոսյան' });
    const ru = await user({ name: 'Мартиросян' });
    for (const [typed, found] of [
      ['մարտ', hy],
      ['ՄԱՐՏ', hy],
      ['Մարտիրոսյան', hy],
      ['март', ru],
      ['МАРТ', ru],
    ]) {
      // As the controller does: the query schema lower-cases and normalizes.
      const { q } = schemas.search.parse({ q: typed });
      const { items } = await messenger.searchPeople(me.principal, { q });
      assert.ok(
        items.some((item) => item.accountId === found.principal.accountId),
        typed,
      );
    }
  });

  test('from one letter, any case, any script; ranked exact, prefix, word, substring', async () => {
    const letter = rareLetter();
    const tail = unique();
    const me = await user();
    const exact = await user({ name: `${letter}iko` });
    const word = await user({ name: `Hakobyan ${letter}ikoyan ${tail}` });
    const inside = await user({ name: `X${letter}iko ${tail}` });
    const order = (result) => result.items.map((item) => item.accountId);
    // One character already finds all three: name and word starts first, then the substring.
    const byLetter = order(await search(me.principal, letter));
    assert.deepEqual(
      new Set(byLetter.slice(0, 2)),
      new Set([exact.principal.accountId, word.principal.accountId]),
    );
    assert.equal(byLetter[2], inside.principal.accountId);
    // The exact display name ranks first, whatever the case.
    for (const typed of [`${letter}IKO`, `${letter}iko`, `${letter}IkO`])
      assert.equal(order(await search(me.principal, typed))[0], exact.principal.accountId);
    // Exact username first, then username prefix.
    const handle = await user();
    const longer = await user();
    await messenger.saveProfile(longer.principal, {
      username: `${handle.username}x`,
      displayName: 'Longer',
      discoverable: true,
      showLastSeen: true,
    });
    assert.deepEqual(order(await search(me.principal, handle.username.toUpperCase())), [
      handle.principal.accountId,
      longer.principal.accountId,
    ]);
    // Armenian, Russian and English names, matched by a later word too.
    const hy = await user({ name: `Տիգրան ${letter}Մարտիրոսյան` });
    const ru = await user({ name: `Тигран ${letter}Петров` });
    assert.deepEqual(order(await search(me.principal, `${letter}մարտ`)), [hy.principal.accountId]);
    assert.deepEqual(order(await search(me.principal, `${letter}ПЕТ`)), [ru.principal.accountId]);
    assert.deepEqual(order(await search(me.principal, `${letter}ikoy`)), [
      word.principal.accountId,
    ]);
  });

  test('at most 20 per answer; short queries never page, longer ones page without repeats', async () => {
    const letter = rareLetter();
    const me = await user();
    const people = [];
    for (let index = 0; index < 23; index += 1)
      people.push((await user({ name: `${letter.repeat(3)} ${index}` })).principal.accountId);
    for (const short of [letter, letter.repeat(2)]) {
      const answer = await search(me.principal, short);
      assert.equal(answer.items.length, 20);
      assert.equal(answer.nextCursor, null, 'one or two characters cannot walk the directory');
    }
    const found = [];
    let cursor;
    let pages = 0;
    do {
      const page = await search(me.principal, letter.repeat(3), cursor);
      assert.ok(page.items.length <= 20);
      found.push(...page.items.map((item) => item.accountId));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor);
    assert.equal(pages, 2);
    assert.deepEqual([...found].sort(), [...people].sort(), 'every match once, no repeats');
  });

  test('hidden, blocked, pending and suspended accounts and the caller never appear', async () => {
    const letter = rareLetter();
    const me = await user({ name: `${letter} me` });
    const visible = await user({ name: `${letter} visible` });
    const hidden = await user();
    await messenger.saveProfile(hidden.principal, {
      username: hidden.username,
      displayName: `${letter} hidden`,
      discoverable: false,
      showLastSeen: true,
    });
    const blocker = await user({ name: `${letter} blocker` });
    await messenger.setBlock(blocker.principal, me.principal.accountId, true);
    const blocked = await user({ name: `${letter} blocked` });
    await messenger.setBlock(me.principal, blocked.principal.accountId, true);
    const suspended = await user({ name: `${letter} suspended` });
    await admin.query(`UPDATE identity.account SET state = 'SUSPENDED' WHERE id = $1`, [
      suspended.principal.accountId,
    ]);
    const found = (await search(me.principal, letter)).items.map((item) => item.accountId);
    assert.deepEqual(found, [visible.principal.accountId]);
    const text = JSON.stringify(await search(me.principal, letter));
    assert.ok(!text.includes(visible.email) && !text.includes(visible.phone));
    assert.ok(!/state|email|phone|session/i.test(text));
  });

  test('wildcards and quotes are text, never SQL', async () => {
    const me = await user();
    for (const q of ['%', '\\', "' OR 1=1 --", '%_%', '%%%'])
      assert.equal((await search(me.principal, q)).items.length, 0, q);
    // "_" is a literal underscore, as in "anna_hakobyan", not "any one character".
    for (const item of (await search(me.principal, '_')).items)
      assert.ok(item.username.includes('_') || item.displayName.includes('_'));
  });

  test('choosing a result opens the one conversation, also when chosen twice at once', async () => {
    const letter = rareLetter();
    const me = await user();
    const peer = await user({ name: `${letter} peer` });
    const [chosen] = (await search(me.principal, letter)).items;
    assert.equal(chosen.accountId, peer.principal.accountId);
    const listedBefore = (await messenger.listConversations(me.principal)).items.length;
    assert.equal(listedBefore, 0, 'appearing in search creates nothing');
    const [one, two] = await Promise.all([
      messenger.openPrivate(me.principal, chosen.accountId),
      messenger.openPrivate(me.principal, chosen.accountId),
    ]);
    assert.equal(one.id, two.id);
    const again = await messenger.openPrivate(me.principal, chosen.accountId);
    assert.equal(again.id, one.id);
    const fromPeer = await messenger.openPrivate(peer.principal, me.principal.accountId);
    assert.equal(fromPeer.id, one.id);
  });
});

describe('private conversations', () => {
  test('one conversation per pair, even when both open it at the same moment', async () => {
    const a = await user();
    const b = await user();
    const [x, y, z] = await Promise.all([
      messenger.openPrivate(a.principal, b.principal.accountId),
      messenger.openPrivate(b.principal, a.principal.accountId),
      messenger.openPrivate(a.principal, b.principal.accountId),
    ]);
    assert.equal(x.id, y.id);
    assert.equal(x.id, z.id);
    const { rows } = await admin.query(
      'SELECT count(*)::int AS n FROM messenger.conversation_member WHERE conversation_id = $1',
      [x.id],
    );
    assert.equal(rows[0].n, 2);
    assert.equal(x.peer.accountId, b.principal.accountId);
    assert.equal(y.peer.accountId, a.principal.accountId);
  });

  test('cannot open a conversation with yourself, an unknown account or without a profile', async () => {
    const a = await user();
    const noProfile = await user({ profile: false });
    await assert.rejects(
      messenger.openPrivate(a.principal, a.principal.accountId),
      is('VALIDATION_FAILED'),
    );
    await assert.rejects(messenger.openPrivate(a.principal, randomUUID()), is('NOT_FOUND'));
    await assert.rejects(
      messenger.openPrivate(a.principal, noProfile.principal.accountId),
      is('NOT_FOUND'),
    );
    await assert.rejects(
      messenger.openPrivate(noProfile.principal, a.principal.accountId),
      is('STATE_CONFLICT', 'PROFILE_REQUIRED'),
    );
  });

  test('a third person cannot read, send, receipt or report in the conversation (404)', async () => {
    const a = await user();
    const b = await user();
    const intruder = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const { message } = await messenger.send(a.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'private',
    });
    await assert.rejects(
      messenger.conversationFor(intruder.principal, conversation.id),
      is('NOT_FOUND'),
    );
    await assert.rejects(
      messenger.history(intruder.principal, conversation.id, { limit: 10 }),
      is('NOT_FOUND'),
    );
    await assert.rejects(
      messenger.send(intruder.principal, conversation.id, {
        clientMessageId: randomUUID(),
        text: 'x',
      }),
      is('NOT_FOUND'),
    );
    await assert.rejects(
      messenger.receipts(intruder.principal, conversation.id, { read: 1 }),
      is('NOT_FOUND'),
    );
    await assert.rejects(
      messenger.edit(intruder.principal, message.id, { text: 'x', expectedRevision: 1 }),
      is('NOT_FOUND'),
    );
    await assert.rejects(
      messenger.remove(intruder.principal, [message.id], 'everyone'),
      is('NOT_FOUND'),
    );
    await assert.rejects(
      messenger.report(intruder.principal, { conversationId: conversation.id, reason: 'spam' }),
      is('NOT_FOUND'),
    );
    assert.equal(await messenger.typingTarget(intruder.principal.accountId, conversation.id), null);
    const list = await messenger.listConversations(intruder.principal, undefined);
    assert.ok(!list.items.some((item) => item.id === conversation.id));
  });
});

describe('messages', () => {
  test('stored encrypted: no plaintext in the row, the outbox or the request hash', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const secret = `Barev, secret ${unique()}`;
    const { message } = await messenger.send(a.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: secret,
    });
    const { rows } = await admin.query('SELECT * FROM messenger.message WHERE id = $1', [
      message.id,
    ]);
    const row = rows[0];
    for (const column of ['ciphertext', 'wrapped_key', 'request_hash'])
      assert.ok(!Buffer.from(row[column]).includes(Buffer.from(secret)), column);
    assert.equal(row.key_id, 'it-1');
    const outbox = await admin.query(
      'SELECT payload::text AS p FROM messenger.outbox_event WHERE aggregate_id = $1',
      [message.id],
    );
    assert.ok(!outbox.rows[0].p.includes('secret'));
    // Both members read it back decrypted.
    const history = await messenger.history(b.principal, conversation.id, { limit: 10 });
    assert.equal(history.items.at(-1).text, secret);
    assert.equal(history.items.at(-1).mine, false);
    assert.equal(history.items.at(-1).clientMessageId, null, 'clientMessageId only for the sender');
  });

  test('a retry with the same clientMessageId returns the same message; different text is refused', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const clientMessageId = randomUUID();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        messenger.send(a.principal, conversation.id, { clientMessageId, text: 'once' }),
      ),
    );
    assert.equal(new Set(results.map((r) => r.message.id)).size, 1);
    assert.equal(results.filter((r) => r.created).length, 1);
    await assert.rejects(
      messenger.send(a.principal, conversation.id, { clientMessageId, text: 'other text' }),
      is('STATE_CONFLICT', 'IDEMPOTENCY_MISMATCH'),
    );
    const { rows } = await admin.query(
      'SELECT count(*)::int AS n FROM messenger.message WHERE conversation_id = $1',
      [conversation.id],
    );
    assert.equal(rows[0].n, 1);
  });

  test('concurrent senders get gap-free, unique sequences', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        messenger.send(i % 2 ? a.principal : b.principal, conversation.id, {
          clientMessageId: randomUUID(),
          text: `m${i}`,
        }),
      ),
    );
    const history = await messenger.history(a.principal, conversation.id, { limit: 50 });
    assert.deepEqual(
      history.items.map((m) => m.sequence),
      Array.from({ length: 10 }, (_, i) => i + 1),
    );
    const page = await messenger.history(a.principal, conversation.id, { limit: 4, after: 6 });
    assert.deepEqual(
      page.items.map((m) => m.sequence),
      [7, 8, 9, 10],
    );
    const older = await messenger.history(a.principal, conversation.id, { limit: 3, before: 4 });
    assert.deepEqual(
      older.items.map((m) => m.sequence),
      [1, 2, 3],
    );
  });

  test('only the sender edits, with the expected revision', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const { message } = await messenger.send(a.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'first',
    });
    await assert.rejects(
      messenger.edit(b.principal, message.id, { text: 'hijack', expectedRevision: 1 }),
      is('FORBIDDEN'),
    );
    const edited = await messenger.edit(a.principal, message.id, {
      text: 'second',
      expectedRevision: 1,
    });
    assert.equal(edited.revision, 2);
    assert.equal(edited.text, 'second');
    assert.ok(edited.editedAt);
    await assert.rejects(
      messenger.edit(a.principal, message.id, { text: 'stale', expectedRevision: 1 }),
      is('STATE_CONFLICT', 'REVISION_MISMATCH'),
    );
  });

  test('delete for me hides for one member; delete for everyone erases content and key', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const one = await messenger.send(a.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'one',
    });
    const two = await messenger.send(a.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'two',
    });
    await messenger.remove(b.principal, [one.message.id], 'me');
    await messenger.remove(b.principal, [one.message.id], 'me');
    assert.deepEqual(
      (await messenger.history(b.principal, conversation.id, { limit: 10 })).items.map(
        (m) => m.text,
      ),
      ['two'],
    );
    assert.equal(
      (await messenger.history(a.principal, conversation.id, { limit: 10 })).items.length,
      2,
    );
    await assert.rejects(
      messenger.remove(b.principal, [two.message.id], 'everyone'),
      is('FORBIDDEN'),
    );
    await messenger.remove(a.principal, [two.message.id], 'everyone');
    await messenger.remove(a.principal, [two.message.id], 'everyone');
    const { rows } = await admin.query(
      'SELECT state, ciphertext, wrapped_key, key_id, request_hash, deleted_at FROM messenger.message WHERE id = $1',
      [two.message.id],
    );
    assert.equal(rows[0].state, 'DELETED');
    assert.equal(rows[0].ciphertext, null);
    assert.equal(rows[0].wrapped_key, null);
    assert.equal(rows[0].key_id, null);
    assert.equal(rows[0].request_hash, null);
    assert.ok(rows[0].deleted_at);
    const seen = (await messenger.history(b.principal, conversation.id, { limit: 10 })).items;
    assert.deepEqual(
      seen.map((m) => [m.state, m.text]),
      [['DELETED', null]],
    );
    await assert.rejects(
      messenger.edit(a.principal, two.message.id, { text: 'back', expectedRevision: 1 }),
      is('STATE_CONFLICT', 'DELETED'),
    );
  });

  test('receipts only move forward, never past the last message; unread counts follow', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    for (const text of ['1', '2', '3'])
      await messenger.send(a.principal, conversation.id, { clientMessageId: randomUUID(), text });
    let view = await messenger.conversationFor(b.principal, conversation.id);
    assert.equal(view.unread, 3);
    assert.deepEqual(await messenger.receipts(b.principal, conversation.id, { delivered: 99 }), {
      delivered: 3,
      read: 0,
      unread: 3,
    });
    assert.deepEqual(await messenger.receipts(b.principal, conversation.id, { read: 2 }), {
      delivered: 3,
      read: 2,
      unread: 1,
    });
    assert.deepEqual(await messenger.receipts(b.principal, conversation.id, { read: 1 }), {
      delivered: 3,
      read: 2,
      unread: 1,
    });
    view = await messenger.conversationFor(b.principal, conversation.id);
    assert.equal(view.unread, 1);
    const senderView = await messenger.conversationFor(a.principal, conversation.id);
    assert.equal(senderView.peerDelivered, 3);
    assert.equal(senderView.peerRead, 2);
    assert.equal(senderView.unread, 0, 'own messages are never unread');
  });
});

describe('voice messages (MA-DEC-035)', () => {
  const marker = Buffer.from(`spoken-${randomUUID()}`);
  const webm = (extra = Buffer.alloc(0)) =>
    Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 7), marker, extra]);
  const voice = (audio, overrides = {}) => ({
    clientMessageId: randomUUID(),
    durationMs: 2400,
    waveform: Buffer.from([10, 200, 255, 0]).toString('base64url'),
    contentType: 'audio/webm;codecs=opus',
    audio,
    ...overrides,
  });

  test('encrypted at rest; both members hear it; only metadata in the row view and outbox', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const audio = webm();
    const { message, created } = await messenger.sendVoice(
      a.principal,
      conversation.id,
      voice(audio),
    );
    assert.equal(created, true);
    assert.equal(message.kind, 'voice');
    assert.equal(message.text, null);
    assert.deepEqual(message.voice, {
      durationMs: 2400,
      waveform: [10, 200, 255, 0],
      mimeType: 'audio/webm',
      size: audio.length,
    });
    const object = readdirSync(voiceDir).find((name) => name.startsWith(message.id));
    assert.ok(object, 'the object is stored under the message id');
    const { readFileSync } = require('node:fs');
    assert.ok(!readFileSync(path.join(voiceDir, object)).includes(marker), 'audio is encrypted');
    const { rows } = await admin.query('SELECT * FROM messenger.message WHERE id = $1', [
      message.id,
    ]);
    assert.equal(rows[0].kind, 'VOICE');
    assert.ok(!Buffer.from(rows[0].ciphertext).includes(marker));
    const outbox = await admin.query(
      'SELECT payload::text AS p FROM messenger.outbox_event WHERE aggregate_id = $1',
      [message.id],
    );
    assert.ok(!outbox.rows[0].p.includes('waveform') && outbox.rows[0].p.length < 300);
    for (const who of [a, b]) {
      const heard = await messenger.voiceAudio(who.principal, message.id);
      assert.equal(heard.mimeType, 'audio/webm');
      assert.ok(heard.data.equals(audio));
    }
    const list = await messenger.listConversations(b.principal);
    assert.equal(list.items.find((c) => c.id === conversation.id).lastMessage.kind, 'voice');
  });

  test('wrong or disguised formats, outsiders and text messages are refused', async () => {
    const a = await user();
    const b = await user();
    const outsider = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    await assert.rejects(
      messenger.sendVoice(a.principal, conversation.id, voice(Buffer.from('<html>'.repeat(30)))),
      is('VALIDATION_FAILED', 'UNSUPPORTED_AUDIO'),
    );
    await assert.rejects(
      messenger.sendVoice(
        a.principal,
        conversation.id,
        voice(webm(), { contentType: 'audio/ogg' }),
      ),
      is('VALIDATION_FAILED', 'UNSUPPORTED_AUDIO'),
    );
    await assert.rejects(
      messenger.sendVoice(a.principal, conversation.id, voice(webm(Buffer.alloc(4 * 1024 * 1024)))),
      is('VALIDATION_FAILED', 'UNSUPPORTED_AUDIO'),
    );
    await assert.rejects(
      messenger.sendVoice(outsider.principal, conversation.id, voice(webm())),
      is('NOT_FOUND'),
    );
    const { message } = await messenger.sendVoice(a.principal, conversation.id, voice(webm()));
    await assert.rejects(messenger.voiceAudio(outsider.principal, message.id), is('NOT_FOUND'));
    const text = await messenger.send(a.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'plain',
    });
    await assert.rejects(messenger.voiceAudio(a.principal, text.message.id), is('NOT_FOUND'));
    await assert.rejects(
      messenger.edit(a.principal, message.id, { text: 'nope', expectedRevision: 1 }),
      is('STATE_CONFLICT', 'NOT_EDITABLE'),
    );
  });

  test('a retry stores it once; other audio under the same id is refused', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const input = voice(webm());
    const first = await messenger.sendVoice(a.principal, conversation.id, input);
    const again = await messenger.sendVoice(a.principal, conversation.id, input);
    assert.equal(again.created, false);
    assert.equal(again.message.id, first.message.id);
    await assert.rejects(
      messenger.sendVoice(a.principal, conversation.id, {
        ...input,
        audio: webm(Buffer.from('x')),
      }),
      is('STATE_CONFLICT', 'IDEMPOTENCY_MISMATCH'),
    );
    assert.equal(readdirSync(voiceDir).filter((n) => n.startsWith(first.message.id)).length, 1);
  });

  test('delete for me hides it for one member; delete for everyone erases the audio', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const { message } = await messenger.sendVoice(a.principal, conversation.id, voice(webm()));
    await messenger.remove(b.principal, [message.id], 'me');
    await assert.rejects(messenger.voiceAudio(b.principal, message.id), is('NOT_FOUND'));
    assert.ok(await messenger.voiceAudio(a.principal, message.id));
    await messenger.remove(a.principal, [message.id], 'everyone');
    await assert.rejects(messenger.voiceAudio(a.principal, message.id), is('NOT_FOUND'));
    assert.ok(!readdirSync(voiceDir).some((name) => name.startsWith(message.id)), 'object removed');
    const seen = (await messenger.history(a.principal, conversation.id, { limit: 10 })).items;
    assert.deepEqual(
      seen.map((m) => [m.state, m.kind, m.voice]),
      [['DELETED', 'voice', null]],
    );
  });

  test('a block refuses voice like text; without storage voice is unavailable', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    await messenger.setBlock(b.principal, a.principal.accountId, true);
    const before = readdirSync(voiceDir).length;
    await assert.rejects(
      messenger.sendVoice(a.principal, conversation.id, voice(webm())),
      is('FORBIDDEN', 'CANNOT_MESSAGE'),
    );
    assert.equal(readdirSync(voiceDir).length, before, 'no object left behind');
    const without = new MessengerService(
      store,
      new MessageContent(Buffer.from('c3'.repeat(32), 'hex'), 'it-1'),
      access,
      new MessengerLimits(redis),
      presence,
    );
    await assert.rejects(
      without.sendVoice(a.principal, conversation.id, voice(webm())),
      is('DEPENDENCY_UNAVAILABLE', 'VOICE_UNAVAILABLE'),
    );
  });
});

describe('voice calls (MA-DEC-036)', () => {
  /** A recording stand-in for the gateway: which socket or account got which event. */
  const callEvents = [];
  const online = new Set();
  let calls;
  const sent = (filter) =>
    callEvents.filter(
      (e) =>
        (filter.event === undefined || e.event === filter.event) &&
        (filter.to === undefined || e.to === filter.to) &&
        (filter.account === undefined || e.account === filter.account),
    );
  const row = async (id) =>
    (
      await admin.query(
        'SELECT state, answered_at, connected_at, ended_at FROM messenger.call WHERE id = $1',
        [id],
      )
    ).rows[0];
  const callEntries = async (principal, conversationId) =>
    (await messenger.history(principal, conversationId, { limit: 50 })).items.filter(
      (m) => m.kind === 'call',
    );
  async function pair() {
    const a = await user({ name: 'Caller Person' });
    const b = await user({ name: 'Callee Person' });
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    online.add(a.principal.accountId);
    online.add(b.principal.accountId);
    return { a, b, conversation, aSocket: `sa-${unique()}`, bSocket: `sb-${unique()}` };
  }

  before(() => {
    calls = new CallService(
      redis,
      store,
      messenger,
      new MessengerLimits(redis),
      readCallsConfig({}, false),
    );
    calls.attach({
      toSocket: (to, event, payload) => callEvents.push({ to, event, payload }),
      toCallSockets: (account, event, payload) => callEvents.push({ account, event, payload }),
      hasCallSockets: async (accountId) => online.has(accountId),
    });
  });

  test('ring, accept, connect, relay signaling, hang up: one history entry for both', async () => {
    const { a, b, conversation, aSocket, bSocket } = await pair();
    const invited = await calls.invite(a.principal, aSocket, conversation.id);
    assert.equal(invited.state, 'RINGING');
    assert.equal(invited.resumeToken.length, 43);
    const ring = sent({ event: 'call.incoming', account: b.principal.accountId }).at(-1);
    assert.equal(ring.payload.callId, invited.callId);
    assert.equal(ring.payload.caller.accountId, a.principal.accountId);
    assert.ok(!JSON.stringify(ring.payload).includes(a.email), 'no private details ring');
    assert.equal((await row(invited.callId)).state, 'RINGING');

    // Before answering, nobody can push signaling through the call.
    await assert.rejects(
      calls.signal(a.principal, aSocket, invited.callId, { kind: 'candidate', candidate: null }),
      is('STATE_CONFLICT', 'NOT_ANSWERED'),
    );

    const accepted = await calls.accept(b.principal, bSocket, invited.callId);
    assert.equal(accepted.caller.accountId, a.principal.accountId);
    assert.ok(sent({ event: 'call.accepted', to: aSocket }).length === 1);
    assert.equal(
      sent({ event: 'call.taken', account: b.principal.accountId }).at(-1).payload.socketId,
      bSocket,
    );
    assert.ok((await row(invited.callId)).answered_at);

    const offer = { kind: 'description', description: { type: 'offer', sdp: 'v=0' } };
    await calls.signal(a.principal, aSocket, invited.callId, offer);
    assert.deepEqual(sent({ event: 'call.signal', to: bSocket }).at(-1).payload, {
      callId: invited.callId,
      signal: offer,
    });
    // Another tab of the callee is not bound to the call and cannot signal or hang up.
    await assert.rejects(
      calls.signal(b.principal, 'other-tab', invited.callId, offer),
      is('NOT_FOUND'),
    );
    await assert.rejects(calls.leave(b.principal, 'other-tab', invited.callId), is('NOT_FOUND'));

    await calls.media(a.principal, aSocket, invited.callId, 'connected');
    await calls.media(b.principal, bSocket, invited.callId, 'connected');
    const connectedRow = await row(invited.callId);
    assert.equal(connectedRow.state, 'CONNECTED');
    assert.ok(connectedRow.connected_at);
    await sleep(1100);
    await calls.leave(b.principal, bSocket, invited.callId);
    const ended = sent({ event: 'call.ended', account: a.principal.accountId }).at(-1).payload;
    assert.equal(ended.state, 'ENDED');
    assert.ok(ended.durationMs >= 1000);
    assert.equal((await row(invited.callId)).state, 'ENDED');
    assert.equal(await calls.get(invited.callId), null, 'Redis state is released');

    const [mine] = await callEntries(a.principal, conversation.id);
    const [theirs] = await callEntries(b.principal, conversation.id);
    assert.equal(mine.mine, true);
    assert.equal(theirs.mine, false);
    assert.equal(mine.call.status, 'ENDED');
    assert.ok(mine.call.durationMs >= 1000);
    assert.equal(mine.text, null);
    // Ending twice changes nothing; the timeline keeps one entry.
    await assert.rejects(calls.leave(a.principal, aSocket, invited.callId), is('NOT_FOUND'));
    assert.equal((await callEntries(a.principal, conversation.id)).length, 1);
    // A call entry is a record: it cannot be edited.
    await assert.rejects(
      messenger.edit(a.principal, mine.id, { text: 'x', expectedRevision: mine.revision }),
      is('STATE_CONFLICT', 'NOT_EDITABLE'),
    );
  });

  test('decline, cancel, missed, offline and busy are each recorded once', async () => {
    const first = await pair();
    const declined = await calls.invite(first.a.principal, first.aSocket, first.conversation.id);
    await calls.leave(first.b.principal, 'any-callee-tab', declined.callId);
    assert.equal((await row(declined.callId)).state, 'DECLINED');

    const cancelled = await calls.invite(first.a.principal, first.aSocket, first.conversation.id);
    // Only the caller's own tab cancels.
    await assert.rejects(
      calls.leave(first.a.principal, 'other', cancelled.callId),
      is('NOT_FOUND'),
    );
    await calls.leave(first.a.principal, first.aSocket, cancelled.callId);
    assert.equal((await row(cancelled.callId)).state, 'CANCELLED');

    const missed = await calls.invite(first.a.principal, first.aSocket, first.conversation.id);
    await calls.sweep(Date.now() + 46_000);
    assert.equal((await row(missed.callId)).state, 'MISSED');
    // Accepting after expiry fails cleanly.
    await assert.rejects(
      calls.accept(first.b.principal, first.bSocket, missed.callId),
      is('NOT_FOUND'),
    );

    online.delete(first.b.principal.accountId);
    const offline = await calls.invite(first.a.principal, first.aSocket, first.conversation.id);
    assert.equal(offline.state, 'MISSED');
    assert.equal(offline.reason, 'OFFLINE');
    online.add(first.b.principal.accountId);

    const statuses = (await callEntries(first.b.principal, first.conversation.id)).map(
      (m) => m.call.status,
    );
    assert.deepEqual(statuses, ['DECLINED', 'CANCELLED', 'MISSED', 'MISSED']);

    // Busy: B is in a call with C; A's call to B is recorded as busy and never rings B.
    const c = await user();
    online.add(c.principal.accountId);
    const withC = await messenger.openPrivate(c.principal, first.b.principal.accountId);
    const ongoing = await calls.invite(c.principal, 'sc', withC.id);
    const ringsBefore = sent({
      event: 'call.incoming',
      account: first.b.principal.accountId,
    }).length;
    const busy = await calls.invite(first.a.principal, first.aSocket, first.conversation.id);
    assert.equal(busy.state, 'BUSY');
    assert.equal(
      sent({ event: 'call.incoming', account: first.b.principal.accountId }).length,
      ringsBefore,
    );
    // And the caller cannot start a second call while one is ringing.
    await assert.rejects(
      calls.invite(c.principal, 'sc2', withC.id),
      is('STATE_CONFLICT', 'ALREADY_IN_CALL'),
    );
    await calls.leave(c.principal, 'sc', ongoing.callId);
  });

  test('two people calling each other at once: one call, no deadlock', async () => {
    const { a, b, conversation, aSocket, bSocket } = await pair();
    const fromA = await calls.invite(a.principal, aSocket, conversation.id);
    const fromB = await calls.invite(b.principal, bSocket, conversation.id);
    assert.equal(fromB.state, 'GLARE');
    assert.equal(fromB.callId, fromA.callId);
    await calls.accept(b.principal, bSocket, fromA.callId);
    await calls.leave(a.principal, aSocket, fromA.callId);
  });

  test('outsiders, blocks and non-members cannot call, answer or listen in', async () => {
    const { a, b, conversation, aSocket, bSocket } = await pair();
    const outsider = await user();
    online.add(outsider.principal.accountId);
    await assert.rejects(calls.invite(outsider.principal, 'so', conversation.id), is('NOT_FOUND'));

    const invited = await calls.invite(a.principal, aSocket, conversation.id);
    await assert.rejects(calls.accept(outsider.principal, 'so', invited.callId), is('NOT_FOUND'));
    await assert.rejects(calls.accept(a.principal, aSocket, invited.callId), is('NOT_FOUND'));
    await assert.rejects(calls.leave(outsider.principal, 'so', invited.callId), is('NOT_FOUND'));
    await assert.rejects(
      calls.resume(outsider.principal, 'so', invited.callId, 'x'.repeat(43)),
      is('NOT_FOUND'),
    );
    // The resume token is bound to its holder; a wrong one is refused.
    await assert.rejects(
      calls.resume(a.principal, 'new', invited.callId, 'y'.repeat(43)),
      is('NOT_FOUND'),
    );
    const resumed = await calls.resume(a.principal, 'new-a', invited.callId, invited.resumeToken);
    assert.equal(resumed.state, 'RINGING');
    assert.ok(
      !callEvents.some((e) => e.account === outsider.principal.accountId || e.to === 'so'),
      'nothing about the call reaches an unrelated person',
    );

    // A block during the call ends it at once, and blocks new calls both ways.
    await calls.accept(b.principal, bSocket, invited.callId);
    await messenger.setBlock(b.principal, a.principal.accountId, true);
    await calls.endBetween([b.principal.accountId, a.principal.accountId]);
    assert.equal((await row(invited.callId)).state, 'ENDED');
    await assert.rejects(
      calls.invite(a.principal, aSocket, conversation.id),
      is('FORBIDDEN', 'CANNOT_MESSAGE'),
    );
    await assert.rejects(
      calls.invite(b.principal, bSocket, conversation.id),
      is('FORBIDDEN', 'CANNOT_MESSAGE'),
    );
  });

  // The outbox can lose `block.changed` (01.R.3): the block request must end the call itself.
  test('blocking over HTTP ends the ongoing call even if no relay event arrives', async () => {
    const { a, b, conversation, aSocket, bSocket } = await pair();
    const controller = new MessengerController(
      access,
      messenger,
      null,
      { kick: async () => {} },
      messenger.limits,
      null,
      calls,
      null,
    );
    const invited = await calls.invite(a.principal, aSocket, conversation.id);
    await calls.accept(b.principal, bSocket, invited.callId);
    const { req, res } = http(b.token);
    await controller.block(req, res, { accountId: a.principal.accountId });
    assert.equal((await row(invited.callId)).state, 'ENDED');
    assert.equal(await calls.get(invited.callId), null);
  });

  test('a block while ringing makes answering fail; a lost tab ends the call after a grace period', async () => {
    const { a, b, conversation, aSocket, bSocket } = await pair();
    const invited = await calls.invite(a.principal, aSocket, conversation.id);
    await messenger.setBlock(a.principal, b.principal.accountId, true);
    await assert.rejects(calls.accept(b.principal, bSocket, invited.callId), is('FORBIDDEN'));
    assert.equal((await row(invited.callId)).state, 'DECLINED');
    await messenger.setBlock(a.principal, b.principal.accountId, false);

    const second = await calls.invite(a.principal, aSocket, conversation.id);
    await calls.accept(b.principal, bSocket, second.callId);
    await calls.media(a.principal, aSocket, second.callId, 'connected');
    await calls.socketGone(b.principal.accountId, bSocket);
    assert.ok(
      sent({ event: 'call.state', to: aSocket }).some((e) => e.payload.state === 'PEER_AWAY'),
    );
    await calls.sweep(Date.now() + 10_000);
    assert.ok(await calls.get(second.callId), 'a short drop does not end the call');
    await calls.sweep(Date.now() + 31_000);
    assert.equal((await row(second.callId)).state, 'ENDED');

    // A ringing caller whose tab closes cancels the call.
    const third = await calls.invite(a.principal, aSocket, conversation.id);
    await calls.socketGone(a.principal.accountId, aSocket);
    assert.equal((await row(third.callId)).state, 'CANCELLED');
  });

  test('accepted but never connected fails; failure reported by media ends it', async () => {
    const { a, b, conversation, aSocket, bSocket } = await pair();
    const invited = await calls.invite(a.principal, aSocket, conversation.id);
    await calls.accept(b.principal, bSocket, invited.callId);
    await calls.sweep(Date.now() + 31_000);
    assert.equal((await row(invited.callId)).state, 'FAILED');
    const [entry] = await callEntries(a.principal, conversation.id);
    assert.equal(entry.call.status, 'FAILED');
    assert.equal(entry.call.durationMs, 0);

    const second = await calls.invite(a.principal, aSocket, conversation.id);
    await calls.accept(b.principal, bSocket, second.callId);
    await calls.media(b.principal, bSocket, second.callId, 'failed');
    assert.equal((await row(second.callId)).state, 'FAILED');
  });

  test('calling is rate limited per person', async () => {
    const { a, conversation, aSocket } = await pair();
    let limited = null;
    for (let i = 0; i < 8 && !limited; i += 1) {
      try {
        const invited = await calls.invite(a.principal, aSocket, conversation.id);
        if (invited.state === 'RINGING') await calls.leave(a.principal, aSocket, invited.callId);
      } catch (error) {
        limited = error;
      }
    }
    assert.equal(limited?.code, 'RATE_LIMITED');
  });

  test('the gateway refuses call events from a messaging socket', async () => {
    const a = await user();
    const gateway = new MessengerGateway(
      new SocketTickets(redis),
      presence,
      access,
      messenger,
      calls,
    );
    const socket = fakeSocket(a.principal);
    socket.data.purpose = 'messages';
    assert.deepEqual(await gateway.callInvite(socket, { conversationId: randomUUID() }), {
      ok: false,
      code: 'NOT_FOUND',
    });
    socket.data.purpose = 'calls';
    socket.data.signals = { windowStart: Date.now(), count: 0 };
    assert.deepEqual(await gateway.callSignal(socket, { callId: 'x', signal: {} }), {
      ok: false,
      code: 'VALIDATION_FAILED',
    });
    socket.data.signals.count = 300;
    const flooded = await gateway.callSignal(socket, {
      callId: randomUUID(),
      signal: { kind: 'candidate', candidate: null },
    });
    assert.deepEqual(flooded, { ok: false, code: 'RATE_LIMITED' });
  });
});

describe('blocks and reports', () => {
  test('a block stops sending both ways, hides both from search and typing; unblock restores', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    await messenger.setBlock(b.principal, a.principal.accountId, true);
    await assert.rejects(
      messenger.send(a.principal, conversation.id, { clientMessageId: randomUUID(), text: 'hi' }),
      is('FORBIDDEN', 'CANNOT_MESSAGE'),
    );
    await assert.rejects(
      messenger.send(b.principal, conversation.id, { clientMessageId: randomUUID(), text: 'hi' }),
      is('FORBIDDEN', 'CANNOT_MESSAGE'),
    );
    assert.equal((await messenger.searchPeople(a.principal, { q: b.username })).items.length, 0);
    assert.equal((await messenger.searchPeople(b.principal, { q: a.username })).items.length, 0);
    assert.equal(await messenger.typingTarget(a.principal.accountId, conversation.id), null);
    assert.ok(!(await messenger.contacts(a.principal.accountId)).includes(b.principal.accountId));
    const blockerView = await messenger.conversationFor(b.principal, conversation.id);
    assert.equal(blockerView.blockedByMe, true);
    assert.equal(blockerView.canSend, false);
    const blockedView = await messenger.conversationFor(a.principal, conversation.id);
    assert.equal(blockedView.blockedByMe, false, 'the blocked person is not told who blocked');
    assert.equal(blockedView.canSend, false);
    await messenger.setBlock(b.principal, a.principal.accountId, false);
    await messenger.send(a.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'ok',
    });
  });

  test('a block either way refuses edits; history and delete for everyone stay (F-12)', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const fromA = await messenger.send(a.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'before the block',
    });
    const fromB = await messenger.send(b.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'reply before the block',
    });
    await messenger.setBlock(b.principal, a.principal.accountId, true);
    // The blocked person cannot change what the blocker sees...
    await assert.rejects(
      messenger.edit(a.principal, fromA.message.id, { text: 'changed', expectedRevision: 1 }),
      is('FORBIDDEN', 'CANNOT_MESSAGE'),
    );
    // ...and the blocker cannot keep talking through edits either.
    await assert.rejects(
      messenger.edit(b.principal, fromB.message.id, { text: 'changed', expectedRevision: 1 }),
      is('FORBIDDEN', 'CANNOT_MESSAGE'),
    );
    const history = await messenger.history(b.principal, conversation.id, { limit: 10 });
    assert.deepEqual(
      history.items.map((m) => [m.text, m.revision]),
      [
        ['before the block', 1],
        ['reply before the block', 1],
      ],
      'nothing changed and nothing was lost',
    );
    // Removing one's own content stays allowed (approved deletion behaviour).
    await messenger.remove(a.principal, [fromA.message.id], 'everyone');
    const after = await messenger.history(b.principal, conversation.id, { limit: 10 });
    assert.equal(after.items[0].state, 'DELETED');
    // Unblocking restores editing.
    await messenger.setBlock(b.principal, a.principal.accountId, false);
    const edited = await messenger.edit(b.principal, fromB.message.id, {
      text: 'edited after unblock',
      expectedRevision: 1,
    });
    assert.equal(edited.revision, 2);
  });

  test('a block stops typing before relay invalidation, including on other instances (F-12)', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const relayEvents = new OutboxRelay(store, messenger, sink);
    await relayEvents.kick();
    const socketA = fakeSocket(a.principal);
    const { gateway, emitted, serverSide } = gatewayWith([socketA]);
    const typingToB = () =>
      emitted.filter(
        (e) => e.room === `account:${b.principal.accountId}` && e.event === 'typing.changed',
      ).length;
    await gateway.typingStart(socketA, { conversationId: conversation.id });
    assert.equal(typingToB(), 1, 'typing reaches the other member');
    assert.equal(socketA.data.targets.size, 0, 'no permission survives publication');
    // B blocks A; the relay publishes the change to the gateway.
    await messenger.setBlock(b.principal, a.principal.accountId, true);
    await gateway.typingStart(socketA, { conversationId: conversation.id });
    assert.equal(typingToB(), 1, 'blocked even before the relay runs');
    await new OutboxRelay(store, messenger, gateway).kick();
    assert.equal(socketA.data.targets.size, 0, 'no pending targets remain');
    assert.deepEqual(serverSide, [
      { event: 'mz:typing-forget', ids: [b.principal.accountId, a.principal.accountId] },
    ]);
    await gateway.typingStart(socketA, { conversationId: conversation.id });
    await gateway.typingStop(socketA, { conversationId: conversation.id });
    assert.equal(typingToB(), 1, 'no typing reaches the blocker after the block');
    // A fresh lookup permits typing after unblock.
    await messenger.setBlock(b.principal, a.principal.accountId, false);
    await new OutboxRelay(store, messenger, gateway).kick();
    await gateway.typingStart(socketA, { conversationId: conversation.id });
    assert.equal(typingToB(), 2);
  });

  test('a report stores ids and a reason only', async () => {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const { message } = await messenger.send(b.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'spam spam',
    });
    const { id } = await messenger.report(a.principal, {
      conversationId: conversation.id,
      messageId: message.id,
      reason: 'spam',
    });
    const { rows } = await admin.query('SELECT * FROM messenger.report WHERE id = $1', [id]);
    assert.deepEqual(Object.keys(rows[0]).sort(), [
      'conversation_id',
      'created_at',
      'id',
      'message_id',
      'reason',
      'reporter_account_id',
      'status',
    ]);
    await assert.rejects(
      messenger.report(a.principal, {
        conversationId: conversation.id,
        messageId: randomUUID(),
        reason: 'spam',
      }),
      is('NOT_FOUND'),
    );
  });
});

describe('real-time plumbing', () => {
  test('the outbox relay delivers each event once, per member, without hidden messages', async () => {
    const relay = new OutboxRelay(store, messenger, sink);
    await relay.kick();
    events.length = 0;
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    const sent = await messenger.send(a.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'live',
    });
    await messenger.remove(b.principal, [sent.message.id], 'me');
    await messenger.edit(a.principal, sent.message.id, { text: 'live 2', expectedRevision: 1 });
    await messenger.receipts(b.principal, conversation.id, { read: 1 });
    await Promise.all([relay.kick(), relay.kick()]);
    await relay.kick();
    const mine = events.filter((e) =>
      [a.principal.accountId, b.principal.accountId].includes(e.accountId),
    );
    const of = (event, who) =>
      mine.filter((e) => e.event === event && e.accountId === who.principal.accountId);
    assert.equal(of('conversation.created', a).length, 1);
    assert.equal(of('conversation.created', b).length, 1);
    assert.equal(of('message.created', a).length, 1);
    assert.equal(of('message.created', a)[0].payload.message.mine, true);
    assert.equal(of('message.hidden', b).length, 1);
    // B hid the message, so the edit reaches only A.
    assert.equal(of('message.updated', a).length, 1);
    assert.equal(of('message.updated', b).length, 0);
    assert.equal(of('receipt.updated', a).length, 1);
    assert.equal(of('receipt.updated', a)[0].payload.read, 1);
    const { rows } = await admin.query(
      'SELECT count(*)::int AS n FROM messenger.outbox_event WHERE published_at IS NULL',
    );
    assert.equal(rows[0].n, 0);
  });

  test('socket tickets are single use and expire', async () => {
    const tickets = new SocketTickets(redis);
    const a = await user({ profile: false });
    const { ticket } = await tickets.issue(a.principal);
    assert.deepEqual(await tickets.consume(ticket), a.principal);
    assert.equal(await tickets.consume(ticket), null);
    assert.equal(await tickets.consume('x'.repeat(43)), null);
    assert.equal(await tickets.consume({}), null);
    assert.ok((await redis.ttl(`mz:msg:ticket:test`)) <= 0);
  });

  test("revoking a session id one does not own ends nobody else's sockets (F-11)", async () => {
    const attacker = await user();
    const victim = await user();
    const ended = [];
    const stop = access.onSessionEnded((sessionId) => ended.push(sessionId));
    try {
      const controller = new IdentityController(identityConfig, identity, null, sessions, access);
      // The attacker knows the victim's session id and asks to revoke it.
      const foreign = http(attacker.token);
      await controller.revokeSession(foreign.req, foreign.res, victim.principal.sessionId);
      assert.equal(
        foreign.res.statusCode,
        204,
        'the answer looks the same as for one of their own',
      );
      assert.deepEqual(ended, [], 'no session-ended notice, so no socket is disconnected');
      assert.ok(
        (await access.validSessions([victim.principal.sessionId])).has(victim.principal.sessionId),
        "the victim's session is still valid",
      );
      // An unknown id ends nothing either.
      await controller.revokeSession(foreign.req, foreign.res, randomUUID());
      assert.deepEqual(ended, []);
      // Revoking one's own session still ends its sockets at once.
      const own = http(attacker.token);
      await controller.revokeSession(own.req, own.res, attacker.principal.sessionId);
      assert.deepEqual(ended, [attacker.principal.sessionId]);
      // Sign-out of an already revoked session notifies nobody again.
      const again = http(attacker.token);
      await controller.signOut(again.req, again.res);
      assert.deepEqual(ended, [attacker.principal.sessionId]);
    } finally {
      stop();
    }
  });

  test("the gateway disconnects only the revoked session's room (F-11)", async () => {
    const a = await user();
    const victim = await user();
    const disconnected = [];
    const { gateway } = gatewayWith([]);
    gateway.server.in = (room) => ({ disconnectSockets: () => disconnected.push(room) });
    gateway.server.to = () => ({ emit: () => {} });
    gateway.afterInit();
    try {
      const controller = new IdentityController(identityConfig, identity, null, sessions, access);
      const foreign = http(a.token);
      await controller.revokeSession(foreign.req, foreign.res, victim.principal.sessionId);
      assert.deepEqual(disconnected, []);
      const own = http(a.token);
      await controller.revokeSession(own.req, own.res, a.principal.sessionId);
      assert.deepEqual(disconnected, [`session:${a.principal.sessionId}`]);
    } finally {
      gateway.onModuleDestroy();
    }
  });

  test('presence counts sockets across tabs; sign-out revokes the session for sockets', async () => {
    const a = await user();
    assert.equal(await presence.connect(a.principal.accountId, 's1'), true);
    assert.equal(await presence.connect(a.principal.accountId, 's2'), false);
    assert.ok((await presence.online([a.principal.accountId])).has(a.principal.accountId));
    assert.equal(await presence.disconnect(a.principal.accountId, 's1'), false);
    assert.equal(await presence.disconnect(a.principal.accountId, 's2'), true);
    assert.ok(!(await presence.online([a.principal.accountId])).has(a.principal.accountId));
    assert.ok((await access.validSessions([a.principal.sessionId])).has(a.principal.sessionId));
    const session = await sessions.resolve(a.token);
    await identity.revokeSession(session, session.id, ctx());
    assert.equal((await access.validSessions([a.principal.sessionId])).size, 0);
    assert.equal(await access.fromToken(a.token), null);
  });
});

describe('private messaging completion (MA-DEC-037)', () => {
  const notFound = is('NOT_FOUND');
  const say = async (who, conversationId, text, extra = {}) =>
    (
      await messenger.send(who.principal, conversationId, {
        clientMessageId: randomUUID(),
        text,
        ...extra,
      })
    ).message;
  async function chat() {
    const a = await user();
    const b = await user();
    const { id } = await messenger.openPrivate(a.principal, b.principal.accountId);
    return { a, b, id };
  }
  const historyOf = async (who, id, query = {}) =>
    messenger.history(who.principal, id, { limit: 50, ...query });
  const viewOf = (who, id) => messenger.conversationFor(who.principal, id);
  /** Runs the relay and returns only what it emitted now. */
  async function relayed() {
    events.length = 0;
    const errors = [];
    const relay = new OutboxRelay(store, messenger, sink, (error) => errors.push(error));
    while ((await relay.flush()) > 0);
    assert.deepEqual(errors, []);
    return [...events];
  }

  // 01.R.1: one bulk "delete for me" can give thousands of rows the same hiddenAt.
  for (const total of [1001, 1005, 2005]) {
    test(`${total} messages hidden at one instant all reach the other device`, async (t) => {
      const { a, b, id } = await chat();
      // The clones below cannot be decrypted: leave no event for a later relay run.
      t.after(() =>
        admin.query(
          'UPDATE messenger.outbox_event SET published_at = now() WHERE published_at IS NULL',
        ),
      );
      const target = await say(a, id, 'zebrafinch hidden');
      const reply = await say(a, id, 'still here', { replyToMessageId: target.id });
      await interactions.pin(b.principal, target.id, true);
      const { changeCursor } = await historyOf(b, id);
      // The bulk is cloned from the sealed original: its content is never opened for b.
      await admin.query(
        `INSERT INTO messenger.message
         SELECT (jsonb_populate_record(m, jsonb_build_object(
                  'id', gen_random_uuid(), 'sequence', g, 'client_message_id', gen_random_uuid()))).*
           FROM messenger.message m, generate_series(3, $2::int + 1) g WHERE m.id = $1`,
        [target.id, total],
      );
      await admin.query('UPDATE messenger.conversation SET last_sequence = $2 WHERE id = $1', [
        id,
        total + 1,
      ]);
      const { rowCount } = await admin.query(
        `INSERT INTO messenger.message_hidden (message_id, account_id, hidden_at)
         SELECT id, $2, date_trunc('milliseconds', now()) FROM messenger.message
          WHERE conversation_id = $1 AND id <> $3`,
        [id, b.principal.accountId, reply.id],
      );
      assert.equal(rowCount, total);

      const seen = [];
      let cursor = changeCursor;
      for (let page = 0; page < 10; page++) {
        const answer = await interactions.changes(b.principal, id, cursor);
        seen.push(...answer.hiddenIds);
        cursor = schemas.changes.parse({ cursor: answer.cursor }).cursor;
        if (!answer.hasMore) break;
      }
      assert.equal(seen.length, total);
      assert.equal(new Set(seen).size, total);
      assert.equal(cursor.split('.').length, 2, 'a finished walk drops its page boundary');

      const history = await historyOf(b, id);
      assert.deepEqual(
        history.items.map((m) => [m.id, m.reply.state, m.reply.excerpt, m.reply.senderAccountId]),
        [[reply.id, 'UNAVAILABLE', null, null]],
        'only the reply is left, and its quote says nothing',
      );
      assert.equal((await interactions.pins(b.principal, id)).items.length, 0);
      const found = await interactions.search(b.principal, { q: 'zebrafinch', conversationId: id });
      assert.deepEqual(found.items, []);
      assert.equal((await viewOf(b, id)).lastMessage.id, reply.id);
      // The other member's copy is untouched.
      assert.equal((await interactions.pins(a.principal, id)).items.length, 1);
    });
  }

  test('a reply quotes the original as it is now: edited, deleted, or hidden for this viewer', async () => {
    const { a, b, id } = await chat();
    const original = await say(a, id, 'first version');
    const reply = await say(b, id, 'answer', { replyToMessageId: original.id });
    assert.deepEqual(reply.reply, {
      messageId: original.id,
      state: 'VISIBLE',
      sequence: original.sequence,
      senderAccountId: a.principal.accountId,
      kind: 'text',
      excerpt: 'first version',
      attachment: null,
    });
    const quoted = async (who) => (await historyOf(who, id)).items.find((m) => m.id === reply.id);
    await messenger.edit(a.principal, original.id, { text: 'second', expectedRevision: 1 });
    assert.equal((await quoted(b)).reply.excerpt, 'second');

    await messenger.remove(b.principal, [original.id], 'me');
    assert.deepEqual((await quoted(b)).reply, {
      messageId: original.id,
      state: 'UNAVAILABLE',
      sequence: null,
      senderAccountId: null,
      kind: null,
      excerpt: null,
      attachment: null,
    });
    assert.equal((await quoted(a)).reply.excerpt, 'second', 'hidden for one member only');
    await messenger.remove(a.principal, [original.id], 'everyone');
    const after = (await quoted(a)).reply;
    assert.equal(after.state, 'DELETED');
    assert.equal(after.excerpt, null);
  });

  test('a reply to another conversation, a hidden, deleted or unknown message is refused', async () => {
    const { a, b, id } = await chat();
    const other = await chat();
    const foreign = await say(other.a, other.id, 'secret');
    const refused = is('STATE_CONFLICT', 'REPLY_UNAVAILABLE');
    const replyTo = (messageId) => say(a, id, 'x', { replyToMessageId: messageId });
    await assert.rejects(replyTo(foreign.id), refused);
    await assert.rejects(replyTo(randomUUID()), refused);
    const hidden = await say(b, id, 'hidden');
    await messenger.remove(a.principal, [hidden.id], 'me');
    await assert.rejects(replyTo(hidden.id), refused);
    const deleted = await say(b, id, 'deleted');
    await messenger.remove(b.principal, [deleted.id], 'everyone');
    await assert.rejects(replyTo(deleted.id), refused);
    // The same id with and without a quote is not the same request.
    const clientMessageId = randomUUID();
    const target = await say(b, id, 'target');
    await say(a, id, 'same', { clientMessageId, replyToMessageId: target.id });
    await assert.rejects(
      say(a, id, 'same', { clientMessageId }),
      is('STATE_CONFLICT', 'IDEMPOTENCY_MISMATCH'),
    );
  });

  test('one reaction per person: set, replace, remove; sealed at rest; live for both', async () => {
    const { a, b, id } = await chat();
    const message = await say(a, id, 'react to me');
    await relayed();
    await interactions.react(b.principal, message.id, '👍');
    // Two tabs at once: still one reaction.
    await Promise.all([
      interactions.react(b.principal, message.id, '❤️'),
      interactions.react(b.principal, message.id, '❤️'),
    ]);
    const mine = await interactions.react(a.principal, message.id, '❤️');
    assert.deepEqual(mine.message.reactions, [
      { emoji: '❤️', accountIds: [b.principal.accountId, a.principal.accountId], mine: true },
    ]);
    const rows = await admin.query(
      'SELECT ciphertext, wrapped_key FROM messenger.reaction WHERE message_id = $1',
      [message.id],
    );
    assert.equal(rows.rowCount, 2);
    for (const row of rows.rows) assert.ok(!row.ciphertext.includes(Buffer.from('❤️')));

    const emitted = (await relayed()).filter((e) => e.event === 'reaction.changed');
    assert.deepEqual(
      new Set(emitted.map((e) => e.accountId)),
      new Set([a, b].map((u) => u.principal.accountId)),
    );
    assert.equal(emitted.at(-1).payload.reactionVersion, 3, '👍, ❤️ once, and the second person');
    const outboxRows = await admin.query(
      "SELECT payload::text AS p FROM messenger.outbox_event WHERE aggregate_id = $1 AND type = 'reaction.changed'",
      [message.id],
    );
    for (const row of outboxRows.rows) assert.ok(!row.p.includes('❤️') && !row.p.includes('👍'));

    const gone = await interactions.react(a.principal, message.id, null);
    assert.equal(gone.message.reactions[0].accountIds.length, 1);
    await interactions.react(a.principal, message.id, null);

    await messenger.remove(a.principal, [message.id], 'everyone');
    const left = await admin.query('SELECT 1 FROM messenger.reaction WHERE message_id = $1', [
      message.id,
    ]);
    assert.equal(left.rowCount, 0, 'deleting for everyone erases reactions');
    await assert.rejects(
      interactions.react(b.principal, message.id, '👍'),
      is('STATE_CONFLICT', 'DELETED'),
    );
  });

  test('only a single emoji is a reaction', () => {
    for (const emoji of ['👍', '❤️', '👩🏽‍💻', '🇦🇲', '1️⃣'])
      assert.ok(schemas.reaction.safeParse({ emoji }).success, emoji);
    for (const emoji of ['', 'a', '👍👍', '<b>', ' 👍', '👍 '])
      assert.ok(!schemas.reaction.safeParse({ emoji }).success, JSON.stringify(emoji));
  });

  test('pins are shared, live, limited, and disappear with the message', async () => {
    const { a, b, id } = await chat();
    const one = await say(a, id, 'one');
    const two = await say(b, id, 'two');
    await relayed();
    await interactions.pin(b.principal, one.id, true);
    await interactions.pin(b.principal, one.id, true);
    await interactions.pin(a.principal, two.id, true);
    const live = (await relayed()).filter((e) => e.event === 'pins.changed');
    assert.equal(live.length, 4, 'two changes, two members each; the repeat changed nothing');
    const seen = await interactions.pins(a.principal, id);
    assert.deepEqual(
      seen.items.map((p) => [p.message.text, p.pinnedByMe]),
      [
        ['two', true],
        ['one', false],
      ],
    );
    await messenger.edit(a.principal, one.id, { text: 'one, edited', expectedRevision: 1 });
    assert.equal((await interactions.pins(b.principal, id)).items[1].message.text, 'one, edited');
    await messenger.remove(b.principal, [one.id], 'me');
    assert.equal((await interactions.pins(b.principal, id)).items.length, 1);
    assert.equal((await interactions.pins(a.principal, id)).items.length, 2);
    await messenger.remove(a.principal, [one.id], 'everyone');
    assert.equal((await interactions.pins(a.principal, id)).items.length, 1);
    await interactions.pin(b.principal, two.id, false);
    assert.equal((await interactions.pins(a.principal, id)).items.length, 0);

    await admin.query(
      `INSERT INTO messenger.message (id, conversation_id, sequence, sender_account_id, client_message_id, state, deleted_at)
       SELECT gen_random_uuid(), $1, 1000 + n, $2, gen_random_uuid(), 'DELETED', now() FROM generate_series(1, $3::int) n`,
      [id, a.principal.accountId, pinLimits.messages],
    );
    await admin.query(
      `INSERT INTO messenger.pinned_message (conversation_id, message_id, pinned_by_account_id)
       SELECT conversation_id, id, $2 FROM messenger.message WHERE conversation_id = $1 AND sequence > 1000`,
      [id, a.principal.accountId],
    );
    await assert.rejects(
      interactions.pin(a.principal, two.id, true),
      is('STATE_CONFLICT', 'PIN_LIMIT'),
    );
  });

  test('outsiders cannot react, pin, forward, search, quote or change anything (404)', async () => {
    const { a, b, id } = await chat();
    const { principal } = await user();
    const message = await say(a, id, 'between two people');
    const voiceOf = () => messenger.voiceAudio(principal, message.id);
    for (const attempt of [
      () => interactions.react(principal, message.id, '👍'),
      () => interactions.react(principal, message.id, null),
      () => interactions.pin(principal, message.id, true),
      () => interactions.pin(principal, message.id, false),
      () => interactions.pins(principal, id),
      () => interactions.changes(principal, id, '0.0'),
      () => interactions.search(principal, { q: 'people', conversationId: id }),
      () => interactions.setPreferences(principal, id, { mute: 'always' }),
      () => interactions.saveDraft(principal, id, { text: 'x' }),
      () => interactions.clear(principal, id),
      () => messenger.remove(principal, [message.id], 'me'),
      () => messenger.history(principal, id, { around: 1, limit: 50 }),
      voiceOf,
    ])
      await assert.rejects(attempt(), notFound);
    const own = await messenger.openPrivate(principal, b.principal.accountId);
    const forward = (who, from, to) =>
      interactions.forward(who, {
        messages: [{ messageId: from, clientMessageId: randomUUID() }],
        conversationIds: [to],
      });
    await assert.rejects(forward(principal, message.id, own.id), notFound);
    await assert.rejects(forward(principal, message.id, id), notFound);
    const ownMessage = await say({ principal }, own.id, 'mine');
    await assert.rejects(forward(principal, ownMessage.id, id), notFound);
    assert.deepEqual((await interactions.search(principal, { q: 'between two' })).items, []);
  });

  test('forwarding copies the text, hides the origin, keeps the order and never doubles', async () => {
    const { a, b, id } = await chat();
    const c = await user();
    const { id: target } = await messenger.openPrivate(a.principal, c.principal.accountId);
    const blocked = await chat();
    const { id: closed } = await messenger.openPrivate(a.principal, blocked.b.principal.accountId);
    await messenger.setBlock(blocked.b.principal, a.principal.accountId, true);
    const first = await say(b, id, 'first');
    const second = await say(a, id, 'second');
    const waiting = await say(c, target, 'unread for a');
    const input = {
      messages: [second, first].map((m) => ({ messageId: m.id, clientMessageId: randomUUID() })),
      conversationIds: [target, closed],
    };
    const { results } = await interactions.forward(a.principal, input);
    assert.deepEqual(results[1], { conversationId: closed, ok: false, reason: 'CANNOT_MESSAGE' });
    await interactions.forward(a.principal, input);
    const { items } = await historyOf(c, target);
    assert.deepEqual(
      items.map((m) => [m.text, m.forwardHops]),
      [
        ['unread for a', 0],
        ['first', 1],
        ['second', 1],
      ],
    );
    const shown = JSON.stringify(items);
    assert.ok(!shown.includes(b.principal.accountId) && !shown.includes(first.id));
    const view = await viewOf(a, target);
    assert.equal(view.unread, 1, 'forwarding does not read the conversation');
    assert.equal(view.read, waiting.sequence - 1);

    const again = await interactions.forward(c.principal, {
      messages: [{ messageId: items[1].id, clientMessageId: randomUUID() }],
      conversationIds: [target],
    });
    assert.equal(again.results[0].messages[0].forwardHops, 2);
  });

  test('bulk deletion is all or nothing, and only own messages go for everyone', async () => {
    const { a, b, id } = await chat();
    const other = await chat();
    const mine = [await say(a, id, 'one'), await say(a, id, 'two')];
    const theirs = await say(b, id, 'three');
    const foreign = await say(other.a, other.id, 'foreign');
    const ids = mine.map((m) => m.id);
    await assert.rejects(
      messenger.remove(a.principal, [...ids, theirs.id], 'everyone'),
      is('FORBIDDEN'),
    );
    await assert.rejects(messenger.remove(a.principal, [...ids, foreign.id], 'me'), notFound);
    await assert.rejects(messenger.remove(a.principal, [...ids, randomUUID()], 'me'), notFound);
    assert.equal((await historyOf(a, id)).items.filter((m) => m.state === 'VISIBLE').length, 3);
    await relayed();
    await messenger.remove(a.principal, ids, 'everyone');
    const live = (await relayed()).filter((e) => e.event === 'message.deleted');
    assert.equal(live.length, 4);
    assert.ok(live.every((e) => e.payload.message.text === null));
    await messenger.remove(a.principal, [...ids, theirs.id], 'me');
    assert.equal((await historyOf(a, id)).items.length, 0);
    assert.equal((await historyOf(b, id)).items.length, 3);
  });

  test('search finds only own, visible text; pages; in any script and case', async () => {
    const { a, b, id } = await chat();
    const c = await user();
    const { id: second } = await messenger.openPrivate(a.principal, c.principal.accountId);
    const word = `Կապույտ${unique()}`;
    const texts = [];
    for (let i = 0; i < searchLimits.results + 2; i++) texts.push(await say(b, id, `${word} ${i}`));
    const elsewhere = await say(c, second, `And ${word.toUpperCase()} there`);
    const hidden = await say(b, id, `${word} hidden`);
    await messenger.remove(a.principal, [hidden.id], 'me');
    const deleted = await say(b, id, `${word} deleted`);
    await messenger.remove(b.principal, [deleted.id], 'everyone');

    const first = await interactions.search(a.principal, { q: word.toLowerCase() });
    assert.equal(first.items.length, searchLimits.results);
    assert.equal(first.items[0].id, elsewhere.id, 'newest first, across conversations');
    const rest = await interactions.search(a.principal, { q: word, cursor: first.nextCursor });
    assert.equal(rest.nextCursor, null);
    const all = [...first.items, ...rest.items].map((m) => m.id);
    assert.equal(new Set(all).size, texts.length + 1);
    assert.ok(!all.includes(hidden.id) && !all.includes(deleted.id));
    const inside = await interactions.search(a.principal, { q: word, conversationId: second });
    assert.deepEqual(
      inside.items.map((m) => m.id),
      [elsewhere.id],
    );
    assert.ok(
      (await interactions.search(b.principal, { q: word })).items.every(
        (m) => m.conversationId === id,
      ),
      "never another person's conversation",
    );
    assert.deepEqual((await interactions.search(a.principal, { q: '%_%' })).items, []);

    await interactions.clear(a.principal, id);
    const after = await interactions.search(a.principal, { q: word });
    assert.deepEqual(
      after.items.map((m) => m.id),
      [elsewhere.id],
      'cleared history is not found',
    );
  });

  test('changes recover missed edits, deletions, reactions and hides, page by page', async () => {
    const { a, b, id } = await chat();
    const messages = [];
    for (let i = 0; i < 4; i++) messages.push(await say(a, id, `m${i}`));
    const { changeCursor } = await historyOf(b, id);
    const none = await interactions.changes(b.principal, id, changeCursor);
    assert.deepEqual([none.items, none.hiddenIds, none.hasMore], [[], [], false]);
    await messenger.edit(a.principal, messages[0].id, { text: 'm0!', expectedRevision: 1 });
    await messenger.remove(a.principal, [messages[1].id], 'everyone');
    await interactions.react(a.principal, messages[2].id, '🎉');
    await messenger.remove(b.principal, [messages[3].id], 'me');
    const missed = await interactions.changes(b.principal, id, none.cursor);
    assert.deepEqual(
      missed.items.map((m) => [m.id, m.state, m.text, m.reactions.length]),
      [
        [messages[0].id, 'VISIBLE', 'm0!', 0],
        [messages[1].id, 'DELETED', null, 0],
        [messages[2].id, 'VISIBLE', 'm2', 1],
      ],
    );
    assert.deepEqual(missed.hiddenIds, [messages[3].id]);
    assert.deepEqual((await interactions.changes(b.principal, id, missed.cursor)).items, []);
  });

  test('a window around a message has both sides and says what is left', async () => {
    const { a, b, id } = await chat();
    for (let i = 1; i <= 12; i++) await say(i % 2 ? a : b, id, `n${i}`);
    const window = await historyOf(a, id, { around: 6, limit: 4 });
    assert.deepEqual(
      window.items.map((m) => m.sequence),
      [4, 5, 6, 7],
    );
    assert.deepEqual([window.hasMore, window.hasNewer], [true, true]);
    const edge = await historyOf(a, id, { around: 12, limit: 4 });
    assert.deepEqual([edge.items.at(-1).sequence, edge.hasNewer], [12, false]);
  });

  test('clear history hides it for one member, without telling the other it was read', async () => {
    const { a, b, id } = await chat();
    const message = await say(a, id, 'before');
    await say(a, id, 'quoted later');
    const view = await interactions.clear(b.principal, id);
    assert.deepEqual([view.unread, view.lastMessage], [0, null]);
    assert.equal((await historyOf(b, id)).items.length, 0);
    assert.equal((await historyOf(a, id)).items.length, 2);
    assert.equal((await viewOf(a, id)).peerRead, 0, 'clearing is not reading');
    await assert.rejects(interactions.react(b.principal, message.id, '👍'), notFound);
    const next = await say(a, id, 'after', { replyToMessageId: message.id });
    const [seen] = (await historyOf(b, id)).items;
    assert.equal(seen.id, next.id);
    assert.equal(seen.reply.state, 'UNAVAILABLE');
    assert.equal((await viewOf(b, id)).unread, 1);
  });

  test('preferences and drafts are per person and reach only their own devices', async () => {
    const { a, b, id } = await chat();
    const message = await say(b, id, 'hello');
    await relayed();
    await interactions.setPreferences(a.principal, id, { mute: '8h', pinned: true });
    let view = await interactions.setPreferences(a.principal, id, { markedUnread: true });
    assert.ok(view.muted && view.pinnedAt && view.markedUnread);
    assert.ok(Date.parse(view.mutedUntil) > Date.now());
    view = await interactions.setPreferences(a.principal, id, { archived: true, mute: 'always' });
    assert.deepEqual([view.archived, view.pinnedAt, view.mutedUntil], [true, null, null]);
    const { draft } = await interactions.saveDraft(a.principal, id, {
      text: 'not sent yet',
      replyToMessageId: message.id,
    });
    assert.equal(draft.text, 'not sent yet');
    const peer = await viewOf(b, id);
    assert.deepEqual(
      [peer.muted, peer.archived, peer.markedUnread, peer.draft],
      [false, false, false, null],
    );
    const live = await relayed();
    assert.ok(live.length > 0 && live.every((e) => e.accountId === a.principal.accountId));
    assert.equal(live.at(-1).payload.conversation.draft.replyToMessageId, message.id);
    const stored = await admin.query(
      `SELECT draft_ciphertext FROM messenger.conversation_member
        WHERE conversation_id = $1 AND account_id = $2`,
      [id, a.principal.accountId],
    );
    assert.ok(!stored.rows[0].draft_ciphertext.includes(Buffer.from('not sent')));
    await interactions.saveDraft(a.principal, id, { text: '  ' });
    assert.equal((await viewOf(a, id)).draft, null);

    await say(b, id, 'muted: stays archived');
    assert.equal((await viewOf(a, id)).archived, true);
    await interactions.setPreferences(a.principal, id, { mute: 'off' });
    await say(b, id, 'comes back');
    assert.equal((await viewOf(a, id)).archived, false);
    const { unread } = await messenger.receipts(a.principal, id, { read: 3 });
    assert.equal(unread, 0);
    assert.equal((await viewOf(a, id)).markedUnread, false, 'reading removes the mark');
  });

  test('read receipts, typing and online follow the privacy settings', async () => {
    const { a, b, id } = await chat();
    await say(a, id, 'one');
    await messenger.receipts(b.principal, id, { read: 1 });
    assert.equal((await viewOf(a, id)).peerRead, 1);
    const tab = `s-${unique()}`;
    await presence.connect(b.principal.accountId, tab);
    assert.equal((await viewOf(a, id)).peer.online, true);
    await relayed();
    await messenger.saveSettings(b.principal, {
      readReceipts: false,
      showTyping: false,
      showOnline: false,
    });
    const live = await relayed();
    assert.deepEqual([live.length, live[0].accountId], [1, b.principal.accountId]);
    await say(a, id, 'two');
    await relayed();
    const own = await messenger.receipts(b.principal, id, { read: 2 });
    assert.deepEqual(own, { delivered: 2, read: 2, unread: 0 });
    const receipts = (await relayed()).filter((e) => e.event === 'receipt.updated');
    const told = receipts.find((e) => e.accountId === a.principal.accountId).payload;
    assert.deepEqual([told.delivered, told.read], [2, 1], 'delivered, but not that it was read');
    assert.ok(!('unread' in told));
    const seen = await viewOf(a, id);
    assert.deepEqual([seen.peerDelivered, seen.peerRead, seen.peer.online], [2, 1, false]);
    assert.equal(await messenger.typingTarget(b.principal.accountId, id), null);
    assert.equal(await messenger.typingTarget(a.principal.accountId, id), b.principal.accountId);
    const card = await messenger.person(a.principal, b.principal.accountId);
    assert.equal(card.presence.online, false);
    await presence.disconnect(b.principal.accountId, tab);
  });

  test('a privacy change is announced to contacts and stops typing', async () => {
    const { a, b, id } = await chat();
    const socket = fakeSocket(b.principal);
    const tab = `s-${unique()}`;
    await presence.connect(b.principal.accountId, tab);
    const { gateway, emitted, serverSide } = gatewayWith([socket]);
    await gateway.typingStart(socket, { conversationId: id });
    assert.equal(emitted.filter((e) => e.event === 'typing.changed').length, 1);
    await messenger.saveSettings(b.principal, { showTyping: false, showOnline: false });
    gateway.privacyChanged(b.principal.accountId);
    await sleep(100);
    await gateway.typingStart(socket, { conversationId: id });
    assert.equal(emitted.filter((e) => e.event === 'typing.changed').length, 1);
    assert.deepEqual(
      emitted.find((e) => e.event === 'presence.changed'),
      {
        room: `account:${a.principal.accountId}`,
        event: 'presence.changed',
        payload: { accountId: b.principal.accountId, online: false, lastSeenAt: null },
      },
    );
    assert.equal(serverSide.length, 1);
    await presence.disconnect(b.principal.accountId, tab);
  });

  test('a reload does not show as going offline; a real disconnect does', async () => {
    const { a, b } = await chat();
    const { gateway, emitted } = gatewayWith([]);
    const offline = () =>
      emitted.filter(
        (e) => e.room === `account:${a.principal.accountId}` && e.payload.online === false,
      ).length;
    const before = fakeSocket(b.principal);
    const reloaded = fakeSocket(b.principal);
    await presence.connect(b.principal.accountId, before.id);
    await gateway.handleDisconnect(before);
    await presence.connect(b.principal.accountId, reloaded.id);
    await sleep(MessengerGateway.offlineGraceMs + 300);
    assert.equal(offline(), 0);
    await gateway.handleDisconnect(reloaded);
    await sleep(MessengerGateway.offlineGraceMs + 300);
    assert.equal(offline(), 1);
  });

  test('a person who shows neither online nor last seen leaves no trace on leaving', async () => {
    const a = await user();
    const b = await user();
    await messenger.openPrivate(a.principal, b.principal.accountId);
    await messenger.saveSettings(a.principal, { showOnline: false, showLastSeen: false });
    const socket = fakeSocket(a.principal);
    const { gateway, emitted } = gatewayWith([]);
    await presence.connect(a.principal.accountId, socket.id);
    await gateway.handleDisconnect(socket);
    await sleep(MessengerGateway.offlineGraceMs + 300);
    assert.deepEqual(emitted, [], 'not even an event whose time would say it');
  });

  test('refused forwards count against the limit', async () => {
    const a = await user();
    const item = () => ({ messageId: randomUUID(), clientMessageId: randomUUID() });
    const bad = () =>
      interactions.forward(a.principal, {
        messages: Array.from({ length: 20 }, item),
        conversationIds: Array.from({ length: 5 }, () => randomUUID()),
      });
    await assert.rejects(bad(), is('NOT_FOUND'));
    await assert.rejects(bad(), is('RATE_LIMITED'));
  });

  test('a block refuses reactions and pins, allows taking them back, and closes only its own conversation', async () => {
    const { a, b, id } = await chat();
    const c = await user();
    const { id: open } = await messenger.openPrivate(a.principal, c.principal.accountId);
    const message = await say(b, id, 'x');
    await interactions.react(a.principal, message.id, '👍');
    await interactions.pin(a.principal, message.id, true);
    await messenger.setBlock(a.principal, b.principal.accountId, true);
    const refused = is('FORBIDDEN', 'CANNOT_MESSAGE');
    await assert.rejects(interactions.react(a.principal, message.id, '🔥'), refused);
    await assert.rejects(interactions.react(b.principal, message.id, '🔥'), refused);
    await interactions.react(a.principal, message.id, null);
    await interactions.pin(a.principal, message.id, false);
    await assert.rejects(interactions.pin(a.principal, message.id, true), refused);
    const { items } = await messenger.listConversations(a.principal, undefined);
    const state = (wanted) => {
      const view = items.find((item) => item.id === wanted);
      return [view.blockedByMe, view.canSend];
    };
    assert.deepEqual(state(id), [true, false]);
    assert.deepEqual(state(open), [false, true], 'another conversation stays open');
  });
});

describe('media and files (MA-DEC-038)', () => {
  const sha = (data) => createHash('sha256').update(data).digest('hex');
  const mediaDir = mkdtempSync(path.join(tmpdir(), 'mz-media-it-'));
  const audit = [];
  let media;
  let storage;
  let scanner;

  const make = (overrides = {}) =>
    new MediaService(
      messenger,
      {
        ...readMediaConfig({ MESSENGER_MEDIA_DIR: mediaDir }, false),
        storage,
        scanner,
        ...overrides,
      },
      (event, objectId, detail) => audit.push({ event, objectId, detail }),
    );
  before(() => {
    storage = new LocalMediaStorage(mediaDir);
    scanner = new DevelopmentTestScanner();
    media = make();
  });
  after(() => media.stop());

  const people = async () => {
    const [a, b, outsider] = [await user(), await user(), await user()];
    const conversation = await messenger.openPrivate(a.principal, b.principal.accountId);
    return { a, b, outsider, conversation };
  };
  const begin = (who, conversation, kind, name, data, extra = {}) =>
    media.start(who.principal, conversation.id, {
      clientUploadId: randomUUID(),
      kind,
      name,
      size: data.length,
      ...extra,
    });
  const send = async (who, upload, data) => {
    for (let part = 0; part * mediaLimits.partBytes < data.length; part++) {
      const bytes = data.subarray(part * mediaLimits.partBytes, (part + 1) * mediaLimits.partBytes);
      await media.part(who.principal, upload.id, part, sha(bytes), bytes);
    }
    return media.complete(who.principal, upload.id);
  };
  const settled = async (who, uploadId) => {
    for (let i = 0; i < 400; i++) {
      const view = await media.status(who.principal, uploadId);
      if (!['uploaded', 'validating', 'processing'].includes(view.state)) return view;
      await sleep(25);
    }
    throw new Error('processing did not finish');
  };
  const ready = async (who, conversation, kind, name, data, extra) => {
    const { upload } = await begin(who, conversation, kind, name, data, extra);
    await send(who, upload, data);
    return settled(who, upload.id);
  };
  const post = (who, conversation, uploadIds, extra = {}) =>
    media.send(who.principal, conversation.id, {
      clientMessageId: randomUUID(),
      uploadIds,
      caption: '',
      ...extra,
    });
  const bytesOf = async (who, message, index = 0, variant = 'content') => {
    const file = await media.file(
      who.principal,
      message.id,
      message.attachments[index].id,
      variant,
    );
    const pieces = [];
    for await (const piece of file.stream(0, file.size)) pieces.push(piece);
    return { file, data: Buffer.concat(pieces) };
  };
  const objectsOf = async (messageId) =>
    (
      await admin.query('SELECT object_id FROM messenger.attachment WHERE message_id = $1', [
        messageId,
      ])
    ).rows.map((row) => row.object_id);
  const stored = (id) => existsSync(path.join(mediaDir, id));
  const jpeg = (width = 800, height = 400) =>
    sharp({ create: { width, height, channels: 3, background: '#2266aa' } })
      .withExif({ IFD0: { Model: 'SecretPhoneModel' } })
      .jpeg()
      .toBuffer();

  test('a restriction or a block stops voice, new uploads and sending a finished one', async () => {
    const { a, b, conversation } = await people();
    const finished = await ready(a, conversation, 'FILE', 'a.txt', Buffer.from('finished before'));
    const spoken = () => ({
      clientMessageId: randomUUID(),
      durationMs: 2400,
      waveform: Buffer.from([10, 200, 255, 0]).toString('base64url'),
      contentType: 'audio/webm;codecs=opus',
      audio: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(200, 7)]),
    });
    const peer = a.principal.accountId;
    for (const close of [
      (open) => messenger.setRestriction(b.principal, peer, open),
      (open) => messenger.setBlock(b.principal, peer, open),
    ]) {
      await close(true);
      for (const who of [a, b])
        await assert.rejects(messenger.sendVoice(who.principal, conversation.id, spoken()), {
          code: 'FORBIDDEN',
        });
      await assert.rejects(begin(a, conversation, 'FILE', 'b.txt', Buffer.from('new')), {
        code: 'FORBIDDEN',
      });
      await assert.rejects(post(a, conversation, [finished.id]), { code: 'FORBIDDEN' });
      const { rows } = await admin.query(
        'SELECT count(*)::int AS n FROM messenger.message WHERE conversation_id = $1',
        [conversation.id],
      );
      assert.equal(rows[0].n, 0);
      await close(false);
    }
    assert.ok((await post(a, conversation, [finished.id])).created, 'allowed again afterwards');
  });

  test('files arrive byte for byte; names, keys and bytes are sealed at rest; events stay private', async () => {
    const { a, b, conversation } = await people();
    const file = Buffer.concat([pdf(5 * 1024 * 1024), Buffer.from('UNIQUE-CONTENT-MARKER %%EOF')]);
    const upload = await ready(a, conversation, 'FILE', 'Պայմանագիր.pdf', file);
    assert.equal(upload.state, 'ready');
    assert.deepEqual(upload.file, {
      kind: 'file',
      name: 'Պայմանագիր.pdf',
      mimeType: 'application/pdf',
      size: file.length,
      width: null,
      height: null,
      durationMs: null,
      thumbnail: false,
      animated: false,
    });
    const archive = zip({ 'a.txt': 'hello', '../evil.txt': 'x' });
    const second = await ready(a, conversation, 'FILE', 'src.zip', archive);
    const { message, created } = await post(a, conversation, [second.id, upload.id], {
      caption: 'Երկու ֆայլ',
    });
    assert.ok(created);
    assert.equal(message.kind, 'media');
    assert.equal(message.text, 'Երկու ֆայլ');
    const [seen] = (await messenger.history(b.principal, conversation.id, { limit: 10 })).items;
    assert.deepEqual(
      seen.attachments.map((item) => item.name),
      ['src.zip', 'Պայմանագիր.pdf'],
    );
    const got = await bytesOf(b, seen, 1);
    assert.ok(got.data.equals(file));
    assert.equal(got.file.mimeType, 'application/octet-stream');
    assert.equal(got.file.sha256, createHash('sha256').update(file).digest('base64'));
    assert.ok((await bytesOf(b, seen, 0)).data.equals(archive));

    for (const id of await objectsOf(message.id))
      for (const name of readdirSync(path.join(mediaDir, id)))
        assert.ok(
          !readFileSync(path.join(mediaDir, id, name)).includes('UNIQUE-CONTENT-MARKER'),
          'bytes are encrypted',
        );
    const { rows } = await admin.query(
      `SELECT row_to_json(o)::text AS row FROM messenger.media_object o WHERE conversation_id = $1
       UNION ALL SELECT payload::text FROM messenger.outbox_event WHERE aggregate_id = $2`,
      [conversation.id, upload.id],
    );
    for (const { row } of rows) assert.ok(!/Պայմանագիր|src\.zip|\.pdf/.test(row));

    events.length = 0;
    const relay = new OutboxRelay(store, messenger, sink, undefined, (accountId, id) =>
      media.uploadFor(accountId, id),
    );
    while ((await relay.flush()) > 0);
    const updates = events.filter((event) => event.event === 'upload.updated');
    assert.ok(updates.some((event) => event.payload.upload.id === upload.id));
    assert.ok(updates.every((event) => event.accountId !== b.principal.accountId));
    const live = events.find(
      (event) => event.event === 'message.created' && event.accountId === b.principal.accountId,
    );
    assert.equal(live.payload.message.attachments.length, 2);
    assert.ok(!JSON.stringify(events).includes(mediaDir));
    assert.ok(!JSON.stringify(audit).includes('Պայմանագիր'));
  });

  test('a photo is written anew without its metadata, and its original is gone', async () => {
    const { a, b, conversation } = await people();
    const input = await jpeg();
    const upload = await ready(a, conversation, 'IMAGE', 'IMG_1.png', input);
    assert.equal(upload.file.mimeType, 'image/jpeg');
    assert.equal(upload.file.name, 'IMG_1.jpg');
    const { message } = await post(a, conversation, [upload.id]);
    const [object] = await objectsOf(message.id);
    assert.deepEqual(readdirSync(path.join(mediaDir, object)).sort(), ['display.0', 'thumbnail.0']);
    for (const variant of ['content', 'thumbnail']) {
      const { data } = await bytesOf(b, message, 0, variant);
      assert.ok(!data.includes('SecretPhoneModel'));
      assert.equal((await sharp(data).metadata()).exif, undefined);
    }
    // As a file it stays exactly what it was.
    const asFile = await ready(a, conversation, 'FILE', 'IMG_1.jpg', input);
    const sent = await post(a, conversation, [asFile.id]);
    assert.ok((await bytesOf(b, sent.message)).data.equals(input));
  });

  test('a video keeps its picture and length but not its place; ranges match', async () => {
    const { a, b, conversation } = await people();
    const input = mp4({ place: '+40.1872+044.5152/', media: 300_000 });
    const { upload } = await begin(a, conversation, 'VIDEO', 'clip.mp4', input);
    await media.poster(a.principal, upload.id, await jpeg(640, 360));
    await send(a, upload, input);
    const done = await settled(a, upload.id);
    assert.deepEqual(
      [done.state, done.file.width, done.file.height, done.file.durationMs, done.file.thumbnail],
      ['ready', 640, 360, 2500, true],
    );
    const { message } = await post(a, conversation, [upload.id]);
    const { file, data } = await bytesOf(b, message);
    assert.equal(data.length, input.length);
    assert.ok(!data.includes('+40.1872'));
    assert.equal(file.mimeType, 'video/mp4');
    assert.equal(file.sha256, createHash('sha256').update(data).digest('base64'));
    const pieces = [];
    for await (const piece of file.stream(70_000, 140_001)) pieces.push(piece);
    assert.ok(Buffer.concat(pieces).equals(data.subarray(70_000, 140_001)));
    const { data: poster } = await bytesOf(b, message, 0, 'thumbnail');
    assert.equal((await sharp(poster).metadata()).format, 'webp');
  });

  test('dangerous, disguised, damaged and too large files are refused and leave nothing', async () => {
    const { a, conversation } = await people();
    const invalid = (reason) => is('VALIDATION_FAILED', reason);
    const any = Buffer.alloc(10);
    for (const name of ['run.exe', 'bill.exe.pdf', 'x.html', 'x.svg', 'noextension', '..'])
      await assert.rejects(begin(a, conversation, 'FILE', name, any), invalid('UNSUPPORTED_TYPE'));
    await assert.rejects(
      begin(a, conversation, 'IMAGE', 'a.jpg', { length: mediaLimits.maxBytes.IMAGE + 1 }),
      invalid('FILE_TOO_LARGE'),
    );
    const firstPart = async (kind, name, data, reason) => {
      const { upload } = await begin(a, conversation, kind, name, data);
      await assert.rejects(media.part(a.principal, upload.id, 0, sha(data), data), invalid(reason));
      assert.equal((await media.status(a.principal, upload.id)).state, 'failed');
      assert.ok(!stored(upload.id));
    };
    await firstPart('FILE', 'a.pdf', Buffer.from('MZ\x90\0\x03\0\0\0\0\0'), 'UNSUPPORTED_TYPE');
    await firstPart('IMAGE', 'a.png', Buffer.from('<svg onload="alert(1)"/>'), 'TYPE_MISMATCH');
    const later = async (kind, name, data, failure) => {
      const view = await ready(a, conversation, kind, name, data);
      assert.deepEqual([view.state, view.failure, view.file], ['failed', failure, null]);
      assert.ok(!stored(view.id));
      const { rows } = await admin.query(
        'SELECT ciphertext, wrapped_key, purged_at FROM messenger.media_object WHERE id = $1',
        [view.id],
      );
      assert.deepEqual([rows[0].ciphertext, rows[0].wrapped_key], [null, null]);
      await assert.rejects(
        post(a, conversation, [view.id]),
        is('STATE_CONFLICT', 'UPLOAD_NOT_READY'),
      );
    };
    const photo = await jpeg();
    await later('IMAGE', 'half.jpg', photo.subarray(0, photo.length / 2), 'DAMAGED_FILE');
    await later('VIDEO', 'cut.mp4', mp4().subarray(0, 300), 'DAMAGED_FILE');
    await later('VIDEO', 'sound.mp4', mp4({ handler: 'soun', codec: 'mp4a' }), 'TYPE_MISMATCH');
    await later('FILE', 'fake.docx', zip({ 'a.txt': 'x' }), 'DAMAGED_FILE');
  });

  test('a file the scanner reports is quarantined: nobody can send or read it', async () => {
    const { a, b, conversation } = await people();
    const view = await ready(a, conversation, 'FILE', 'note.txt', eicar());
    assert.deepEqual([view.state, view.failure], ['quarantined', 'UNSAFE_FILE']);
    assert.ok(!stored(view.id));
    await assert.rejects(
      post(a, conversation, [view.id]),
      is('STATE_CONFLICT', 'UPLOAD_NOT_READY'),
    );
    await assert.rejects(media.status(b.principal, view.id), is('NOT_FOUND'));
    const { rows } = await admin.query(
      'SELECT scan_state FROM messenger.media_object WHERE id = $1',
      [view.id],
    );
    assert.equal(rows[0].scan_state, 'INFECTED');
    // Even a row forced to look ready is refused by the database itself.
    await assert.rejects(
      admin.query(
        `UPDATE messenger.media_object SET state = 'READY', ciphertext = 'x', wrapped_key = 'x',
                key_id = 'x' WHERE id = $1`,
        [view.id],
      ),
      /media_object_ready/,
    );
    assert.ok(audit.some((e) => e.event === 'media.quarantined' && e.objectId === view.id));
  });

  test('without a verdict from the scanner nothing becomes usable (fails closed)', async () => {
    const { a, conversation } = await people();
    const usual = media;
    let calls = 0;
    media = make({
      scanner: {
        name: 'broken',
        detectsMalware: true,
        scan: async () => {
          calls += 1;
          throw new Error('scanner is down');
        },
      },
    });
    try {
      const { upload } = await begin(a, conversation, 'FILE', 'a.txt', Buffer.from('hello'));
      await send(a, upload, Buffer.from('hello'));
      const view = await settled(a, upload.id);
      assert.deepEqual([view.state, view.failure], ['failed', 'SCAN_UNAVAILABLE']);
      assert.equal(calls, 3);
      // "Clean" without reading the file is no verdict either.
      media.stop();
      media = make({ scanner: { name: 'lazy', detectsMalware: true, scan: async () => 'clean' } });
      const lazy = await begin(a, conversation, 'FILE', 'b.txt', Buffer.from('hello'));
      await send(a, lazy.upload, Buffer.from('hello'));
      assert.equal((await settled(a, lazy.upload.id)).failure, 'SCAN_UNAVAILABLE');
    } finally {
      media.stop();
      media = usual;
      messenger.mediaReleased = (ids) => void media.purge(ids);
    }
  });

  test('uploads repeat safely, continue after a break, and arrive whole', async () => {
    const { a, conversation } = await people();
    const data = Buffer.concat([pdf(), Buffer.alloc(mediaLimits.partBytes + 500, 37)]);
    const input = {
      clientUploadId: randomUUID(),
      kind: 'FILE',
      name: 'big.pdf',
      size: data.length,
    };
    const first = await media.start(a.principal, conversation.id, input);
    const again = await media.start(a.principal, conversation.id, input);
    assert.deepEqual([first.created, again.created], [true, false]);
    assert.equal(first.upload.id, again.upload.id);
    await assert.rejects(
      media.start(a.principal, conversation.id, { ...input, size: 5 }),
      is('STATE_CONFLICT', 'IDEMPOTENCY_MISMATCH'),
    );
    const id = first.upload.id;
    const one = data.subarray(0, mediaLimits.partBytes);
    const two = data.subarray(mediaLimits.partBytes);
    const part = (n, bytes, hash = sha(bytes)) => media.part(a.principal, id, n, hash, bytes);
    await assert.rejects(part(1, two), is('STATE_CONFLICT', 'PART_OUT_OF_ORDER'));
    await assert.rejects(part(0, one, sha(two)), is('VALIDATION_FAILED', 'DAMAGED_PART'));
    await assert.rejects(part(0, two), is('VALIDATION_FAILED', 'WRONG_PART'));
    await Promise.all([part(0, one), part(0, one)]);
    await assert.rejects(
      media.complete(a.principal, id),
      is('STATE_CONFLICT', 'UPLOAD_INCOMPLETE'),
    );
    // The answer was lost: the client asks where to continue.
    assert.equal((await media.status(a.principal, id)).receivedParts, 1);
    assert.equal((await part(0, one)).receivedParts, 1);
    await part(1, two);
    await Promise.all([media.complete(a.principal, id), media.complete(a.principal, id)]);
    assert.equal((await settled(a, id)).state, 'ready');
    assert.equal((await media.complete(a.principal, id)).state, 'ready');

    const message = { clientMessageId: randomUUID(), uploadIds: [id], caption: 'x' };
    const sent = await Promise.all(
      [1, 2, 3].map(() => media.send(a.principal, conversation.id, message)),
    );
    assert.equal(new Set(sent.map((result) => result.message.id)).size, 1);
    assert.equal(sent.filter((result) => result.created).length, 1);
    assert.equal((await objectsOf(sent[0].message.id)).length, 1);
    await assert.rejects(post(a, conversation, [id]), is('STATE_CONFLICT', 'UPLOAD_USED'));
    await assert.rejects(media.cancel(a.principal, id), is('STATE_CONFLICT', 'UPLOAD_USED'));
  });

  test('outsiders, the other member before sending, and a block get nothing', async () => {
    const { a, b, outsider, conversation } = await people();
    const text = Buffer.from('private words');
    const upload = await ready(a, conversation, 'FILE', 'a.txt', text);
    const gone = is('NOT_FOUND');
    for (const other of [b, outsider]) {
      await assert.rejects(media.status(other.principal, upload.id), gone);
      await assert.rejects(media.cancel(other.principal, upload.id), gone);
      await assert.rejects(media.complete(other.principal, upload.id), gone);
      await assert.rejects(media.part(other.principal, upload.id, 0, sha(text), text), gone);
    }
    await assert.rejects(post(b, conversation, [upload.id]), gone);
    await assert.rejects(begin(outsider, conversation, 'FILE', 'a.txt', text), gone);
    // An upload belongs to the conversation it was made for.
    const elsewhere = await messenger.openPrivate(a.principal, outsider.principal.accountId);
    await assert.rejects(post(a, elsewhere, [upload.id]), gone);

    const { message } = await post(a, conversation, [upload.id]);
    const [attachment] = message.attachments;
    const read = (who, messageId = message.id, id = attachment.id) =>
      media.file(who.principal, messageId, id, 'content');
    await assert.rejects(read(outsider), gone);
    await assert.rejects(read(b, message.id, randomUUID()), gone);
    // Another message's id does not open this attachment.
    const other = await messenger.send(b.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'hi',
    });
    await assert.rejects(read(b, other.message.id), gone);
    await assert.rejects(media.file(b.principal, message.id, attachment.id, 'thumbnail'), gone);
    await assert.rejects(
      media.gallery(outsider.principal, conversation.id, { type: 'files' }),
      gone,
    );

    await messenger.setBlock(b.principal, a.principal.accountId, true);
    const cannot = is('FORBIDDEN', 'CANNOT_MESSAGE');
    await assert.rejects(begin(a, conversation, 'FILE', 'b.txt', text), cannot);
    await assert.rejects(begin(b, conversation, 'FILE', 'b.txt', text), cannot);
    await messenger.setBlock(b.principal, a.principal.accountId, false);
    const late = await ready(a, conversation, 'FILE', 'c.txt', text);
    await messenger.setBlock(b.principal, a.principal.accountId, true);
    await assert.rejects(post(a, conversation, [late.id]), cannot);
  });

  test('forwarded files outlive the original; the last reference takes the bytes with it', async () => {
    const { a, b, outsider, conversation } = await people();
    const text = Buffer.from('shared bytes');
    const uploads = [
      await ready(a, conversation, 'FILE', 'one.txt', text),
      await ready(a, conversation, 'FILE', 'two.txt', text),
    ];
    const { message } = await post(
      a,
      conversation,
      uploads.map((u) => u.id),
      { caption: 'caption' },
    );
    const target = await messenger.openPrivate(b.principal, outsider.principal.accountId);
    const clientMessageId = randomUUID();
    const forward = () =>
      interactions.forward(b.principal, {
        messages: [{ messageId: message.id, clientMessageId }],
        conversationIds: [target.id],
      });
    const [{ messages }] = (await forward()).results;
    assert.equal((await forward()).results[0].messages[0].id, messages[0].id);
    const [copy] = messages;
    assert.deepEqual(
      [copy.kind, copy.text, copy.forwardHops, copy.attachments.map((x) => x.name)],
      ['media', 'caption', 1, ['one.txt', 'two.txt']],
    );
    assert.ok(!JSON.stringify(copy).includes(message.id));
    assert.ok(!JSON.stringify(copy).includes(a.principal.accountId));
    assert.notEqual(copy.attachments[0].id, message.attachments[0].id);
    const objects = await objectsOf(message.id);
    assert.deepEqual((await objectsOf(copy.id)).sort(), [...objects].sort(), 'no bytes copied');

    await messenger.remove(a.principal, [message.id], 'everyone');
    await assert.rejects(
      media.file(b.principal, message.id, message.attachments[0].id, 'content'),
      is('NOT_FOUND'),
    );
    assert.ok((await bytesOf(outsider, copy)).data.equals(text));
    await messenger.remove(b.principal, [copy.id], 'everyone');
    for (let i = 0; i < 100 && objects.some(stored); i++) await sleep(20);
    assert.ok(!objects.some(stored));
    const { rows } = await admin.query(
      'SELECT state, wrapped_key FROM messenger.media_object WHERE id = ANY($1)',
      [objects],
    );
    assert.deepEqual(rows, Array(2).fill({ state: 'DELETED', wrapped_key: null }));
  });

  test('forwarding while the original is deleted: the file stays or nothing was sent', async () => {
    const { a, b, outsider, conversation } = await people();
    const target = await messenger.openPrivate(b.principal, outsider.principal.accountId);
    for (let round = 0; round < 8; round++) {
      const text = Buffer.from(`round ${round}`);
      const upload = await ready(a, conversation, 'FILE', 'r.txt', text);
      const { message } = await post(a, conversation, [upload.id]);
      const [forwarded] = await Promise.allSettled([
        interactions.forward(b.principal, {
          messages: [{ messageId: message.id, clientMessageId: randomUUID() }],
          conversationIds: [target.id],
        }),
        messenger.remove(a.principal, [message.id], 'everyone'),
      ]);
      const result = forwarded.status === 'fulfilled' ? forwarded.value.results[0] : null;
      if (result?.ok) assert.ok((await bytesOf(outsider, result.messages[0])).data.equals(text));
    }
  });

  test('a voice message is forwarded as its own copy', async () => {
    const { a, b, outsider, conversation } = await people();
    const audio = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(500, 9)]);
    const { message } = await messenger.sendVoice(a.principal, conversation.id, {
      clientMessageId: randomUUID(),
      durationMs: 1200,
      waveform: Buffer.from([1, 2, 3]).toString('base64url'),
      contentType: 'audio/webm',
      audio,
    });
    const target = await messenger.openPrivate(b.principal, outsider.principal.accountId);
    const input = {
      messages: [{ messageId: message.id, clientMessageId: randomUUID() }],
      conversationIds: [target.id],
    };
    const [{ messages }] = (await interactions.forward(b.principal, input)).results;
    assert.equal(
      (await interactions.forward(b.principal, input)).results[0].messages[0].id,
      messages[0].id,
    );
    assert.deepEqual([messages[0].kind, messages[0].forwardHops], ['voice', 1]);
    assert.deepEqual(messages[0].voice, message.voice);
    await messenger.remove(a.principal, [message.id], 'everyone');
    assert.ok((await messenger.voiceAudio(outsider.principal, messages[0].id)).data.equals(audio));
  });

  test('replies, reactions, pins, caption edits and caption search work on media', async () => {
    const { a, b, conversation } = await people();
    const word = `կապույտ${unique()}`;
    const upload = await ready(a, conversation, 'IMAGE', 'a.jpg', await jpeg());
    const { message } = await post(a, conversation, [upload.id], { caption: word });
    const reply = await messenger.send(b.principal, conversation.id, {
      clientMessageId: randomUUID(),
      text: 'nice',
      replyToMessageId: message.id,
    });
    assert.equal(reply.message.reply.kind, 'media');
    assert.equal(reply.message.reply.excerpt, word);
    assert.equal(reply.message.reply.attachment.kind, 'image');
    const reacted = await interactions.react(b.principal, message.id, '👍');
    assert.equal(reacted.message.attachments.length, 1);
    await interactions.pin(b.principal, message.id, true);
    const pins = await interactions.pins(a.principal, conversation.id);
    assert.equal(pins.items[0].message.attachments[0].name, 'a.jpg');
    const edited = await messenger.edit(a.principal, message.id, {
      text: `${word} երկնքի տակ`,
      expectedRevision: 1,
    });
    assert.equal(edited.attachments.length, 1);
    const found = await interactions.search(b.principal, { q: word });
    assert.deepEqual(
      found.items.map((item) => item.id),
      [message.id],
    );
    // An empty edit removes a caption but never empties a text message.
    const uncaptioned = await messenger.edit(a.principal, message.id, {
      text: '',
      expectedRevision: 2,
    });
    assert.ok(!uncaptioned.text);
    assert.equal(uncaptioned.attachments.length, 1);
    await assert.rejects(
      messenger.edit(b.principal, reply.message.id, { text: '', expectedRevision: 1 }),
      is('VALIDATION_FAILED'),
    );
    await messenger.remove(a.principal, [message.id], 'everyone');
    const after = (await messenger.history(b.principal, conversation.id, { limit: 10 })).items;
    assert.deepEqual([after[0].state, after[0].attachments], ['DELETED', []]);
    assert.equal(after[1].reply.attachment, null);
  });

  test('the gallery sorts, pages, searches, and follows deletions and clearing', async () => {
    const { a, b, conversation } = await people();
    const names = [];
    const messages = [];
    for (let i = 0; i < 5; i++) {
      const uploads = [];
      for (let j = 0; j < 9; j++) {
        // The account's rate limit is for people, not for this loop.
        if (j === 0) await redis.flushdb();
        const name = `file-${i}-${j}.txt`;
        names.push([i, j, name]);
        uploads.push((await ready(a, conversation, 'FILE', name, Buffer.from(name))).id);
      }
      messages.push((await post(a, conversation, uploads)).message);
    }
    const expected = [...names].sort((x, y) => y[0] - x[0] || x[1] - y[1]).map((x) => x[2]);
    const page = await media.gallery(b.principal, conversation.id, { type: 'files' });
    assert.equal(page.items.length, galleryLimits.items);
    const rest = await media.gallery(b.principal, conversation.id, {
      type: 'files',
      cursor: page.nextCursor,
    });
    assert.equal(rest.nextCursor, null);
    assert.deepEqual(
      [...page.items, ...rest.items].map((item) => item.attachment.name),
      expected,
    );
    const search = await media.gallery(b.principal, conversation.id, {
      type: 'files',
      q: 'FILE-3-',
    });
    assert.equal(search.items.length, 9);
    for (const type of ['photos', 'videos', 'audio', 'voice'])
      assert.deepEqual(await media.gallery(b.principal, conversation.id, { type }), {
        items: [],
        nextCursor: null,
      });
    await messenger.remove(a.principal, [messages[4].id], 'everyone');
    await messenger.remove(b.principal, [messages[3].id], 'me');
    const count = async (who) =>
      (await media.gallery(who.principal, conversation.id, { type: 'files' })).items.length;
    assert.deepEqual([await count(a), await count(b)], [36, 27]);
    await interactions.clear(b.principal, conversation.id);
    assert.deepEqual([await count(a), await count(b)], [36, 0]);
    await assert.rejects(
      media.file(b.principal, messages[0].id, messages[0].attachments[0].id, 'content'),
      is('NOT_FOUND'),
    );
  });

  test('audio files are their own kind with a real duration', async () => {
    const { a, b, conversation } = await people();
    const input = wav({ seconds: 2 });
    const upload = await ready(a, conversation, 'AUDIO', 'song.wav', input);
    assert.deepEqual(
      [upload.file.kind, upload.file.mimeType, upload.file.durationMs],
      ['audio', 'audio/wav', 2000],
    );
    const { message } = await post(a, conversation, [upload.id]);
    assert.equal(message.voice, null);
    const { items } = await media.gallery(b.principal, conversation.id, { type: 'audio' });
    assert.equal(items.length, 1);
  });

  test('abandoned uploads expire, crashes are finished, orphans are removed, limits hold', async () => {
    const { a, conversation } = await people();
    const text = Buffer.from('left behind');
    const half = (await begin(a, conversation, 'FILE', 'a.txt', text)).upload;
    await media.part(a.principal, half.id, 0, sha(text), text);
    const sent = await ready(a, conversation, 'FILE', 'b.txt', text);
    const { message } = await post(a, conversation, [sent.id]);
    const cancelled = (await begin(a, conversation, 'FILE', 'c.txt', text)).upload;
    await media.part(a.principal, cancelled.id, 0, sha(text), text);
    await media.cancel(a.principal, cancelled.id);
    await media.cancel(a.principal, cancelled.id);
    assert.ok(!stored(cancelled.id));
    await assert.rejects(
      media.part(a.principal, cancelled.id, 0, sha(text), text),
      is('STATE_CONFLICT', 'UPLOAD_CLOSED'),
    );

    // Left in the middle of processing by a crashed instance, with an expired lease.
    const crashed = (await begin(a, conversation, 'FILE', 'd.txt', text)).upload;
    await media.part(a.principal, crashed.id, 0, sha(text), text);
    await admin.query(
      `UPDATE messenger.media_object SET state = 'PROCESSING', scan_state = 'CLEAN', attempts = 1,
              claimed_until = now() - interval '1 second' WHERE id = $1`,
      [crashed.id],
    );
    media.kick();
    assert.equal((await settled(a, crashed.id)).state, 'ready');

    const orphan = randomUUID();
    await storage.create({ object: orphan, variant: 'original', part: 0 }, text);
    const later = new Date(Date.now() + 25 * 3_600_000);
    const swept = await media.sweep(later);
    assert.ok(swept.expired >= 2 && swept.orphans >= 1);
    assert.ok(!stored(orphan) && !stored(half.id) && !stored(crashed.id));
    assert.equal((await media.status(a.principal, half.id)).state, 'expired');
    assert.ok((await bytesOf(a, message)).data.equals(text), 'sent files never expire');

    const usual = media;
    media = make({ quotaBytes: 1000 });
    try {
      await assert.rejects(
        begin(a, conversation, 'FILE', 'e.txt', { length: 995 }),
        is('STATE_CONFLICT', 'STORAGE_FULL'),
      );
      const many = await Promise.allSettled(
        Array.from({ length: mediaLimits.openUploads + 5 }, () =>
          begin(a, conversation, 'FILE', 'f.txt', { length: 1 }),
        ),
      );
      assert.equal(
        many.filter((result) => result.status === 'fulfilled').length,
        mediaLimits.openUploads,
      );
    } finally {
      media = usual;
      messenger.mediaReleased = (ids) => void media.purge(ids);
    }
  });

  test('the HTTP answer is a safe download, with ranges and no caching', async () => {
    const { a, b, outsider, conversation } = await people();
    const text = Buffer.from('0123456789');
    const upload = await ready(a, conversation, 'FILE', 'Ձմեռ.txt', text);
    const { message } = await post(a, conversation, [upload.id]);
    const controller = new MessengerController(
      access,
      messenger,
      null,
      { kick: async () => {} },
      messenger.limits,
      interactions,
      null,
      media,
    );
    const get = async (who, range, variant = 'content') => {
      const { req } = http(who.token);
      if (range) req.headers.range = range;
      const headers = new Map();
      const chunks = [];
      const res = new Writable({
        write(chunk, _encoding, done) {
          chunks.push(chunk);
          done();
        },
      });
      Object.assign(res, {
        locals: {},
        statusCode: 200,
        setHeader: (name, value) => {
          headers.set(name.toLowerCase(), value);
          return res;
        },
        getHeader: (name) => headers.get(name.toLowerCase()),
        status: (code) => {
          res.statusCode = code;
          return res;
        },
      });
      await controller.attachment(req, res, message.id, message.attachments[0].id, variant, {});
      return { status: res.statusCode, headers, body: Buffer.concat(chunks).toString() };
    };
    const whole = await get(b);
    assert.deepEqual([whole.status, whole.body], [200, '0123456789']);
    assert.equal(whole.headers.get('content-type'), 'application/octet-stream');
    assert.equal(whole.headers.get('cache-control'), 'private, no-store');
    assert.match(whole.headers.get('content-disposition'), /^attachment; /);
    assert.match(whole.headers.get('content-security-policy'), /sandbox/);
    const part = await get(b, 'bytes=2-4');
    assert.deepEqual(
      [part.status, part.body, part.headers.get('content-range')],
      [206, '234', 'bytes 2-4/10'],
    );
    assert.equal((await get(b, 'bytes=50-')).status, 416);
    await assert.rejects(get(outsider), is('NOT_FOUND'));
    await assert.rejects(get(outsider, 'bytes=0-1'), is('NOT_FOUND'));
    await assert.rejects(get({ token: 'nobody' }), is('UNAUTHENTICATED'));
    await assert.rejects(get(b, undefined, '../content'), is('VALIDATION_FAILED'));
  });
});

describe('outbox leases (01.R.3)', () => {
  const lease = 300;
  const expired = () => sleep(lease + 100);
  const never = () => new Promise(() => {});

  /** A relay with its own sink, as one more API instance would have. */
  function worker(extra = {}) {
    const out = [];
    const errors = [];
    const sink = {
      toAccount: (accountId, event, payload) => out.push({ accountId, event, payload }),
    };
    Object.assign(sink, extra);
    const relay = new OutboxRelay(store, messenger, sink, (e) => errors.push(e), null, lease);
    return { relay, out, errors, sink };
  }
  async function drain() {
    const { relay } = worker();
    await admin.query(
      'UPDATE messenger.outbox_event SET published_at = now() WHERE published_at IS NULL',
    );
    await relay.flush();
  }
  async function chat() {
    const a = await user();
    const b = await user();
    const { id } = await messenger.openPrivate(a.principal, b.principal.accountId);
    await drain();
    return { a, b, id };
  }
  const say = async (who, id, text) =>
    (await messenger.send(who.principal, id, { clientMessageId: randomUUID(), text })).message;
  const pending = async () =>
    (
      await admin.query(
        'SELECT id, type, claimed_until FROM messenger.outbox_event WHERE published_at IS NULL ORDER BY created_at',
      )
    ).rows;
  const created = (out, messageId) =>
    out.filter((e) => e.event === 'message.created' && e.payload.message.id === messageId);
  /** Waits until something is under a claim. */
  async function claimed() {
    for (let n = 0; n < 100; n++) {
      if ((await pending()).some((row) => row.claimed_until)) return;
      await sleep(5);
    }
    throw new Error('nothing was claimed');
  }

  test('a relay that dies right after the claim, or before publishing, loses nothing', async () => {
    for (const die of [
      (relay) => void relay.claim(50),
      (relay) => {
        relay.publishRow = never;
        void relay.flush();
      },
    ]) {
      const { a, id } = await chat();
      const message = await say(a, id, 'survives');
      const dead = worker();
      die(dead.relay);
      await claimed();
      const next = worker(); // a restarted process
      assert.equal(await next.relay.flush(), 0, 'the lease is still held');
      assert.equal(next.out.length, 0);
      await expired();
      while ((await next.relay.flush()) > 0);
      assert.equal(created(next.out, message.id).length, 2);
      assert.equal(created(dead.out, message.id).length, 0);
      assert.equal((await pending()).length, 0);
    }
  });

  test('dying after publishing but before completing publishes again, never loses', async () => {
    const { a, id } = await chat();
    const message = await say(a, id, 'twice');
    const dead = worker({ confirm: never });
    void dead.relay.flush();
    await claimed();
    await sleep(100);
    assert.equal(created(dead.out, message.id).length, 2);
    assert.ok((await pending()).length > 0, 'not marked before the transport confirmed');
    await expired();
    const next = worker();
    while ((await next.relay.flush()) > 0);
    assert.equal(created(next.out, message.id).length, 2, 'the duplicate clients de-duplicate');
    assert.equal((await pending()).length, 0);
  });

  test('a transport that is down or does not confirm keeps the events pending', async () => {
    const { a, id } = await chat();
    const message = await say(a, id, 'held');
    let up = false;
    let confirms = false;
    const one = worker({
      ready: () => up,
      confirm: async () => {
        if (!confirms) throw new Error('no reply');
      },
    });
    assert.equal(await one.relay.flush(), 0);
    assert.ok(
      (await pending()).every((row) => row.claimed_until === null),
      'nothing claimed',
    );
    up = true;
    assert.equal(await one.relay.flush(), 0);
    assert.equal(one.errors.length, 1);
    assert.ok((await pending()).length > 0);
    confirms = true;
    await expired();
    while ((await one.relay.flush()) > 0);
    assert.equal((await pending()).length, 0);
    assert.equal(created(one.out, message.id).length, 4);
  });

  test('concurrent relays publish every event once between them', async () => {
    const { a, b, id } = await chat();
    const messages = [];
    for (let n = 0; n < 15; n++) messages.push(await say(n % 2 ? a : b, id, `m${n}`));
    const workers = Array.from({ length: 4 }, () => worker());
    await Promise.all(
      workers.map(async ({ relay }) => {
        while ((await relay.flush(3)) > 0);
      }),
    );
    const all = workers.flatMap((w) => w.out);
    for (const message of messages) assert.equal(created(all, message.id).length, 2);
    assert.equal((await pending()).length, 0);
    assert.deepEqual(
      workers.flatMap((w) => w.errors),
      [],
    );
  });

  test('a stale relay cannot complete a claim another relay has taken over', async () => {
    const { a, id } = await chat();
    await say(a, id, 'fenced');
    let finishFirst;
    let finishSecond;
    const first = worker({ confirm: () => new Promise((done) => (finishFirst = done)) });
    const second = worker({ confirm: () => new Promise((done) => (finishSecond = done)) });
    const stale = first.relay.flush();
    while (!finishFirst) await sleep(5);
    await expired();
    const current = second.relay.flush();
    while (!finishSecond) await sleep(5);
    const before = await pending();
    finishFirst();
    assert.equal(await stale, 0, 'the old token completes nothing');
    assert.deepEqual(await pending(), before, 'and changes nothing');
    finishSecond();
    assert.ok((await current) > 0);
    assert.equal((await pending()).length, 0);
  });

  test('a stalled relay leaves what was reassigned; a slow one keeps renewing', async () => {
    const { a, id } = await chat();
    const messages = [];
    for (let n = 0; n < 4; n++) messages.push(await say(a, id, `s${n}`));
    // Stalls longer than the lease inside its first event.
    const stalled = worker();
    const other = worker();
    const publish = stalled.relay.publishRow.bind(stalled.relay);
    let taken = false;
    stalled.relay.publishRow = async (row) => {
      if (!taken) {
        taken = true;
        await expired();
        while ((await other.relay.flush()) > 0);
      }
      return publish(row);
    };
    assert.equal(await stalled.relay.flush(), 0);
    for (const message of messages) assert.equal(created(other.out, message.id).length, 2);
    assert.ok(stalled.out.length <= 2, 'only the event already in hand');
    assert.equal((await pending()).length, 0);

    // Slow, but never longer than a third of the lease per event: nobody takes anything.
    for (let n = 4; n < 10; n++) messages.push(await say(a, id, `s${n}`));
    const slow = worker();
    const rival = worker();
    const step = slow.relay.publishRow.bind(slow.relay);
    slow.relay.publishRow = async (row) => {
      await sleep(lease / 2.5);
      assert.equal(await rival.relay.flush(), 0);
      return step(row);
    };
    while ((await slow.relay.flush()) > 0);
    assert.equal(rival.out.length, 0);
    for (const message of messages.slice(4)) assert.equal(created(slow.out, message.id).length, 2);
    assert.equal((await pending()).length, 0);
  });

  test('a retry checks permissions as they are then, not as they were', async () => {
    const { a, b, id } = await chat();
    const hidden = await say(a, id, 'hidden before the retry');
    const gone = await say(a, id, 'deleted before the retry');
    await messenger.setBlock(a.principal, b.principal.accountId, true);
    await worker().relay.claim(50); // claimed, then the process died
    await messenger.setBlock(a.principal, b.principal.accountId, false);
    await messenger.remove(b.principal, [hidden.id], 'me');
    await messenger.remove(a.principal, [gone.id], 'everyone');
    await expired();
    const calls = [];
    const next = worker({ blockChanged: (ids, blocked) => void calls.push(blocked) });
    while ((await next.relay.flush()) > 0);
    assert.deepEqual(
      created(next.out, hidden.id).map((e) => e.accountId),
      [a.principal.accountId],
    );
    for (const event of created(next.out, gone.id)) assert.equal(event.payload.message.text, null);
    const blocks = next.out.filter((e) => e.event === 'block.changed');
    assert.ok(blocks.length >= 1);
    for (const event of blocks) assert.equal(event.payload.blocked, false, 'no stale block');
    assert.ok(calls.length >= 1 && calls.every((blocked) => blocked === false), 'no call is ended');
  });

  test('a failing event is kept, backed off, and does not hold up the others', async () => {
    const other = await chat();
    const { a, b } = await chat();
    await messenger.setBlock(a.principal, b.principal.accountId, true);
    let works = false;
    const one = worker({
      blockChanged: async () => {
        if (!works) throw new Error('call store unavailable');
      },
    });
    const sent = await say(other.a, other.id, 'not held up');
    while ((await one.relay.flush()) > 0);
    assert.equal(created(one.out, sent.id).length, 2);
    const left = await pending();
    assert.ok(left.length > 0 && left.every((row) => row.type === 'block.changed'));
    assert.ok(one.errors.length > 0);
    works = true;
    await expired();
    while ((await one.relay.flush()) > 0);
    assert.equal((await pending()).length, 0);
  });
});

describe('platform blocking (Option C)', () => {
  const { MessengerBlockingSource } = require('../dist/messenger/blocking-source.js');
  const { FeedService } = require('../dist/feed/service.js');
  const { FeedRepository } = require('../dist/feed/repository.js');
  const { FeedPrivacy } = require('../dist/feed/privacy.js');
  const signal = new globalThis.AbortController().signal;
  const id = (person) => person.principal.accountId;
  const source = () => new MessengerBlockingSource(store, access);
  const block = (who, whom) => messenger.setBlock(who.principal, id(whom), true);
  const unblock = (who, whom) => messenger.setBlock(who.principal, id(whom), false);
  const states = async (viewer, people) => {
    const answer = await source().blockStates(
      { viewer: id(viewer), candidates: people.map(id) },
      signal,
    );
    assert.equal(answer.kind, 'answer');
    return answer.results.map((result) => result.state);
  };
  const revision = (person) => source().currentRevision(id(person));
  const count = async (person) => Number((await revision(person)).split(':')[1]);

  async function chat() {
    const a = await user();
    const b = await user();
    const conversation = await messenger.openPrivate(a.principal, id(b));
    return { a, b, conversation: conversation.id };
  }
  const say = (who, conversation, text, clientMessageId = randomUUID()) =>
    messenger.send(who.principal, conversation, { clientMessageId, text });
  const stored = async (conversation) =>
    Number(
      (
        await admin.query(
          'SELECT count(*)::int n FROM messenger.message WHERE conversation_id = $1',
          [conversation],
        )
      ).rows[0].n,
    );
  /** True while the promise has neither resolved nor rejected. */
  async function pending(promise, ms = 250) {
    const marker = Symbol('pending');
    return (
      (await Promise.race([
        promise.then(
          () => null,
          () => null,
        ),
        sleep(ms).then(() => marker),
      ])) === marker
    );
  }
  /** A second connection that holds a transaction open, as a concurrent request would. */
  async function holding(statements, run) {
    const other = new pg.Client({
      connectionString: `postgresql://127.0.0.1:${dbPort}/meduzellar_test`,
    });
    await other.connect();
    try {
      await other.query('BEGIN');
      for (const [text, values] of statements) await other.query(text, values);
      return await run(() => other.query('COMMIT'));
    } finally {
      await other.end();
    }
  }
  const lockProfiles = (mode, a, b) => [
    `SELECT account_id FROM messenger.profile WHERE account_id IN ($1, $2)
      ORDER BY account_id FOR ${mode}`,
    [id(a), id(b)],
  ];

  test('the source reads forward, reverse and mutual blocks from the one block table', async () => {
    const [me, forward, reverse, both, clear] = [
      await user(),
      await user(),
      await user(),
      await user(),
      await user(),
    ];
    const people = [forward, reverse, both, clear];
    await block(me, forward);
    await block(reverse, me);
    await block(me, both);
    await block(both, me);
    assert.deepEqual(await states(me, people), ['blocked', 'blocked', 'blocked', 'not-blocked']);
    // Removing my own block leaves the other person's block in force.
    await unblock(me, both);
    assert.deepEqual(await states(me, [both]), ['blocked']);
    assert.deepEqual(await states(both, [me]), ['blocked']);
    await unblock(both, me);
    assert.deepEqual(await states(me, [both]), ['not-blocked']);

    const unknown = await source().blockStates(
      { viewer: id(me), candidates: [randomUUID()] },
      signal,
    );
    assert.equal(unknown.results[0].state, 'unknown');
    const many = Array.from({ length: 101 }, () => randomUUID());
    assert.deepEqual(await source().blockStates({ viewer: id(me), candidates: many }, signal), {
      kind: 'unavailable',
    });
    const full = await source().blockStates(
      { viewer: id(me), candidates: many.slice(0, 100) },
      signal,
    );
    assert.equal(full.results.length, 100);
  });

  test('a block change raises the revision of both people and of nobody else', async () => {
    const [a, b, c] = [await user(), await user(), await user()];
    const read = async () => [await count(a), await count(b), await count(c)];
    assert.deepEqual(await read(), [0, 0, 0]);
    await block(a, b);
    assert.deepEqual(await read(), [1, 1, 0]);
    await block(a, b); // a duplicate request changes nothing
    assert.deepEqual(await read(), [1, 1, 0]);
    await unblock(a, b);
    assert.deepEqual(await read(), [2, 2, 0]);
    await unblock(a, b);
    assert.deepEqual(await read(), [2, 2, 0]);
    assert.notEqual(await revision(a), await revision(b), 'a revision belongs to one viewer');

    // A change that rolls back leaves no trace.
    await assert.rejects(
      store.tx(async (tx) => {
        await tx.messengerBlock.create({
          data: { blockerAccountId: id(a), blockedAccountId: id(b) },
        });
        throw new Error('rolled back');
      }),
    );
    assert.deepEqual(await read(), [2, 2, 0]);
    assert.deepEqual(await states(a, [b]), ['not-blocked']);

    // Concurrent mutations from several sessions, in both directions.
    await Promise.all([block(a, b), block(a, b), block(b, a), block(b, a), block(a, c)]);
    assert.deepEqual(await read(), [5, 4, 1]);
    await Promise.all([unblock(a, b), unblock(a, b), unblock(b, a), unblock(a, c)]);
    assert.deepEqual(await read(), [8, 6, 2]);

    // The runtime role reads the counters and cannot rewrite them.
    await assert.rejects(
      store.read((client) => client.$executeRaw`UPDATE messenger.block_revision SET revision = 1`),
    );
  });

  test('a block that is being committed makes a send, a new chat and a call wait, then refuse', async () => {
    const { a, b, conversation } = await chat();
    const stranger = await user();
    const blockRow = (who, whom) => [
      'INSERT INTO messenger.block (blocker_account_id, blocked_account_id) VALUES ($1, $2)',
      [id(who), id(whom)],
    ];
    await holding([lockProfiles('UPDATE', a, b), blockRow(b, a)], async (commit) => {
      const sending = say(a, conversation, 'too late');
      assert.ok(await pending(sending), 'the send waits for the block to finish');
      await commit();
      await assert.rejects(sending, is('FORBIDDEN', 'CANNOT_MESSAGE'));
    });
    assert.equal(await stored(conversation), 0);

    await holding([lockProfiles('UPDATE', a, stranger), blockRow(stranger, a)], async (commit) => {
      const opening = messenger.openPrivate(a.principal, id(stranger));
      assert.ok(await pending(opening));
      await commit();
      await assert.rejects(opening, is('FORBIDDEN', 'CANNOT_MESSAGE'));
    });
    const opened = await admin.query(
      'SELECT count(*)::int n FROM messenger.conversation WHERE pair_key = $1',
      [[id(a), id(stranger)].sort().join(':')],
    );
    assert.equal(opened.rows[0].n, 0, 'no conversation was created');
  });

  test('a send that got there first is kept, and the block waits for it', async () => {
    const { a, b, conversation } = await chat();
    await holding([lockProfiles('SHARE', a, b)], async (commit) => {
      // Two writers of the same pair do not wait for each other.
      await say(a, conversation, 'first');
      const blocking = block(b, a);
      assert.ok(await pending(blocking), 'the block waits for writes in progress');
      await commit();
      await blocking;
    });
    await assert.rejects(say(a, conversation, 'second'), is('FORBIDDEN', 'CANNOT_MESSAGE'));
    assert.equal(await stored(conversation), 1);
  });

  test('a send waits for an unblock that is being committed, then succeeds', async () => {
    const { a, b, conversation } = await chat();
    await block(b, a);
    await holding(
      [
        lockProfiles('UPDATE', a, b),
        ['DELETE FROM messenger.block WHERE blocker_account_id = $1', [id(b)]],
      ],
      async (commit) => {
        const sending = say(a, conversation, 'after the unblock');
        assert.ok(await pending(sending));
        await commit();
        assert.equal((await sending).created, true);
      },
    );
  });

  test('sends from both people racing blocks end in a consistent state', async () => {
    const { a, b, conversation } = await chat();
    let accepted = 0;
    const attempt = (who, n) =>
      say(who, conversation, `race ${n}`).then(
        () => (accepted += 1),
        (error) => assert.equal(error.code, 'FORBIDDEN'),
      );
    for (let round = 0; round < 5; round++) {
      await Promise.all([attempt(a, 1), block(b, a), attempt(b, 2), block(a, b), attempt(a, 3)]);
      await assert.rejects(say(a, conversation, 'blocked'), is('FORBIDDEN', 'CANNOT_MESSAGE'));
      await Promise.all([unblock(b, a), unblock(a, b)]);
    }
    assert.equal(await stored(conversation), accepted);
  });

  test('a block keeps the history, the unread count and the answer to a retried send', async () => {
    const { a, b, conversation } = await chat();
    const clientMessageId = randomUUID();
    const first = await say(a, conversation, 'kept', clientMessageId);
    await say(a, conversation, 'also kept');
    const summary = async () => (await messenger.conversationFor(b.principal, conversation)).unread;
    assert.equal(await summary(), 2);
    await block(b, a);
    assert.equal(await summary(), 2);
    const history = await messenger.history(b.principal, conversation, { limit: 10 });
    assert.equal(history.items.length, 2);
    // The same request again is the stored message, not a new delivery.
    const retried = await say(a, conversation, 'kept', clientMessageId);
    assert.equal(retried.created, false);
    assert.equal(retried.message.id, first.message.id);
  });

  test('after a block both sides see the other offline, without learning who blocked', async () => {
    const { a, b } = await chat();
    const stranger = await user();
    const { gateway, emitted } = gatewayWith([]);
    await gateway.blockChanged([id(a), id(b)], true);
    await sleep(100);
    const offline = (to, about) => ({
      room: `account:${id(to)}`,
      event: 'presence.changed',
      payload: { accountId: id(about), online: false, lastSeenAt: null },
    });
    assert.deepEqual(emitted, [offline(a, b), offline(b, a)]);
    emitted.length = 0;
    await gateway.blockChanged([id(a), id(stranger)], true);
    await sleep(100);
    assert.deepEqual(emitted, [], 'people without a conversation are told nothing');
  });

  test('a block that lands while a call is being set up cancels it', async () => {
    const { a, b, conversation } = await chat();
    const racing = Object.create(messenger);
    racing.callParties = async (...args) => {
      const parties = await messenger.callParties(...args);
      await block(b, a);
      return parties;
    };
    const rung = [];
    const calls = new CallService(
      redis,
      store,
      racing,
      new MessengerLimits(redis),
      readCallsConfig({}, false),
    );
    calls.attach({
      toSocket: () => {},
      toCallSockets: (account, event) => rung.push(event),
      hasCallSockets: async () => true,
    });
    await assert.rejects(
      calls.invite(a.principal, 'socket-a', conversation),
      is('FORBIDDEN', 'CANNOT_MESSAGE'),
    );
    assert.ok(!rung.includes('call.incoming'), 'nobody is rung');
  });

  test('Feed hides a blocked person everywhere an author or a post is read', async () => {
    const a = await user({ name: 'Author A', intent: 'USER' });
    const b = await user({ name: 'Viewer B', intent: 'USER' });
    const c = await user({ name: 'Control C', intent: 'USER' });
    const everyone = [a, b, c].map(id);
    const actor = (person) => ({ kind: 'active', intent: 'USER', accountId: id(person) });
    // Test-only: no Relationships service exists yet to say who may see whom.
    const relationships = {
      eligible: async () => ({
        publicAuthors: everyone,
        connections: [],
        following: [],
        offices: [],
        followedOffices: [],
        memberships: [],
        blockedPeople: [],
        blockedOffices: [],
      }),
    };
    const feed = new FeedService(
      new FeedRepository(database),
      relationships,
      {},
      undefined,
      new FeedPrivacy(relationships, access, source()),
    );
    const publish = (person, text, extra = {}) =>
      feed.publish(actor(person), {
        text,
        visibility: 'Public',
        requestId: randomUUID(),
        ...extra,
      });
    const word = `needle${unique()}`;
    const post = await publish(a, `${word} from A`);
    const shared = await publish(c, `${word} C shares A`, { originalId: post.id });
    const list = async (who) => (await feed.read(actor(who), null)).items;
    const found = async (who) =>
      (await feed.read(actor(who), null, undefined, false, { search: word })).items.map(
        (item) => item.id,
      );
    const notFound = (error) => error.code === 'NOT_FOUND';
    const original = async (who) =>
      (await list(who)).find((item) => item.id === shared.id).original;

    assert.ok((await found(b)).includes(post.id));
    assert.equal((await original(b)).id, post.id);
    assert.deepEqual(await feed.mediaList(actor(b), post.id), []);

    for (const [blocker, blocked] of [
      [a, b],
      [b, a],
    ]) {
      await block(blocker, blocked);
      assert.ok(!(await list(b)).some((item) => item.id === post.id), 'listing');
      assert.ok(!(await found(b)).includes(post.id), 'search');
      assert.equal(await original(b), null, 'a shared reference');
      await assert.rejects(feed.read(actor(b), post.id), notFound, 'direct read');
      await assert.rejects(feed.mediaList(actor(b), post.id), notFound, 'media');
      await assert.rejects(
        feed.query(actor(b), post.id, { action: 'permissions' }),
        notFound,
        'engagement',
      );
      await assert.rejects(
        feed.execute(actor(b), post.id, { action: 'reaction', kind: 'LIKE' }),
        notFound,
        'reaction',
      );
      // The other direction holds too, and the third person still sees both.
      assert.ok(!(await list(a)).some((item) => item.author.id === id(b)));
      assert.ok((await found(c)).includes(post.id));
      await unblock(blocker, blocked);
      assert.ok((await found(b)).includes(post.id), 'visible again after unblock');
    }
  });

  test('the application wires Feed to the authoritative source', async () => {
    const { NestFactory } = require('@nestjs/core');
    const { AppModule } = require('../dist/app.module.js');
    const { BLOCKING_SOURCE } = require('../dist/contracts/blocking.js');
    const app = await NestFactory.createApplicationContext(
      AppModule.create(identityConfig, undefined, true),
      { logger: false, abortOnError: false },
    );
    try {
      const wired = app.get(BLOCKING_SOURCE, { strict: false });
      assert.ok(wired instanceof MessengerBlockingSource);
      const { FeedService: Service } = require('../dist/feed/service.js');
      assert.ok(app.get(Service, { strict: false }));
    } finally {
      await app.close();
    }
  });
});

describe('relationships, restrictions and receipts (Phase 02.1 + 04)', () => {
  const { MessengerBlockingSource } = require('../dist/messenger/blocking-source.js');
  const { RelationshipService } = require('../dist/professional-network/relationships.service.js');
  const { NetworkAudience } = require('../dist/feed/audience.js');
  const { NetworkCandidateAccess } = require('../dist/feed/candidate-provider.js');
  const { prepareCandidateWindow } = require('../dist/feed/candidate-access.js');
  const { FeedService } = require('../dist/feed/service.js');
  const { FeedRepository } = require('../dist/feed/repository.js');
  const { FeedPrivacy } = require('../dist/feed/privacy.js');
  const { FeedNotifications } = require('../dist/feed/notifications.js');
  // The controller's own schema, which fills a command's defaults.
  const { write } = require('../dist/feed/operations.js');

  const id = (person) => person.principal.accountId;
  const actor = (person) => ({ kind: 'active', intent: 'USER', accountId: id(person) });
  const person = () => user({ intent: 'USER' });
  let network;
  const relationshipLimits = new RateLimits(Buffer.from('d4'.repeat(32), 'hex'), undefined);
  before(() => {
    network = new RelationshipService(database, access, relationshipLimits);
  });
  const block = (who, whom) => messenger.setBlock(who.principal, id(whom), true);
  const unblock = (who, whom) => messenger.setBlock(who.principal, id(whom), false);
  const restrict = (who, whom) => messenger.setRestriction(who.principal, id(whom), true);
  const unrestrict = (who, whom) => messenger.setRestriction(who.principal, id(whom), false);
  const status = async (who, whom) => (await network.statuses(id(who), [id(whom)]))[0];
  const nothing = (whom) => ({
    accountId: id(whom),
    following: false,
    followedBy: false,
    connection: 'none',
  });
  const connect = async (a, b) => {
    await network.requestConnection(id(a), id(b));
    await network.acceptRequest(id(b), id(a));
  };
  /** Active rows of the pair, straight from the tables. */
  const active = async (a, b) =>
    Number(
      (
        await admin.query(
          `SELECT (SELECT count(*) FROM professional_network.follow WHERE ended_at IS NULL
                    AND follower_id = ANY($1) AND followee_id = ANY($1))
                + (SELECT count(*) FROM professional_network.connection WHERE ended_at IS NULL
                    AND low_id = ANY($1) AND high_id = ANY($1))
                + (SELECT count(*) FROM professional_network.connection_request
                    WHERE state = 'PENDING' AND requester_id = ANY($1) AND recipient_id = ANY($1)) AS n`,
          [[id(a), id(b)]],
        )
      ).rows[0].n,
    );
  async function session(run) {
    const other = new pg.Client({
      connectionString: `postgresql://127.0.0.1:${dbPort}/meduzellar_test`,
    });
    await other.connect();
    try {
      return await run(other);
    } finally {
      await other.end();
    }
  }
  async function pending(promise, ms = 300) {
    const marker = Symbol('pending');
    const settled = promise.then(
      () => null,
      () => null,
    );
    return (await Promise.race([settled, sleep(ms).then(() => marker)])) === marker;
  }
  const forbidden = is('FORBIDDEN');
  const closed = is('FORBIDDEN', 'CANNOT_MESSAGE');

  test('follow and unfollow are directed, idempotent and bound to the actor', async () => {
    const [a, b, c] = [await person(), await person(), await person()];
    await network.follow(id(a), id(b));
    await network.follow(id(a), id(b));
    assert.equal(await active(a, b), 1);
    assert.equal((await status(a, b)).following, true);
    assert.equal((await status(b, a)).followedBy, true);
    assert.equal((await status(b, a)).following, false);
    assert.equal((await status(a, b)).connection, 'none', 'following is not connecting');
    // Someone else cannot end it: every write is the actor's own edge.
    await network.unfollow(id(c), id(b));
    await network.unfollow(id(b), id(a));
    assert.equal((await status(a, b)).following, true);
    assert.deepEqual(await status(c, a), nothing(a));
    await network.unfollow(id(a), id(b));
    await network.unfollow(id(a), id(b));
    assert.equal(await active(a, b), 0);
    await assert.rejects(network.follow(id(a), id(a)), is('VALIDATION_FAILED'));
    await assert.rejects(network.follow(id(a), randomUUID()), is('NOT_FOUND'));
    await assert.rejects(
      network.statuses(
        id(a),
        Array.from({ length: 101 }, () => randomUUID()),
      ),
      is('VALIDATION_FAILED'),
    );
  });

  test('connection requests: duplicates, reverse, cancel, decline, accept, remove', async () => {
    const [a, b, c] = [await person(), await person(), await person()];
    assert.equal((await network.requestConnection(id(a), id(b))).connection, 'request-sent');
    assert.equal((await network.requestConnection(id(a), id(b))).connection, 'request-sent');
    assert.equal(await active(a, b), 1);
    // The other side is told to accept; nothing is accepted on their behalf.
    await assert.rejects(network.requestConnection(id(b), id(a)), is('STATE_CONFLICT'));
    await assert.rejects(network.acceptRequest(id(a), id(b)), is('NOT_FOUND'));
    await assert.rejects(network.acceptRequest(id(c), id(a)), is('NOT_FOUND'));
    await network.cancelRequest(id(b), id(a));
    assert.equal((await status(a, b)).connection, 'request-sent', 'only the sender cancels');
    assert.equal((await network.cancelRequest(id(a), id(b))).connection, 'none');
    await network.requestConnection(id(a), id(b));
    assert.equal((await network.declineRequest(id(b), id(a))).connection, 'none');

    await network.requestConnection(id(a), id(b));
    assert.deepEqual(await network.requests(id(b), 'incoming', null), {
      items: [{ accountId: id(a) }],
      nextCursor: null,
    });
    assert.deepEqual((await network.requests(id(c), 'incoming', null)).items, []);
    await network.acceptRequest(id(b), id(a));
    await network.acceptRequest(id(b), id(a));
    assert.deepEqual(await status(a, b), {
      accountId: id(b),
      following: true,
      followedBy: true,
      connection: 'connected',
    });
    assert.deepEqual((await network.connections(id(a), null)).items, [{ accountId: id(b) }]);
    await network.unfollow(id(a), id(b));
    assert.equal((await status(a, b)).connection, 'connected', 'unfollow keeps the connection');
    await network.removeConnection(id(a), id(b));
    assert.equal((await status(b, a)).connection, 'none');
    assert.equal((await status(b, a)).following, true, 'removal keeps the follows');
  });

  test('a block removes both follows, the connection and requests; unblock restores nothing', async () => {
    const [a, b, bystander] = [await person(), await person(), await person()];
    await connect(a, b);
    await network.follow(id(bystander), id(a));
    await block(a, b);
    assert.equal(await active(a, b), 0);
    assert.deepEqual(await status(a, b), nothing(b));
    assert.equal((await status(bystander, a)).following, true, 'others are untouched');
    const ended = await admin.query(
      `SELECT end_reason, count(*)::int n FROM professional_network.follow
        WHERE follower_id = ANY($1) AND followee_id = ANY($1) GROUP BY end_reason`,
      [[id(a), id(b)]],
    );
    assert.deepEqual(ended.rows, [{ end_reason: 'BLOCKED', n: 2 }], 'history is kept');
    for (const attempt of [
      () => network.follow(id(a), id(b)),
      () => network.follow(id(b), id(a)),
      () => network.requestConnection(id(b), id(a)),
      () => network.acceptRequest(id(a), id(b)),
    ])
      await assert.rejects(attempt(), forbidden);

    await block(b, a);
    await block(a, b);
    await unblock(a, b);
    await assert.rejects(network.follow(id(a), id(b)), forbidden, 'the reverse block holds');
    await unblock(b, a);
    assert.deepEqual(await status(a, b), nothing(b));
    assert.equal((await network.follow(id(a), id(b))).following, true);

    // A pending request is cancelled too, and stays cancelled.
    const c = await person();
    await network.requestConnection(id(a), id(c));
    await block(c, a);
    await unblock(c, a);
    assert.equal((await status(a, c)).connection, 'none');
  });

  test('a block that rolls back removes nothing', async () => {
    const [a, b] = [await person(), await person()];
    await connect(a, b);
    await session(async (other) => {
      await other.query('BEGIN');
      await other.query(
        'INSERT INTO messenger.block (blocker_account_id, blocked_account_id) VALUES ($1, $2)',
        [id(a), id(b)],
      );
      await other.query('ROLLBACK');
    });
    assert.equal((await status(a, b)).connection, 'connected');
    assert.equal(await active(a, b), 3);
  });

  test('a follow waits for a block in progress and is refused', async () => {
    const [a, b] = [await person(), await person()];
    await session(async (other) => {
      await other.query('BEGIN');
      await other.query(
        'INSERT INTO messenger.block (blocker_account_id, blocked_account_id) VALUES ($1, $2)',
        [id(b), id(a)],
      );
      const following = network.follow(id(a), id(b));
      following.catch(() => {});
      assert.ok(await pending(following));
      await other.query('COMMIT');
      await assert.rejects(following, forbidden);
    });
    assert.equal(await active(a, b), 0);
  });

  test('a block waits for a relationship write in progress and then removes it', async () => {
    const [a, b] = [await person(), await person()];
    await session(async (other) => {
      await other.query('BEGIN');
      await other.query('SELECT professional_network.lock_pair($1, $2)', [id(a), id(b)]);
      await other.query(
        `INSERT INTO professional_network.follow (id, follower_id, followee_id)
         VALUES ($1, $2, $3)`,
        [randomUUID(), id(a), id(b)],
      );
      const blocking = block(b, a);
      assert.ok(await pending(blocking));
      await other.query('COMMIT');
      await blocking;
    });
    assert.equal(await active(a, b), 0);
  });

  test('follow and accept racing a block never leave an active relationship', async () => {
    const [a, b] = [await person(), await person()];
    const tolerated = (error) => assert.ok(['FORBIDDEN', 'NOT_FOUND'].includes(error.code), error);
    for (let round = 0; round < 6; round++) {
      await network.requestConnection(id(a), id(b));
      await Promise.all([
        network.acceptRequest(id(b), id(a)).catch(tolerated),
        block(round % 2 ? a : b, round % 2 ? b : a),
        network.follow(id(a), id(b)).catch(tolerated),
        network.follow(id(b), id(a)).catch(tolerated),
      ]);
      assert.equal(await active(a, b), 0, `round ${round}`);
      await unblock(a, b);
      await unblock(b, a);
    }
  });

  test('the database itself refuses a relationship beside a block and protects the block', async () => {
    const [a, b] = [await person(), await person()];
    await block(a, b);
    await session(async (other) => {
      await other.query('SET ROLE mdz_api_professional_network');
      await assert.rejects(
        other.query(
          `INSERT INTO professional_network.follow (id, follower_id, followee_id)
           VALUES ($1, $2, $3)`,
          [randomUUID(), id(a), id(b)],
        ),
        { code: '23514' },
      );
      for (const denied of [
        'SELECT 1 FROM messenger.block',
        'DELETE FROM messenger.block',
        'SELECT messenger.pair_blocked(gen_random_uuid(), gen_random_uuid())',
        'DELETE FROM professional_network.follow',
        'SELECT professional_network.sever_pair(gen_random_uuid(), gen_random_uuid())',
        'UPDATE professional_network.relationship_revision SET revision = 1',
      ])
        await assert.rejects(other.query(denied), { code: '42501' }, denied);
    });
    await session(async (other) => {
      await other.query('SET ROLE mdz_api_messenger');
      for (const denied of [
        'SELECT 1 FROM professional_network.follow',
        'SELECT professional_network.sever_pair(gen_random_uuid(), gen_random_uuid())',
      ])
        await assert.rejects(other.query(denied), { code: '42501' }, denied);
    });
  });

  test('every relationship change raises both parties’ revision and nobody else’s', async () => {
    const [a, b, c] = [await person(), await person(), await person()];
    const revision = async (who) => Number((await network.revision(id(who))).split(':')[1]);
    let before = [await revision(a), await revision(b)];
    const other = await revision(c);
    for (const change of [
      () => network.follow(id(a), id(b)),
      () => network.unfollow(id(a), id(b)),
      () => network.requestConnection(id(a), id(b)),
      () => network.cancelRequest(id(a), id(b)),
      () => network.requestConnection(id(a), id(b)),
      () => network.declineRequest(id(b), id(a)),
      () => network.requestConnection(id(a), id(b)),
      () => network.acceptRequest(id(b), id(a)),
      () => network.removeConnection(id(a), id(b)),
      () => block(a, b),
    ]) {
      await change();
      const after = [await revision(a), await revision(b)];
      assert.ok(after[0] > before[0] && after[1] > before[1], String(change));
      before = after;
    }
    assert.equal(await revision(c), other);
  });

  test('blocking an Office account blocks that account only', async () => {
    const office = await user({ intent: 'OFFICE' });
    const [viewer, staff] = [await person(), await person()];
    await network.follow(id(viewer), id(staff));
    await network.follow(id(viewer), id(office));
    await block(viewer, office);
    assert.equal((await status(viewer, office)).following, false);
    assert.equal((await status(viewer, staff)).following, true);
    await block(office, viewer);
    await unblock(viewer, office);
    await assert.rejects(network.follow(id(viewer), id(office)), forbidden);
    assert.equal((await network.follow(id(staff), id(viewer))).following, true);
  });

  // ─── Restrict Messages ─────────────────────────────────────────────────────

  async function chat() {
    const [a, b] = [await person(), await person()];
    const conversation = await messenger.openPrivate(a.principal, id(b));
    return { a, b, conversation: conversation.id };
  }
  const say = (who, conversation, text = 'hello') =>
    messenger.send(who.principal, conversation, { clientMessageId: randomUUID(), text });
  const view = (who, conversation) => messenger.conversationFor(who.principal, conversation);

  test('a restriction stops messages, edits, reactions and calls both ways, and nothing else', async () => {
    const { a, b, conversation } = await chat();
    const mine = (await say(b, conversation)).message;
    await restrict(a, b);
    await restrict(a, b);
    await assert.rejects(say(a, conversation), closed);
    await assert.rejects(say(b, conversation), closed);
    await assert.rejects(
      messenger.edit(b.principal, mine.id, { text: 'changed', expectedRevision: 1 }),
      closed,
    );
    await assert.rejects(interactions.react(a.principal, mine.id, '👍'), closed);
    await assert.rejects(messenger.callParties(b.principal, conversation), closed);
    assert.equal(await messenger.typingTarget(id(b), conversation), null);
    assert.equal((await view(a, conversation)).restrictedByMe, true);
    assert.equal((await view(b, conversation)).restrictedByMe, false);
    assert.equal((await view(b, conversation)).canSend, false);
    assert.equal((await view(b, conversation)).blockedByMe, false);
    assert.equal(
      (await messenger.history(b.principal, conversation, { limit: 10 })).items.length,
      1,
    );
    // Not a block: Network relationships still work.
    assert.equal((await network.follow(id(b), id(a))).following, true);

    // Each removes only their own, and a block coming and going does not touch it.
    await restrict(b, a);
    await unrestrict(a, b);
    await assert.rejects(say(a, conversation), closed);
    await block(a, b);
    await unblock(a, b);
    await assert.rejects(say(a, conversation), closed);
    assert.deepEqual(await messenger.restrictedPeople(b.principal), [id(a)]);
    await unrestrict(b, a);
    assert.equal((await say(a, conversation)).created, true);
  });

  test('a send waits for a restriction being committed and is refused', async () => {
    const { a, b, conversation } = await chat();
    await session(async (other) => {
      await other.query('BEGIN');
      await other.query(
        `SELECT account_id FROM messenger.profile WHERE account_id IN ($1, $2)
          ORDER BY account_id FOR UPDATE`,
        [id(a), id(b)],
      );
      await other.query(
        `INSERT INTO messenger.restriction (restrictor_account_id, restricted_account_id)
         VALUES ($1, $2)`,
        [id(b), id(a)],
      );
      const sending = say(a, conversation);
      sending.catch(() => {});
      assert.ok(await pending(sending));
      await other.query('COMMIT');
      await assert.rejects(sending, closed);
    });
  });

  // ─── read receipts ─────────────────────────────────────────────────────────

  async function deliver() {
    const relay = new OutboxRelay(store, messenger, sink);
    while ((await relay.flush()) > 0);
  }
  const receiptsTo = (who) =>
    events.filter((e) => e.accountId === id(who) && e.event === 'receipt.updated');

  test('across a block nothing new is shown as seen, then or after the unblock', async () => {
    const { a, b, conversation } = await chat();
    await say(a, conversation, 'one');
    await say(a, conversation, 'two');
    await messenger.receipts(b.principal, conversation, { read: 1 });
    await block(a, b);
    const own = await messenger.receipts(b.principal, conversation, { read: 2 });
    assert.deepEqual([own.read, own.unread], [2, 0], 'private read state still moves');
    events.length = 0;
    await deliver();
    assert.equal(receiptsTo(a).length, 0, 'no delayed or new receipt crosses');
    assert.ok(receiptsTo(b).length > 0, 'the reader’s own devices are told');
    assert.equal((await view(a, conversation)).peerRead, 1, 'history stays');

    await unblock(a, b);
    await messenger.receipts(b.principal, conversation, { read: 2 });
    await deliver();
    assert.equal((await view(a, conversation)).peerRead, 1, 'no retroactive disclosure');
    await say(a, conversation, 'three');
    await messenger.receipts(b.principal, conversation, { read: 3 });
    assert.equal((await view(a, conversation)).peerRead, 3);
  });

  test('a receipt queued before a block is not delivered after it', async () => {
    const { a, b, conversation } = await chat();
    await say(a, conversation, 'one');
    await deliver();
    await messenger.receipts(b.principal, conversation, { read: 1 });
    await block(a, b);
    events.length = 0;
    await deliver();
    assert.equal(receiptsTo(a).length, 0);
  });

  // ─── Feed ──────────────────────────────────────────────────────────────────

  // The audience reads on the service's own repository, as the application wires it.
  function feedFor(wrap = (real) => real) {
    const repository = new FeedRepository(database);
    const real = new NetworkAudience(
      new NetworkCandidateAccess(
        access,
        network,
        new MessengerBlockingSource(store, access),
        repository,
      ),
    );
    const audience = wrap(real);
    if (audience !== real) audience.access = real.access;
    const privacy = new FeedPrivacy(audience, access, new MessengerBlockingSource(store, access));
    const service = new FeedService(repository, audience, {}, undefined, privacy);
    return { service, repository };
  }
  const publish = (feed, who, visibility, text = `post ${unique()}`) =>
    feed.publish(actor(who), { text, visibility, requestId: randomUUID() });
  const seen = async (feed, who, author) =>
    (await feed.read(actor(who), null, undefined, false, {})).items
      .filter((item) => item.author.id === id(author))
      .map((item) => item.visibility)
      .sort();
  const notFound = is('NOT_FOUND');
  const comment = (text) => write.parse({ action: 'comment', text, requestId: randomUUID() });

  test('Feed shows others’ posts by the real relationships, and a block takes them away', async () => {
    const [a, b] = [await person(), await person()];
    const { service: feed } = feedFor();
    const open = await publish(feed, a, 'Public');
    await publish(feed, a, 'Followers');
    const inner = await publish(feed, a, 'Connections');
    await publish(feed, a, 'Only Me');
    assert.deepEqual(await seen(feed, b, a), ['Public']);
    await assert.rejects(feed.read(actor(b), inner.id), notFound);
    await network.follow(id(b), id(a));
    assert.deepEqual(await seen(feed, b, a), ['Followers', 'Public']);
    await connect(a, b);
    assert.deepEqual(await seen(feed, b, a), ['Connections', 'Followers', 'Public']);
    await network.unfollow(id(b), id(a));
    assert.deepEqual(await seen(feed, b, a), ['Connections', 'Public']);

    await restrict(a, b);
    assert.deepEqual(
      await seen(feed, b, a),
      ['Connections', 'Public'],
      'restriction is not a block',
    );
    await block(b, a);
    assert.deepEqual(await seen(feed, b, a), []);
    for (const post of [open, inner]) {
      await assert.rejects(feed.read(actor(b), post.id), notFound);
      await assert.rejects(feed.mediaList(actor(b), post.id), notFound);
      // Every engagement, a poll vote included, passes the same gate.
      await assert.rejects(feed.execute(actor(b), post.id, comment('no')), notFound);
    }
    await unblock(b, a);
    assert.deepEqual(await seen(feed, b, a), ['Public'], 'the relationship is not restored');
  });

  test('a blocked person’s comments and reactions disappear for the other', async () => {
    const [host, viewer, other] = [await person(), await person(), await person()];
    const { service: feed } = feedFor();
    const post = await publish(feed, host, 'Public');
    await feed.execute(actor(other), post.id, comment('from the other'));
    await feed.execute(actor(other), post.id, { action: 'reaction', kind: 'LIKE' });
    const shown = async () =>
      JSON.stringify([
        await feed.query(actor(viewer), post.id, { action: 'comments' }),
        await feed.query(actor(viewer), post.id, { action: 'reactors' }),
      ]);
    assert.ok((await shown()).includes(id(other)));
    await block(viewer, other);
    assert.ok(!(await shown()).includes(id(other)));
  });

  test('cursor pages drop a blocked author and a change during a request is a conflict', async () => {
    const [a, b] = [await person(), await person()];
    const { service: feed } = feedFor();
    for (let n = 0; n < 12; n++) await publish(feed, a, 'Public');
    const first = await feed.read(actor(b), null);
    assert.ok(first.nextCursor);
    await block(a, b);
    const next = await feed.read(actor(b), null, first.nextCursor);
    assert.ok(!next.items.some((item) => item.author.id === id(a)));
    await unblock(a, b);

    // The concurrent writer is another request with its own connection.
    const elsewhere = new OwnerDatabaseService();
    const writer = new RelationshipService(elsewhere, access, relationshipLimits);
    const elsewhereRepository = new FeedRepository(elsewhere);
    const elsewhereAudience = new NetworkAudience(
      new NetworkCandidateAccess(
        access,
        writer,
        new MessengerBlockingSource(store, access),
        elsewhereRepository,
      ),
    );
    const other = new FeedService(
      elsewhereRepository,
      elsewhereAudience,
      {},
      undefined,
      new FeedPrivacy(elsewhereAudience, access, new MessengerBlockingSource(store, access)),
    );
    let calls = 0;
    const changing = feedFor((real) => ({
      eligible: async (viewer) => {
        if (++calls === 2) await writer.follow(viewer, id(a));
        return real.eligible(viewer);
      },
    })).service;
    await assert.rejects(changing.read(actor(b), null), is('STATE_CONFLICT'));

    // A newcomer in the window is not a change of access.
    let count = 0;
    const newcomer = await person();
    const growing = feedFor((real) => ({
      eligible: async (viewer) => {
        if (++count === 2) await publish(other, newcomer, 'Public');
        return real.eligible(viewer);
      },
    })).service;
    assert.ok((await growing.read(actor(b), null)).items.length);

    const failing = feedFor(() => ({
      eligible: async () => {
        throw new Error('down');
      },
    })).service;
    await assert.rejects(failing.read(actor(b), null), is('DEPENDENCY_UNAVAILABLE'));
    await elsewhere.onModuleDestroy();
  });

  test('a queued Feed notification is not shown once the two are blocked', async () => {
    const [a, b] = [await person(), await person()];
    const { service: feed, repository } = feedFor();
    const post = await publish(feed, a, 'Public');
    await feed.execute(actor(b), post.id, comment('noticed'));
    const notifications = new FeedNotifications(repository, feed);
    const { rows } = await admin.query(
      'SELECT id::text FROM professional_network.feed_event WHERE post_id = $1 AND recipient_id = $2',
      [post.id, id(a)],
    );
    const refs = rows.map((row) => ({ kind: 'post', id: row.id }));
    assert.ok((await notifications.prepare(actor(a), refs)).length > 0);
    await block(b, a);
    assert.deepEqual(await notifications.prepare(actor(a), refs), []);
    await block(a, b);
    await unblock(b, a);
    assert.deepEqual(await notifications.prepare(actor(a), refs), [], 'the reverse block holds');
  });

  test('candidate access answers from the real sources and refuses what it cannot', async () => {
    const [viewer, friend, blocked] = [await person(), await person(), await person()];
    const { service: feed } = feedFor();
    const posts = [await publish(feed, friend, 'Public'), await publish(feed, blocked, 'Public')];
    await network.follow(id(viewer), id(friend));
    await block(blocked, viewer);
    const provider = new NetworkCandidateAccess(
      access,
      network,
      new MessengerBlockingSource(store, access),
      new FeedRepository(database),
    );
    const request = {
      viewer: { accountId: id(viewer), sessionRef: viewer.principal.sessionId },
      actingAs: { kind: 'person', accountId: id(viewer) },
      action: 'read',
    };
    const candidates = posts.map((post) => ({
      id: post.id,
      author: post.author,
      resourceRevision: String(post.version),
    }));
    const window = (over = {}) =>
      prepareCandidateWindow(
        provider,
        { ...request, ...over },
        { cursor: null },
        async () => ({ candidates, next: null }),
        5000,
      );
    const ready = await window();
    assert.equal(ready.kind, 'ready');
    assert.deepEqual(
      ready.eligible.map((entry) => [entry.candidate.id, entry.facts.viewerFollowsAuthor]),
      [[posts[0].id, true]],
    );
    assert.equal((await window({ action: 'publish' })).kind, 'denied');
    assert.equal(
      (await window({ viewer: { accountId: id(viewer), sessionRef: randomUUID() } })).kind,
      'denied',
    );
    await network.unfollow(id(viewer), id(friend));
    const stale = await provider.resolve(
      { ...request, candidates, expectedRevision: ready.revision },
      new globalThis.AbortController().signal,
    );
    assert.equal(stale.kind, 'stale');
  });

  test('the application serves relationships and wires Feed to them', async () => {
    const { NestFactory } = require('@nestjs/core');
    const { AppModule } = require('../dist/app.module.js');
    const {
      RELATIONSHIP_SERVICE,
    } = require('../dist/professional-network/relationships.controller.js');
    const app = await NestFactory.create(AppModule.create(identityConfig, undefined, true), {
      logger: false,
      abortOnError: false,
    });
    try {
      app.setGlobalPrefix('api/v1');
      await app.listen(0, '127.0.0.1');
      const base = `${await app.getUrl()}/api/v1/network`;
      const [a, b] = [await person(), await person()];
      const cookie = `${new CookieJar(identityConfig).names.session()}=${a.token}`;
      const call = async (path, method = 'GET', headers = { cookie }) => {
        const response = await globalThis.fetch(`${base}/${path}`, {
          method,
          headers: { ...headers, 'content-type': 'application/json' },
          ...(method === 'POST' ? { body: '{}' } : {}),
        });
        return [response.status, await response.json().catch(() => null)];
      };
      assert.equal((await call(`relationships?ids=${id(b)}`, 'GET', {}))[0], 401);
      const [followed, body] = await call(`relationships/${id(b)}/follow`, 'POST');
      assert.equal(followed, 200);
      assert.equal(body.following, true);
      assert.equal((await call('relationships/not-an-id/follow', 'POST'))[0], 400);
      assert.equal((await call(`relationships?ids=${id(b)}`))[1].items[0].following, true);
      assert.equal((await call(`relationships/${id(b)}/follow`, 'DELETE'))[0], 200);
      assert.ok(app.get(RELATIONSHIP_SERVICE, { strict: false }));
    } finally {
      await app.close();
    }
  });
});
