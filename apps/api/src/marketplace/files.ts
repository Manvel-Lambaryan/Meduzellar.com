import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { del, get, put } from '@vercel/blob';
import { generateClientTokenFromReadWriteToken } from '@vercel/blob/client';
import { scanLimits } from './scan.js';

export type Kind = 'webp' | 'zip';

/** A one-time permission for the browser to send one archive straight to Blob. */
export type UploadTicket = { mode: 'blob'; pathname: string; token: string } | { mode: 'inline' };

/** Private storage. Final names are content hashes, never anything a person typed. */
export type FileStore = {
  put(content: Buffer, kind: Kind): Promise<string>;
  read(sha256: string, kind: Kind): Promise<Buffer>;
  ticket(productId: string): Promise<UploadTicket>;
  /** Reads a direct upload made with a ticket for this product, then removes it. */
  take(productId: string, pathname: string): Promise<Buffer | null>;
};

const digest = (content: Buffer) => createHash('sha256').update(content).digest('hex');

function fileName(sha256: string, kind: Kind): string {
  if (!/^[0-9a-f]{64}$/.test(sha256)) throw new Error('Not a file hash');
  return `${sha256}.${kind}`;
}

/** Development: a folder outside every served path. Archives arrive in the request itself. */
export class LocalFileStore implements FileStore {
  private readonly root: string;

  constructor(directory: string | undefined) {
    this.root = resolve(directory || '.local/marketplace');
  }

  async put(content: Buffer, kind: Kind): Promise<string> {
    const sha256 = digest(content);
    await mkdir(this.root, { recursive: true });
    await writeFile(join(this.root, fileName(sha256, kind)), content, { flag: 'wx' }).catch(
      (error: unknown) => {
        // The same bytes are already there.
        if ((error as { code?: string }).code !== 'EEXIST') throw error;
      },
    );
    return sha256;
  }

  read(sha256: string, kind: Kind): Promise<Buffer> {
    return readFile(join(this.root, fileName(sha256, kind)));
  }

  async ticket(): Promise<UploadTicket> {
    return { mode: 'inline' };
  }

  async take(): Promise<Buffer | null> {
    return null;
  }
}

const uploadName = (productId: string) =>
  new RegExp(`^uploads/${productId}/[0-9a-f-]{36}\\.zip$`, 'i');

/** Hosted: a private Vercel Blob store. Nothing in it has a public URL. */
export class BlobFileStore implements FileStore {
  constructor(private readonly token: string) {}

  async put(content: Buffer, kind: Kind): Promise<string> {
    const sha256 = digest(content);
    await put(`files/${fileName(sha256, kind)}`, content, {
      access: 'private',
      token: this.token,
      addRandomSuffix: false,
      // The name is the hash of the content, so overwriting writes the same bytes.
      allowOverwrite: true,
    });
    return sha256;
  }

  private async fetch(pathname: string): Promise<Buffer | null> {
    const found = await get(pathname, { access: 'private', token: this.token, useCache: false });
    if (!found?.stream) return null;
    const parts: Uint8Array[] = [];
    let size = 0;
    for await (const part of found.stream as unknown as AsyncIterable<Uint8Array>) {
      size += part.length;
      if (size > scanLimits.archive) return null;
      parts.push(part);
    }
    return Buffer.concat(parts);
  }

  async read(sha256: string, kind: Kind): Promise<Buffer> {
    const content = await this.fetch(`files/${fileName(sha256, kind)}`);
    if (!content) throw new Error('Stored file is missing');
    return content;
  }

  async ticket(productId: string): Promise<UploadTicket> {
    const pathname = `uploads/${productId}/${randomUUID()}.zip`;
    const token = await generateClientTokenFromReadWriteToken({
      token: this.token,
      pathname,
      maximumSizeInBytes: scanLimits.archive,
      allowedContentTypes: ['application/zip'],
      validUntil: Date.now() + 10 * 60 * 1000,
      addRandomSuffix: false,
      allowOverwrite: false,
    });
    return { mode: 'blob', pathname, token };
  }

  async take(productId: string, pathname: string): Promise<Buffer | null> {
    if (!uploadName(productId).test(pathname)) return null;
    try {
      return await this.fetch(pathname);
    } finally {
      // Accepted or refused, the unchecked copy does not stay.
      await del(pathname, { token: this.token });
    }
  }
}

/** A still WebP without metadata chunks (location and camera data never get stored). */
export function isCleanWebp(content: Buffer): boolean {
  if (
    content.length < 30 ||
    content.toString('latin1', 0, 4) !== 'RIFF' ||
    content.toString('latin1', 8, 12) !== 'WEBP' ||
    content.readUInt32LE(4) + 8 !== content.length
  ) {
    return false;
  }
  let at = 12;
  while (at + 8 <= content.length) {
    const chunk = content.toString('latin1', at, at + 4);
    if (!['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ICCP'].includes(chunk)) return false;
    const size = content.readUInt32LE(at + 4);
    at += 8 + size + (size % 2);
  }
  return at === content.length;
}
