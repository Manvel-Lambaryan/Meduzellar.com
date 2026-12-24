/**
 * A stand-in for the Gemini API, for tests only: no request leaves this computer. It accepts
 * the key `test-key`. It streams answers, embeds texts and describes models.
 *
 * Markers in the newest question choose the answer: `[quota-day]`, `[quota-minute]`,
 * `[unavailable]`, `[blocked]`, `[long]`, `[slow]`, `[stall]`, `[stream-error]`, `[cut]`,
 * `[no-finish]`, `[hang]`, `[leak]` (answers with its own system instruction) and
 * `[tool:name]` or `[tool:name {"json":"arguments"}]` (answers with a function call).
 *
 * Embeddings are hashed bags of words, so texts sharing words are similar; `[embed-fail]` in a
 * text makes that request fail.
 */
import { createServer } from 'node:http';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';

export const answerParts = [
  'Hello! ',
  'This is a **test** answer.\n\n',
  '```ts\nconst sum = 1 + 1;\n```\n',
  '- first\n- second\n',
];

const errorBody = (code, status, message, details) => ({
  error: { code, message, status, ...(details ? { details } : {}) },
});

const quota = (id) => ({
  '@type': 'type.googleapis.com/google.rpc.QuotaFailure',
  violations: [{ quotaId: id }],
});

const stopWords = new Set(
  (
    'a an and are at be can do does for from how i in is it me my of on or s so that the ' +
    'their they this to was we what when where which who why will with you your'
  ).split(' '),
);

/** A deterministic vector of the words a text uses, without the prompt prefixes. */
export function embedText(text, dimensions) {
  const words = text
    .replace(/^task: search result \| query: /, '')
    .replace(/^title: (.*?) \| text: /s, '$1 ')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu);
  const vector = new Array(dimensions).fill(0);
  for (const word of words ?? []) {
    if (stopWords.has(word)) continue;
    let hash = 2166136261;
    for (const char of word) hash = Math.imul(hash ^ char.codePointAt(0), 16777619) >>> 0;
    vector[hash % dimensions] += 1;
  }
  // A text of stop words only still needs a direction.
  if (vector.every((value) => value === 0)) vector[0] = 1;
  return vector;
}

export async function startFakeGemini({ port = 0, partDelay = 15 } = {}) {
  /** What each request carried, for assertions. */
  const requests = [];
  const server = createServer(async (req, res) => {
    const json = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.url === '/__requests') return json(200, requests);
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://fake');
    const [, model, action] =
      /^\/v1(?:beta)?\/models\/([^/:]+)(?::(\w+))?$/.exec(url.pathname) ?? [];
    const record = {
      method: req.method,
      path: url.pathname,
      query: url.search,
      key: req.headers['x-goog-api-key'],
      body: raw ? JSON.parse(raw) : null,
      aborted: false,
    };
    requests.push(record);
    res.on('close', () => {
      if (!res.writableFinished) record.aborted = true;
    });
    const known =
      (req.method === 'POST' &&
        (action === 'streamGenerateContent' || action === 'batchEmbedContents')) ||
      (req.method === 'GET' && !action);
    if (!model || !known) {
      return json(404, errorBody(404, 'NOT_FOUND', 'Not found'));
    }
    if (record.key !== 'test-key') {
      return json(
        400,
        errorBody(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.', [
          { '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason: 'API_KEY_INVALID' },
        ]),
      );
    }
    if (req.method === 'GET') {
      if (model.includes('missing')) {
        return json(404, errorBody(404, 'NOT_FOUND', 'Model is not found.'));
      }
      return json(200, {
        name: `models/${model}`,
        displayName: model,
        inputTokenLimit: 1_000_000,
        outputTokenLimit: 8192,
        supportedGenerationMethods: ['generateContent'],
      });
    }
    if (action === 'batchEmbedContents') {
      const items = record.body.requests.map((item) => ({
        text: (item.content?.parts ?? []).map((part) => part.text ?? '').join(''),
        dimensions: item.outputDimensionality ?? 3072,
      }));
      if (items.some((item) => item.text.includes('[embed-fail]'))) {
        return json(503, errorBody(503, 'UNAVAILABLE', 'The model is overloaded.'));
      }
      return json(200, {
        embeddings: items.map((item) => ({ values: embedText(item.text, item.dimensions) })),
      });
    }
    const question = (record.body?.contents?.at(-1)?.parts ?? [])
      .map((part) => part.text ?? '')
      .join('');
    const marked = (name) => question.includes(`[${name}]`);
    if (marked('quota-day')) {
      return json(
        429,
        errorBody(429, 'RESOURCE_EXHAUSTED', 'You exceeded your current quota.', [
          quota('GenerateRequestsPerDayPerProjectPerModel-FreeTier'),
        ]),
      );
    }
    if (marked('quota-minute')) {
      return json(
        429,
        errorBody(429, 'RESOURCE_EXHAUSTED', 'Too many requests.', [
          quota('GenerateRequestsPerMinutePerProjectPerModel-FreeTier'),
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' },
        ]),
      );
    }
    if (marked('unavailable')) {
      return json(503, errorBody(503, 'UNAVAILABLE', 'The model is overloaded.'));
    }
    if (marked('hang')) return;

    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (data) => res.write(`data: ${JSON.stringify(data)}\r\n\r\n`);
    if (marked('blocked')) {
      send({ promptFeedback: { blockReason: 'SAFETY' } });
      return res.end();
    }
    const reply = (parts) => {
      send({
        candidates: [{ index: 0, content: { role: 'model', parts }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 4 },
      });
      res.end();
    };
    const tool = /\[tool:([a-z_]+)(?: (\{.*?\}))?\]/s.exec(question);
    if (tool) {
      return reply([{ functionCall: { name: tool[1], args: tool[2] ? JSON.parse(tool[2]) : {} } }]);
    }
    if (marked('leak')) {
      return reply([{ text: record.body.systemInstruction?.parts?.[0]?.text ?? '' }]);
    }
    for (const [index, text] of answerParts.entries()) {
      await delay(marked('slow') ? 300 : partDelay);
      if (res.destroyed) return;
      if (index === 1 && marked('stall')) return;
      if (index === 1 && marked('cut')) return res.destroy();
      if (index === 1 && marked('stream-error')) {
        send(errorBody(503, 'UNAVAILABLE', 'The model is overloaded.'));
        return res.end();
      }
      const last = index === answerParts.length - 1;
      send({
        candidates: [
          {
            index: 0,
            content: { role: 'model', parts: [{ text }] },
            ...(last && !marked('no-finish')
              ? { finishReason: marked('long') ? 'MAX_TOKENS' : 'STOP' }
              : {}),
          },
        ],
        usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 4 * (index + 1) },
      });
    }
    res.end();
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    requests,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(resolve);
      }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const fake = await startFakeGemini({ port: Number(process.env.FAKE_GEMINI_PORT ?? 4399) });
  process.stdout.write(`Fake Gemini on ${fake.url}\n`);
}
