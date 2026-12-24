import type { MediaObject } from '../generated/prisma/client.js';
import type { MessageContent } from './content.js';
import type { MediaVariant } from './media-storage.js';
import type { Tx } from './store.js';

/**
 * Media objects and attachments as rows (MA-DEC-038). An object is one encrypted file; an
 * attachment is its place in one message. Forwarding adds attachments, never copies bytes,
 * and an object ends when its last attachment is gone.
 */

export type MediaState =
  | 'PENDING'
  | 'UPLOADING'
  | 'UPLOADED'
  | 'VALIDATING'
  | 'PROCESSING'
  | 'READY'
  | 'FAILED'
  | 'CANCELLED'
  | 'QUARANTINED'
  | 'EXPIRED'
  | 'DELETED';

/** States an object never leaves: its key is erased and its bytes are removed. */
export const overStates = ['FAILED', 'CANCELLED', 'QUARANTINED', 'EXPIRED', 'DELETED'] as const;
export const openStates = [
  'PENDING',
  'UPLOADING',
  'UPLOADED',
  'VALIDATING',
  'PROCESSING',
  'READY',
] as const;

/** What an object's sealed content holds. Never sent to a client as is. */
export type MediaManifest = {
  v: 1;
  /** The object's data key (base64). */
  key: string;
  name: string;
  /** Detected from the bytes; before processing, '' . */
  mimeType: string;
  /** SHA-256 (base64) of the file that is stored and offered for download. */
  sha256: string;
  /** Which stored file is shown and downloaded, and how long it is. */
  content: { variant: MediaVariant; size: number };
  thumbnail: { size: number } | null;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  animated: boolean;
  /** What the sender's browser measured, used only when the file itself does not say. */
  hint: { durationMs: number | null; width: number | null; height: number | null };
  /** Until processing: the size of the sender's poster picture, 0 for none. */
  posterSize: number;
};

export const mediaId = (objectId: string) => `media:${objectId}`;

export function openManifest(
  content: MessageContent,
  row: Pick<MediaObject, 'id' | 'revision' | 'ciphertext' | 'wrappedKey' | 'keyId'>,
): MediaManifest | null {
  if (!row.ciphertext || !row.wrappedKey || !row.keyId) return null;
  const value = JSON.parse(
    content.open(mediaId(row.id), row.revision, {
      ciphertext: row.ciphertext,
      wrappedKey: row.wrappedKey,
      keyId: row.keyId,
    }),
  ) as MediaManifest;
  if (value.v !== 1 || typeof value.key !== 'string') throw new Error('Invalid media manifest');
  return value;
}

/** An attachment as the members of its conversation see it. No storage names, no keys. */
export type AttachmentView = {
  id: string;
  kind: 'image' | 'video' | 'audio' | 'file';
  name: string;
  mimeType: string;
  size: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  /** A small picture can be asked for. */
  thumbnail: boolean;
  animated: boolean;
};

export const kindView = {
  IMAGE: 'image',
  VIDEO: 'video',
  AUDIO: 'audio',
  FILE: 'file',
} as const;

export function attachmentView(
  attachment: { id: string; kind: string },
  manifest: MediaManifest,
): AttachmentView {
  return {
    id: attachment.id,
    kind: kindView[attachment.kind as keyof typeof kindView],
    name: manifest.name,
    mimeType: manifest.mimeType,
    size: manifest.content.size,
    width: manifest.width,
    height: manifest.height,
    durationMs: manifest.durationMs,
    thumbnail: manifest.thumbnail !== null,
    animated: manifest.animated,
  };
}

/** Takes the objects' row locks, in one fixed order, until the transaction ends. */
export async function lockObjects(tx: Tx, ids: readonly string[]): Promise<MediaObject[]> {
  const unique = [...new Set(ids)].sort();
  if (!unique.length) return [];
  await tx.$queryRaw`
    SELECT id FROM messenger.media_object
     WHERE id = ANY(${unique}::uuid[]) ORDER BY id FOR UPDATE`;
  return tx.mediaObject.findMany({ where: { id: { in: unique } } });
}

/** Columns that end an object: erasing the key makes its stored bytes unreadable at once. */
export const ended = (state: (typeof overStates)[number], failure: string | null = null) => ({
  state,
  failure,
  ciphertext: null,
  wrappedKey: null,
  keyId: null,
  expiresAt: null,
  claimedUntil: null,
  updatedAt: new Date(),
});

/**
 * Removes the attachments of deleted messages, and ends every object no other message uses.
 * Call it last in the transaction, after all conversation locks. Returns the ended objects,
 * whose stored bytes can now be removed (the sweeper does it when this process cannot).
 */
export async function releaseAttachments(tx: Tx, messageIds: readonly string[]): Promise<string[]> {
  if (!messageIds.length) return [];
  const attachments = await tx.attachment.findMany({
    where: { messageId: { in: [...messageIds] } },
    select: { objectId: true },
  });
  if (!attachments.length) return [];
  const ids = attachments.map((row) => row.objectId);
  // First the lock: a forward that is adding an attachment right now is waited for.
  await lockObjects(tx, ids);
  await tx.attachment.deleteMany({ where: { messageId: { in: [...messageIds] } } });
  const used = await tx.attachment.findMany({
    where: { objectId: { in: ids } },
    select: { objectId: true },
    distinct: ['objectId'],
  });
  const keep = new Set(used.map((row) => row.objectId));
  const over = [...new Set(ids)].filter((id) => !keep.has(id));
  if (over.length)
    await tx.mediaObject.updateMany({ where: { id: { in: over } }, data: ended('DELETED') });
  return over;
}
