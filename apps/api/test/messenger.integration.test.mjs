/**
 * Messenger (MA-DEC-022) integration tests against the local PostgreSQL 17 test database and
 * Redis (database 13), with real Identity accounts and sessions. Prepare once with:
 *   pnpm --filter @meduzellar/api db:local reset meduzellar_test
 */
import { Buffer } from 'node:buffer';
import process from 'node:process';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';
import pg from 'pg';

Object.assign(process.env, {
  MDZ_DATABASE_LOCAL: '1',
  MDZ_DATABASE_IDENTITY_URL: 'postgresql://mdz_api_identity@127.0.0.1:5432/meduzellar_test',
  MDZ_DATABASE_MESSENGER_URL: 'postgresql://mdz_api_messenger@127.0.0.1:5432/meduzellar_test',
  // Shared professional summaries on person cards (MA-DEC-034).
  MDZ_DATABASE_PROFESSIONAL_NETWORK_URL:
    'postgresql://mdz_api_professional_network@127.0.0.1:5432/meduzellar_test',
  MDZ_DATABASE_API_OWNER_POOLS: '3',
  MDZ_DATABASE_OWNER_POOL_MAX: '4',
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
const { mkdtempSync, readdirSync } = require('node:fs');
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
    REDIS_URL: 'redis://127.0.0.1:6379/13',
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
  admin = new pg.Client({ connectionString: 'postgresql://127.0.0.1:5432/meduzellar_test' });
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

  test('a block drops cached typing targets, on this and other instances (F-12)', async () => {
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
    assert.ok(socketA.data.targets.has(conversation.id), 'and its target is cached');
    // B blocks A; the relay publishes the change to the gateway.
    await messenger.setBlock(b.principal, a.principal.accountId, true);
    await new OutboxRelay(store, messenger, gateway).kick();
    assert.equal(socketA.data.targets.size, 0, 'the cached target is gone');
    assert.deepEqual(serverSide, [
      { event: 'mz:typing-forget', ids: [b.principal.accountId, a.principal.accountId] },
    ]);
    await gateway.typingStart(socketA, { conversationId: conversation.id });
    await gateway.typingStop(socketA, { conversationId: conversation.id });
    assert.equal(typingToB(), 1, 'no typing reaches the blocker after the block');
    // Unblocking clears the cached "nobody" too, so typing works again at once.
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

  test('a privacy change is announced to contacts and drops cached typing targets', async () => {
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
