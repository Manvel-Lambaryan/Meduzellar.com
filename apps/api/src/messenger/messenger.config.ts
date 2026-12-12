import type { IdentityConfig } from '../identity/identity.config.js';
import { unwrapKek } from './kms.js';
import { readCallsConfig, type CallsConfig } from './calls.js';
import { readMediaConfig, type MediaConfig } from './media.config.js';
import { voiceStorageFrom, type VoiceStorage } from './voice.js';

export type MessengerConfig = {
  /** Key-encryption key for message data keys (development: from configuration, MR-B1). */
  readonly kek: Buffer;
  readonly kekId: string;
  /** Exact browser origins allowed to open a socket (the web app's public origin). */
  readonly allowedOrigins: readonly string[];
  readonly redisUrl: string;
  /** Voice message storage (MA-DEC-035): development only, null in production. */
  readonly voice: VoiceStorage | null;
  /** Media and files (MA-DEC-038): development only, null in production. */
  readonly media: MediaConfig | null;
  /** One-to-one voice calls (MA-DEC-036): development only, null in production. */
  readonly calls: CallsConfig | null;
};

/**
 * Development Messenger (MA-DEC-022; production is loadMessengerConfig, MA-DEC-025) is opt-in, needs Identity, and is refused
 * where it is not authorized: production (no KMS, no reviewed hosting) and Vercel Functions,
 * which cannot hold WebSocket connections.
 */
export function readMessengerConfig(
  env: Record<string, string | undefined>,
  identity: IdentityConfig | undefined,
): MessengerConfig | undefined {
  if (env.MESSENGER_ENABLED !== '1') return undefined;
  if (env.NODE_ENV === 'production' || identity?.production) {
    throw new Error('Messenger is not authorized in production');
  }
  if (env.VERCEL === '1') throw new Error('Messenger needs a persistent server, not Vercel');
  if (!identity) throw new Error('MESSENGER_ENABLED=1 needs IDENTITY_ENABLED=1');
  const raw = env.MESSENGER_KEK ?? '';
  if (!/^[0-9a-f]{64}$/i.test(raw)) throw new Error('MESSENGER_KEK must be 32 bytes in hex');
  const kekId = env.MESSENGER_KEK_ID ?? 'dev-1';
  if (!/^[a-z0-9-]{1,32}$/.test(kekId)) throw new Error('Invalid MESSENGER_KEK_ID');
  return {
    kek: Buffer.from(raw, 'hex'),
    kekId,
    allowedOrigins: identity.trustedOrigins,
    redisUrl: identity.redisUrl,
    voice: voiceStorageFrom(env, false),
    media: readMediaConfig(env, false),
    calls: readCallsConfig(env, false),
  };
}

/**
 * Production Messenger (MA-DEC-025): only on a persistent server (never Vercel), only with the
 * KEK held as Google Cloud KMS ciphertext. `MESSENGER_KEK` in clear is refused in production.
 * Everything else is as in development. Resolves to `undefined` when Messenger is off.
 */
export async function loadMessengerConfig(
  env: Record<string, string | undefined>,
  identity: IdentityConfig | undefined,
  fetcher: typeof fetch = fetch,
): Promise<MessengerConfig | undefined> {
  if (env.MESSENGER_ENABLED !== '1') return undefined;
  const production = env.NODE_ENV === 'production' || identity?.production;
  if (!production) return readMessengerConfig(env, identity);
  if (env.VERCEL === '1') throw new Error('Messenger needs a persistent server, not Vercel');
  if (!identity) throw new Error('MESSENGER_ENABLED=1 needs IDENTITY_ENABLED=1');
  if (env.MESSENGER_KEK) throw new Error('MESSENGER_KEK in clear is refused in production');
  const kekId = env.MESSENGER_KEK_ID ?? '';
  if (!/^[a-z0-9-]{1,32}$/.test(kekId) || kekId.startsWith('dev')) {
    throw new Error('MESSENGER_KEK_ID is required in production (not a dev id)');
  }
  const wrapped = env.MESSENGER_KEK_WRAPPED ?? '';
  if (!/^[A-Za-z0-9+/]{40,}={0,2}$/.test(wrapped)) throw new Error('MESSENGER_KEK_WRAPPED missing');
  const kek = await unwrapKek(
    {
      keyName: env.MESSENGER_KMS_KEY ?? '',
      kekId,
      credentialsBase64: env.MESSENGER_GCP_CREDENTIALS ?? '',
    },
    wrapped,
    fetcher,
  );
  return {
    kek,
    kekId,
    allowedOrigins: identity.trustedOrigins,
    redisUrl: identity.redisUrl,
    // No reviewed private object store in production yet: voice messages stay off there.
    voice: voiceStorageFrom(env, true),
    // Needs that store and a real malware scanner: off in production (MA-DEC-038).
    media: readMediaConfig(env, true),
    // No persistent socket host or TURN server is decided for production yet (MA-DEC-036).
    calls: readCallsConfig(env, true),
  };
}
