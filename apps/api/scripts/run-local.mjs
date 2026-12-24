import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { parseEnv } from 'node:util';
import { databaseOwners } from '../dist/database-owners.js';

function readConfig(path) {
  const file = new URL(path, import.meta.url);
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
}

// The Gemini key may be kept in api.env (MA-DEC-043). Only GEMINI_ names are taken from it,
// and only when nothing else set them.
const geminiFile = Object.fromEntries(
  Object.entries(readConfig('../../../api.env')).filter(([key]) => key.startsWith('GEMINI_')),
);

const configuration = {
  ...readConfig('../../../.env'),
  ...readConfig('../../../.env.local'),
  ...process.env,
};
const exact = new Set([
  'DATABASE_URL',
  'NEON_BRANCH',
  'NEON_BRANCH_ID',
  'NODE_ENV',
  'PLATFORM_API_PORT',
  'PLATFORM_WEB_ORIGIN',
  'PATH',
  'SYSTEMROOT',
  'WINDIR',
  'TEMP',
  'TMP',
  'MDZ_DATABASE_API_OWNER_POOLS',
  'MDZ_DATABASE_CONNECTION_LIMIT',
  'MDZ_DATABASE_API_REPLICAS',
  'MDZ_DATABASE_WORKER_CONNECTIONS',
  'MDZ_DATABASE_RESERVED_CONNECTIONS',
  'MDZ_DATABASE_OWNER_POOL_MAX',
  ...databaseOwners.map((owner) => 'MDZ_DATABASE_' + owner.toUpperCase() + '_URL'),
  // B-01 Identity
  'IDENTITY_ENABLED',
  'PROFESSIONAL_PROFILE_ENABLED',
  'MARKETPLACE_ENABLED',
  // MA-DEC-040 workspaces and support requests (development only)
  'WORKSPACES_ENABLED',
  'MARKETPLACE_REVIEWER_IDS',
  'MARKETPLACE_SELLER_IDS',
  'MARKETPLACE_AUTO_APPROVE',
  'BLOB_READ_WRITE_TOKEN',
  'MARKETPLACE_STORAGE_DIR',
  'PLATFORM_PUBLIC_ORIGIN',
  'MDZ_DATABASE_LOCAL',
  'REDIS_URL',
  'IDENTITY_CODE_PEPPER',
  'IDENTITY_DATA_KEY',
  'IDENTITY_CONSENT_VERSION',
  'IDENTITY_COOKIE_SECURE',
  'IDENTITY_MAILBOX_DIR',
  'EMAIL_ADAPTER',
  'RESEND_API_KEY',
  'EMAIL_FROM',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASSWORD',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_FROM',
  'TWILIO_MESSAGING_SERVICE_SID',
  'SMS_ADAPTER',
  'IDENTITY_PHONE_REQUIRED',
  'SMS_COUNTRY_ALLOWLIST',
  'SMS_DAILY_LIMIT',
  'BREACHED_PASSWORD_CHECK',
  'TURNSTILE_SECRET_KEY',
  'TURNSTILE_SITE_KEY',
  'AUTH_PROVIDERS_ENABLED',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REDIRECT_URI',
  'GOOGLE_ISSUER',
  'GITHUB_CLIENT_ID',
  'GITHUB_CLIENT_SECRET',
  'GITHUB_REDIRECT_URI',
  // Messenger private messaging MVP (MA-DEC-022)
  'MESSENGER_ENABLED',
  'MESSENGER_KEK',
  'MESSENGER_KEK_ID',
  // Media and files (MA-DEC-038)
  'MESSENGER_MEDIA',
  'MESSENGER_MEDIA_DIR',
  'MESSENGER_MEDIA_MAX_FILE_MB',
  'MESSENGER_MEDIA_QUOTA_MB',
  // AI Assistant, Google Gemini (MA-DEC-043, development only)
  'AI_ASSISTANT_ENABLED',
  'GEMINI_API_KEY',
  'GEMINI_MODEL',
  'AI_MONTHLY_MESSAGES',
  'AI_DAILY_REQUESTS',
  'AI_MAX_OUTPUT_TOKENS',
  // AI Studio (MA-DEC-044, development only)
  'AI_STUDIO_ENABLED',
  'AI_STUDIO_OWNER_IDS',
  'AI_DAILY_EMBEDDINGS',
  'GEMINI_EMBEDDING_MODEL',
]);
const env = Object.fromEntries(
  Object.entries(configuration).filter(([key]) => exact.has(key.toUpperCase())),
);
for (const [key, value] of Object.entries(geminiFile)) {
  if (exact.has(key) && !env[key]) env[key] = value;
}
// The assistant is part of local development with Identity; AI_ASSISTANT_ENABLED=0 turns it off.
// Without a key it says it is not configured, and nothing is sent anywhere.
if (
  env.AI_ASSISTANT_ENABLED === undefined &&
  env.IDENTITY_ENABLED === '1' &&
  env.NODE_ENV !== 'production'
) {
  env.AI_ASSISTANT_ENABLED = '1';
}
// AI Studio comes with the assistant on a local database. It has its own database role
// (`db:local migrate` creates it); the URL is derived from the Identity one, and the pool
// budget grows by that one owner, so existing local settings keep working.
if (
  env.AI_ASSISTANT_ENABLED === '1' &&
  env.MDZ_DATABASE_LOCAL === '1' &&
  env.NODE_ENV !== 'production'
) {
  env.AI_STUDIO_ENABLED ??= '1';
  if (env.AI_STUDIO_ENABLED === '1' && !env.MDZ_DATABASE_CUSTOM_AI_URL) {
    let url;
    try {
      url = new URL(env.MDZ_DATABASE_IDENTITY_URL);
    } catch {
      url = undefined;
    }
    if (url) {
      url.username = 'mdz_api_custom_ai';
      url.password = '';
      env.MDZ_DATABASE_CUSTOM_AI_URL = url.href;
      const number = (name, fallback) =>
        /^\d+$/.test(env[name] ?? '') ? Number(env[name]) : fallback;
      const pools = Math.min(number('MDZ_DATABASE_API_OWNER_POOLS', 1) + 1, databaseOwners.length);
      const required =
        number('MDZ_DATABASE_API_REPLICAS', 1) *
          (pools * number('MDZ_DATABASE_OWNER_POOL_MAX', 1) + 2) +
        number('MDZ_DATABASE_WORKER_CONNECTIONS', 0) +
        number('MDZ_DATABASE_RESERVED_CONNECTIONS', 1);
      env.MDZ_DATABASE_API_OWNER_POOLS = String(pools);
      env.MDZ_DATABASE_CONNECTION_LIMIT = String(
        Math.max(required, number('MDZ_DATABASE_CONNECTION_LIMIT', required)),
      );
    }
  }
}
// On Windows the local Redis runs in WSL, whose VM stops once no WSL session is open.
// Hold one open session while the API runs; it ends with the API.
const keepWsl =
  process.platform === 'win32' &&
  /^redis:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/u.test(env.REDIS_URL ?? '')
    ? spawn('wsl.exe', ['--', 'sleep', 'infinity'], { stdio: 'ignore', windowsHide: true })
    : undefined;
keepWsl?.on('error', () => {});
const entry = fileURLToPath(new URL('../dist/main.js', import.meta.url));
const api = spawnSync(process.execPath, [entry], { env, stdio: 'inherit' });
keepWsl?.kill();
process.exitCode = api.status ?? (api.signal === 'SIGINT' ? 130 : 1);
