import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { open, seal } from './content.js';

/**
 * Voice messages (MA-DEC-035). The audio is encrypted with its own data key (AES-256-GCM,
 * bound to the message id) before it reaches storage. The data key, duration and waveform
 * travel inside the message's sealed content, so erasing that content (delete for everyone)
 * leaves only unreadable bytes behind. Audio never goes through the database, Redis or the
 * socket: only the authenticated playback endpoint returns it.
 */

export const voiceLimits = {
  /** About 5 minutes of Opus at the recorder's bitrate, with headroom for AAC on Safari. */
  maxBytes: 4 * 1024 * 1024,
  minBytes: 64,
  maxDurationMs: 300_000,
  waveformLevels: 64,
} as const;

export type VoiceMime = 'audio/webm' | 'audio/ogg' | 'audio/mp4';
export const voiceMimeTypes: readonly VoiceMime[] = ['audio/webm', 'audio/ogg', 'audio/mp4'];

/**
 * The container the bytes really are, from their signature; the declared Content-Type must
 * agree. WebM (EBML), Ogg and ISO BMFF (`ftyp` box) are what MediaRecorder produces in
 * Chrome, Firefox, Edge and Safari.
 */
export function sniffAudio(data: Uint8Array): VoiceMime | null {
  if (data.length < 12) return null;
  if (data[0] === 0x1a && data[1] === 0x45 && data[2] === 0xdf && data[3] === 0xa3)
    return 'audio/webm';
  if (data[0] === 0x4f && data[1] === 0x67 && data[2] === 0x67 && data[3] === 0x53)
    return 'audio/ogg';
  if (data[4] === 0x66 && data[5] === 0x74 && data[6] === 0x79 && data[7] === 0x70)
    return 'audio/mp4';
  return null;
}

/** What the sealed content of a VOICE message holds (never sent to a client as is). */
export type VoiceManifest = {
  v: 1;
  key: string;
  mimeType: VoiceMime;
  size: number;
  durationMs: number;
  waveform: number[];
};

/** What a client sees of a voice message. */
export type VoiceView = {
  durationMs: number;
  waveform: number[];
  mimeType: VoiceMime;
  size: number;
};

export function voiceView(manifest: VoiceManifest): VoiceView {
  return {
    durationMs: manifest.durationMs,
    waveform: manifest.waveform,
    mimeType: manifest.mimeType,
    size: manifest.size,
  };
}

export function parseManifest(json: string): VoiceManifest {
  const value = JSON.parse(json) as Partial<VoiceManifest>;
  if (
    value.v !== 1 ||
    typeof value.key !== 'string' ||
    !voiceMimeTypes.includes(value.mimeType as VoiceMime) ||
    typeof value.size !== 'number' ||
    typeof value.durationMs !== 'number' ||
    !Array.isArray(value.waveform)
  )
    throw new Error('Invalid voice manifest');
  return value as VoiceManifest;
}

/** Levels 0–255 from the base64url waveform the recorder sends; at most 64 are kept. */
export function decodeWaveform(encoded: string): number[] {
  return [...Buffer.from(encoded, 'base64url')].slice(0, voiceLimits.waveformLevels);
}

const aad = (messageId: string) => `voice:${messageId}`;

export function sealAudio(messageId: string, audio: Buffer): { object: Buffer; key: Buffer } {
  const key = randomBytes(32);
  return { object: seal(key, audio, aad(messageId)), key };
}

export function openAudio(messageId: string, key: Buffer, object: Uint8Array): Buffer {
  return open(key, object, aad(messageId));
}

/**
 * Where encrypted audio objects live. Names are message ids (UUIDs), never anything a
 * person chose. A production adapter must be private (no public URLs) and is a separate
 * decision (MA-DEC-035).
 */
export interface VoiceStorage {
  put(name: string, data: Buffer): Promise<void>;
  get(name: string): Promise<Buffer | null>;
  remove(name: string): Promise<void>;
}

const objectName = /^[0-9a-f-]{36}$/;

/** Development adapter: one file per message under a private directory (mode 0700/0600). */
export class LocalVoiceStorage implements VoiceStorage {
  constructor(private readonly directory: string) {}

  private file(name: string): string {
    if (!objectName.test(name)) throw new Error('Invalid voice object name');
    return path.join(this.directory, `${name}.voice`);
  }

  async put(name: string, data: Buffer): Promise<void> {
    await mkdir(this.directory, { recursive: true, mode: 0o700 });
    const target = this.file(name);
    // Written under a temporary name first, so a reader never sees half an object.
    const temporary = `${target}.${randomUUID()}.part`;
    try {
      await writeFile(temporary, data, { mode: 0o600, flag: 'wx' });
      await rename(temporary, target);
    } catch (error) {
      await rm(temporary, { force: true });
      throw error;
    }
  }

  async get(name: string): Promise<Buffer | null> {
    try {
      return await readFile(this.file(name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  async remove(name: string): Promise<void> {
    await rm(this.file(name), { force: true });
  }
}

/**
 * Voice storage for this process, or `null` where voice messages are not available.
 * Production has no reviewed private object store yet, so voice stays off there.
 */
export function voiceStorageFrom(
  env: Record<string, string | undefined>,
  production: boolean,
): VoiceStorage | null {
  if (production || env.MESSENGER_VOICE === '0') return null;
  return new LocalVoiceStorage(
    path.resolve(env.MESSENGER_VOICE_DIR || path.join('.local', 'messenger-voice')),
  );
}
