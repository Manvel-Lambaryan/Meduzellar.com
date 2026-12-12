/**
 * Messenger timings (MA-DEC-037) on the local test database: one long conversation and fifty
 * chats, real services, PostgreSQL 17, Redis database 13 and real decryption; rate limits are
 * off. Not part of any test run. Nothing here asserts a target:
 *   pnpm --filter @meduzellar/api build && node apps/api/test/messenger.perf.mjs [messages]
 */
import { Buffer } from 'node:buffer';
import console from 'node:console';
import process from 'node:process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';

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
const { CookieJar } = require('../dist/identity/identity.controller.js');
const { MemoryMailbox } = require('../dist/notifications/messaging.js');
const { readIdentityConfig } = require('../dist/identity/identity.config.js');
const { MessengerStore } = require('../dist/messenger/store.js');
const { MessengerService } = require('../dist/messenger/messenger.service.js');
const { MessageInteractions } = require('../dist/messenger/interactions.js');
const { MessageContent } = require('../dist/messenger/content.js');
const { OutboxRelay } = require('../dist/messenger/relay.js');
const { Presence } = require('../dist/messenger/realtime.js');

const total = Number(process.argv[2] ?? 5000);
const config = readIdentityConfig({
  IDENTITY_CODE_PEPPER: 'a1'.repeat(32),
  IDENTITY_DATA_KEY: 'b2'.repeat(32),
  REDIS_URL: 'redis://127.0.0.1:6379/13',
  SMS_ADAPTER: 'none',
  IDENTITY_PHONE_REQUIRED: '1',
});
const redis = connectRedis(config.redisUrl);
await redis.flushdb();
const database = new OwnerDatabaseService();
const identityStore = new IdentityStore(database);
const sessions = new Sessions(identityStore, redis);
const email = new MemoryMailbox();
const identity = new IdentityService(
  config,
  identityStore,
  sessions,
  new RateLimits(config.codePepper, undefined),
  { verify: async () => {} },
  { isBreached: async () => false },
  email,
  { send: async () => {} },
);
const access = new IdentityAccess(new CookieJar(config), sessions, identityStore);
const store = new MessengerStore(database);
const messenger = new MessengerService(
  store,
  new MessageContent(Buffer.from('c3'.repeat(32), 'hex'), 'it-1'),
  access,
  { consume: async () => {} },
  new Presence(redis),
);
const interactions = new MessageInteractions(messenger);

let counter = Math.floor(Math.random() * 400000);
async function user() {
  counter += 1;
  const unique = `${Date.now().toString(36)}${counter.toString(36)}`;
  const address = `perf-${unique}@example.com`;
  const ctx = { ip: `10.8.${counter % 250}.1`, userAgent: 'perf', correlationId: 'perf' };
  const registered = await identity.register(
    {
      email: address,
      phone: `+37491${String(counter).padStart(6, '0').slice(-6)}`,
      password: 'correct horse battery',
      consentVersion: 1,
    },
    ctx,
  );
  const pending = await sessions.resolve(registered.session.token);
  const code = email.last(address, 'EMAIL_VERIFY').text.match(/\b\d{6}\b/)[0];
  const principal = await access.fromToken(
    (await identity.verifyEmail(pending, code, ctx)).session.token,
  );
  await messenger.saveProfile(principal, {
    username: `p${unique}`.slice(0, 20),
    displayName: `Perf ${unique}`,
    discoverable: true,
    showLastSeen: true,
  });
  return principal;
}

async function measure(name, runs, action) {
  const times = [];
  for (let run = 0; run < runs; run++) {
    const start = performance.now();
    await action(run);
    times.push(performance.now() - start);
  }
  times.sort((a, b) => a - b);
  const at = (share) => times[Math.min(times.length - 1, Math.floor(times.length * share))];
  console.log(
    `${name.padEnd(52)} n=${String(runs).padEnd(5)} p50 ${at(0.5).toFixed(1)} ms   p95 ${at(0.95).toFixed(1)} ms`,
  );
}

const [me, peer] = [await user(), await user()];
const { id } = await messenger.openPrivate(me, peer.accountId);
const text = (n) =>
  n === 0 ? 'the needle in the haystack' : `Message ${n}: plans for the week, the budget and lunch`;
const say = (who, n) => messenger.send(who, id, { clientMessageId: randomUUID(), text: text(n) });

await measure(`send, one after another (${total} messages)`, total, (n) =>
  say(n % 2 ? me : peer, n),
);
const latest = await messenger.history(me, id, { limit: 50 });
const last = latest.items.at(-1);
const start = latest.changeCursor;

await measure('history, newest 50', 100, () => messenger.history(me, id, { limit: 50 }));
await measure('history, 50 from the middle', 100, () =>
  messenger.history(me, id, { before: Math.floor(total / 2), limit: 50 }),
);
await measure('window around the first message', 100, () =>
  messenger.history(me, id, { around: 1, limit: 50 }),
);
await measure('search, 20 matches in recent messages', 50, () =>
  interactions.search(me, { q: 'budget', conversationId: id }),
);
await measure('search, no match (scans the 2000 limit)', 20, async () => {
  const found = await interactions.search(me, { q: 'zebra', conversationId: id });
  if (found.scanned !== Math.min(2000, total)) throw new Error(`scanned ${found.scanned}`);
});
await measure('search, all pages to the oldest message', 5, async () => {
  let cursor;
  let found = 0;
  do {
    const page = await interactions.search(me, {
      q: 'needle',
      conversationId: id,
      ...(cursor ? { cursor } : {}),
    });
    found += page.items.length;
    cursor = page.nextCursor;
  } while (cursor);
  if (found !== 1) throw new Error(`found ${found}`);
});
await measure('reaction, added and changed', 100, (n) =>
  interactions.react(me, last.id, n % 2 ? '👍' : '🎉'),
);
await measure('changes since the last visit', 100, () => interactions.changes(me, id, start));

for (let n = 0; n < 49; n++) {
  const other = await user();
  const chat = await messenger.openPrivate(other, me.accountId);
  await messenger.send(other, chat.id, { clientMessageId: randomUUID(), text: 'Hello' });
}
await measure('conversation list, 50 chats', 100, () => messenger.listConversations(me, undefined));

let sent = 0;
const relay = new OutboxRelay(store, messenger, { toAccount: () => (sent += 1) }, (error) => {
  throw error;
});
const before = performance.now();
await relay.kick();
const took = performance.now() - before;
console.log(`outbox relay: ${sent} events, ${((sent * 1000) / took).toFixed(0)}/s`);

await database.onModuleDestroy();
redis.disconnect();
