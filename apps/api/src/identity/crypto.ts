import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';

/** UUIDv7: time-ordered, random tail (RFC 9562). */
export function uuidv7(now = Date.now()): string {
  const bytes = randomBytes(16);
  bytes.writeUIntBE(now, 0, 6);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** 256-bit opaque token for cookies (session, OAuth binding, recovery binding). */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Bytes as Prisma's `Bytes` columns expect them (a plain ArrayBuffer-backed Uint8Array). */
export type Bytes = Uint8Array<ArrayBuffer>;

function bytes(buffer: Buffer): Bytes {
  return new Uint8Array(buffer);
}

/** Text form of a hash, for Redis keys. */
export function b64(value: Uint8Array): string {
  return Buffer.from(value).toString('base64url');
}

export function sha256(value: string): Bytes {
  return bytes(createHash('sha256').update(value, 'utf8').digest());
}

/** Six digits from a CSPRNG, zero-padded. */
export function newCode(): string {
  return randomInt(0, 1_000_000).toString().padStart(6, '0');
}

/** Keyed hash bound to its purpose and subject, so a code cannot be replayed elsewhere. */
export function keyedHash(pepper: Buffer, ...parts: string[]): Bytes {
  const mac = createHmac('sha256', pepper);
  for (const part of parts) mac.update(`${part.length}:${part}`, 'utf8');
  return bytes(mac.digest());
}

export function sameHash(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

/** AES-256-GCM; output = iv (12) ‖ tag (16) ‖ ciphertext. */
export function seal(key: Buffer, plaintext: string): Bytes {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return bytes(Buffer.concat([iv, cipher.getAuthTag(), body]));
}

export function open(key: Buffer, sealed: Uint8Array): string {
  const data = Buffer.from(sealed);
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
}
