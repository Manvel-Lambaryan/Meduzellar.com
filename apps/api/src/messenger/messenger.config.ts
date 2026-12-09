import type { IdentityConfig } from '../identity/identity.config.js';

export type MessengerConfig = {
  /** Key-encryption key for message data keys (development: from configuration, MR-B1). */
  readonly kek: Buffer;
  readonly kekId: string;
  /** Exact browser origins allowed to open a socket (the web app's public origin). */
  readonly allowedOrigins: readonly string[];
  readonly redisUrl: string;
};

/**
 * Messenger (MA-DEC-022) is opt-in with MESSENGER_ENABLED=1, needs Identity, and is refused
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
  };
}
