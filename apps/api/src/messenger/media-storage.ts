import { randomBytes, randomUUID } from 'node:crypto';
import {
  link,
  mkdir,
  open as openFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { open, seal } from './content.js';
import type { ByteReader } from './media-probe.js';
import { mediaLimits } from './media-types.js';

/**
 * Where encrypted media bytes live (MA-DEC-038). Keys are made of an object's random id, a
 * fixed variant name and a part number, never of anything a person chose. Small on purpose,
 * so S3-compatible stores and Google Cloud Storage can implement it directly: every part is
 * one object, `create` is a conditional put (If-None-Match: *, ifGenerationMatch: 0) and
 * `read` is a ranged GET. A production adapter must be private: no public URLs, no listing
 * by anyone but this service.
 */
export interface MediaStorage {
  /** Writes a part that does not exist yet. False, changing nothing, when it does. */
  create(key: MediaKey, data: Buffer): Promise<boolean>;
  /** Writes a part, replacing what is there. Only for processing, never for uploads. */
  replace(key: MediaKey, data: Buffer): Promise<void>;
  /** Bytes of a part from `start`, at most `length`; null when the part does not exist. */
  read(key: MediaKey, start: number, length: number): Promise<Buffer | null>;
  /** Removes every part of an object, or of one of its variants. */
  remove(object: string, variant?: MediaVariant): Promise<void>;
  /** Ids of stored objects last changed before `before`, for finding orphans. */
  list(before: Date): Promise<string[]>;
}

/** `poster` exists only between upload and processing. */
export type MediaVariant = 'original' | 'display' | 'thumbnail' | 'poster';
export type MediaKey = { object: string; variant: MediaVariant; part: number };

const objectName = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const variants: readonly MediaVariant[] = ['original', 'display', 'thumbnail', 'poster'];

/** Development adapter: one private directory per object (modes 0700 and 0600). */
export class LocalMediaStorage implements MediaStorage {
  constructor(private readonly directory: string) {}

  private folder(object: string): string {
    if (!objectName.test(object)) throw new Error('Invalid media object name');
    return path.join(this.directory, object);
  }

  private file(key: MediaKey): string {
    if (!variants.includes(key.variant) || !Number.isInteger(key.part) || key.part < 0)
      throw new Error('Invalid media key');
    return path.join(this.folder(key.object), `${key.variant}.${key.part}`);
  }

  /** Written under a temporary name first, so a reader never sees half a part. */
  private async write(key: MediaKey, data: Buffer, finish: (from: string, to: string) => unknown) {
    const target = this.file(key);
    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, data, { mode: 0o600, flag: 'wx' });
      await finish(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async create(key: MediaKey, data: Buffer): Promise<boolean> {
    try {
      // A hard link fails when the name is taken; a rename would replace it.
      await this.write(key, data, link);
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw error;
    }
  }

  async replace(key: MediaKey, data: Buffer): Promise<void> {
    await this.write(key, data, rename);
  }

  async read(key: MediaKey, start: number, length: number): Promise<Buffer | null> {
    let file;
    try {
      file = await openFile(this.file(key), 'r');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
    try {
      const buffer = Buffer.allocUnsafe(length);
      let filled = 0;
      while (filled < length) {
        const { bytesRead } = await file.read(buffer, filled, length - filled, start + filled);
        if (!bytesRead) break;
        filled += bytesRead;
      }
      return buffer.subarray(0, filled);
    } finally {
      await file.close();
    }
  }

  async remove(object: string, variant?: MediaVariant): Promise<void> {
    const folder = this.folder(object);
    if (!variant) return rm(folder, { recursive: true, force: true });
    const names = await readdir(folder).catch(() => []);
    for (const name of names)
      if (name.startsWith(`${variant}.`)) await rm(path.join(folder, name), { force: true });
  }

  async list(before: Date): Promise<string[]> {
    const names = await readdir(this.directory).catch(() => []);
    const old: string[] = [];
    for (const name of names) {
      if (!objectName.test(name)) continue;
      const info = await stat(path.join(this.directory, name)).catch(() => null);
      if (info?.isDirectory() && info.mtime < before) old.push(name);
    }
    return old;
  }
}

const segmentBytes = 64 * 1024;
/** iv (12) and tag (16) in front of every segment. */
const overhead = 28;
const sealedSegment = segmentBytes + overhead;

export const newMediaKey = () => randomBytes(32);

/**
 * Encrypted files on top of a `MediaStorage`. A file is cut into parts of 4 MiB, and each part
 * into segments of 64 KiB sealed one by one (AES-256-GCM) and bound to their object, variant,
 * part and position. So an upload is encrypted as it arrives, a byte range decrypts only the
 * segments it touches, and segments cannot be moved, swapped or taken from another file. The
 * length comes from the sealed manifest, so a shortened file is noticed.
 */
export class MediaVault {
  constructor(readonly storage: MediaStorage) {}

  private sealPart(key: Buffer, at: MediaKey, data: Buffer): Buffer {
    const out: Buffer[] = [];
    for (let index = 0; index * segmentBytes < data.length; index++)
      out.push(
        seal(key, data.subarray(index * segmentBytes, (index + 1) * segmentBytes), aad(at, index)),
      );
    return Buffer.concat(out);
  }

  /**
   * Stores one uploaded part. False when the part is there already, whatever it holds: stored
   * parts never change under an upload, so nothing can be swapped after it was scanned.
   */
  create(key: Buffer, at: MediaKey, data: Buffer): Promise<boolean> {
    return this.storage.create(at, this.sealPart(key, at, data));
  }

  /** Stores a whole small file (a thumbnail, a processed picture). */
  async save(key: Buffer, object: string, variant: MediaVariant, data: Buffer): Promise<void> {
    for (let part = 0; part * mediaLimits.partBytes < data.length; part++) {
      const at = { object, variant, part };
      const slice = data.subarray(part * mediaLimits.partBytes, (part + 1) * mediaLimits.partBytes);
      await this.storage.replace(at, this.sealPart(key, at, slice));
    }
  }

  /** The bytes [start, end) of a file, in pieces of at most one megabyte. */
  async *stream(
    key: Buffer,
    object: string,
    variant: MediaVariant,
    size: number,
    start = 0,
    end = size,
  ): AsyncGenerator<Buffer> {
    const piece = 16;
    let at = start;
    while (at < end) {
      const part = Math.floor(at / mediaLimits.partBytes);
      const partStart = part * mediaLimits.partBytes;
      const partSize = Math.min(mediaLimits.partBytes, size - partStart);
      const first = Math.floor((at - partStart) / segmentBytes);
      const last = Math.min(
        first + piece - 1,
        Math.floor((Math.min(end, partStart + partSize) - 1 - partStart) / segmentBytes),
      );
      const plainEnd = Math.min((last + 1) * segmentBytes, partSize);
      const expected = plainEnd - first * segmentBytes + (last - first + 1) * overhead;
      const where = { object, variant, part };
      const sealed = await this.storage.read(where, first * sealedSegment, expected);
      if (!sealed || sealed.length !== expected) throw new Error('Media object is incomplete');
      const opened: Buffer[] = [];
      for (let index = first; index <= last; index++)
        opened.push(
          open(
            key,
            sealed.subarray((index - first) * sealedSegment, (index - first + 1) * sealedSegment),
            aad(where, index),
          ),
        );
      const plain = Buffer.concat(opened);
      const base = partStart + first * segmentBytes;
      const to = Math.min(end, base + plain.length);
      yield plain.subarray(at - base, to - base);
      at = to;
    }
  }

  async read(
    key: Buffer,
    object: string,
    variant: MediaVariant,
    size: number,
    start = 0,
    end = size,
  ): Promise<Buffer> {
    const pieces: Buffer[] = [];
    for await (const piece of this.stream(key, object, variant, size, start, end))
      pieces.push(piece);
    return Buffer.concat(pieces);
  }

  reader(key: Buffer, object: string, variant: MediaVariant, size: number): ByteReader {
    return {
      size,
      read: (start, length) =>
        this.read(
          key,
          object,
          variant,
          size,
          Math.min(start, size),
          Math.min(start + length, size),
        ),
    };
  }

  /** Overwrites a stored range in place (used to blank private fields of a video). */
  async patch(
    key: Buffer,
    object: string,
    variant: MediaVariant,
    size: number,
    changes: ReadonlyArray<{ at: number; data: Buffer }>,
  ): Promise<void> {
    const touched = new Set<number>();
    for (const { at, data } of changes)
      for (
        let part = Math.floor(at / mediaLimits.partBytes);
        part * mediaLimits.partBytes < at + data.length;
        part++
      )
        touched.add(part);
    for (const part of touched) {
      const from = part * mediaLimits.partBytes;
      const plain = await this.read(
        key,
        object,
        variant,
        size,
        from,
        Math.min(from + mediaLimits.partBytes, size),
      );
      for (const { at, data } of changes) {
        const start = Math.max(at, from);
        const stop = Math.min(at + data.length, from + plain.length);
        if (start < stop) data.copy(plain, start - from, start - at, stop - at);
      }
      const where = { object, variant, part };
      await this.storage.replace(where, this.sealPart(key, where, plain));
    }
  }
}

const aad = (at: MediaKey, segment: number) =>
  `media:${at.object}:${at.variant}:${at.part}:${segment}`;
