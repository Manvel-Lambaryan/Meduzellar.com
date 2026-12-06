import { readIdentityConfig } from '../identity/identity.config';
import type { OutgoingMessage } from './messaging';
import { SmtpEmail, SmtpError } from './smtp';
import { TwilioError, TwilioSms } from './twilio';

const baseEnv = { IDENTITY_CODE_PEPPER: 'ab'.repeat(32), IDENTITY_DATA_KEY: 'cd'.repeat(32) };
const productionEnv = {
  ...baseEnv,
  NODE_ENV: 'production',
  PLATFORM_PUBLIC_ORIGIN: 'https://meduzellar.vercel.app',
  REDIS_URL: 'rediss://cache.example:6380',
  TURNSTILE_SECRET_KEY: '0x' + 'A'.repeat(33),
  TURNSTILE_SITE_KEY: '0x' + 'B'.repeat(20),
};
const smtpEnv = {
  EMAIL_ADAPTER: 'smtp',
  SMTP_USER: 'sender@gmail.com',
  SMTP_PASSWORD: 'abcd efgh ijkl mnop',
};
const twilioEnv = {
  SMS_ADAPTER: 'twilio',
  TWILIO_ACCOUNT_SID: 'AC' + '0123456789abcdef'.repeat(2),
  TWILIO_AUTH_TOKEN: 'fedcba9876543210'.repeat(2),
  TWILIO_FROM: 'Meduzellar',
};
const email: OutgoingMessage = {
  channel: 'email',
  to: 'person@example.com',
  subject: 'Your code',
  text: 'Your code: 123456',
  html: '<p>123456</p>',
  purpose: 'EMAIL_VERIFY',
};
const sms: OutgoingMessage = {
  channel: 'sms',
  to: '+37477123456',
  text: 'Your Meduzellar code is 123456.',
  purpose: 'PHONE_VERIFY',
};

describe('SMTP email', () => {
  it('sends from the configured sender with the text and HTML versions', async () => {
    const sent: unknown[] = [];
    const sender = new SmtpEmail(
      {
        host: 'smtp.gmail.com',
        port: 465,
        user: 'a@gmail.com',
        password: 'x'.repeat(16),
        from: 'Meduzellar <a@gmail.com>',
      },
      async (mail) => sent.push(mail),
    );
    await sender.send(email);
    expect(sent).toEqual([
      {
        from: 'Meduzellar <a@gmail.com>',
        to: 'person@example.com',
        subject: 'Your code',
        text: 'Your code: 123456',
        html: '<p>123456</p>',
      },
    ]);
  });

  it('reports failures by code only, never the server message', async () => {
    const sender = new SmtpEmail(
      { host: 'h', port: 465, user: 'a@gmail.com', password: 'x'.repeat(16), from: 'a@gmail.com' },
      async () => {
        throw Object.assign(new Error('550 person@example.com does not exist'), {
          code: 'EENVELOPE',
          responseCode: 550,
        });
      },
    );
    const error = await sender.send(email).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SmtpError);
    expect((error as SmtpError).reason).toBe('EENVELOPE 550');
    expect((error as Error).message).not.toContain('example.com');
    await expect(sender.send(sms)).rejects.toThrow('not an email');
  });

  it('defaults to Gmail over TLS on 465 and strips spaces from the app password', () => {
    const config = readIdentityConfig({ ...baseEnv, ...smtpEnv });
    expect(config.smtp).toEqual({
      host: 'smtp.gmail.com',
      port: 465,
      user: 'sender@gmail.com',
      password: 'abcdefghijklmnop',
      from: 'Meduzellar <sender@gmail.com>',
    });
  });

  it('refuses a missing user or password and plain ports', () => {
    expect(() => readIdentityConfig({ ...baseEnv, EMAIL_ADAPTER: 'smtp' })).toThrow('SMTP_USER');
    expect(() => readIdentityConfig({ ...baseEnv, ...smtpEnv, SMTP_PASSWORD: '' })).toThrow(
      'SMTP_PASSWORD',
    );
    expect(() => readIdentityConfig({ ...baseEnv, ...smtpEnv, SMTP_PORT: '25' })).toThrow(
      'SMTP_PORT',
    );
  });
});

describe('Twilio SMS', () => {
  function fakeFetch(status: number, body: unknown = {}) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return { ok: status < 300, status, json: async () => body } as Response;
    }) as unknown as typeof fetch;
    return { fetcher, calls };
  }
  const settings = {
    accountSid: twilioEnv.TWILIO_ACCOUNT_SID,
    authToken: twilioEnv.TWILIO_AUTH_TOKEN,
    sender: { from: 'Meduzellar' },
  };

  it('posts one message to the account with basic auth', async () => {
    const { fetcher, calls } = fakeFetch(201, { sid: 'SM1' });
    await new TwilioSms(settings, fetcher).send(sms);
    expect(calls[0]!.url).toBe(
      `https://api.twilio.com/2010-04-01/Accounts/${settings.accountSid}/Messages.json`,
    );
    const headers = calls[0]!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(
      'Basic ' + Buffer.from(`${settings.accountSid}:${settings.authToken}`).toString('base64'),
    );
    const body = calls[0]!.init.body as URLSearchParams;
    expect(Object.fromEntries(body)).toEqual({
      To: '+37477123456',
      Body: 'Your Meduzellar code is 123456.',
      From: 'Meduzellar',
    });
  });

  it('uses a Messaging Service when configured', async () => {
    const { fetcher, calls } = fakeFetch(201);
    const service = 'MG' + 'a'.repeat(32);
    await new TwilioSms({ ...settings, sender: { messagingServiceSid: service } }, fetcher).send(
      sms,
    );
    const body = calls[0]!.init.body as URLSearchParams;
    expect(body.get('MessagingServiceSid')).toBe(service);
    expect(body.has('From')).toBe(false);
  });

  it('reports refusals by status and Twilio code only', async () => {
    const { fetcher } = fakeFetch(400, {
      code: 21408,
      message:
        'Permission to send an SMS has not been enabled for the region indicated by +37477123456',
    });
    const error = await new TwilioSms(settings, fetcher)
      .send(sms)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(TwilioError);
    expect((error as TwilioError).reason).toBe('400 21408');
    expect((error as Error).message).not.toContain('37477');
    await expect(new TwilioSms(settings, fetcher).send(email)).rejects.toThrow('not an SMS');
  });

  it('validates the account, token and exactly one sender', () => {
    const config = readIdentityConfig({ ...baseEnv, ...twilioEnv });
    expect(config.twilio?.sender).toEqual({ from: 'Meduzellar' });
    expect(() =>
      readIdentityConfig({ ...baseEnv, ...twilioEnv, TWILIO_ACCOUNT_SID: 'AC123' }),
    ).toThrow('TWILIO_ACCOUNT_SID');
    expect(() => readIdentityConfig({ ...baseEnv, ...twilioEnv, TWILIO_AUTH_TOKEN: 'x' })).toThrow(
      'TWILIO_AUTH_TOKEN',
    );
    expect(() =>
      readIdentityConfig({
        ...baseEnv,
        ...twilioEnv,
        TWILIO_MESSAGING_SERVICE_SID: 'MG' + 'a'.repeat(32),
      }),
    ).toThrow('exactly one');
    for (const from of ['12345', 'TooLongSender1', '+0123']) {
      expect(() => readIdentityConfig({ ...baseEnv, ...twilioEnv, TWILIO_FROM: from })).toThrow(
        'TWILIO_FROM',
      );
    }
  });
});

describe('Providers in production', () => {
  it('starts with Gmail SMTP and Twilio', () => {
    const config = readIdentityConfig({ ...productionEnv, ...smtpEnv, ...twilioEnv });
    expect(config.emailAdapter).toBe('smtp');
    expect(config.smsAdapter).toBe('twilio');
  });

  it('still refuses the development adapters', () => {
    expect(() => readIdentityConfig({ ...productionEnv, ...twilioEnv })).toThrow(
      'EMAIL_ADAPTER: file is a development adapter',
    );
    expect(() => readIdentityConfig({ ...productionEnv, ...smtpEnv })).toThrow(
      'SMS_ADAPTER: file is a development adapter',
    );
  });
});

describe('Email-only sign-up (SMS_ADAPTER=none)', () => {
  it('turns phone verification off and needs no SMS provider, even in production', () => {
    expect(readIdentityConfig(baseEnv).phoneVerification).toBe(true);
    const local = readIdentityConfig({ ...baseEnv, SMS_ADAPTER: 'none' });
    expect(local.smsAdapter).toBe('none');
    expect(local.phoneVerification).toBe(false);
    expect(local.twilio).toBeUndefined();
    const production = readIdentityConfig({ ...productionEnv, ...smtpEnv, SMS_ADAPTER: 'none' });
    expect(production.phoneVerification).toBe(false);
  });

  it('can require a phone without SMS (owner decision 2026-12-06)', () => {
    expect(readIdentityConfig(baseEnv).phoneRequired).toBe(false);
    const required = readIdentityConfig({
      ...baseEnv,
      SMS_ADAPTER: 'none',
      IDENTITY_PHONE_REQUIRED: '1',
    });
    expect(required).toMatchObject({ phoneRequired: true, phoneVerification: false });
    expect(() => readIdentityConfig({ ...baseEnv, IDENTITY_PHONE_REQUIRED: 'yes' })).toThrow(
      'IDENTITY_PHONE_REQUIRED',
    );
  });
});
