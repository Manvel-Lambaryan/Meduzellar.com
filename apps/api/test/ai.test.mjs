/* global AbortController, Buffer -- Node 22 globals */
/**
 * AI Assistant (MA-DEC-043) on the compiled API: the real `@google/genai` SDK against a fake
 * Gemini on this computer, with in-memory limits. `pnpm --filter @meduzellar/api test:ai`.
 * Nothing is sent to Google.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, before, describe, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { answerParts, startFakeGemini } from './fake-gemini.mjs';

const require = createRequire(import.meta.url);
const { readAiConfig } = require('../dist/ai/ai.config.js');
const { AiService, secondsUntilPacificMidnight } = require('../dist/ai/ai.service.js');
const { GeminiProvider } = require('../dist/ai/gemini.provider.js');
const { RateLimits } = require('../dist/identity/protection.js');

let fake;
before(async () => {
  fake = await startFakeGemini({ partDelay: 5 });
});
after(() => fake.close());

const full = answerParts.join('');

const provider = (apiKey = 'test-key') =>
  new GeminiProvider({
    apiKey,
    model: 'gemini-3.5-flash-lite',
    baseUrl: fake.url,
    maxOutputTokens: 256,
  });

const ask = (instance, question, signal = new AbortController().signal) =>
  instance.stream({
    system: 'Answer briefly.',
    messages: [{ role: 'user', text: question }],
    signal,
  });

async function read(stream) {
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  return chunks;
}

const rejects = async (work, code) => {
  await assert.rejects(work, (error) => {
    assert.equal(error.code, code, error.reason);
    return true;
  });
};

describe('Gemini provider', () => {
  test('one request with the key in a header, the instruction and the output limit', async () => {
    const before = fake.requests.length;
    const chunks = await read(
      await provider().stream({
        system: 'Answer briefly.',
        messages: [
          { role: 'user', text: 'Hi' },
          { role: 'model', text: 'Hello' },
          { role: 'user', text: 'Բարև' },
        ],
        signal: new AbortController().signal,
      }),
    );
    assert.equal(chunks.map((chunk) => chunk.text).join(''), full);
    assert.equal(chunks.at(-1).finish, 'stop');
    assert.equal(fake.requests.length, before + 1);
    const sent = fake.requests.at(-1);
    assert.equal(sent.path, '/v1/models/gemini-3.5-flash-lite:streamGenerateContent');
    assert.equal(sent.query, '?alt=sse');
    assert.equal(sent.key, 'test-key');
    assert.equal(sent.body.systemInstruction.parts[0].text, 'Answer briefly.');
    assert.equal(sent.body.generationConfig.maxOutputTokens, 256);
    assert.equal(sent.body.tools, undefined);
    assert.deepEqual(
      sent.body.contents.map((turn) => [turn.role, turn.parts[0].text]),
      [
        ['user', 'Hi'],
        ['model', 'Hello'],
        ['user', 'Բարև'],
      ],
    );
  });

  test('failures are named and never retried', async () => {
    for (const [marker, code] of [
      ['[quota-day]', 'AI_QUOTA_EXHAUSTED'],
      ['[quota-minute]', 'AI_PROVIDER_BUSY'],
      ['[unavailable]', 'AI_UNAVAILABLE'],
    ]) {
      const before = fake.requests.length;
      await rejects(ask(provider(), marker), code);
      await delay(50);
      assert.equal(fake.requests.length, before + 1, `${marker} was retried`);
    }
    await rejects(ask(provider('wrong-key'), 'Hi'), 'AI_KEY_REJECTED');
  });

  test('a failure in the middle of the stream arrives as a failure', async () => {
    for (const marker of ['[stream-error]', '[cut]']) {
      const stream = await ask(provider(), marker);
      await rejects(read(stream), 'AI_UNAVAILABLE');
    }
  });

  test('a blocked question ends as blocked', async () => {
    const chunks = await read(await ask(provider(), '[blocked]'));
    assert.equal(chunks.at(-1).finish, 'blocked');
  });

  test('cancelling stops the request to the service', async () => {
    const abort = new AbortController();
    const stream = await ask(provider(), '[slow]', abort.signal);
    const iterator = stream[Symbol.asyncIterator]();
    await iterator.next();
    abort.abort();
    await assert.rejects(iterator.next());
    await delay(400);
    assert.equal(fake.requests.at(-1).aborted, true);
  });
});

/** The service with real limits held in memory, and short timeouts for the tests. */
function service({ apiKey = 'test-key', config = {}, now } = {}) {
  const settings = {
    ...readAiConfig(
      { AI_ASSISTANT_ENABLED: '1', GEMINI_API_KEY: apiKey, AI_GEMINI_BASE_URL: fake.url },
      true,
    ),
    ...config,
  };
  const limits = new RateLimits(Buffer.alloc(32, 1), undefined, {
    aiMonth: settings.monthlyMessages,
    aiDay: settings.dailyRequests,
  });
  return new AiService(settings, limits, settings.apiKey ? provider(apiKey) : undefined, now);
}

const question = (text) => [{ role: 'user', text }];
const run = async (assistant, account, text, signal = new AbortController().signal) => {
  const events = [];
  for await (const event of await assistant.answer(account, question(text), signal)) {
    events.push(event);
  }
  return events;
};
const used = async (assistant, account) => (await assistant.status(account)).allowance.used;

describe('assistant service', () => {
  test('streams the answer and counts it once', async () => {
    const assistant = service();
    const events = await run(assistant, 'a', 'Hi');
    assert.equal(
      events
        .filter((e) => e.type === 'delta')
        .map((e) => e.text)
        .join(''),
      full,
    );
    assert.deepEqual(events.at(-1), { type: 'done', finish: 'stop', remaining: 19 });
    assert.equal(await used(assistant, 'a'), 1);
    assert.equal(await used(assistant, 'b'), 0);
  });

  test('without a key it says so and calls nothing', async () => {
    const assistant = service({ apiKey: '' });
    const before = fake.requests.length;
    await rejects(run(assistant, 'a', 'Hi'), 'AI_NOT_CONFIGURED');
    assert.equal((await assistant.status('a')).configured, false);
    assert.equal(fake.requests.length, before);
  });

  test('one answer at a time for an account', async () => {
    const assistant = service();
    const open = await assistant.answer('a', question('[slow]'), new AbortController().signal);
    await rejects(
      assistant.answer('a', question('Hi'), new AbortController().signal),
      'AI_IN_PROGRESS',
    );
    await run(assistant, 'b', 'Hi');
    for await (const event of open) assert.ok(event);
    await run(assistant, 'a', 'Hi');
  });

  test('per minute and per month limits, per account', async () => {
    const assistant = service({ config: { monthlyMessages: 2 } });
    await run(assistant, 'a', 'one');
    await run(assistant, 'a', 'two');
    await rejects(run(assistant, 'a', 'three'), 'AI_ALLOWANCE_USED');
    await run(assistant, 'b', 'one');
    const busy = service();
    for (let i = 0; i < 6; i += 1) await run(busy, 'c', 'again');
    await assert.rejects(run(busy, 'c', 'again'), (error) => {
      assert.equal(error.code, 'AI_RATE_LIMITED');
      assert.ok(error.retryAfter > 0 && error.retryAfter <= 60);
      return true;
    });
  });

  test('the daily limit of all accounts does not spend the person’s month', async () => {
    const assistant = service({ config: { dailyRequests: 1 } });
    await run(assistant, 'a', 'Hi');
    await rejects(run(assistant, 'b', 'Hi'), 'AI_DAILY_LIMIT');
    assert.equal(await used(assistant, 'b'), 0);
  });

  test('a question with no answer is given back', async () => {
    const assistant = service();
    await rejects(run(assistant, 'a', '[unavailable]'), 'AI_UNAVAILABLE');
    const blocked = await run(assistant, 'a', '[blocked]');
    assert.equal(blocked.at(-1).code, 'AI_BLOCKED');
    assert.equal(await used(assistant, 'a'), 0);
    // Part of an answer counts, and says it was cut.
    const cut = await run(assistant, 'a', '[stream-error]');
    assert.equal(cut.at(0).type, 'delta');
    assert.equal(cut.at(-1).code, 'AI_UNAVAILABLE');
    const unfinished = await run(assistant, 'a', '[no-finish]');
    assert.equal(unfinished.at(-1).code, 'AI_UNAVAILABLE');
    const long = await run(assistant, 'a', '[long]');
    assert.equal(long.at(-1).finish, 'length');
    assert.equal(await used(assistant, 'a'), 3);
  });

  test('a used-up daily quota stops further requests until it resets', async () => {
    let time = new Date('2026-12-24T12:00:00Z');
    const assistant = service({ now: () => time });
    assert.equal(secondsUntilPacificMidnight(time), 20 * 3600);
    await rejects(run(assistant, 'a', '[quota-day]'), 'AI_QUOTA_EXHAUSTED');
    const before = fake.requests.length;
    await rejects(run(assistant, 'b', 'Hi'), 'AI_QUOTA_EXHAUSTED');
    assert.equal(fake.requests.length, before);
    time = new Date('2026-12-25T08:00:01Z');
    await run(assistant, 'b', 'Hi');
    assert.equal(fake.requests.length, before + 1);
  });

  test('silence and very long answers time out', async () => {
    const assistant = service({ config: { idleTimeoutMs: 150 } });
    const stalled = await run(assistant, 'a', '[stall]');
    assert.equal(stalled.at(-1).code, 'AI_TIMEOUT');
    await rejects(run(assistant, 'b', '[hang]'), 'AI_TIMEOUT');
    const slow = service({ config: { timeoutMs: 500 } });
    const events = await run(slow, 'c', '[slow]');
    assert.equal(events.at(-1).code, 'AI_TIMEOUT');
  });

  test('a person who leaves frees the account and stops the request', async () => {
    const assistant = service();
    const gone = new AbortController();
    const stream = await assistant.answer('a', question('[slow]'), gone.signal);
    await stream.next();
    gone.abort();
    const rest = [];
    for await (const event of stream) rest.push(event);
    assert.deepEqual(rest, []);
    await delay(350);
    assert.equal(fake.requests.at(-1).aborted, true);
    await run(assistant, 'a', 'Hi');
    // Leaving before the first part is the same.
    const early = new AbortController();
    const pending = assistant.answer('b', question('[hang]'), early.signal);
    await delay(100);
    early.abort();
    await assert.rejects(pending);
    await run(assistant, 'b', 'Hi');
  });
});
