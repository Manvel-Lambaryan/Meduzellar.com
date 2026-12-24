import path from 'node:path';
import { DevelopmentTestScanner, requireScanner, type MediaScanner } from './media-scan.js';
import { LocalMediaStorage, type MediaStorage } from './media-storage.js';
import { mediaLimits } from './media-types.js';

export type MediaConfig = {
  readonly storage: MediaStorage;
  readonly scanner: MediaScanner;
  /** Never above the built-in limits; `MESSENGER_MEDIA_MAX_FILE_MB` can lower them. */
  readonly maxBytes:
    typeof mediaLimits.maxBytes | Record<keyof typeof mediaLimits.maxBytes, number>;
  readonly quotaBytes: number;
};

const MiB = 1024 * 1024;

function positive(env: Record<string, string | undefined>, name: string, fallback: number) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a whole number`);
  return value;
}

/**
 * Media for this process, or `null` where it is not available. Production has neither a
 * reviewed private object store nor a malware scanner (MA-DEC-038), so it stays off there;
 * it must not be switched on without both.
 */
export function readMediaConfig(
  env: Record<string, string | undefined>,
  production: boolean,
): MediaConfig | null {
  if (production || env.MESSENGER_MEDIA === '0') return null;
  const cap = positive(env, 'MESSENGER_MEDIA_MAX_FILE_MB', 100) * MiB;
  const { maxBytes, quotaBytes } = mediaLimits;
  return {
    storage: new LocalMediaStorage(
      path.resolve(env.MESSENGER_MEDIA_DIR || path.join('.local', 'messenger-media')),
    ),
    scanner: requireScanner(new DevelopmentTestScanner(), production),
    maxBytes: {
      IMAGE: Math.min(maxBytes.IMAGE, cap),
      VIDEO: Math.min(maxBytes.VIDEO, cap),
      AUDIO: Math.min(maxBytes.AUDIO, cap),
      FILE: Math.min(maxBytes.FILE, cap),
    },
    quotaBytes: positive(env, 'MESSENGER_MEDIA_QUOTA_MB', quotaBytes / MiB) * MiB,
  };
}
