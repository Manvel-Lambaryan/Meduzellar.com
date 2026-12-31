/**
 * B-03a professional profile: the real API over HTTP against a local PostgreSQL test database
 * and Redis (database 14). Prepare once with:
 *   pnpm --filter @meduzellar/api db:local reset meduzellar_test
 * then `pnpm --filter @meduzellar/api test:integration:profile`.
 * MDZ_TEST_DB_PORT selects another loopback PostgreSQL port.
 */
/* global fetch -- Node 22 global, as used by the API at runtime */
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
const mailbox = mkdtempSync(join(tmpdir(), 'mdz-profile-'));
const origin = 'http://localhost:3000';

Object.assign(process.env, {
  NODE_ENV: 'test',
  IDENTITY_ENABLED: '1',
  PROFESSIONAL_PROFILE_ENABLED: '1',
  PLATFORM_PUBLIC_ORIGIN: origin,
  MDZ_DATABASE_LOCAL: '1',
  MDZ_DATABASE_IDENTITY_URL: database('mdz_api_identity'),
  MDZ_DATABASE_PROFESSIONAL_NETWORK_URL: database('mdz_api_professional_network'),
  MDZ_DATABASE_API_OWNER_POOLS: '2',
  MDZ_DATABASE_OWNER_POOL_MAX: '3',
  MDZ_DATABASE_CONNECTION_LIMIT: '20',
  MDZ_DATABASE_API_REPLICAS: '1',
  MDZ_DATABASE_WORKER_CONNECTIONS: '0',
  MDZ_DATABASE_RESERVED_CONNECTIONS: '1',
  REDIS_URL: new URL('/14', process.env.MDZ_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379').href,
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
  const ip = `10.9.${Math.floor(visitors / 250)}.${(visitors++ % 250) + 1}`;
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
    return { status: response.status, body: text ? JSON.parse(text) : null };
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

const save = (call, version, body) =>
  call('PATCH', 'network/me/profile', { body, headers: { 'If-Match': String(version) } });

const selection = {
  status: 'student',
  categories: ['software', 'devops-cloud'],
  specializations: [
    { code: 'backend-developer', level: 'senior', primary: true },
    { code: 'devops-engineer', level: null, primary: false },
  ],
  skills: ['typescript', 'docker'],
  workArrangements: ['remote'],
  employmentTypes: ['internship'],
  openToWork: true,
  step: 4,
};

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

describe('who may have a professional profile', () => {
  test('anonymous callers are refused; the catalogue is public', async () => {
    const call = browser();
    assert.equal((await call('GET', 'network/me/onboarding')).status, 401);
    assert.equal((await call('GET', 'network/me/profile')).status, 401);
    const taxonomy = await call('GET', 'network/taxonomy');
    assert.equal(taxonomy.status, 200);
    assert.equal(taxonomy.body.categories.length, 16);
  });

  test('an account that is not active yet is refused', async () => {
    const { call } = await account('USER', { activate: false });
    assert.equal((await call('GET', 'network/me/profile')).status, 403);
    assert.equal((await save(call, 0, selection)).status, 403);
  });

  test('an Office account cannot create one, and cannot turn itself into a User', async () => {
    const { call } = await account('OFFICE');
    assert.deepEqual((await call('GET', 'network/me/onboarding')).body, {
      audience: 'OFFICE',
      state: null,
    });
    assert.equal((await call('GET', 'network/me/profile')).status, 403);
    assert.equal((await save(call, 0, selection)).status, 403);
    assert.equal(
      (await call('POST', 'network/me/profile/onboarding', { body: { action: 'skip' } })).status,
      403,
    );
    assert.equal(
      (await call('POST', 'auth/account/intent', { body: { intent: 'USER' } })).status,
      409,
    );
    await call('POST', 'auth/account/completion', { body: { consentVersion: 1, intent: 'USER' } });
    assert.equal((await save(call, 0, selection)).status, 403);
  });

  test('an account without a choice makes it once', async () => {
    const { call } = await account(undefined);
    assert.equal((await call('GET', 'network/me/onboarding')).body.audience, 'UNDECIDED');
    assert.equal((await save(call, 0, selection)).status, 403);
    const choose = (intent) => call('POST', 'auth/account/intent', { body: { intent } });
    assert.equal((await choose('USER')).status, 204);
    assert.equal((await choose('USER')).status, 204);
    assert.equal((await choose('OFFICE')).status, 409);
    assert.equal((await call('GET', 'network/me/onboarding')).body.state, 'NOT_STARTED');
  });
});

describe('saving a profile', () => {
  test('stores several directions, levels and skills, and survives signing in again', async () => {
    const { call, email } = await account('USER');
    assert.equal((await call('GET', 'network/me/profile')).body.version, 0);
    const saved = await save(call, 0, selection);
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.onboardingState, 'IN_PROGRESS');
    assert.deepEqual(saved.body.specializations, selection.specializations);
    assert.deepEqual(saved.body.skills, selection.skills);

    await call('DELETE', 'auth/sessions/current');
    const again = browser();
    assert.equal((await again('POST', 'auth/sessions', { body: { email, password } })).status, 201);
    const resumed = (await again('GET', 'network/me/profile')).body;
    assert.deepEqual(resumed, saved.body);
    assert.equal(resumed.step, 4);

    const finish = (action) => again('POST', 'network/me/profile/onboarding', { body: { action } });
    assert.equal((await finish('complete')).body.onboardingState, 'COMPLETED');
    assert.equal((await finish('skip')).body.onboardingState, 'COMPLETED');
    const current = (await again('GET', 'network/me/profile')).body;
    const edited = await save(again, current.version, { skills: ['go'] });
    assert.equal(edited.body.onboardingState, 'COMPLETED');
    assert.deepEqual(edited.body.skills, ['go']);
    assert.deepEqual(edited.body.specializations, selection.specializations);
  });

  test('skipping needs no profession and leaves the account active', async () => {
    const { call } = await account('USER');
    const skipped = await call('POST', 'network/me/profile/onboarding', {
      body: { action: 'skip' },
    });
    assert.equal(skipped.body.onboardingState, 'SKIPPED');
    assert.equal((await call('GET', 'auth/account')).body.state, 'ACTIVE');
    const undecided = await save(call, skipped.body.version, {
      categories: ['exploring'],
      specializations: [{ code: 'not-sure-yet', level: null, primary: false }],
    });
    assert.equal(undecided.status, 200);
  });

  test('refuses bad input', async () => {
    const { call } = await account('USER');
    const spec = (code, primary = false) => ({ code, level: null, primary });
    const bad = [
      { skills: ['cobol-9000'] },
      { status: 'admin' },
      { skills: ['go', 'go'] },
      { categories: ['software'], specializations: [spec('ai-engineer')] },
      {
        categories: ['software'],
        specializations: [spec('web-developer'), spec('web-developer')],
      },
      {
        categories: ['software'],
        specializations: [spec('web-developer', true), spec('game-developer', true)],
      },
      { accountId: '0193a000-0000-7000-8000-000000000001' },
      { onboardingState: 'COMPLETED' },
      { skills: Array.from({ length: 5000 }, () => 'go') },
    ];
    for (const body of bad) {
      const answer = await save(call, 0, body);
      assert.equal(answer.status, 400, JSON.stringify(body).slice(0, 120));
    }
    assert.equal((await call('PATCH', 'network/me/profile', { body: {} })).status, 428);
    const foreign = await call('PATCH', 'network/me/profile', {
      body: selection,
      headers: { 'If-Match': '0', Origin: 'https://evil.example' },
    });
    assert.equal(foreign.status, 403);
    assert.equal((await call('GET', 'network/me/profile')).body.version, 0);
  });

  test('a stale or concurrent save conflicts instead of overwriting', async () => {
    const { call } = await account('USER');
    const first = await Promise.all([save(call, 0, { step: 2 }), save(call, 0, { step: 3 })]);
    assert.deepEqual(first.map((answer) => answer.status).sort(), [200, 409]);
    assert.equal((await save(call, 0, { step: 5 })).status, 409);
  });

  test('professional titles change no permission and stay private to their owner', async () => {
    const one = await account('USER');
    const two = await account('USER');
    await save(one.call, 0, {
      categories: ['business', 'architecture-leadership'],
      specializations: [
        { code: 'founder', level: 'distinguished', primary: true },
        { code: 'chief-technology-officer', level: null, primary: false },
      ],
    });
    const status = (await one.call('GET', 'auth/account')).body;
    assert.equal(status.state, 'ACTIVE');
    assert.equal('roles' in status, false);
    assert.equal((await two.call('GET', 'network/me/profile')).body.version, 0);
  });
});

describe('database least privilege (ADR-014)', () => {
  const can = async (role, privilege, table) =>
    (await admin.query('SELECT has_table_privilege($1, $2, $3) AS ok', [role, table, privilege]))
      .rows[0].ok;

  test('each runtime role reaches only its own schema', async () => {
    const network = 'mdz_api_professional_network';
    const table = 'professional_network.professional_profile';
    const reach = await admin.query(
      `SELECT has_schema_privilege($1, 'identity', 'USAGE') AS network,
              has_schema_privilege('mdz_api_identity', 'professional_network', 'USAGE') AS identity`,
      [network],
    );
    assert.deepEqual(reach.rows[0], { network: false, identity: false });
    assert.equal(await can(network, 'UPDATE', table), true);
    assert.equal(await can(network, 'DELETE', table), false);
  });
});
