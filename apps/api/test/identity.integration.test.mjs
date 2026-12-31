/**
 * B-01 Identity integration tests against the local PostgreSQL 17 test database and Redis
 * (database 15). Prepare once with:
 *   pnpm --filter @meduzellar/api db:local reset meduzellar_test
 * then `pnpm --filter @meduzellar/api test:integration`.
 *
 * Two independent service instances (separate pools, like two API replicas) share the
 * database and Redis, so the concurrency tests race for real.
 */
import process from 'node:process';
import { URL, URLSearchParams } from 'node:url';
/* global fetch -- Node 22 global, as used by the API at runtime */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { startMockGitHub } from './mock-github.mjs';
import { startMockIssuer } from './mock-oidc-issuer.mjs';

// The local services by default; MDZ_TEST_DB_PORT and MDZ_TEST_REDIS_URL select others.
const dbPort = process.env.MDZ_TEST_DB_PORT ?? '5432';
const testRedisUrl = (database) => {
  const url = new URL(process.env.MDZ_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379');
  url.pathname = `/${database}`;
  return url.href;
};

const databaseUrl = `postgresql://mdz_api_identity@127.0.0.1:${dbPort}/meduzellar_test`;
Object.assign(process.env, {
  MDZ_DATABASE_LOCAL: '1',
  MDZ_DATABASE_IDENTITY_URL: databaseUrl,
  MDZ_DATABASE_API_OWNER_POOLS: '1',
  MDZ_DATABASE_CONNECTION_LIMIT: '10',
  MDZ_DATABASE_API_REPLICAS: '2',
  MDZ_DATABASE_WORKER_CONNECTIONS: '0',
  MDZ_DATABASE_RESERVED_CONNECTIONS: '1',
});

const require = createRequire(import.meta.url);
const { OwnerDatabaseService } = require('../dist/owner-database.service.js');
const { IdentityStore } = require('../dist/identity/store.js');
const { Sessions } = require('../dist/identity/sessions.js');
const { RateLimits, connectRedis } = require('../dist/identity/protection.js');
const { IdentityService } = require('../dist/identity/identity.service.js');
const { OAuthService } = require('../dist/identity/oauth.service.js');
const { GoogleOidc } = require('../dist/identity/oidc.js');
const { GitHubOAuth } = require('../dist/identity/github.js');
const { MemoryMailbox } = require('../dist/notifications/messaging.js');
const { readIdentityConfig } = require('../dist/identity/identity.config.js');
const { CookieJar, IdentityController } = require('../dist/identity/identity.controller.js');

const clientId = 'it-client';
const clientSecret = 'it-secret';
const githubClientId = 'Ov23liIntegration01';
const githubClientSecret = 'g'.repeat(40);
let issuer;
let github;
let redis;
let config;
let environment;
const email = new MemoryMailbox();
const sms = new MemoryMailbox();
const instances = [];
let a; // instance 1
let b; // instance 2
let admin; // superuser connection for assertions only

let ipCounter = 0;
const ctx = () => ({
  ip: `10.0.${Math.floor(ipCounter / 250)}.${(ipCounter++ % 250) + 1}`,
  userAgent: 'integration',
  correlationId: 'it',
});
const unique = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const codeIn = (box, to, purpose) => box.last(to, purpose)?.text.match(/\b\d{6}\b/)?.[0];
const is =
  (code, check = () => true) =>
  (error) =>
    error?.code === code && check(error.detail ?? {});
// Valid Armenian mobile numbers (libphonenumber), unique per run.
const mobilePrefixes = ['91', '93', '94', '95', '96', '98', '99', '77'];
let phoneCounter = Math.floor(Math.random() * 400000);
const newPhone = () => {
  phoneCounter += 1;
  return `+374${mobilePrefixes[phoneCounter % mobilePrefixes.length]}${String(phoneCounter).padStart(6, '0').slice(-6)}`;
};

/**
 * IT_REDIS=memory runs without a Redis server: an in-process key store for decoy sessions and
 * per-instance memory rate limiters. Cross-instance limits and Redis failure behavior are then
 * NOT exercised; the report must say so.
 */
const memoryRedis = process.env.IT_REDIS === 'memory';
function memoryStore() {
  const map = new Map();
  return {
    get: async (key) => map.get(key) ?? null,
    set: async (key, value) => (map.set(key, value), 'OK'),
    del: async (key) => Number(map.delete(key)),
    flushdb: async () => map.clear(),
    disconnect: () => {},
  };
}
const sharedLimits = [];

function build(cfg = config) {
  const database = new OwnerDatabaseService();
  const store = new IdentityStore(database);
  const sessions = new Sessions(store, redis);
  // In memory mode both instances share one limiter set, so per-account limits still hold.
  const limits = memoryRedis
    ? (sharedLimits[0] ??= new RateLimits(cfg.codePepper, undefined))
    : new RateLimits(cfg.codePepper, redis);
  const identity = new IdentityService(
    cfg,
    store,
    sessions,
    limits,
    { verify: async () => {} },
    { isBreached: async (password) => password === 'password1234-breached' },
    email,
    sms,
  );
  const providers = new Map();
  if (cfg.google) providers.set('google', new GoogleOidc(cfg.google, false));
  if (cfg.github) providers.set('github', new GitHubOAuth(cfg.github));
  const oauth = new OAuthService(cfg, store, sessions, limits, email, providers);
  const instance = { database, store, sessions, limits, identity, oauth };
  instances.push(instance);
  return instance;
}

async function register(instance = a, overrides = {}) {
  const address = overrides.email ?? `user-${unique()}@example.com`;
  const phone = overrides.phone ?? newPhone();
  const result = await instance.identity.register(
    { password: 'correct horse battery', consentVersion: 1, ...overrides, email: address, phone },
    ctx(),
  );
  const session = await instance.sessions.resolve(result.session.token);
  return { email: address, phone, result, token: result.session.token, session };
}

/** Registers and verifies email and phone: an ACTIVE account with a FULL session. */
async function activeAccount(overrides = {}) {
  const account = await register(a, overrides);
  await a.identity.verifyEmail(
    account.session,
    codeIn(email, account.email, 'EMAIL_VERIFY'),
    ctx(),
  );
  await a.identity.startPhoneVerification(account.session, ctx());
  const done = await a.identity.verifyPhone(
    account.session,
    codeIn(sms, account.phone, 'PHONE_VERIFY'),
    ctx(),
  );
  return {
    ...account,
    full: done.session,
    fullSession: await a.sessions.resolve(done.session.token),
  };
}

before(async () => {
  issuer = await startMockIssuer({ clientId, clientSecret });
  github = await startMockGitHub({ clientId: githubClientId, clientSecret: githubClientSecret });
  environment = {
    IDENTITY_CODE_PEPPER: 'a1'.repeat(32),
    IDENTITY_DATA_KEY: 'b2'.repeat(32),
    REDIS_URL: testRedisUrl(15),
    SMS_COUNTRY_ALLOWLIST: 'AM',
    AUTH_PROVIDERS_ENABLED: 'google,github',
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
    GOOGLE_REDIRECT_URI: 'http://localhost:3000/api/v1/auth/oauth/google/callback',
    GOOGLE_ISSUER: issuer.issuer,
    GITHUB_CLIENT_ID: githubClientId,
    GITHUB_CLIENT_SECRET: githubClientSecret,
    GITHUB_REDIRECT_URI: 'http://localhost:3000/api/v1/auth/oauth/github/callback',
    GITHUB_WEB_BASE: github.base,
    GITHUB_API_BASE: github.base,
  };
  config = readIdentityConfig(environment);
  redis = memoryRedis ? memoryStore() : connectRedis(config.redisUrl);
  await redis.flushdb();
  a = build();
  b = build();
  admin = new pg.Client({ connectionString: `postgresql://127.0.0.1:${dbPort}/meduzellar_test` });
  await admin.connect();
});

after(async () => {
  await Promise.all(instances.map((instance) => instance.database.onModuleDestroy()));
  await admin?.end();
  redis?.disconnect();
  await issuer?.close();
  await github?.close();
});

describe('registration and email verification', () => {
  test('creates a PENDING account, a restricted session and an email code', async () => {
    const account = await register();
    assert.equal(account.result.body.verificationPending, true);
    assert.equal(account.session.kind, 'RESTRICTED');
    assert.match(codeIn(email, account.email, 'EMAIL_VERIFY'), /^\d{6}$/);
    const status = await a.identity.status(account.session);
    assert.equal(status.state, 'PENDING');
    assert.deepEqual(status.requirements, ['email_verification']);
    const row = (
      await admin.query('SELECT phone_e164, email_canonical FROM identity.account WHERE id = $1', [
        status.accountId,
      ])
    ).rows[0];
    assert.deepEqual(row, { phone_e164: account.phone, email_canonical: account.email });
    const challenge = (
      await admin.query(
        'SELECT code_hash, destination_hash FROM identity.verification_challenge WHERE account_id = $1',
        [status.accountId],
      )
    ).rows[0];
    assert.equal(challenge.code_hash.length, 32, 'codes are stored only as keyed hashes');
  });

  test('without a phone, the email code alone activates the account (phone optional)', async () => {
    const address = `user-${unique()}@example.com`;
    const result = await a.identity.register(
      { password: 'correct horse battery', consentVersion: 1, email: address },
      ctx(),
    );
    const session = await a.sessions.resolve(result.session.token);
    assert.deepEqual((await a.identity.status(session)).requirements, ['email_verification']);
    const done = await a.identity.verifyEmail(
      session,
      codeIn(email, address, 'EMAIL_VERIFY'),
      ctx(),
    );
    const full = await a.sessions.resolve(done.session.token);
    assert.equal(full.kind, 'FULL');
    const status = await a.identity.status(full);
    assert.equal(status.state, 'ACTIVE');
    assert.deepEqual(status.requirements, []);
    const row = (
      await admin.query('SELECT phone_e164 FROM identity.account WHERE id = $1', [status.accountId])
    ).rows[0];
    assert.equal(row.phone_e164, null);
  });

  test('phone required without SMS: kept unverified, the email code activates (owner 2026-12-06)', async () => {
    const strict = build(
      readIdentityConfig({
        IDENTITY_CODE_PEPPER: 'a1'.repeat(32),
        IDENTITY_DATA_KEY: 'b2'.repeat(32),
        REDIS_URL: testRedisUrl(15),
        SMS_ADAPTER: 'none',
        IDENTITY_PHONE_REQUIRED: '1',
      }),
    );
    const base = { password: 'correct horse battery', consentVersion: 1 };
    await assert.rejects(
      strict.identity.register({ ...base, email: `user-${unique()}@example.com` }, ctx()),
      is('VALIDATION_FAILED', (d) => d.fields?.some((f) => f.code === 'PHONE_REQUIRED')),
    );
    await assert.rejects(
      strict.identity.register(
        { ...base, email: `user-${unique()}@example.com`, phone: '+374 12' },
        ctx(),
      ),
      is('VALIDATION_FAILED', (d) => d.fields?.some((f) => f.code === 'PHONE_INVALID')),
    );
    // Any valid number, not only the SMS country allowlist: a US number is kept.
    const address = `user-${unique()}@example.com`;
    const phone = `+1202555${String(phoneCounter++).padStart(4, '0').slice(-4)}`;
    const result = await strict.identity.register({ ...base, email: address, phone }, ctx());
    const session = await strict.sessions.resolve(result.session.token);
    assert.deepEqual((await strict.identity.status(session)).requirements, ['email_verification']);
    const done = await strict.identity.verifyEmail(
      session,
      codeIn(email, address, 'EMAIL_VERIFY'),
      ctx(),
    );
    const full = await strict.sessions.resolve(done.session.token);
    const status = await strict.identity.status(full);
    assert.equal(status.state, 'ACTIVE');
    assert.deepEqual(status.requirements, []);
    const row = (
      await admin.query(
        'SELECT phone_e164, phone_verified_at FROM identity.account WHERE id = $1',
        [status.accountId],
      )
    ).rows[0];
    assert.deepEqual(row, { phone_e164: phone, phone_verified_at: null });
    assert.ok(!sms.last(phone, 'PHONE_VERIFY'), 'no SMS is sent');
    await assert.rejects(
      strict.identity.startPhoneVerification(full, ctx()),
      is('VALIDATION_FAILED'),
    );
  });

  test('an account left PENDING by an earlier rule is activated at its next sign-in (MA-DEC-019)', async () => {
    // Email verified while SMS phone verification was required: the account stays PENDING.
    const account = await register();
    await a.identity.verifyEmail(
      account.session,
      codeIn(email, account.email, 'EMAIL_VERIFY'),
      ctx(),
    );
    assert.deepEqual((await a.identity.status(account.session)).requirements, [
      'phone_verification',
    ]);
    // The rule changes (SMS off, phone required but unverified): nothing is left to do, yet no
    // event activates the account. Before the fix every sign-in stayed RESTRICTED here.
    const relaxed = build(
      readIdentityConfig({
        IDENTITY_CODE_PEPPER: 'a1'.repeat(32),
        IDENTITY_DATA_KEY: 'b2'.repeat(32),
        REDIS_URL: testRedisUrl(15),
        SMS_ADAPTER: 'none',
        IDENTITY_PHONE_REQUIRED: '1',
      }),
    );
    const stuck = await relaxed.identity.status(await relaxed.sessions.resolve(account.token));
    assert.equal(stuck.state, 'PENDING');
    assert.deepEqual(stuck.requirements, []);

    const signedIn = await relaxed.identity.signIn(
      { email: account.email, password: 'correct horse battery' },
      await relaxed.sessions.resolve(account.token),
      ctx(),
    );
    const full = await relaxed.sessions.resolve(signedIn.session.token);
    assert.equal(full.kind, 'FULL');
    const status = await relaxed.identity.status(full);
    assert.equal(status.state, 'ACTIVE');
    assert.deepEqual(status.requirements, []);
    assert.equal(await relaxed.sessions.resolve(account.token), null, 'the old session is rotated');
    const { rows } = await admin.query(
      "SELECT count(*)::int AS n FROM identity.security_event WHERE account_id = $1 AND type = 'account_activated'",
      [status.accountId],
    );
    assert.equal(rows[0].n, 1);
  });

  test('sign-in never activates an account that still has requirements', async () => {
    const account = await register();
    const signedIn = await a.identity.signIn(
      { email: account.email, password: 'correct horse battery' },
      account.session,
      ctx(),
    );
    const session = await a.sessions.resolve(signedIn.session.token);
    assert.equal(session.kind, 'RESTRICTED');
    const status = await a.identity.status(session);
    assert.equal(status.state, 'PENDING');
    assert.deepEqual(status.requirements, ['email_verification']);
  });

  test('a duplicate email gets the same answer, a decoy session, and the owner is told', async () => {
    const first = await register();
    const before = email.messages.length;
    const second = await a.identity.register(
      {
        email: first.email.toUpperCase(),
        phone: newPhone(),
        password: 'another long password',
        consentVersion: 1,
      },
      ctx(),
    );
    assert.deepEqual(Object.keys(second.body).sort(), ['accountId', 'verificationPending']);
    assert.notEqual(second.body.accountId, first.result.body.accountId);
    const notice = email.messages
      .slice(before)
      .find((message) => message.purpose === 'DUPLICATE_REGISTRATION');
    assert.equal(notice?.to, first.email);
    const count = (
      await admin.query(
        'SELECT count(*)::int AS n FROM identity.account WHERE email_canonical = $1',
        [first.email],
      )
    ).rows[0].n;
    assert.equal(count, 1);
    const decoy = await a.sessions.resolve(second.session.token);
    assert.equal(decoy.decoy, true);
    const status = await a.identity.status(decoy);
    assert.deepEqual(status.requirements, ['email_verification']);
    assert.equal(
      status.accountId,
      second.body.accountId,
      'registration and GET /account report the same id, as for a real account',
    );
    await assert.rejects(
      a.identity.verifyEmail(decoy, '000000', ctx()),
      is('VALIDATION_FAILED', (d) => d.attemptsLeft === 4),
    );
    // A resend restores full attempts, exactly like a real account's fresh code.
    await a.identity.resendEmailVerification(decoy, ctx());
    await assert.rejects(
      a.identity.verifyEmail(decoy, '000000', ctx()),
      is('VALIDATION_FAILED', (d) => d.attemptsLeft === 4),
    );
  });

  test('rejects invalid input, stale consent and breached passwords', async () => {
    await assert.rejects(
      a.identity.register(
        { email: 'nope', phone: '12', password: 'short', consentVersion: 2 },
        ctx(),
      ),
      is('VALIDATION_FAILED', (d) =>
        ['email', 'phone', 'consentVersion', 'password'].every((f) =>
          d.fields.some((x) => x.field === f),
        ),
      ),
    );
    await assert.rejects(
      a.identity.register(
        {
          email: `b-${unique()}@example.com`,
          phone: newPhone(),
          password: 'password1234-breached',
          consentVersion: 1,
        },
        ctx(),
      ),
      is('VALIDATION_FAILED', (d) => d.fields[0].code === 'PASSWORD_BREACHED'),
    );
  });

  test('a wrong code counts attempts, and the fifth failure kills the code', async () => {
    const account = await register();
    const right = codeIn(email, account.email, 'EMAIL_VERIFY');
    const wrong = right === '000000' ? '111111' : '000000';
    for (const left of [4, 3, 2, 1]) {
      await assert.rejects(
        a.identity.verifyEmail(account.session, wrong, ctx()),
        is('VALIDATION_FAILED', (d) => d.attemptsLeft === left),
      );
    }
    await assert.rejects(
      a.identity.verifyEmail(account.session, wrong, ctx()),
      is('STATE_CONFLICT', (d) => d.attemptsLeft === 0),
    );
    await assert.rejects(
      a.identity.verifyEmail(account.session, right, ctx()),
      is('STATE_CONFLICT'),
    );
  });

  test('parallel wrong codes from two instances never exceed the attempt limit', async () => {
    const account = await register();
    const right = codeIn(email, account.email, 'EMAIL_VERIFY');
    const wrong = right === '999999' ? '888888' : '999999';
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        (i % 2 ? a : b).identity.verifyEmail(account.session, wrong, ctx()),
      ),
    );
    assert.ok(results.every((result) => result.status === 'rejected'));
    const row = (
      await admin.query(
        "SELECT attempts, invalidated_at FROM identity.verification_challenge WHERE account_id = $1 AND purpose = 'EMAIL_VERIFY'",
        [account.session.accountId],
      )
    ).rows[0];
    assert.equal(row.attempts, 5);
    assert.ok(row.invalidated_at);
  });

  test('the same correct code used twice at once succeeds exactly once', async () => {
    const account = await register();
    const code = codeIn(email, account.email, 'EMAIL_VERIFY');
    const results = await Promise.allSettled([
      a.identity.verifyEmail(account.session, code, ctx()),
      b.identity.verifyEmail(account.session, code, ctx()),
    ]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    const events = (
      await admin.query(
        "SELECT count(*)::int AS n FROM identity.outbox_event WHERE aggregate_id = $1 AND type = 'identity.email_verified'",
        [account.session.accountId],
      )
    ).rows[0].n;
    assert.equal(events, 1);
  });

  test('resend replaces the code and enforces the cooldown', async () => {
    const account = await register();
    const original = codeIn(email, account.email, 'EMAIL_VERIFY');
    await a.identity.resendEmailVerification(account.session, ctx());
    const fresh = codeIn(email, account.email, 'EMAIL_VERIFY');
    await assert.rejects(
      a.identity.resendEmailVerification(account.session, ctx()),
      is('RATE_LIMITED', (d) => d.retryAfter > 0 && d.retryAfter <= 60),
    );
    if (original !== fresh) {
      await assert.rejects(a.identity.verifyEmail(account.session, original, ctx()));
    }
    await a.identity.verifyEmail(account.session, fresh, ctx());
  });
});

describe('phone verification and activation', () => {
  test('no SMS before the email is verified', async () => {
    const account = await register();
    await assert.rejects(
      a.identity.startPhoneVerification(account.session, ctx()),
      is('STATE_CONFLICT', (d) => d.fields[0].code === 'EMAIL_NOT_VERIFIED'),
    );
    assert.equal(sms.last(account.phone), undefined);
  });

  test('email + phone + consent activates the account and rotates to a full session', async () => {
    const account = await activeAccount();
    assert.equal(account.fullSession.kind, 'FULL');
    assert.equal(
      await a.sessions.resolve(account.token),
      null,
      'the restricted session was revoked',
    );
    const status = await a.identity.status(account.fullSession);
    assert.equal(status.state, 'ACTIVE');
    assert.deepEqual(status.requirements, []);
    const events = (
      await admin.query(
        'SELECT type FROM identity.outbox_event WHERE aggregate_id = $1 ORDER BY id',
        [status.accountId],
      )
    ).rows.map((row) => row.type);
    assert.deepEqual(events, [
      'identity.user_registered',
      'identity.email_verified',
      'identity.phone_verified',
      'identity.account_activated',
    ]);
  });

  test('a number verified by another account gets a notice, no code, and the same answer', async () => {
    const owner = await activeAccount();
    const other = await register(a, { phone: owner.phone });
    await a.identity.verifyEmail(other.session, codeIn(email, other.email, 'EMAIL_VERIFY'), ctx());
    const sentBefore = sms.messages.length;
    const answer = await a.identity.startPhoneVerification(other.session, ctx());
    assert.deepEqual(Object.keys(answer).sort(), ['expiresAt', 'resendAvailableAt']);
    const sent = sms.messages.slice(sentBefore);
    assert.deepEqual(
      sent.map((m) => [m.to, m.purpose]),
      [[owner.phone, 'PHONE_TAKEN_NOTICE']],
      'only a notice went to the number',
    );
    assert.doesNotMatch(sent[0].text, /\d{6}/, 'the notice carries no code');
    await assert.rejects(a.identity.verifyPhone(other.session, '123456', ctx()));
  });

  test('two accounts verifying the same number at once: exactly one wins', async () => {
    const phone = newPhone();
    const one = await register(a, { phone });
    const two = await register(a, { phone });
    for (const account of [one, two]) {
      await a.identity.verifyEmail(
        account.session,
        codeIn(email, account.email, 'EMAIL_VERIFY'),
        ctx(),
      );
    }
    await a.identity.startPhoneVerification(one.session, ctx());
    const codeOne = codeIn(sms, phone, 'PHONE_VERIFY');
    await a.identity.startPhoneVerification(two.session, ctx());
    const codeTwo = codeIn(sms, phone, 'PHONE_VERIFY');
    const results = await Promise.allSettled([
      a.identity.verifyPhone(one.session, codeOne, ctx()),
      b.identity.verifyPhone(two.session, codeTwo, ctx()),
    ]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    const loser = results.find((result) => result.status === 'rejected');
    assert.equal(loser.reason.code, 'STATE_CONFLICT');
    const owners = (
      await admin.query(
        'SELECT count(*)::int AS n FROM identity.verified_phone WHERE phone_e164 = $1',
        [phone],
      )
    ).rows[0].n;
    assert.equal(owners, 1);
  });

  test('numbers outside the SMS allowlist or not mobile are refused at registration', async () => {
    const notSupported = is('VALIDATION_FAILED', (d) =>
      d.fields.some((f) => f.field === 'phone' && f.code === 'PHONE_NOT_SUPPORTED'),
    );
    // A valid UK mobile (outside the AM allowlist) and a valid Armenian fixed line.
    for (const phone of ['+447400123456', '+37410123456']) {
      await assert.rejects(register(a, { phone }), notSupported);
    }
    // The completion step applies the same rule to a changed number.
    const account = await register();
    await assert.rejects(
      a.identity.completeAccount(
        account.session,
        { phone: '+447400123456', consentVersion: 1 },
        ctx(),
      ),
      notSupported,
    );
  });
});

describe('sign-in and sessions', () => {
  test('wrong password and unknown email look the same', async () => {
    const account = await activeAccount();
    // Thunks: each attempt starts only when assert.rejects awaits it (no unhandled rejection).
    const wrong = () =>
      a.identity.signIn({ email: account.email, password: 'not the password!' }, null, ctx());
    const unknown = () =>
      a.identity.signIn(
        { email: `nobody-${unique()}@example.com`, password: 'not the password!' },
        null,
        ctx(),
      );
    for (const attempt of [wrong, unknown]) {
      await assert.rejects(
        attempt,
        is('UNAUTHENTICATED', (d) => d.fields[0].code === 'INVALID_CREDENTIALS'),
      );
    }
  });

  test('suspending an account ends its open sessions at once', async () => {
    const account = await activeAccount();
    assert.equal((await a.sessions.resolve(account.full.token)).kind, 'FULL');
    await admin.query("UPDATE identity.account SET state = 'SUSPENDED' WHERE id = $1", [
      account.fullSession.accountId,
    ]);
    assert.equal(await a.sessions.resolve(account.full.token), null);
    assert.equal(await b.sessions.resolve(account.full.token), null);
  });

  test('signing in to an unverified account sends a fresh email code only when none is live', async () => {
    const account = await register();
    const sent = () =>
      email.messages.filter((m) => m.to === account.email && m.purpose === 'EMAIL_VERIFY').length;
    const signIn = () =>
      a.identity.signIn({ email: account.email, password: 'correct horse battery' }, null, ctx());
    // The registration code is still usable: nothing new is sent.
    await signIn();
    assert.equal(sent(), 1);
    // The code expired (registered earlier in the day): sign-in sends a new one that works.
    await admin.query(
      `UPDATE identity.verification_challenge SET sent_at = now() - interval '7 hours', expires_at = now() - interval '1 minute'
        WHERE account_id = $1`,
      [account.result.body.accountId],
    );
    const signedIn = await signIn();
    assert.equal(sent(), 2);
    // A second sign-in right away is inside the cooldown and still succeeds, without sending.
    await signIn();
    assert.equal(sent(), 2);
    const restricted = await a.sessions.resolve(signedIn.session.token);
    assert.equal(restricted.kind, 'RESTRICTED');
    await a.identity.verifyEmail(restricted, codeIn(email, account.email, 'EMAIL_VERIFY'), ctx());
  });

  test('sign-in issues a full session and rotates the presented one', async () => {
    const account = await activeAccount();
    const signedIn = await a.identity.signIn(
      { email: account.email, password: 'correct horse battery' },
      account.fullSession,
      ctx(),
    );
    assert.equal((await a.sessions.resolve(signedIn.session.token)).kind, 'FULL');
    assert.equal(await a.sessions.resolve(account.full.token), null);
    const list = await a.identity.listSessions(await a.sessions.resolve(signedIn.session.token));
    assert.equal(list.items.filter((item) => item.current).length, 1);
  });

  test('a failing sign-in alert never fails the sign-in', async () => {
    const account = await activeAccount();
    // As on a database where the preference migrations have not been applied.
    await admin.query('REVOKE SELECT ON identity.account_preference FROM mdz_api_identity');
    try {
      const signedIn = await a.identity.signIn(
        { email: account.email, password: 'correct horse battery' },
        null,
        ctx(),
      );
      assert.equal((await a.sessions.resolve(signedIn.session.token)).kind, 'FULL');
    } finally {
      await admin.query('GRANT SELECT ON identity.account_preference TO mdz_api_identity');
    }
  });

  test('one address guessing locks only itself; its victim still signs in from elsewhere', async () => {
    const account = await activeAccount();
    const attacker = { ...ctx(), ip: '10.200.0.1' };
    for (let i = 0; i < 5; i += 1) {
      await assert.rejects(
        a.identity.signIn(
          { email: account.email, password: `wrong password ${i}` },
          null,
          attacker,
        ),
        is('UNAUTHENTICATED'),
      );
    }
    await assert.rejects(
      a.identity.signIn(
        { email: account.email, password: 'correct horse battery' },
        null,
        attacker,
      ),
      is('RATE_LIMITED'),
    );
    const signedIn = await a.identity.signIn(
      { email: account.email, password: 'correct horse battery' },
      null,
      ctx(),
    );
    assert.equal((await a.sessions.resolve(signedIn.session.token)).kind, 'FULL');
  });

  test('an account is locked out after 20 failures spread across IP addresses', async () => {
    const account = await activeAccount();
    for (let i = 0; i < 20; i += 1) {
      await assert.rejects(
        a.identity.signIn({ email: account.email, password: `wrong password ${i}` }, null, ctx()),
        is('UNAUTHENTICATED'),
      );
    }
    await assert.rejects(
      a.identity.signIn({ email: account.email, password: 'correct horse battery' }, null, ctx()),
      is('RATE_LIMITED'),
    );
  });

  test('successful sign-ins do not use up a shared address (NAT)', async () => {
    const office = { ...ctx(), ip: '10.201.0.1' };
    for (let i = 0; i < 22; i += 1) {
      const account = await register();
      await a.identity.signIn(
        { email: account.email, password: 'correct horse battery' },
        null,
        office,
      );
    }
  });

  test('a suspended account is told so only after the right password', async () => {
    const account = await activeAccount();
    await admin.query("UPDATE identity.account SET state = 'SUSPENDED' WHERE id = $1", [
      account.fullSession.accountId,
    ]);
    await assert.rejects(
      a.identity.signIn({ email: account.email, password: 'not the password!' }, null, ctx()),
      is('UNAUTHENTICATED', (d) => d.fields[0].code === 'INVALID_CREDENTIALS'),
    );
    await assert.rejects(
      a.identity.signIn({ email: account.email, password: 'correct horse battery' }, null, ctx()),
      is('FORBIDDEN', (d) => d.fields[0].code === 'ACCOUNT_UNAVAILABLE'),
    );
  });

  test('a user can revoke only their own sessions', async () => {
    const one = await activeAccount();
    const two = await activeAccount();
    await a.identity.revokeSession(one.fullSession, two.fullSession.id, ctx());
    assert.ok(await a.sessions.resolve(two.full.token), 'foreign session untouched');
    await a.identity.revokeSession(one.fullSession, one.fullSession.id, ctx());
    assert.equal(await a.sessions.resolve(one.full.token), null);
  });
});

describe('own account profile for the account menu (MA-DEC-028)', () => {
  test('an ACTIVE account reads its own name and type, nothing private, never cached', async () => {
    const person = await activeAccount({
      givenName: 'Ani',
      familyName: 'Hakobyan',
      intent: 'OFFICE',
    });
    const other = await activeAccount({
      givenName: 'Tiko',
      familyName: 'Petrosyan',
      intent: 'USER',
    });
    const mine = await a.identity.ownProfile(person.fullSession);
    assert.deepEqual(mine, {
      givenName: 'Ani',
      familyName: 'Hakobyan',
      displayName: 'Ani Hakobyan',
      accountType: 'ORGANIZATION',
    });
    assert.equal((await a.identity.ownProfile(other.fullSession)).accountType, 'PERSONAL');
    const text = JSON.stringify(mine);
    assert.ok(!text.includes(person.email) && !text.includes(person.phone));
    // Through the controller: no-store, and the answer follows the cookie, never a parameter.
    const headers = new Map();
    const res = {
      locals: {},
      setHeader: (name, value) => headers.set(name.toLowerCase(), value),
      getHeader: (name) => headers.get(name.toLowerCase()),
      append: () => undefined,
      status() {
        return this;
      },
    };
    const controller = new IdentityController(config, a.identity, a.oauth, a.sessions, null);
    const req = {
      headers: { cookie: `${new CookieJar(config).names.session()}=${other.full.token}` },
      ip: '10.0.0.9',
    };
    assert.equal((await controller.ownProfile(req, res)).displayName, 'Tiko Petrosyan');
    assert.equal(headers.get('cache-control'), 'no-store');
  });

  test('no name gives nulls; no intent gives no type', async () => {
    const person = await activeAccount();
    assert.deepEqual(await a.identity.ownProfile(person.fullSession), {
      givenName: null,
      familyName: null,
      displayName: null,
      accountType: null,
    });
  });

  test('signed out 401; pending, restricted and decoy sessions all get the same 403', async () => {
    await assert.rejects(a.identity.ownProfile(null), is('UNAUTHENTICATED'));
    const pending = await register(a, { givenName: 'Pending' });
    await assert.rejects(a.identity.ownProfile(pending.session), is('FORBIDDEN'));
    const duplicate = await a.identity.register(
      {
        email: pending.email,
        phone: newPhone(),
        password: 'another long password',
        consentVersion: 1,
        givenName: 'Pending',
      },
      ctx(),
    );
    const decoy = await a.sessions.resolve(duplicate.session.token);
    assert.equal(decoy.decoy, true);
    await assert.rejects(a.identity.ownProfile(decoy), is('FORBIDDEN'));
    const suspended = await activeAccount({ givenName: 'Gone' });
    await admin.query(`UPDATE identity.account SET state = 'SUSPENDED' WHERE id = $1`, [
      suspended.fullSession.accountId,
    ]);
    const after = await a.sessions.resolve(suspended.full.token);
    if (after) await assert.rejects(a.identity.ownProfile(after), is('FORBIDDEN'));
  });
});

describe('password recovery', () => {
  test('unknown addresses get the same answer and nothing is sent', async () => {
    const before = email.messages.length;
    const answer = await a.identity.startRecovery(
      { email: `ghost-${unique()}@example.com` },
      ctx(),
    );
    assert.equal(answer.bindings[0].name, 'recovery');
    assert.equal(answer.bindings[0].token.length, 43);
    assert.equal(email.messages.length, before);
  });

  test('the code works only in the browser that asked, once, and signs out everywhere', async () => {
    const account = await activeAccount();
    const started = await a.identity.startRecovery({ email: account.email }, ctx());
    const binding = started.bindings[0].token;
    const code = codeIn(email, account.email, 'RECOVERY');
    const other = (
      await a.identity.startRecovery({ email: `ghost-${unique()}@example.com` }, ctx())
    ).bindings[0].token;
    await assert.rejects(
      a.identity.completeRecovery(
        { challenge: code, newPassword: 'a brand new password' },
        other,
        ctx(),
      ),
    );
    const done = await a.identity.completeRecovery(
      { challenge: code, newPassword: 'a brand new password' },
      binding,
      ctx(),
    );
    assert.equal(await a.sessions.resolve(account.full.token), null, 'all sessions revoked');
    assert.deepEqual(done.body, { signedIn: true });
    assert.equal(
      (await a.sessions.resolve(done.session.token)).kind,
      'FULL',
      'the browser that proved the code is signed in',
    );
    assert.equal(
      email.last(account.email, 'SECURITY_NOTICE')?.subject,
      'Your Meduzellar password was changed',
    );
    await assert.rejects(
      a.identity.completeRecovery(
        { challenge: code, newPassword: 'yet another password' },
        binding,
        ctx(),
      ),
    );
    await assert.rejects(
      a.identity.signIn({ email: account.email, password: 'correct horse battery' }, null, ctx()),
      is('UNAUTHENTICATED'),
    );
    await a.identity.signIn(
      { email: account.email, password: 'a brand new password' },
      null,
      ctx(),
    );
  });
});

describe('recovery and delivery', () => {
  test('recovery proves the email of a pending account and signs it in', async () => {
    const account = await register();
    const started = await a.identity.startRecovery({ email: account.email }, ctx());
    const done = await a.identity.completeRecovery(
      {
        challenge: codeIn(email, account.email, 'RECOVERY'),
        newPassword: 'a recovered password',
      },
      started.bindings[0].token,
      ctx(),
    );
    assert.deepEqual(done.body, { signedIn: true });
    const session = await a.sessions.resolve(done.session.token);
    assert.equal(session.kind, 'RESTRICTED', 'phone still unverified, so not yet active');
    const status = await a.identity.status(session);
    assert.deepEqual(status.requirements, ['phone_verification']);
  });

  test('a failed verification email does not fail a committed registration', async () => {
    const send = email.send;
    email.send = async () => {
      throw new Error('provider down');
    };
    let account;
    try {
      account = await register();
    } finally {
      email.send = send;
    }
    assert.equal(account.session.kind, 'RESTRICTED', 'the session still lets the person resend');
    assert.equal(codeIn(email, account.email, 'EMAIL_VERIFY'), undefined, 'nothing arrived');
    await a.identity.resendEmailVerification(account.session, ctx());
    await a.identity.verifyEmail(
      account.session,
      codeIn(email, account.email, 'EMAIL_VERIFY'),
      ctx(),
    );
  });

  test('an explicit resend that cannot be delivered reports a retryable outage', async () => {
    const account = await register();
    const send = email.send;
    email.send = async () => {
      throw new Error('provider down');
    };
    try {
      await assert.rejects(
        a.identity.resendEmailVerification(account.session, ctx()),
        is('DEPENDENCY_UNAVAILABLE'),
      );
    } finally {
      email.send = send;
    }
  });
});

describe('terms updates', () => {
  test('an active account accepts a new Terms version and stays active', async () => {
    const account = await activeAccount();
    const v2 = new IdentityService(
      { ...config, consentVersion: 2 },
      a.store,
      a.sessions,
      a.limits,
      { verify: async () => {} },
      { isBreached: async () => false },
      email,
      sms,
    );
    assert.deepEqual((await v2.status(account.fullSession)).requirements, ['consent']);
    await assert.rejects(
      v2.completeAccount(account.fullSession, { consentVersion: 1 }, ctx()),
      is('VALIDATION_FAILED', (d) => d.fields[0].code === 'CONSENT_OUTDATED'),
    );
    const done = await v2.completeAccount(account.fullSession, { consentVersion: 2 }, ctx());
    assert.deepEqual(done.body, { requirements: [] });
    assert.equal(done.session, undefined, 'the full session is kept');
    const status = await v2.status(account.fullSession);
    assert.equal(status.state, 'ACTIVE');
    assert.deepEqual(status.requirements, []);
    const records = await admin.query(
      'SELECT version, source FROM identity.consent_record WHERE account_id = $1 ORDER BY version',
      [account.fullSession.accountId],
    );
    assert.deepEqual(
      records.rows.map((r) => [r.version, r.source]),
      [
        [1, 'register'],
        [2, 'completion'],
      ],
    );
  });

  test('an active account cannot swap its verified phone through completion', async () => {
    const account = await activeAccount();
    await assert.rejects(
      a.identity.completeAccount(
        account.fullSession,
        { phone: newPhone(), consentVersion: 1 },
        ctx(),
      ),
      is('STATE_CONFLICT'),
    );
  });
});

describe('Google sign-in (mock issuer)', () => {
  async function googleFlow(claims) {
    issuer.state.next = claims;
    const started = await a.oauth.start('google', { returnPath: '/account/complete' }, ctx());
    const binding = started.bindings[0].token;
    const response = await fetch(started.body.authorizationUrl, { redirect: 'manual' });
    const query = new URL(response.headers.get('location')).searchParams;
    return { binding, query };
  }

  test('a new Google identity creates a credential-less pending account', async () => {
    const address = `g-${unique()}@example.com`;
    const { binding, query } = await googleFlow({
      sub: `sub-${unique()}`,
      email: address,
      email_verified: true,
      given_name: 'Ana',
    });
    const result = await a.oauth.callback('google', query, binding, null, ctx());
    assert.match(result.redirect, /\/account\/complete\?outcome=completion_required$/);
    const session = await a.sessions.resolve(result.session.token);
    assert.equal(session.kind, 'RESTRICTED');
    const status = await a.identity.status(session);
    // MA-DEC-019: Google's email_verified is not activation; a Meduzellar code is sent.
    assert.deepEqual(status.requirements, ['email_verification', 'consent']);
    assert.equal(status.emailVerified, false);
    assert.match(codeIn(email, address, 'EMAIL_VERIFY'), /^\d{6}$/);
    assert.equal(status.hasPassword, false);
    assert.deepEqual(status.providers, ['google']);
    const replay = await a.oauth.callback('google', query, binding, null, ctx());
    assert.match(replay.redirect, /outcome=failed/);
  });

  test('a callback from another browser (wrong binding) fails', async () => {
    const { query } = await googleFlow({
      sub: `sub-${unique()}`,
      email: `x-${unique()}@example.com`,
      email_verified: true,
    });
    const result = await a.oauth.callback('google', query, 'x'.repeat(43), null, ctx());
    assert.match(result.redirect, /outcome=failed/);
    assert.equal(result.session, undefined);
  });

  test('an email match never signs in: it needs proof, then links', async () => {
    const owner = await activeAccount();
    const subject = `sub-${unique()}`;
    const { binding, query } = await googleFlow({
      sub: subject,
      email: owner.email,
      email_verified: true,
    });
    const result = await a.oauth.callback('google', query, binding, null, ctx());
    assert.match(result.redirect, /\/login\?outcome=link_required&provider=google$/);
    assert.equal(result.session, undefined, 'no session for an email match');
    const link = result.bindings.find((item) => item.name === 'link').token;
    await assert.rejects(
      a.oauth.confirmPendingLink(link, undefined, null, ctx()),
      is('STATE_CONFLICT'),
    );
    await assert.rejects(
      a.oauth.confirmPendingLink(link, undefined, owner.fullSession, ctx()),
      is('STATE_CONFLICT'),
      'an older session is not proof',
    );
    await a.oauth.startPendingLinkProof(link, ctx());
    const code = codeIn(email, owner.email, 'LINK_PROOF');
    assert.match(code, /^\d{6}$/);
    const linked = await a.oauth.confirmPendingLink(link, code, null, ctx());
    assert.deepEqual(linked.body, { linked: true, provider: 'google' });
    assert.equal(
      email.last(owner.email, 'SECURITY_NOTICE')?.subject,
      'Google was linked to your Meduzellar account',
    );
    const again = await googleFlow({ sub: subject, email: owner.email, email_verified: true });
    const signedIn = await a.oauth.callback('google', again.query, again.binding, null, ctx());
    assert.match(signedIn.redirect, /outcome=signed_in/);
    assert.equal((await a.sessions.resolve(signedIn.session.token)).kind, 'FULL');
  });

  test('a fresh password sign-in proves ownership for linking', async () => {
    const owner = await activeAccount();
    const { binding, query } = await googleFlow({
      sub: `sub-${unique()}`,
      email: owner.email,
      email_verified: true,
    });
    const link = (await a.oauth.callback('google', query, binding, null, ctx())).bindings.find(
      (item) => item.name === 'link',
    ).token;
    const signedIn = await a.identity.signIn(
      { email: owner.email, password: 'correct horse battery' },
      null,
      ctx(),
    );
    const linked = await a.oauth.confirmPendingLink(
      link,
      undefined,
      await a.sessions.resolve(signedIn.session.token),
      ctx(),
    );
    assert.equal(linked.body.linked, true);
  });

  test('an unverified target email receives no link code', async () => {
    const target = await register();
    const { binding, query } = await googleFlow({
      sub: `sub-${unique()}`,
      email: target.email,
      email_verified: true,
    });
    const link = (await a.oauth.callback('google', query, binding, null, ctx())).bindings.find(
      (item) => item.name === 'link',
    ).token;
    const before = email.messages.length;
    await a.oauth.startPendingLinkProof(link, ctx());
    assert.equal(email.messages.length, before);
  });

  test('a social account completes with phone and consent and activates', async () => {
    const address = `s-${unique()}@example.com`;
    const { binding, query } = await googleFlow({
      sub: `sub-${unique()}`,
      email: address,
      email_verified: true,
    });
    const result = await a.oauth.callback('google', query, binding, null, ctx());
    let session = await a.sessions.resolve(result.session.token);
    const phone = newPhone();
    const completed = await a.identity.completeAccount(
      session,
      { phone, consentVersion: 1 },
      ctx(),
    );
    assert.deepEqual(completed.body.requirements, ['email_verification']);
    await a.identity.verifyEmail(session, codeIn(email, address, 'EMAIL_VERIFY'), ctx());
    assert.deepEqual((await a.identity.status(session)).requirements, ['phone_verification']);
    await a.identity.startPhoneVerification(session, ctx());
    const done = await a.identity.verifyPhone(session, codeIn(sms, phone, 'PHONE_VERIFY'), ctx());
    session = await a.sessions.resolve(done.session.token);
    assert.equal(session.kind, 'FULL');
    assert.equal((await a.identity.status(session)).state, 'ACTIVE');
  });
});

describe('GitHub sign-in (mock GitHub)', () => {
  let nextId = 7_000_000 + Math.floor(Math.random() * 1_000_000);
  const githubUser = (overrides = {}) => ({
    user: { id: ++nextId, login: `dev${nextId}`, name: 'Ana Lee', ...overrides.user },
    emails: overrides.emails ?? [],
  });

  async function githubFlow(identity, instance = a) {
    github.state.next = identity;
    const started = await instance.oauth.start(
      'github',
      { returnPath: '/account/complete' },
      ctx(),
    );
    const authorize = new URL(started.body.authorizationUrl);
    assert.equal(authorize.searchParams.get('scope'), 'user:email');
    assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
    const binding = started.bindings[0].token;
    const response = await fetch(authorize, { redirect: 'manual' });
    const query = new URL(response.headers.get('location')).searchParams;
    return { binding, query };
  }

  const identityRow = async (subject) =>
    (
      await admin.query(
        `SELECT e.email_verified_by_provider, a.email_verified_at, a.phone_e164, a.phone_verified_at, a.state
           FROM identity.external_identity e JOIN identity.account a ON a.id = e.account_id
          WHERE e.provider = 'github' AND e.subject = $1`,
        [subject],
      )
    ).rows[0];

  test('a new GitHub identity registers with the verified primary email and a Meduzellar code', async () => {
    const address = `gh-${unique()}@example.com`;
    const identity = githubUser({
      emails: [
        { email: `old-${unique()}@example.com`, primary: false, verified: true },
        { email: address, primary: true, verified: true },
        { email: `claimed-${unique()}@example.com`, primary: false, verified: false },
      ],
    });
    const revokedBefore = github.state.revoked.length;
    const { binding, query } = await githubFlow(identity);
    const result = await a.oauth.callback('github', query, binding, null, ctx());
    assert.match(result.redirect, /\/account\/complete\?outcome=completion_required$/);
    // Revocation runs after the redirect is answered; give it a moment.
    for (let i = 0; i < 50 && github.state.revoked.length === revokedBefore; i++) await delay(20);
    assert.equal(github.state.revoked.length, revokedBefore + 1, 'access token revoked');
    const session = await a.sessions.resolve(result.session.token);
    assert.equal(session.kind, 'RESTRICTED');
    const status = await a.identity.status(session);
    assert.deepEqual(status.requirements, ['email_verification', 'consent']);
    assert.deepEqual(status.providers, ['github']);
    assert.equal(status.hasPassword, false);
    assert.match(codeIn(email, address, 'EMAIL_VERIFY'), /^\d{6}$/);
    const row = await identityRow(String(identity.user.id));
    assert.equal(row.email_verified_by_provider, true);
    assert.equal(row.email_verified_at, null, 'provider verification is not activation');
    const replay = await a.oauth.callback('github', query, binding, null, ctx());
    assert.match(replay.redirect, /outcome=failed/);
  });

  test('with a required phone and no SMS: phone and email code activate; the phone stays unverified; GitHub signs in again', async () => {
    const strict = build(
      readIdentityConfig({ ...environment, IDENTITY_PHONE_REQUIRED: '1', SMS_ADAPTER: 'none' }),
    );
    const address = `gh-${unique()}@example.com`;
    const identity = githubUser({ emails: [{ email: address, primary: true, verified: true }] });
    const first = await githubFlow(identity, strict);
    const result = await strict.oauth.callback('github', first.query, first.binding, null, ctx());
    let session = await strict.sessions.resolve(result.session.token);
    assert.deepEqual((await strict.identity.status(session)).requirements, [
      'phone',
      'email_verification',
      'consent',
    ]);
    // Consent alone does not satisfy a required phone.
    const consentOnly = await strict.identity.completeAccount(
      session,
      { consentVersion: 1 },
      ctx(),
    );
    assert.deepEqual(consentOnly.body.requirements, ['phone', 'email_verification']);
    const phone = '+12025550143';
    const completed = await strict.identity.completeAccount(
      session,
      { phone, consentVersion: 1 },
      ctx(),
    );
    assert.deepEqual(completed.body.requirements, ['email_verification']);
    const done = await strict.identity.verifyEmail(
      session,
      codeIn(email, address, 'EMAIL_VERIFY'),
      ctx(),
    );
    session = await strict.sessions.resolve(done.session.token);
    assert.equal(session.kind, 'FULL');
    const status = await strict.identity.status(session);
    assert.equal(status.state, 'ACTIVE');
    assert.equal(status.emailVerified, true);
    assert.equal(status.phoneVerified, false, 'an email code never verifies a phone');
    const row = await identityRow(String(identity.user.id));
    assert.equal(row.phone_e164, phone);
    assert.equal(row.phone_verified_at, null);
    await assert.rejects(
      strict.identity.requireVerifiedPhone(session),
      is('FORBIDDEN', (detail) => detail.fields?.[0]?.code === 'PHONE_NOT_VERIFIED'),
    );
    assert.equal(sms.last(phone), undefined, 'no SMS was sent');

    const again = await githubFlow(identity, strict);
    const signedIn = await strict.oauth.callback('github', again.query, again.binding, null, ctx());
    assert.match(signedIn.redirect, /\/account\/complete\?outcome=signed_in$/);
    assert.equal((await strict.sessions.resolve(signedIn.session.token)).kind, 'FULL');
  });

  test('no verified, deliverable email: nothing is created and the person is told why', async () => {
    for (const emails of [
      [],
      [{ email: `unverified-${unique()}@example.com`, primary: true, verified: false }],
      [{ email: `${nextId}+dev@users.noreply.github.com`, primary: true, verified: true }],
    ]) {
      const identity = githubUser({ emails });
      const { binding, query } = await githubFlow(identity);
      const result = await a.oauth.callback('github', query, binding, null, ctx());
      assert.match(result.redirect, /\/login\?outcome=email_unavailable&provider=github$/);
      assert.equal(result.session, undefined);
      assert.equal(await identityRow(String(identity.user.id)), undefined);
    }
  });

  test('an email match never signs in: proof by code links GitHub', async () => {
    const owner = await activeAccount();
    const identity = githubUser({
      emails: [{ email: owner.email, primary: true, verified: true }],
    });
    const { binding, query } = await githubFlow(identity);
    const result = await a.oauth.callback('github', query, binding, null, ctx());
    assert.match(result.redirect, /\/login\?outcome=link_required&provider=github$/);
    assert.equal(result.session, undefined, 'no session for an email match');
    const link = result.bindings.find((item) => item.name === 'link').token;
    await a.oauth.startPendingLinkProof(link, ctx());
    assert.equal(
      email.last(owner.email, 'LINK_PROOF')?.subject,
      'Confirm linking GitHub to your Meduzellar account',
    );
    const linked = await a.oauth.confirmPendingLink(
      link,
      codeIn(email, owner.email, 'LINK_PROOF'),
      null,
      ctx(),
    );
    assert.deepEqual(linked.body, { linked: true, provider: 'github' });
    assert.equal(
      email.last(owner.email, 'SECURITY_NOTICE')?.subject,
      'GitHub was linked to your Meduzellar account',
    );
    const again = await githubFlow(identity);
    const signedIn = await a.oauth.callback('github', again.query, again.binding, null, ctx());
    assert.match(signedIn.redirect, /outcome=signed_in/);
    assert.equal((await a.sessions.resolve(signedIn.session.token)).kind, 'FULL');
  });

  test('a GitHub callback cannot complete a Google transaction', async () => {
    const google = await a.oauth.start('google', { returnPath: '/account/complete' }, ctx());
    const state = new URL(google.body.authorizationUrl).searchParams.get('state');
    const result = await a.oauth.callback(
      'github',
      new URLSearchParams({ code: 'x', state }),
      google.bindings[0].token,
      null,
      ctx(),
    );
    assert.match(result.redirect, /outcome=failed/);
  });
});

describe('database guarantees (runtime role mdz_api_identity)', () => {
  let runtime;
  before(async () => {
    runtime = new pg.Client({ connectionString: databaseUrl });
    await runtime.connect();
  });
  after(() => runtime.end());

  const insertAccount = (fields) =>
    runtime.query(
      `INSERT INTO identity.account (id, email_canonical, email_display, phone_e164, state, email_verified_at, phone_verified_at, consent_version, consent_at)
       VALUES (gen_random_uuid(), $1, $1, $2, $3::identity."AccountState", $4, $5, $6, $7)`,
      [
        fields.email,
        fields.phone ?? null,
        fields.state ?? 'PENDING',
        fields.emailVerifiedAt ?? null,
        fields.phoneVerifiedAt ?? null,
        fields.consent ?? null,
        fields.consent ? new Date() : null,
      ],
    );

  test('rejects a non-canonical email, a bad E.164 number and a duplicate email', async () => {
    await assert.rejects(insertAccount({ email: `Upper-${unique()}@Example.com` }), {
      code: '23514',
    });
    await assert.rejects(
      insertAccount({ email: `p-${unique()}@example.com`, phone: '0911234567' }),
      { code: '23514' },
    );
    const address = `dup-${unique()}@example.com`;
    await insertAccount({ email: address });
    await assert.rejects(insertAccount({ email: address }), { code: '23505' });
  });

  test('an ACTIVE account must have verified email and phone and consent', async () => {
    await assert.rejects(insertAccount({ email: `act-${unique()}@example.com`, state: 'ACTIVE' }), {
      code: '23514',
    });
  });

  test('a verified phone belongs to one account only', async () => {
    const phone = newPhone();
    const ids = (
      await admin.query(
        'SELECT id FROM identity.account a WHERE NOT EXISTS (SELECT 1 FROM identity.verified_phone v WHERE v.account_id = a.id) LIMIT 2',
      )
    ).rows.map((row) => row.id);
    await runtime.query(
      'INSERT INTO identity.verified_phone (phone_e164, account_id) VALUES ($1, $2)',
      [phone, ids[0]],
    );
    await assert.rejects(
      runtime.query(
        'INSERT INTO identity.verified_phone (phone_e164, account_id) VALUES ($1, $2)',
        [phone, ids[1]],
      ),
      { code: '23505' },
    );
  });

  test('the runtime role cannot delete, change the schema or read other schemas', async () => {
    await assert.rejects(runtime.query('DELETE FROM identity.session'), { code: '42501' });
    await assert.rejects(runtime.query('CREATE TABLE identity.x (id int)'), { code: '42501' });
    await assert.rejects(
      runtime.query('ALTER TABLE identity.account DROP CONSTRAINT account_phone_e164'),
      { code: '42501' },
    );
    await assert.rejects(runtime.query('SELECT 1 FROM billing.nothing'), (error) =>
      ['42501', '42P01'].includes(error.code),
    );
    const schemas = (
      await runtime.query(
        "SELECT has_schema_privilege('billing', 'USAGE') AS billing, has_schema_privilege('identity', 'USAGE') AS identity",
      )
    ).rows[0];
    assert.deepEqual(schemas, { billing: false, identity: true });
  });

  test('session tokens are stored only as 32-byte hashes', async () => {
    await assert.rejects(
      runtime.query(
        "INSERT INTO identity.session (id, token_hash, account_id, kind, created_at, last_used_at, authenticated_at, idle_expires_at, absolute_expires_at) SELECT gen_random_uuid(), 'raw-token'::bytea, id, 'FULL', now(), now(), now(), now() + interval '1 day', now() + interval '2 days' FROM identity.account LIMIT 1",
      ),
      { code: '23514' },
    );
  });
});
