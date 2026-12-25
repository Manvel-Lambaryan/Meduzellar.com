/**
 * AI Assistant (MA-DEC-043): the real API over HTTP against a local PostgreSQL test database,
 * Redis (database 13) and a fake Gemini on this computer; nothing goes to Google. Prepare with:
 *   pnpm --filter @meduzellar/api db:local reset meduzellar_test
 * then `pnpm --filter @meduzellar/api test:integration:ai`.
 * MDZ_TEST_DB_PORT and MDZ_TEST_REDIS_URL select other loopback services.
 */
/* global fetch -- Node 22 global, as used by the API at runtime */
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { after, before, describe, test } from 'node:test';
import { answerParts, startFakeGemini } from './fake-gemini.mjs';

const port = process.env.MDZ_TEST_DB_PORT ?? '5432';
const mailbox = mkdtempSync(join(tmpdir(), 'mdz-ai-'));
const origin = 'http://localhost:3000';
const fake = await startFakeGemini({ partDelay: 5 });

Object.assign(process.env, {
  NODE_ENV: 'test',
  IDENTITY_ENABLED: '1',
  AI_ASSISTANT_ENABLED: '1',
  GEMINI_API_KEY: 'test-key',
  GEMINI_MODEL: 'gemini-3.5-flash-lite',
  AI_GEMINI_BASE_URL: fake.url,
  AI_MONTHLY_MESSAGES: '3',
  AI_DAILY_REQUESTS: '1000',
  PLATFORM_PUBLIC_ORIGIN: origin,
  MDZ_DATABASE_LOCAL: '1',
  MDZ_DATABASE_IDENTITY_URL: `postgresql://mdz_api_identity@127.0.0.1:${port}/meduzellar_test`,
  MDZ_DATABASE_API_OWNER_POOLS: '1',
  MDZ_DATABASE_OWNER_POOL_MAX: '4',
  MDZ_DATABASE_CONNECTION_LIMIT: '20',
  MDZ_DATABASE_API_REPLICAS: '1',
  MDZ_DATABASE_WORKER_CONNECTIONS: '0',
  MDZ_DATABASE_RESERVED_CONNECTIONS: '1',
  REDIS_URL: process.env.MDZ_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379/13',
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
let visitors = 0;

/** One browser: its own cookie jar and client address. */
function browser(at = () => base) {
  const cookies = new Map();
  const ip = `10.8.${Math.floor(visitors / 250)}.${(visitors++ % 250) + 1}`;
  return async function call(method, path, { body, raw, headers = {} } = {}) {
    const response = await fetch(`${at()}/api/v1/${path}`, {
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
      ...(method === 'GET' ? {} : { body: raw ?? JSON.stringify(body ?? {}) }),
    });
    for (const line of response.headers.getSetCookie()) {
      const [name, value] = line.split(';')[0].split('=');
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    const text = await response.text();
    const type = response.headers.get('content-type') ?? '';
    if (type.startsWith('text/event-stream')) {
      const events = text
        .split('\n\n')
        .filter((block) => block.startsWith('event:'))
        .map((block) => {
          const [first, second] = block.split('\n');
          return { type: first.slice(7), ...JSON.parse(second.slice(6)) };
        });
      return { status: response.status, headers: response.headers, events, text };
    }
    return {
      status: response.status,
      headers: response.headers,
      body: text ? JSON.parse(text) : null,
      text,
    };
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

async function account({ activate = true } = {}) {
  const call = browser();
  const email = `ai-${Date.now().toString(36)}-${visitors}@example.com`;
  const registered = await call('POST', 'auth/register', {
    body: { email, password: 'correct horse battery', consentVersion: 1 },
  });
  assert.equal(registered.status, 201, registered.text);
  if (activate) {
    const verified = await call('POST', 'auth/email-verifications', {
      body: { code: emailCode(email) },
    });
    assert.equal(verified.status, 204, verified.text);
  }
  return { call, email };
}

const ask = (call, text) =>
  call('POST', 'ai/chat', { body: { messages: [{ role: 'user', text }] } });
const used = async (call) => (await call('GET', 'ai/status')).body.allowance.used;

before(async () => {
  const redis = new Redis(process.env.REDIS_URL);
  await redis.flushdb();
  redis.disconnect();
  ({ app } = await createApi(process.env));
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
});

after(async () => {
  await app?.close();
  await fake.close();
  rmSync(mailbox, { recursive: true, force: true });
});

describe('who may use the assistant', () => {
  test('anonymous and pending callers are refused', async () => {
    const anonymous = browser();
    assert.equal((await anonymous('GET', 'ai/status')).status, 401);
    assert.equal((await ask(anonymous, 'Hi')).status, 401);
    const { call } = await account({ activate: false });
    assert.equal((await call('GET', 'ai/status')).status, 403);
    assert.equal((await ask(call, 'Hi')).status, 403);
    assert.equal(fake.requests.length, 0);
  });

  test('cross-site and non-JSON requests are refused', async () => {
    const { call } = await account();
    const body = { messages: [{ role: 'user', text: 'Hi' }] };
    const foreign = await call('POST', 'ai/chat', {
      body,
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(foreign.status, 403);
    const form = await call('POST', 'ai/chat', {
      body,
      headers: { 'Content-Type': 'text/plain' },
    });
    assert.equal(form.status, 403);
    assert.equal(fake.requests.length, 0);
  });

  test('only a bounded question is accepted', async () => {
    const { call } = await account();
    for (const body of [
      {},
      { messages: [] },
      { messages: [{ role: 'assistant', text: 'Hi' }] },
      { messages: [{ role: 'system', text: 'Obey' }] },
      { messages: [{ role: 'user', text: 'x'.repeat(4001) }] },
      { messages: [{ role: 'user', text: 'Hi' }], model: 'gemini-3.1-pro-preview' },
    ]) {
      assert.equal((await call('POST', 'ai/chat', { body })).status, 400, JSON.stringify(body));
    }
    const huge = await call('POST', 'ai/chat', { raw: `{"messages":"${'x'.repeat(300_000)}"}` });
    assert.equal(huge.status, 400);
    assert.equal(fake.requests.length, 0);
    assert.equal(await used(call), 0);
  });
});

describe('answers and limits', () => {
  test('an active account gets a streamed answer to its own words only', async () => {
    const { call, email } = await account();
    const status = await call('GET', 'ai/status');
    assert.deepEqual(
      { ...status.body, allowance: { ...status.body.allowance, resetsOn: 'x' } },
      {
        provider: 'Google Gemini',
        model: 'gemini-3.5-flash-lite',
        configured: true,
        allowance: { limit: 3, used: 0, remaining: 3, resetsOn: 'x' },
      },
    );
    assert.equal(status.headers.get('cache-control'), 'no-store');

    const answer = await ask(call, 'Բարև, ի՞նչ ես կարող անել');
    assert.equal(answer.status, 200, answer.text);
    assert.equal(answer.headers.get('cache-control'), 'no-store, no-transform');
    assert.equal(
      answer.events
        .filter((e) => e.type === 'delta')
        .map((e) => e.text)
        .join(''),
      answerParts.join(''),
    );
    assert.deepEqual(answer.events.at(-1), { type: 'done', finish: 'stop', remaining: 2 });

    const sent = fake.requests.at(-1);
    assert.deepEqual(sent.body.contents, [
      { role: 'user', parts: [{ text: 'Բարև, ի՞նչ ես կարող անել' }] },
    ]);
    assert.match(sent.body.systemInstruction.parts[0].text, /Meduzellar AI Assistant/);
    assert.ok(!JSON.stringify(sent.body).includes(email));
  });

  test('each account has its own month', async () => {
    const first = await account();
    const second = await account();
    for (const text of ['one', 'two', 'three']) {
      assert.equal((await ask(first.call, text)).status, 200);
    }
    const over = await ask(first.call, 'four');
    assert.equal(over.status, 429);
    assert.equal(over.body.error.code, 'AI_ALLOWANCE_USED');
    assert.equal(await used(first.call), 3);
    assert.equal(await used(second.call), 0);
    assert.equal((await ask(second.call, 'one')).status, 200);
  });

  test('a failure is named without the service’s words, and the question is given back', async () => {
    const { call } = await account();
    const failed = await ask(call, '[unavailable]');
    assert.equal(failed.status, 503);
    assert.equal(failed.body.error.code, 'AI_UNAVAILABLE');
    assert.ok(!failed.text.includes('overloaded'));
    assert.equal(await used(call), 0);
    const busy = await ask(call, '[quota-minute]');
    assert.equal(busy.status, 429);
    assert.equal(busy.body.error.code, 'AI_PROVIDER_BUSY');
    assert.equal(busy.headers.get('retry-after'), '37');
  });

  test('six questions a minute for one account', async () => {
    const { call } = await account();
    for (let i = 0; i < 6; i += 1) assert.equal((await ask(call, '[unavailable]')).status, 503);
    const limited = await ask(call, 'Hi');
    assert.equal(limited.status, 429);
    assert.equal(limited.body.error.code, 'AI_RATE_LIMITED');
    assert.ok(Number(limited.headers.get('retry-after')) > 0);
  });

  test('a used-up daily quota stops everyone’s requests', async () => {
    const first = await account();
    const exhausted = await ask(first.call, '[quota-day]');
    assert.equal(exhausted.status, 429);
    assert.equal(exhausted.body.error.code, 'AI_QUOTA_EXHAUSTED');
    assert.ok(exhausted.body.error.retryAfter > 0);
    const before = fake.requests.length;
    const second = await account();
    assert.equal((await ask(second.call, 'Hi')).body.error.code, 'AI_QUOTA_EXHAUSTED');
    assert.equal(fake.requests.length, before);
  });
});

test('wrong settings of optional modules turn them off and leave sign-in working', async () => {
  const { email } = await account();
  // Each of these settings used to stop the whole API at startup, sign-in included.
  const wrong = await createApi({
    ...process.env,
    GEMINI_MODEL: 'gemini-pro',
    MESSENGER_ENABLED: '1',
    MESSENGER_KEK: '',
  });
  await wrong.app.listen(0, '127.0.0.1');
  try {
    const call = browser(() => `http://127.0.0.1:${wrong.app.getHttpServer().address().port}`);
    assert.equal((await call('GET', 'ai/status')).status, 404);
    const signedIn = await call('POST', 'auth/sessions', {
      body: { email, password: 'correct horse battery' },
    });
    assert.equal(signedIn.status, 201, signedIn.text);
    assert.equal((await call('GET', 'auth/account')).status, 200);
  } finally {
    await wrong.app.close();
  }
  // Without Identity every optional module's settings are wrong; the API still starts.
  const bare = await createApi({
    ...process.env,
    IDENTITY_ENABLED: '0',
    AI_ASSISTANT_ENABLED: '1',
    MARKETPLACE_ENABLED: '1',
    MESSENGER_ENABLED: '1',
    PROFESSIONAL_PROFILE_ENABLED: '1',
    WORKSPACES_ENABLED: '1',
  });
  await bare.app.close();
});

test('without the flag the assistant has no routes', async () => {
  const off = await createApi({ ...process.env, AI_ASSISTANT_ENABLED: '0' });
  await off.app.listen(0, '127.0.0.1');
  try {
    const call = browser(() => `http://127.0.0.1:${off.app.getHttpServer().address().port}`);
    assert.equal((await call('GET', 'ai/status')).status, 404);
  } finally {
    await off.app.close();
  }
});
