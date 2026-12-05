/**
 * Identity configuration (B-01). Secrets come only from the environment; development-only
 * adapters and insecure cookies are refused when NODE_ENV is production (fail closed).
 */
export type MessagingAdapter = 'file' | 'memory';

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
  /**
   * Origins accepted on unsafe requests (CSRF guard): the public origin, plus outside
   * production its loopback twin (`localhost` and `127.0.0.1` name the same local server).
   */
  readonly trustedOrigins: readonly string[];
  readonly cookieSecure: boolean;
  readonly codePepper: Buffer;
  readonly dataKey: Buffer;
  readonly redisUrl: string;
  readonly consentVersion: number;
  readonly emailAdapter: MessagingAdapter;
  readonly smsAdapter: MessagingAdapter;
  readonly mailboxDirectory: string;
  readonly smsCountryAllowlist: ReadonlySet<string>;
  readonly smsDailyLimit: number;
  readonly turnstileSecret: string | undefined;
  /** Public Turnstile site key, given to the web app by `GET /auth/config`. */
  readonly turnstileSiteKey: string | undefined;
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
  // No production email or SMS provider is approved yet (EV-13); development adapters never run there.
  if (production) throw new Error(`${key}: no production adapter is approved`);
  return value;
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
  const turnstileSiteKey = env.TURNSTILE_SITE_KEY || undefined;
  if (production && !turnstileSecret)
    throw new Error('TURNSTILE_SECRET_KEY is required in production');
  // Both or neither: a secret without a site key would refuse every form, a site key without a
  // secret would show a widget whose answer nobody checks.
  if (Boolean(turnstileSecret) !== Boolean(turnstileSiteKey))
    throw new Error('TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be set together');
  if (turnstileSiteKey && !/^[A-Za-z0-9_-]{10,100}$/.test(turnstileSiteKey))
    throw new Error('Invalid TURNSTILE_SITE_KEY');
  if (turnstileSecret && !/^[A-Za-z0-9_-]{10,200}$/.test(turnstileSecret))
    throw new Error('Invalid TURNSTILE_SECRET_KEY');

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

  const trustedOrigins = [publicOrigin.origin];
  const loopbackTwin = { localhost: '127.0.0.1', '127.0.0.1': 'localhost' }[publicOrigin.hostname];
  if (!production && loopbackTwin) {
    const twin = new URL(publicOrigin.origin);
    twin.hostname = loopbackTwin;
    trustedOrigins.push(twin.origin);
  }

  return {
    production,
    publicOrigin: publicOrigin.origin,
    trustedOrigins,
    cookieSecure: production || env.IDENTITY_COOKIE_SECURE === '1',
    codePepper: secret(env, 'IDENTITY_CODE_PEPPER'),
    dataKey: secret(env, 'IDENTITY_DATA_KEY').subarray(0, 32),
    redisUrl,
    consentVersion,
    emailAdapter: adapter(env.EMAIL_ADAPTER, production, 'EMAIL_ADAPTER'),
    smsAdapter: adapter(env.SMS_ADAPTER, production, 'SMS_ADAPTER'),
    mailboxDirectory: env.IDENTITY_MAILBOX_DIR ?? '.local/mailbox',
    smsCountryAllowlist: new Set(countries),
    smsDailyLimit,
    turnstileSecret,
    turnstileSiteKey,
    breachedPasswordCheck: env.BREACHED_PASSWORD_CHECK !== '0',
    google,
  };
}
