import { readIdentityConfig } from '../identity/identity.config';
import { LocalCopySender, MemoryMailbox, type OutgoingMessage } from './messaging';
import { ResendEmail, ResendError } from './resend';

const key = 're_test_0123456789abcdef';
const baseEnv = { IDENTITY_CODE_PEPPER: 'ab'.repeat(32), IDENTITY_DATA_KEY: 'cd'.repeat(32) };
const message: OutgoingMessage = {
  channel: 'email',
  to: 'person@example.com',
  subject: 'Your code',
  text: 'Your code is 123456.',
  purpose: 'EMAIL_VERIFY',
};

function fakeFetch(status: number, body: unknown = {}, fail = false) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (fail) throw new Error('network down');
    return { ok: status >= 200 && status < 300, status, json: async () => body } as Response;
  }) as unknown as typeof fetch;
  return { fetcher, calls };
}

const reason = (promise: Promise<unknown>) =>
  promise.then(
    () => 'OK',
    (error: unknown) => (error instanceof ResendError ? error.reason : 'OTHER'),
  );

describe('Resend email sender', () => {
  it('posts one plain-text email with the key, sender and an idempotency key', async () => {
    const { fetcher, calls } = fakeFetch(200, { id: 'x' });
    const sender = new ResendEmail({ apiKey: key, from: 'Meduzellar <a@b.co>' }, fetcher);
    expect(await reason(sender.send(message))).toBe('OK');
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.resend.com/emails');
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${key}`);
    expect(headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(JSON.parse(calls[0]!.init.body as string)).toEqual({
      from: 'Meduzellar <a@b.co>',
      to: ['person@example.com'],
      subject: 'Your code',
      text: 'Your code is 123456.',
    });
  });

  it('reports refusals by status and error name only, never the provider message', async () => {
    const { fetcher } = fakeFetch(403, {
      name: 'validation_error',
      message: 'You can only send testing emails to your own email address (owner@example.com)',
    });
    const sender = new ResendEmail({ apiKey: key, from: 'a@b.co' }, fetcher);
    const error = await sender.send(message).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ResendError);
    expect((error as ResendError).reason).toBe('403 validation_error');
    expect((error as Error).message).not.toContain('example.com');
  });

  it('reports a network failure as unreachable and refuses SMS', async () => {
    const down = new ResendEmail({ apiKey: key, from: 'a@b.co' }, fakeFetch(0, {}, true).fetcher);
    expect(await reason(down.send(message))).toBe('unreachable');
    const { fetcher, calls } = fakeFetch(200);
    const sender = new ResendEmail({ apiKey: key, from: 'a@b.co' }, fetcher);
    expect(await reason(sender.send({ ...message, channel: 'sms' }))).toBe('not an email');
    expect(calls).toHaveLength(0);
  });
});

describe('Local copy sender', () => {
  it('keeps the local copy and does not fail when the provider refuses', async () => {
    const copy = new MemoryMailbox();
    const refused: string[] = [];
    const provider = { send: async () => Promise.reject(new ResendError('403')) };
    const sender = new LocalCopySender(provider, copy, (sent) => refused.push(sent.purpose));
    await expect(sender.send(message)).resolves.toBeUndefined();
    expect(copy.last('person@example.com')?.text).toBe(message.text);
    expect(refused).toEqual(['EMAIL_VERIFY']);
  });

  it('fails when even the local copy cannot be written', async () => {
    const copy = { send: async () => Promise.reject(new Error('disk full')) };
    const provider = new MemoryMailbox();
    const sender = new LocalCopySender(provider, copy, () => undefined);
    await expect(sender.send(message)).rejects.toThrow('disk full');
    expect(provider.messages).toHaveLength(0);
  });
});

describe('Resend configuration', () => {
  it('keeps the file adapter by default', () => {
    const config = readIdentityConfig(baseEnv);
    expect(config.emailAdapter).toBe('file');
    expect(config.resend).toBeUndefined();
  });

  it('uses the Resend test sender unless EMAIL_FROM is set', () => {
    const config = readIdentityConfig({ ...baseEnv, EMAIL_ADAPTER: 'resend', RESEND_API_KEY: key });
    expect(config.resend).toEqual({ apiKey: key, from: 'Meduzellar <onboarding@resend.dev>' });
    const custom = readIdentityConfig({
      ...baseEnv,
      EMAIL_ADAPTER: 'resend',
      RESEND_API_KEY: key,
      EMAIL_FROM: 'Meduzellar <no-reply@meduzellar.com>',
    });
    expect(custom.resend?.from).toBe('Meduzellar <no-reply@meduzellar.com>');
  });

  it('refuses a missing or malformed key and a sender that could split headers', () => {
    expect(() => readIdentityConfig({ ...baseEnv, EMAIL_ADAPTER: 'resend' })).toThrow(
      'RESEND_API_KEY',
    );
    expect(() =>
      readIdentityConfig({ ...baseEnv, EMAIL_ADAPTER: 'resend', RESEND_API_KEY: 'sk_live_x' }),
    ).toThrow('RESEND_API_KEY');
    for (const from of ['a@b.co\r\nBcc: x@y.co', 'Name <a@b.co', 'not-an-address']) {
      expect(() =>
        readIdentityConfig({
          ...baseEnv,
          EMAIL_ADAPTER: 'resend',
          RESEND_API_KEY: key,
          EMAIL_FROM: from,
        }),
      ).toThrow('EMAIL_FROM');
    }
  });

  it('needs a sender on a verified domain in production and is never offered for SMS', () => {
    const production = {
      ...baseEnv,
      NODE_ENV: 'production',
      PLATFORM_PUBLIC_ORIGIN: 'https://meduzellar.vercel.app',
      REDIS_URL: 'rediss://cache.example:6380',
      TURNSTILE_SECRET_KEY: '0x' + 'A'.repeat(33),
      TURNSTILE_SITE_KEY: '0x' + 'B'.repeat(20),
      SMS_ADAPTER: 'twilio',
      TWILIO_ACCOUNT_SID: 'AC' + 'a'.repeat(32),
      TWILIO_AUTH_TOKEN: 'b'.repeat(32),
      TWILIO_FROM: 'Meduzellar',
      EMAIL_ADAPTER: 'resend',
      RESEND_API_KEY: key,
    };
    expect(() => readIdentityConfig(production)).toThrow('verified domain');
    const config = readIdentityConfig({
      ...production,
      EMAIL_FROM: 'Meduzellar <a@meduzellar.com>',
    });
    expect(config.resend?.from).toBe('Meduzellar <a@meduzellar.com>');
    expect(() => readIdentityConfig({ ...baseEnv, SMS_ADAPTER: 'resend' })).toThrow(
      'Invalid SMS_ADAPTER',
    );
  });
});
