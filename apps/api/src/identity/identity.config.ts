/**
 * Identity configuration (B-01). Secrets come only from the environment; development-only
 * adapters and insecure cookies are refused when NODE_ENV is production (fail closed).
 */
export type MessagingAdapter = 'file' | 'memory';
/**
 * Real providers (owner direction 2026-12-05, G-5): email through SMTP (Gmail with an app
 * password, no domain needed) or Resend; SMS through Twilio. `file` and `memory` are
 * development and test adapters and are refused in production.
 */
export type EmailAdapter = MessagingAdapter | 'resend' | 'smtp';
/** `none` turns phone numbers off entirely (owner decision 2026-12-05: phone optional, no paid SMS). */
export type SmsAdapter = MessagingAdapter | 'twilio' | 'none';

export interface ResendConfig {
  readonly apiKey: string;
  readonly from: string;
}

export interface SmtpConfig {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly password: string;
  readonly from: string;
}

export interface TwilioConfig {
  readonly accountSid: string;
  readonly authToken: string;
  /** An E.164 number or alphanumeric sender ID, or a Messaging Service (`MG…`). */
  readonly sender: { readonly from: string } | { readonly messagingServiceSid: string };
}

export interface GoogleConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
  /** Issuer URL; Google's unless a test overrides it outside production. */
  readonly issuer: string;
}

/**
 * GitHub OAuth App (MA-DEC-020, development only). GitHub is OAuth 2.0 without OpenID Connect:
 * the identity comes from its REST API, the email from the verified-email list.
 */
export interface GitHubConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
  /** Authorization and token host; GitHub's unless a test overrides it outside production. */
  readonly webBase: string;
  /** REST API host; GitHub's unless a test overrides it outside production. */
  readonly apiBase: string;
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
  readonly emailAdapter: EmailAdapter;
  /** Set only when `emailAdapter` is `resend`. */
  readonly resend: ResendConfig | undefined;
  /** Set only when `emailAdapter` is `smtp`. */
  readonly smtp: SmtpConfig | undefined;
  readonly smsAdapter: SmsAdapter;
  /** False when `smsAdapter` is `none`: no SMS codes; a phone given is kept unverified. */
  readonly phoneVerification: boolean;
  /**
   * `IDENTITY_PHONE_REQUIRED=1` (owner decision 2026-12-06): registration needs a phone number.
   * Without SMS it is checked for format only and stored unverified, for the profile.
   */
  readonly phoneRequired: boolean;
  /** Set only when `smsAdapter` is `twilio`. */
  readonly twilio: TwilioConfig | undefined;
  readonly mailboxDirectory: string;
  readonly smsCountryAllowlist: ReadonlySet<string>;
  readonly smsDailyLimit: number;
  readonly turnstileSecret: string | undefined;
  /** Public Turnstile site key, given to the web app by `GET /auth/config`. */
  readonly turnstileSiteKey: string | undefined;
  readonly breachedPasswordCheck: boolean;
  readonly google: GoogleConfig | undefined;
  readonly github: GitHubConfig | undefined;
}

const googleIssuer = 'https://accounts.google.com';
const githubWeb = 'https://github.com';
const githubApi = 'https://api.github.com';
/** Providers the configuration may enable. Apple stays off (not authorized). */
const knownProviders = ['google', 'github'];

/** A test override of a provider host: loopback over plain HTTP, never in production. */
function testHost(value: string | undefined, fallback: string, key: string, production: boolean) {
  if (!value) return fallback;
  if (production) throw new Error(`${key} cannot change in production`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`Invalid ${key}`);
  }
  const loopback = ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (url.origin !== value.replace(/\/$/, '') || (url.protocol !== 'https:' && !loopback))
    throw new Error(`Invalid ${key}`);
  return url.origin;
}

function githubConfig(
  env: Record<string, string | undefined>,
  production: boolean,
  publicOrigin: URL,
): GitHubConfig {
  // Owner authorization 2026-12-06 covers development only (MA-DEC-020).
  if (production) throw new Error('GitHub sign-in is authorized for development only');
  const clientId = env.GITHUB_CLIENT_ID ?? '';
  const clientSecret = env.GITHUB_CLIENT_SECRET ?? '';
  const redirectUri = env.GITHUB_REDIRECT_URI ?? '';
  if (!clientId || !clientSecret || !redirectUri)
    throw new Error('GitHub client is not configured');
  if (!/^[A-Za-z0-9.]{10,64}$/.test(clientId)) throw new Error('Invalid GITHUB_CLIENT_ID');
  if (!/^[A-Za-z0-9_]{20,128}$/.test(clientSecret)) throw new Error('Invalid GITHUB_CLIENT_SECRET');
  let redirect: URL;
  try {
    redirect = new URL(redirectUri);
  } catch {
    throw new Error('Invalid GITHUB_REDIRECT_URI');
  }
  if (redirect.origin !== publicOrigin.origin) {
    throw new Error('GITHUB_REDIRECT_URI must be on PLATFORM_PUBLIC_ORIGIN');
  }
  return {
    clientId,
    clientSecret,
    redirectUri,
    webBase: testHost(env.GITHUB_WEB_BASE, githubWeb, 'GITHUB_WEB_BASE', production),
    apiBase: testHost(env.GITHUB_API_BASE, githubApi, 'GITHUB_API_BASE', production),
  };
}

function secret(env: Record<string, string | undefined>, key: string): Buffer {
  const raw = env[key] ?? '';
  const value = /^[A-Fa-f0-9]{64,}$/.test(raw) ? Buffer.from(raw, 'hex') : Buffer.alloc(0);
  if (value.length < 32) throw new Error(`${key} must be at least 32 random bytes in hex`);
  return value;
}

const developmentAdapters: readonly string[] = ['file', 'memory'];

function adapter<T extends string>(
  raw: string | undefined,
  production: boolean,
  key: string,
  allowed: readonly T[],
): T {
  const value = raw ?? 'file';
  if (!(allowed as readonly string[]).includes(value)) throw new Error(`Invalid ${key}`);
  // Development adapters write codes to disk or memory; they never run in production.
  if (production && developmentAdapters.includes(value)) {
    throw new Error(`${key}: ${value} is a development adapter; production needs a real provider`);
  }
  return value as T;
}

// `address@domain.tld` or `Display Name <address@domain.tld>`; no quotes, angle brackets or
// line breaks, so the header cannot be split.
const emailAddress = /[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+/.source;
const senderPattern = new RegExp(`^(${emailAddress}|[^<>"\\r\\n]{1,64} <${emailAddress}>)$`);

function sender(value: string): string {
  if (value.length > 200 || !senderPattern.test(value)) throw new Error('Invalid EMAIL_FROM');
  return value;
}

function smtpConfig(env: Record<string, string | undefined>): SmtpConfig {
  const host = env.SMTP_HOST || 'smtp.gmail.com';
  if (!/^[a-z0-9.-]{1,253}$/i.test(host)) throw new Error('Invalid SMTP_HOST');
  const port = Number(env.SMTP_PORT || '465');
  // 465 is TLS from the first byte; 587 upgrades with STARTTLS, which the sender requires.
  if (port !== 465 && port !== 587) throw new Error('SMTP_PORT must be 465 or 587');
  const user = env.SMTP_USER ?? '';
  if (!new RegExp(`^${emailAddress}$`).test(user) || user.length > 254) {
    throw new Error('EMAIL_ADAPTER=smtp needs SMTP_USER (the sending mailbox address)');
  }
  // Gmail app passwords are shown as four groups of four letters; spaces are not part of them.
  const password = (env.SMTP_PASSWORD ?? '').replace(/\s/g, '');
  if (password.length < 8 || password.length > 200) {
    throw new Error('EMAIL_ADAPTER=smtp needs SMTP_PASSWORD');
  }
  return { host, port, user, password, from: sender(env.EMAIL_FROM || `Meduzellar <${user}>`) };
}

function twilioConfig(env: Record<string, string | undefined>): TwilioConfig {
  const accountSid = env.TWILIO_ACCOUNT_SID ?? '';
  const authToken = env.TWILIO_AUTH_TOKEN ?? '';
  if (!/^AC[0-9a-f]{32}$/.test(accountSid)) throw new Error('Invalid TWILIO_ACCOUNT_SID');
  if (!/^[0-9a-f]{32}$/.test(authToken)) throw new Error('Invalid TWILIO_AUTH_TOKEN');
  const service = env.TWILIO_MESSAGING_SERVICE_SID || '';
  const from = env.TWILIO_FROM || '';
  if (Boolean(service) === Boolean(from)) {
    throw new Error('Set exactly one of TWILIO_FROM and TWILIO_MESSAGING_SERVICE_SID');
  }
  if (service) {
    if (!/^MG[0-9a-f]{32}$/.test(service)) throw new Error('Invalid TWILIO_MESSAGING_SERVICE_SID');
    return { accountSid, authToken, sender: { messagingServiceSid: service } };
  }
  // E.164 number, or an alphanumeric sender ID (up to 11 characters, at least one letter).
  if (!/^\+[1-9]\d{6,14}$/.test(from) && !/^(?=.*[A-Za-z])[A-Za-z0-9 ]{1,11}$/.test(from)) {
    throw new Error('Invalid TWILIO_FROM');
  }
  return { accountSid, authToken, sender: { from } };
}

/** Resend's shared test sender: delivers only to the Resend account's own address. */
const resendTestSender = 'Meduzellar <onboarding@resend.dev>';

function resendConfig(env: Record<string, string | undefined>, production: boolean): ResendConfig {
  const apiKey = env.RESEND_API_KEY ?? '';
  if (!/^re_[A-Za-z0-9_]{8,200}$/.test(apiKey)) {
    throw new Error('EMAIL_ADAPTER=resend needs a valid RESEND_API_KEY');
  }
  // The shared test sender reaches only the Resend account owner: useless for real people.
  if (production && !env.EMAIL_FROM) {
    throw new Error('EMAIL_ADAPTER=resend needs EMAIL_FROM on a verified domain in production');
  }
  return { apiKey, from: sender(env.EMAIL_FROM || resendTestSender) };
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
  if (providers.some((provider) => !knownProviders.includes(provider))) {
    throw new Error('Only google and github can be enabled');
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
  const github = providers.includes('github')
    ? githubConfig(env, production, publicOrigin)
    : undefined;

  const trustedOrigins = [publicOrigin.origin];
  const loopbackTwin = { localhost: '127.0.0.1', '127.0.0.1': 'localhost' }[publicOrigin.hostname];
  if (!production && loopbackTwin) {
    const twin = new URL(publicOrigin.origin);
    twin.hostname = loopbackTwin;
    trustedOrigins.push(twin.origin);
  }

  const emailAdapter = adapter(env.EMAIL_ADAPTER, production, 'EMAIL_ADAPTER', [
    'file',
    'memory',
    'resend',
    'smtp',
  ] as const);
  const smsAdapter = adapter(env.SMS_ADAPTER, production, 'SMS_ADAPTER', [
    'file',
    'memory',
    'twilio',
    'none',
  ] as const);

  return {
    production,
    publicOrigin: publicOrigin.origin,
    trustedOrigins,
    cookieSecure: production || env.IDENTITY_COOKIE_SECURE === '1',
    codePepper: secret(env, 'IDENTITY_CODE_PEPPER'),
    dataKey: secret(env, 'IDENTITY_DATA_KEY').subarray(0, 32),
    redisUrl,
    consentVersion,
    emailAdapter,
    resend: emailAdapter === 'resend' ? resendConfig(env, production) : undefined,
    smtp: emailAdapter === 'smtp' ? smtpConfig(env) : undefined,
    smsAdapter,
    phoneVerification: smsAdapter !== 'none',
    phoneRequired: flag(env.IDENTITY_PHONE_REQUIRED, 'IDENTITY_PHONE_REQUIRED'),
    twilio: smsAdapter === 'twilio' ? twilioConfig(env) : undefined,
    mailboxDirectory: env.IDENTITY_MAILBOX_DIR ?? '.local/mailbox',
    smsCountryAllowlist: new Set(countries),
    smsDailyLimit,
    turnstileSecret,
    turnstileSiteKey,
    breachedPasswordCheck: env.BREACHED_PASSWORD_CHECK !== '0',
    google,
    github,
  };
}

function flag(value: string | undefined, name: string): boolean {
  if (value === undefined || value === '' || value === '0') return false;
  if (value === '1') return true;
  throw new Error(`Invalid ${name}: use 1 or 0`);
}
