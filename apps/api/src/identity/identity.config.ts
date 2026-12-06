/**
 * Identity configuration (B-01). Secrets come only from the environment; development-only
 * adapters and insecure cookies are refused when NODE_ENV is production (fail closed).
 */
export type MessagingAdapter = 'file' | 'memory';
/** Email may also use Resend (MA-DEC-019); SMS has no approved provider (EV-13). */
export type EmailAdapter = MessagingAdapter | 'resend';

export interface ResendConfig {
  readonly apiKey: string;
  readonly from: string;
}

export interface GoogleConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
  /** Issuer URL; Google's unless a test overrides it outside production. */
  readonly issuer: string;
}

export interface IdentityConfig {
  readonly production: boolean;
  readonly publicOrigin: string;
  readonly cookieSecure: boolean;
  readonly codePepper: Buffer;
  readonly dataKey: Buffer;
  readonly redisUrl: string;
  readonly consentVersion: number;
  readonly emailAdapter: EmailAdapter;
  readonly resend: ResendConfig | undefined;
  readonly smsAdapter: MessagingAdapter;
  /**
   * Activation policy (MA-DEC-019). Off: an account activates with a verified email, a
   * phone number on file and consent; phone verification stays a separate, optional state
   * that sensitive operations require. On: phone verification is also required (MA-DEC-016).
   */
  readonly phoneVerificationRequired: boolean;
  readonly mailboxDirectory: string;
  readonly smsCountryAllowlist: ReadonlySet<string>;
  readonly smsDailyLimit: number;
  readonly turnstileSecret: string | undefined;
  readonly breachedPasswordCheck: boolean;
  readonly google: GoogleConfig | undefined;
}

const googleIssuer = 'https://accounts.google.com';

function secret(env: Record<string, string | undefined>, key: string): Buffer {
  const raw = env[key] ?? '';
  const value = /^[A-Fa-f0-9]{64,}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.alloc(0);
  if (value.length < 32) throw new Error(`${key} must be at least 32 random bytes in hex`);
  return value;
}

function adapter(raw: string | undefined, production: boolean, key: string): MessagingAdapter {
  const value = raw ?? 'file';
  if (value !== 'file' && value !== 'memory') throw new Error(`Invalid ${key}`);
  // Development adapters never run in production (email there uses Resend; SMS has no provider yet).
  if (production) throw new Error(`${key}: no production adapter is approved`);
  return value;
}

function emailAdapter(env: Record<string, string | undefined>, production: boolean) {
  const kind = env.EMAIL_ADAPTER ?? 'file';
  if (kind !== 'resend') {
    return { emailAdapter: adapter(kind, production, 'EMAIL_ADAPTER'), resend: undefined };
  }
  const apiKey = env.RESEND_API_KEY ?? '';
  if (!/^re_[A-Za-z0-9_]{16,}$/.test(apiKey)) throw new Error('Invalid RESEND_API_KEY');
  const from = (env.EMAIL_FROM ?? '').trim();
  // `address@domain` or `Name <address@domain>`; no line breaks (header injection).
  if (
    !/^(?:[^<>\r\n"]{1,60} <[^\s<>@]+@[a-z0-9.-]+\.[a-z]{2,}>|[^\s<>@]+@[a-z0-9.-]+\.[a-z]{2,})$/i.test(
      from,
    )
  )
    throw new Error('Invalid EMAIL_FROM');
  if (production && /@resend\.dev>?$/i.test(from))
    throw new Error('EMAIL_FROM must be on a verified domain in production');
  return { emailAdapter: 'resend' as const, resend: { apiKey, from } };
}

function flag(raw: string | undefined, key: string, fallback: boolean): boolean {
  if (raw === undefined || raw === '') return fallback;
  if (raw !== '0' && raw !== '1') throw new Error(`Invalid ${key}`);
  return raw === '1';
}

export function readIdentityConfig(env: Record<string, string | undefined>): IdentityConfig {
  const production = env.NODE_ENV === 'production';
  let publicOrigin: URL;
  try {
    publicOrigin = new URL(env.PLATFORM_PUBLIC_ORIGIN ?? 'http://localhost:3000');
  } catch {
    throw new Error('Invalid PLATFORM_PUBLIC_ORIGIN');
  }
  if (publicOrigin.origin !== publicOrigin.href.replace(/\/$/, '')) {
    throw new Error('PLATFORM_PUBLIC_ORIGIN must be an origin');
  }
  if (production && publicOrigin.protocol !== 'https:') {
    throw new Error('PLATFORM_PUBLIC_ORIGIN must use HTTPS in production');
  }

  const redisUrl = env.REDIS_URL ?? (production ? '' : 'redis://127.0.0.1:6379');
  if (!/^rediss?:\/\//.test(redisUrl) || (production && !redisUrl.startsWith('rediss://'))) {
    throw new Error('Invalid REDIS_URL');
  }

  const consentVersion = Number(env.IDENTITY_CONSENT_VERSION ?? '1');
  if (!Number.isInteger(consentVersion) || consentVersion < 1) {
    throw new Error('Invalid IDENTITY_CONSENT_VERSION');
  }

  const turnstileSecret = env.TURNSTILE_SECRET_KEY || undefined;
  if (production && !turnstileSecret)
    throw new Error('TURNSTILE_SECRET_KEY is required in production');

  const countries = (env.SMS_COUNTRY_ALLOWLIST ?? 'AM')
    .split(',')
    .map((code) => code.trim().toUpperCase())
    .filter(Boolean);
  if (!countries.length || countries.some((code) => !/^[A-Z]{2}$/.test(code))) {
    throw new Error('Invalid SMS_COUNTRY_ALLOWLIST');
  }
  const smsDailyLimit = Number(env.SMS_DAILY_LIMIT ?? '100');
  if (!Number.isInteger(smsDailyLimit) || smsDailyLimit < 0)
    throw new Error('Invalid SMS_DAILY_LIMIT');

  let google: GoogleConfig | undefined;
  const providers = (env.AUTH_PROVIDERS_ENABLED ?? '').split(',').filter(Boolean);
  if (providers.some((provider) => provider !== 'google')) {
    throw new Error('Only google can be enabled in B-01');
  }
  if (providers.includes('google')) {
    const clientId = env.GOOGLE_CLIENT_ID ?? '';
    const clientSecret = env.GOOGLE_CLIENT_SECRET ?? '';
    const redirectUri = env.GOOGLE_REDIRECT_URI ?? '';
    const issuer = env.GOOGLE_ISSUER ?? googleIssuer;
    if (!clientId || !clientSecret || !redirectUri)
      throw new Error('Google client is not configured');
    if (production && issuer !== googleIssuer)
      throw new Error('GOOGLE_ISSUER cannot change in production');
    if (new URL(redirectUri).origin !== publicOrigin.origin) {
      throw new Error('GOOGLE_REDIRECT_URI must be on PLATFORM_PUBLIC_ORIGIN');
    }
    google = { clientId, clientSecret, redirectUri, issuer };
  }

  return {
    production,
    publicOrigin: publicOrigin.origin,
    cookieSecure: production || env.IDENTITY_COOKIE_SECURE === '1',
    codePepper: secret(env, 'IDENTITY_CODE_PEPPER'),
    dataKey: secret(env, 'IDENTITY_DATA_KEY').subarray(0, 32),
    redisUrl,
    consentVersion,
    ...emailAdapter(env, production),
    smsAdapter: adapter(env.SMS_ADAPTER, production, 'SMS_ADAPTER'),
    phoneVerificationRequired: flag(
      env.ACTIVATION_REQUIRES_PHONE_VERIFICATION,
      'ACTIVATION_REQUIRES_PHONE_VERIFICATION',
      false,
    ),
    mailboxDirectory: env.IDENTITY_MAILBOX_DIR ?? '.local/mailbox',
    smsCountryAllowlist: new Set(countries),
    smsDailyLimit,
    turnstileSecret,
    breachedPasswordCheck: env.BREACHED_PASSWORD_CHECK !== '0',
    google,
  };
}
