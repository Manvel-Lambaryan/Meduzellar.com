import { IdentityError } from './errors';
import { readIdentityConfig } from './identity.config';
import { TurnstileCheck } from './protection';

const testSecret = '1x0000000000000000000000000000000AA';
const testSiteKey = '1x00000000000000000000AA';
const baseEnv = { IDENTITY_CODE_PEPPER: 'ab'.repeat(32), IDENTITY_DATA_KEY: 'cd'.repeat(32) };

function fakeFetch(answer: unknown | (() => never)) {
  const calls: Array<{ url: string; body: URLSearchParams }> = [];
  const fetcher = (async (url: string, init: { body: URLSearchParams }) => {
    calls.push({ url, body: init.body });
    if (typeof answer === 'function') (answer as () => never)();
    return { json: async () => answer } as Response;
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'OK',
    (error: unknown) => (error instanceof IdentityError ? error.code : 'OTHER'),
  );

describe('Turnstile server check', () => {
  it('skips the check when no secret is configured (local development)', async () => {
    const { fetcher, calls } = fakeFetch({ success: false });
    const check = new TurnstileCheck({ secret: undefined, hostname: 'x', strict: false }, fetcher);
    expect(await code(check.verify(undefined, '10.0.0.1', 'register'))).toBe('OK');
    expect(calls).toHaveLength(0);
  });

  it('requires a token of at most 2048 characters before calling Cloudflare', async () => {
    const { fetcher, calls } = fakeFetch({ success: true });
    const check = new TurnstileCheck({ secret: testSecret, hostname: 'x', strict: false }, fetcher);
    expect(await code(check.verify(undefined, '10.0.0.1', 'register'))).toBe('BOT_CHECK_FAILED');
    expect(await code(check.verify('a'.repeat(2049), '10.0.0.1', 'register'))).toBe(
      'BOT_CHECK_FAILED',
    );
    expect(calls).toHaveLength(0);
  });

  it('sends secret, token and a real IP to siteverify; omits an unknown IP', async () => {
    const { fetcher, calls } = fakeFetch({ success: true, hostname: 'example.com' });
    const check = new TurnstileCheck({ secret: testSecret, hostname: 'x', strict: false }, fetcher);
    expect(await code(check.verify('tok', '203.0.113.9', 'recovery'))).toBe('OK');
    expect(await code(check.verify('tok', 'unknown', 'recovery'))).toBe('OK');
    expect(calls[0]!.url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(Object.fromEntries(calls[0]!.body)).toEqual({
      secret: testSecret,
      response: 'tok',
      remoteip: '203.0.113.9',
    });
    expect(calls[1]!.body.has('remoteip')).toBe(false);
  });

  it('refuses a failed or spent token', async () => {
    for (const answer of [
      { success: false },
      { success: false, 'error-codes': ['timeout-or-duplicate'] },
    ]) {
      const { fetcher } = fakeFetch(answer);
      const check = new TurnstileCheck(
        { secret: testSecret, hostname: 'x', strict: false },
        fetcher,
      );
      expect(await code(check.verify('tok', '10.0.0.1', 'register'))).toBe('BOT_CHECK_FAILED');
    }
  });

  it('reports an outage or a broken secret as a dependency failure, not as a bot', async () => {
    const answers: unknown[] = [
      () => {
        throw new Error('network');
      },
      { success: false, 'error-codes': ['internal-error'] },
      { success: false, 'error-codes': ['invalid-input-secret'] },
    ];
    for (const answer of answers) {
      const { fetcher } = fakeFetch(answer);
      const check = new TurnstileCheck(
        { secret: testSecret, hostname: 'x', strict: false },
        fetcher,
      );
      expect(await code(check.verify('tok', '10.0.0.1', 'register'))).toBe(
        'DEPENDENCY_UNAVAILABLE',
      );
    }
  });

  it('in production accepts only tokens issued on our hostname for this form', async () => {
    const run = async (answer: object) => {
      const { fetcher } = fakeFetch({ success: true, ...answer });
      const check = new TurnstileCheck(
        { secret: testSecret, hostname: 'meduzellar.com', strict: true },
        fetcher,
      );
      return code(check.verify('tok', '10.0.0.1', 'register'));
    };
    expect(await run({ hostname: 'meduzellar.com', action: 'register' })).toBe('OK');
    expect(await run({ hostname: 'evil.example', action: 'register' })).toBe('BOT_CHECK_FAILED');
    expect(await run({ hostname: 'meduzellar.com', action: 'recovery' })).toBe('BOT_CHECK_FAILED');
    // What Cloudflare's test secret answers: refused in production.
    expect(await run({ hostname: 'example.com' })).toBe('BOT_CHECK_FAILED');
  });
});

describe('Turnstile configuration', () => {
  it('is off by default in development', () => {
    const config = readIdentityConfig(baseEnv);
    expect(config.turnstileSecret).toBeUndefined();
    expect(config.turnstileSiteKey).toBeUndefined();
  });

  it('accepts the site key and secret together (Cloudflare test keys)', () => {
    const config = readIdentityConfig({
      ...baseEnv,
      TURNSTILE_SITE_KEY: testSiteKey,
      TURNSTILE_SECRET_KEY: testSecret,
    });
    expect(config.turnstileSiteKey).toBe(testSiteKey);
    expect(config.turnstileSecret).toBe(testSecret);
  });

  it('refuses one key without the other, and malformed keys', () => {
    expect(() => readIdentityConfig({ ...baseEnv, TURNSTILE_SECRET_KEY: testSecret })).toThrow(
      'must be set together',
    );
    expect(() => readIdentityConfig({ ...baseEnv, TURNSTILE_SITE_KEY: testSiteKey })).toThrow(
      'must be set together',
    );
    expect(() =>
      readIdentityConfig({
        ...baseEnv,
        TURNSTILE_SITE_KEY: '<script>',
        TURNSTILE_SECRET_KEY: testSecret,
      }),
    ).toThrow('Invalid TURNSTILE_SITE_KEY');
  });
});
