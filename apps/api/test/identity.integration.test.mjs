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
import { URL } from 'node:url';
/* global fetch -- Node 22 global, as used by the API at runtime */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';
import pg from 'pg';
import { startMockIssuer } from './mock-oidc-issuer.mjs';

const databaseUrl = 'postgresql://mdz_api_identity@127.0.0.1:5432/meduzellar_test';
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
const { MemoryMailbox } = require('../dist/notifications/messaging.js');
const { readIdentityConfig } = require('../dist/identity/identity.config.js');

const clientId = 'it-client';
const clientSecret = 'it-secret';
let issuer;
let redis;
let config; // MA-DEC-019 default: activation by email code, phone verification optional
let strictConfig; // ACTIVATION_REQUIRES_PHONE_VERIFICATION=1 (MA-DEC-016 policy, SMS path)
const email = new MemoryMailbox();
const sms = new MemoryMailbox();
const instances = [];
let a; // instance 1
let b; // instance 2
let s; // instance with phone verification required for activation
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

function build(settings = config, mailbox = email) {
  const config = settings;
  const database = new OwnerDatabaseService();
  const store = new IdentityStore(database);
  const sessions = new Sessions(store, redis);
  // In memory mode both instances share one limiter set, so per-account limits still hold.
  const limits = memoryRedis
    ? (sharedLimits[0] ??= new RateLimits(config.codePepper, undefined))
    : new RateLimits(config.codePepper, redis);
  const identity = new IdentityService(
    config,
    store,
    sessions,
    limits,
    { verify: async () => {} },
    { isBreached: async (password) => password === 'password1234-breached' },
    mailbox,
    sms,
  );
  const providers = new Map([['google', new GoogleOidc(config.google, false)]]);
  const oauth = new OAuthService(config, store, sessions, limits, identity, mailbox, providers);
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

/**
 * An ACTIVE account with a FULL session under the instance's policy: email code only by
 * default (MA-DEC-019), email then phone code on the strict instance.
 */
async function activeAccount(instance = a) {
  const account = await register(instance);
  let done = await instance.identity.verifyEmail(
    account.session,
    codeIn(email, account.email, 'EMAIL_VERIFY'),
    account.token,
    ctx(),
  );
  if (!done.session) {
    await instance.identity.startPhoneVerification(account.session, ctx());
    done = await instance.identity.verifyPhone(
      account.session,
      codeIn(sms, account.phone, 'PHONE_VERIFY'),
      ctx(),
    );
  }
  return {
    ...account,
    full: done.session,
    fullSession: await instance.sessions.resolve(done.session.token),
  };
}

/** An ACTIVE account that has also verified its phone (optional step under MA-DEC-019). */
async function verifiedPhoneAccount() {
  const account = await activeAccount();
  await a.identity.startPhoneVerification(account.fullSession, ctx());
  await a.identity.verifyPhone(
    account.fullSession,
    codeIn(sms, account.phone, 'PHONE_VERIFY'),
    ctx(),
  );
  return account;
}

before(async () => {
  issuer = await startMockIssuer({ clientId, clientSecret });
  const settings = {
    IDENTITY_CODE_PEPPER: 'a1'.repeat(32),
    IDENTITY_DATA_KEY: 'b2'.repeat(32),
    REDIS_URL: 'redis://127.0.0.1:6379/15',
    SMS_COUNTRY_ALLOWLIST: 'AM',
    AUTH_PROVIDERS_ENABLED: 'google',
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
    GOOGLE_REDIRECT_URI: 'http://localhost:3000/api/v1/auth/oauth/google/callback',
    GOOGLE_ISSUER: issuer.issuer,
  };
  config = readIdentityConfig(settings);
  strictConfig = readIdentityConfig({ ...settings, ACTIVATION_REQUIRES_PHONE_VERIFICATION: '1' });
  assert.equal(config.phoneVerificationRequired, false);
  redis = memoryRedis ? memoryStore() : connectRedis(config.redisUrl);
  // connectRedis disables the offline queue: wait for the connection before the first command.
  if (!memoryRedis && redis.status !== 'ready') {
    await new Promise((resolve, reject) => {
      redis.once('ready', resolve);
      redis.once('error', reject);
    });
  }
  await redis.flushdb();
  a = build();
  b = build();
  s = build(strictConfig);
  admin = new pg.Client({ connectionString: 'postgresql://127.0.0.1:5432/meduzellar_test' });
  await admin.connect();
});

after(async () => {
  await Promise.all(instances.map((instance) => instance.database.onModuleDestroy()));
  await admin?.end();
  redis?.disconnect();
  await issuer?.close();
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
    assert.equal(status.emailVerified, false);
    assert.equal(status.phoneVerified, false);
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
    assert.deepEqual(
      status.requirements,
      ['email_verification'],
      'a decoy looks like a new account',
    );
    await assert.rejects(
      a.identity.verifyEmail(decoy, '000000', second.session.token, ctx()),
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
        a.identity.verifyEmail(account.session, wrong, account.token, ctx()),
        is('VALIDATION_FAILED', (d) => d.attemptsLeft === left),
      );
    }
    await assert.rejects(
      a.identity.verifyEmail(account.session, wrong, account.token, ctx()),
      is('STATE_CONFLICT', (d) => d.attemptsLeft === 0),
    );
    await assert.rejects(
      a.identity.verifyEmail(account.session, right, account.token, ctx()),
      is('STATE_CONFLICT'),
    );
  });

  test('parallel wrong codes from two instances never exceed the attempt limit', async () => {
    const account = await register();
    const right = codeIn(email, account.email, 'EMAIL_VERIFY');
    const wrong = right === '999999' ? '888888' : '999999';
    const results = await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        (i % 2 ? a : b).identity.verifyEmail(account.session, wrong, account.token, ctx()),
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
      a.identity.verifyEmail(account.session, code, account.token, ctx()),
      b.identity.verifyEmail(account.session, code, account.token, ctx()),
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
      await assert.rejects(a.identity.verifyEmail(account.session, original, account.token, ctx()));
    }
    await a.identity.verifyEmail(account.session, fresh, account.token, ctx());
  });
});

describe('email delivery (Resend outage)', () => {
  const failing = {
    sent: 0,
    async send() {
      this.sent += 1;
      throw new Error('provider down');
    },
  };

  test('registration and Google sign-up still succeed; resend reports the outage', async () => {
    const broken = build(config, failing);
    const account = await register(broken);
    assert.equal(account.result.body.verificationPending, true);
    assert.equal(account.session.kind, 'RESTRICTED');
    assert.equal(failing.sent, 1);
    await assert.rejects(
      broken.identity.resendEmailVerification(account.session, ctx()),
      is('DEPENDENCY_UNAVAILABLE'),
    );
  });

  test('recovery answers the same whether or not delivery works (no account enumeration)', async () => {
    const broken = build(config, failing);
    const existing = await register();
    const known = await broken.identity.startRecovery({ email: existing.email }, ctx());
    const unknown = await broken.identity.startRecovery(
      { email: `none-${unique()}@example.com` },
      ctx(),
    );
    assert.deepEqual(Object.keys(known).sort(), Object.keys(unknown).sort());
    assert.equal(known.body, null);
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

  test('MA-DEC-019: email code + phone number + consent activate; the phone stays unverified', async () => {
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
    assert.equal(status.emailVerified, true);
    assert.equal(status.phoneVerified, false, 'an email code never verifies a phone');
    const row = (
      await admin.query(
        'SELECT phone_e164, phone_verified_at, (SELECT count(*)::int FROM identity.verified_phone v WHERE v.account_id = a.id) AS owned FROM identity.account a WHERE id = $1',
        [status.accountId],
      )
    ).rows[0];
    assert.deepEqual(row, { phone_e164: account.phone, phone_verified_at: null, owned: 0 });
    assert.equal(sms.last(account.phone), undefined, 'no SMS was sent');
    const events = (
      await admin.query(
        'SELECT type FROM identity.outbox_event WHERE aggregate_id = $1 ORDER BY id',
        [status.accountId],
      )
    ).rows.map((row) => row.type);
    assert.deepEqual(events, [
      'identity.user_registered',
      'identity.email_verified',
      'identity.account_activated',
    ]);
  });

  test('phone verification stays available after activation and is a separate state', async () => {
    const account = await verifiedPhoneAccount();
    const status = await a.identity.status(account.fullSession);
    assert.equal(status.state, 'ACTIVE');
    assert.equal(status.emailVerified, true);
    assert.equal(status.phoneVerified, true);
  });

  test('sensitive operations require a verified phone, never an email code', async () => {
    const pending = await register();
    await assert.rejects(a.identity.requireVerifiedPhone(pending.session), is('FORBIDDEN'));
    const active = await activeAccount();
    await assert.rejects(
      a.identity.requireVerifiedPhone(active.fullSession),
      is('FORBIDDEN', (d) => d.fields?.[0]?.code === 'PHONE_NOT_VERIFIED'),
    );
    await a.identity.startPhoneVerification(active.fullSession, ctx());
    await a.identity.verifyPhone(
      active.fullSession,
      codeIn(sms, active.phone, 'PHONE_VERIFY'),
      ctx(),
    );
    const allowed = await a.identity.requireVerifiedPhone(active.fullSession);
    assert.equal(allowed.id, active.fullSession.id);
  });

  test('policy on (MA-DEC-016): email + phone + consent activates and rotates to a full session', async () => {
    const pending = await register(s);
    const afterEmail = await s.identity.verifyEmail(
      pending.session,
      codeIn(email, pending.email, 'EMAIL_VERIFY'),
      pending.token,
      ctx(),
    );
    assert.equal(afterEmail.session, undefined, 'the email code alone does not activate');
    assert.deepEqual((await s.identity.status(pending.session)).requirements, [
      'phone_verification',
    ]);
    const account = await activeAccount(s);
    assert.equal(account.fullSession.kind, 'FULL');
    assert.equal(
      await s.sessions.resolve(account.token),
      null,
      'the restricted session was revoked',
    );
    const status = await s.identity.status(account.fullSession);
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

  test('a number verified by another account gets no SMS and the same answer', async () => {
    const owner = await verifiedPhoneAccount();
    const other = await register(a, { phone: owner.phone });
    await a.identity.verifyEmail(
      other.session,
      codeIn(email, other.email, 'EMAIL_VERIFY'),
      other.token,
      ctx(),
    );
    const sentBefore = sms.messages.length;
    const answer = await a.identity.startPhoneVerification(other.session, ctx());
    assert.deepEqual(Object.keys(answer).sort(), ['expiresAt', 'resendAvailableAt']);
    assert.equal(sms.messages.length, sentBefore, 'no SMS was sent');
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
        account.token,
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

  test('numbers outside the SMS allowlist or not mobile are refused', async () => {
    const account = await register(a, { phone: '+447400123456' });
    await a.identity.verifyEmail(
      account.session,
      codeIn(email, account.email, 'EMAIL_VERIFY'),
      account.token,
      ctx(),
    );
    await assert.rejects(
      a.identity.startPhoneVerification(account.session, ctx()),
      is('VALIDATION_FAILED', (d) => d.fields[0].code === 'PHONE_NOT_SUPPORTED'),
    );
  });
});

describe('sign-in and sessions', () => {
  test('wrong password and unknown email look the same', async () => {
    const account = await activeAccount();
    const wrong = a.identity.signIn(
      { email: account.email, password: 'not the password!' },
      null,
      ctx(),
    );
    const unknown = a.identity.signIn(
      { email: `nobody-${unique()}@example.com`, password: 'not the password!' },
      null,
      ctx(),
    );
    // Both run concurrently: attach both handlers at once so neither rejection is unhandled.
    await Promise.all(
      [wrong, unknown].map((attempt) =>
        assert.rejects(
          attempt,
          is('UNAUTHENTICATED', (d) => d.fields[0].code === 'INVALID_CREDENTIALS'),
        ),
      ),
    );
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

  test('an account is locked out after repeated failures, across IP addresses', async () => {
    const account = await activeAccount();
    for (let i = 0; i < 5; i += 1) {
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

  test('a user can revoke only their own sessions', async () => {
    const one = await activeAccount();
    const two = await activeAccount();
    await a.identity.revokeSession(one.fullSession, two.fullSession.id, ctx());
    assert.ok(await a.sessions.resolve(two.full.token), 'foreign session untouched');
    await a.identity.revokeSession(one.fullSession, one.fullSession.id, ctx());
    assert.equal(await a.sessions.resolve(one.full.token), null);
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
    await a.identity.completeRecovery(
      { challenge: code, newPassword: 'a brand new password' },
      binding,
      ctx(),
    );
    assert.equal(await a.sessions.resolve(account.full.token), null, 'all sessions revoked');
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
    // MA-DEC-019: Google's email_verified is kept on the identity, but the mailbox is proven
    // with a Meduzellar code.
    assert.deepEqual(status.requirements, ['email_verification', 'phone', 'consent']);
    // The code is sent when the person reaches the code step, not at the callback.
    assert.equal(email.last(address, 'EMAIL_VERIFY'), undefined);
    await a.identity.completeAccount(session, { phone: newPhone(), consentVersion: 1 }, ctx());
    const sent = email.last(address, 'EMAIL_VERIFY');
    const code = codeIn(email, address, 'EMAIL_VERIFY');
    assert.match(code, /^\d{6}$/);
    assert.ok(sent.subject.startsWith(code), 'the code leads the subject');
    assert.ok(
      sent.html.includes(code) && !/<a\s|href=/i.test(sent.html),
      'HTML has the code, no links',
    );
    // Completing again while that code is valid does not send another one.
    await a.identity.completeAccount(session, { consentVersion: 1 }, ctx());
    assert.equal(email.messages.filter((m) => m.to === address).length, 1);
    const identityRow = (
      await admin.query(
        'SELECT i.email_verified_by_provider, a.email_verified_at FROM identity.external_identity i JOIN identity.account a ON a.id = i.account_id WHERE a.id = $1',
        [status.accountId],
      )
    ).rows[0];
    assert.deepEqual(identityRow, { email_verified_by_provider: true, email_verified_at: null });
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

  test('a second Google identity for an already-linked email fails without a pending link', async () => {
    const owner = await activeAccount();
    const first = await googleFlow({
      sub: `sub-${unique()}`,
      email: owner.email,
      email_verified: true,
    });
    const link = (
      await a.oauth.callback('google', first.query, first.binding, null, ctx())
    ).bindings.find((item) => item.name === 'link').token;
    await a.oauth.startPendingLinkProof(link, ctx());
    await a.oauth.confirmPendingLink(link, codeIn(email, owner.email, 'LINK_PROOF'), null, ctx());

    const before = email.messages.length;
    const other = await googleFlow({
      sub: `sub-${unique()}`,
      email: owner.email,
      email_verified: true,
    });
    const result = await a.oauth.callback('google', other.query, other.binding, null, ctx());
    assert.match(result.redirect, /\/login\?outcome=failed$/);
    assert.equal(result.session, undefined);
    assert.equal(
      result.bindings.find((item) => item.name === 'link'),
      undefined,
    );
    assert.equal(email.messages.length, before, 'no proof email for a link that cannot complete');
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
    const done = await a.identity.verifyEmail(
      session,
      codeIn(email, address, 'EMAIL_VERIFY'),
      result.session.token,
      ctx(),
    );
    session = await a.sessions.resolve(done.session.token);
    assert.equal(session.kind, 'FULL');
    const status = await a.identity.status(session);
    assert.equal(status.state, 'ACTIVE');
    assert.equal(status.phoneVerified, false);
    assert.equal(sms.last(phone), undefined, 'no SMS was sent');
  });

  test('policy on: a social account also needs its phone code after the email code', async () => {
    const address = `st-${unique()}@example.com`;
    issuer.state.next = { sub: `sub-${unique()}`, email: address, email_verified: true };
    const started = await s.oauth.start('google', { returnPath: '/account/complete' }, ctx());
    const response = await fetch(started.body.authorizationUrl, { redirect: 'manual' });
    const query = new URL(response.headers.get('location')).searchParams;
    const result = await s.oauth.callback('google', query, started.bindings[0].token, null, ctx());
    const session = await s.sessions.resolve(result.session.token);
    const completed = await s.identity.completeAccount(
      session,
      { phone: newPhone(), consentVersion: 1 },
      ctx(),
    );
    assert.deepEqual(completed.body.requirements, ['email_verification', 'phone_verification']);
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

  test('an ACTIVE account must have a verified email, a phone number and consent', async () => {
    await assert.rejects(insertAccount({ email: `act-${unique()}@example.com`, state: 'ACTIVE' }), {
      code: '23514',
    });
    const complete = { state: 'ACTIVE', emailVerifiedAt: new Date(), consent: 1 };
    await assert.rejects(insertAccount({ ...complete, email: `np-${unique()}@example.com` }), {
      code: '23514',
    });
    await assert.rejects(
      insertAccount({
        ...complete,
        email: `ne-${unique()}@example.com`,
        phone: newPhone(),
        emailVerifiedAt: null,
      }),
      { code: '23514' },
    );
    // MA-DEC-019: phone verification is not part of the activation floor.
    await insertAccount({ ...complete, email: `ok-${unique()}@example.com`, phone: newPhone() });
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

  test('timestamps are stored as the real instant whatever the server time zone', async () => {
    await runtime.query("SET TIME ZONE 'Asia/Yerevan'");
    const before = Date.now();
    const created = await register();
    const { rows } = await runtime.query(
      'SELECT extract(epoch FROM created_at) * 1000 AS ms FROM identity.account WHERE email_canonical = $1',
      [created.email],
    );
    assert.ok(Math.abs(Number(rows[0].ms) - before) < 60_000, 'created_at is not shifted');
  });
});
