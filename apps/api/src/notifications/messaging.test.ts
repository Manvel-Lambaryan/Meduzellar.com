import { readIdentityConfig } from '../identity/identity.config.js';
import { codeEmail } from './code-email.js';
import { MessageDeliveryError, ResendEmailSender } from './messaging.js';

const apiKey = 're_test_0123456789abcdefghij';
const baseEnv = { IDENTITY_CODE_PEPPER: 'ab'.repeat(32), IDENTITY_DATA_KEY: 'cd'.repeat(32) };
const production = {
  ...baseEnv,
  NODE_ENV: 'production',
  PLATFORM_PUBLIC_ORIGIN: 'https://meduzellar.com',
  REDIS_URL: 'rediss://cache.example:6380',
  TURNSTILE_SECRET_KEY: 'x',
};
const message = {
  channel: 'email' as const,
  to: 'person@example.com',
  purpose: 'EMAIL_VERIFY',
  subject: 'Your Meduzellar verification code',
  text: 'Your Meduzellar verification code is 123456.',
};

function fakeFetch(answer: Response | Error) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const request = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    if (answer instanceof Error) throw answer;
    return answer;
  }) as unknown as typeof fetch;
  return { calls, request };
}

describe('Resend email adapter (MA-DEC-019)', () => {
  it('posts one email to the Resend API with an idempotency key and a timeout', async () => {
    const { calls, request } = fakeFetch(new Response('{"id":"x"}', { status: 200 }));
    await new ResendEmailSender(
      { apiKey, from: 'Meduzellar <no-reply@mail.example.com>' },
      request,
    ).send(message);
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${apiKey}`);
    expect(headers['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/);
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.redirect).toBe('error');
    expect(JSON.parse(String(init.body))).toEqual({
      from: 'Meduzellar <no-reply@mail.example.com>',
      to: ['person@example.com'],
      subject: message.subject,
      text: message.text,
      tags: [{ name: 'purpose', value: 'email_verify' }],
    });
  });

  it('sends the HTML alternative when the message has one', async () => {
    const { calls, request } = fakeFetch(new Response('{"id":"x"}', { status: 200 }));
    await new ResendEmailSender({ apiKey, from: 'M <a@b.example>' }, request).send({
      ...message,
      html: '<p>123456</p>',
    });
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body.html).toBe('<p>123456</p>');
    expect(body.text).toBe(message.text);
  });

  it('turns provider refusals into a generic error without the response, address or code', async () => {
    const body = '{"message":"person@example.com 123456 rejected"}';
    for (const [status, retryable] of [
      [403, false],
      [422, false],
      [429, true],
      [500, true],
    ] as const) {
      const { request } = fakeFetch(new Response(body, { status }));
      const sending = new ResendEmailSender({ apiKey, from: 'a@b.co' }, request).send(message);
      await expect(sending).rejects.toEqual(new MessageDeliveryError(retryable));
      await sending.catch((error: Error) => {
        expect(error.message).toBe('Message delivery failed');
        expect(JSON.stringify(error)).not.toMatch(/person@|123456|re_test/);
      });
    }
  });

  it('treats network failures and timeouts as retryable', async () => {
    const { request } = fakeFetch(new Error('ECONNRESET person@example.com'));
    await expect(
      new ResendEmailSender({ apiKey, from: 'a@b.co' }, request).send(message),
    ).rejects.toEqual(new MessageDeliveryError(true));
  });

  it('never sends SMS through the email provider', async () => {
    const { calls, request } = fakeFetch(new Response('{}', { status: 200 }));
    await expect(
      new ResendEmailSender({ apiKey, from: 'a@b.co' }, request).send({
        ...message,
        channel: 'sms',
      }),
    ).rejects.toBeInstanceOf(MessageDeliveryError);
    expect(calls).toHaveLength(0);
  });
});

describe('email adapter and activation policy configuration', () => {
  it('defaults to the development mailbox and email-code activation (phone verification optional)', () => {
    const config = readIdentityConfig(baseEnv);
    expect(config.emailAdapter).toBe('file');
    expect(config.resend).toBeUndefined();
    expect(config.phoneVerificationRequired).toBe(false);
  });

  it('switches phone verification back on only with an explicit 1', () => {
    const on = { ...baseEnv, ACTIVATION_REQUIRES_PHONE_VERIFICATION: '1' };
    expect(readIdentityConfig(on).phoneVerificationRequired).toBe(true);
    expect(() =>
      readIdentityConfig({ ...baseEnv, ACTIVATION_REQUIRES_PHONE_VERIFICATION: 'yes' }),
    ).toThrow('ACTIVATION_REQUIRES_PHONE_VERIFICATION');
  });

  it('validates the Resend key and sender', () => {
    const resend = {
      ...baseEnv,
      EMAIL_ADAPTER: 'resend',
      EMAIL_FROM: 'Meduzellar <a@mail.example.com>',
    };
    expect(readIdentityConfig({ ...resend, RESEND_API_KEY: apiKey }).resend).toEqual({
      apiKey,
      from: 'Meduzellar <a@mail.example.com>',
    });
    expect(() => readIdentityConfig(resend)).toThrow('RESEND_API_KEY');
    expect(() => readIdentityConfig({ ...resend, RESEND_API_KEY: 'sk_live_wrong' })).toThrow(
      'RESEND_API_KEY',
    );
    for (const from of ['', 'not-an-address', 'Evil\r\nBcc: x@y.co <a@b.co>', 'a@b']) {
      expect(() =>
        readIdentityConfig({ ...resend, RESEND_API_KEY: apiKey, EMAIL_FROM: from }),
      ).toThrow('EMAIL_FROM');
    }
  });

  it('allows Resend in production only from a verified domain; SMS still has no provider', () => {
    const resend = { ...production, EMAIL_ADAPTER: 'resend', RESEND_API_KEY: apiKey };
    expect(() =>
      readIdentityConfig({ ...resend, EMAIL_FROM: 'Meduzellar <onboarding@resend.dev>' }),
    ).toThrow('verified domain');
    expect(() =>
      readIdentityConfig({ ...resend, EMAIL_FROM: 'Meduzellar <no-reply@mail.meduzellar.com>' }),
    ).toThrow('SMS_ADAPTER: no production adapter is approved');
    expect(() => readIdentityConfig({ ...production, EMAIL_ADAPTER: 'file' })).toThrow(
      'EMAIL_ADAPTER: no production adapter is approved',
    );
  });
});

describe('branded code email', () => {
  const content = codeEmail({
    code: '482913',
    label: 'verification code',
    heading: 'Verify your email',
    minutes: 15,
    notice: 'If you did not create a Meduzellar account, you can ignore this email.',
  });

  it('leads the subject and the preview text with the code', () => {
    expect(content.subject).toBe('482913 is your Meduzellar verification code');
    expect(content.text.startsWith('Your Meduzellar verification code is 482913.')).toBe(true);
    const preheader = content.html.match(/<div style="display:none[^>]*>([^<]*)/)?.[1] ?? '';
    expect(preheader.startsWith('Your Meduzellar verification code is 482913.')).toBe(true);
  });

  it('has no links, images or remote content', () => {
    expect(content.html).not.toMatch(/<a\s|href=|<img|src=|https?:\/\//i);
    expect(content.text).not.toMatch(/https?:\/\//i);
  });

  it('accepts only a 6-digit code', () => {
    expect(() =>
      codeEmail({ ...{ label: 'x', heading: 'x', minutes: 1, notice: 'x' }, code: '<b>' }),
    ).toThrow();
  });
});
