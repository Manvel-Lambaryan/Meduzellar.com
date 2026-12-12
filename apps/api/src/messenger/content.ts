import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

type Bytes = Uint8Array<ArrayBuffer>;
const bytes = (buffer: Buffer): Bytes => new Uint8Array(buffer);

/** AES-256-GCM with associated data; output = iv (12) ‖ tag (16) ‖ ciphertext. */
export function seal(key: Buffer, plaintext: Buffer, aad: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}

export function open(key: Buffer, sealed: Uint8Array, aad: string): Buffer {
  const data = Buffer.from(sealed);
  const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}

export type SealedContent = { ciphertext: Bytes; wrappedKey: Bytes; keyId: string };

/**
 * Envelope encryption per message revision (message-retention/SECURITY_MODEL.md §1): a fresh
 * data key encrypts the text; the key-encryption key wraps the data key. Both are bound to the
 * message id and revision, so ciphertext cannot be moved to another row or revision.
 * Destroying `wrappedKey` makes the content unreadable (crypto-shredding).
 */
export class MessageContent {
  private readonly hashKey: Buffer;

  constructor(
    private readonly kek: Buffer,
    private readonly kekId: string,
  ) {
    // A separate key for request hashes, derived so it can never decrypt anything.
    this.hashKey = createHmac('sha256', kek).update('messenger:request-hash').digest();
  }

  seal(messageId: string, revision: number, text: string): SealedContent {
    const aad = `${messageId}:${revision}`;
    const dataKey = randomBytes(32);
    try {
      return {
        ciphertext: bytes(seal(dataKey, Buffer.from(text, 'utf8'), aad)),
        wrappedKey: bytes(seal(this.kek, dataKey, `key:${aad}`)),
        keyId: this.kekId,
      };
    } finally {
      dataKey.fill(0);
    }
  }

  open(
    messageId: string,
    revision: number,
    content: { ciphertext: Uint8Array; wrappedKey: Uint8Array; keyId: string },
  ): string {
    if (content.keyId !== this.kekId) throw new Error('Unknown message key');
    const aad = `${messageId}:${revision}`;
    const dataKey = open(this.kek, content.wrappedKey, `key:${aad}`);
    try {
      return open(dataKey, content.ciphertext, aad).toString('utf8');
    } finally {
      dataKey.fill(0);
    }
  }

  /** Keyed fingerprint of a send request, for idempotent retries (not reversible, not content). */
  requestHash(clientMessageId: string, text: string): Bytes {
    return bytes(
      createHmac('sha256', this.hashKey).update(`${clientMessageId}\n${text}`, 'utf8').digest(),
    );
  }
}
