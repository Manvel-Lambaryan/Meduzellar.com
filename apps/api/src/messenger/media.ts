import { createHash, timingSafeEqual } from 'node:crypto';
import { Readable } from 'node:stream';
import { uuidv7 } from '../identity/crypto.js';
import type { Principal } from '../identity/access.js';
import type { MediaObject, Message } from '../generated/prisma/client.js';
import { OwnerDatabaseError } from '../owner-database.service.js';
import { MessengerError } from './errors.js';
import type { MediaConfig } from './media.config.js';
import { processImage, processPoster } from './media-image.js';
import {
  attachmentView,
  type AttachmentView,
  ended,
  kindView,
  lockObjects,
  mediaId,
  type MediaManifest,
  type MediaState,
  openManifest,
  openStates,
  overStates,
} from './media-objects.js';
import {
  checkZip,
  MalformedMedia,
  type MediaInfo,
  probeAac,
  probeFlac,
  probeMp3,
  probeMp4,
  probeOgg,
  probeWav,
  probeWebm,
} from './media-probe.js';
import { MediaVault, newMediaKey } from './media-storage.js';
import {
  extensionOf,
  fileTypes,
  headProblem,
  type MediaKind,
  mediaLimits,
  nameProblem,
  safeFileName,
  signatureOf,
} from './media-types.js';
import { type MessageView, type MessengerService, outbox } from './messenger.service.js';
import type { Tx } from './store.js';
import type { VoiceView } from './voice.js';

/** An upload as its owner sees it. `failure` is a stable code, never a detail of the file. */
export type UploadView = {
  id: string;
  clientUploadId: string;
  conversationId: string;
  kind: AttachmentView['kind'];
  state: Lowercase<MediaState>;
  failure: string | null;
  size: number;
  partSize: number;
  receivedParts: number;
  expiresAt: string | null;
  /** What will be sent, once ready. */
  file: Omit<AttachmentView, 'id'> | null;
};

export type GalleryType = 'photos' | 'videos' | 'files' | 'audio' | 'voice';
export type GalleryItem = {
  messageId: string;
  sequence: number;
  senderAccountId: string;
  mine: boolean;
  createdAt: string;
  attachment: AttachmentView | null;
  voice: VoiceView | null;
};

const galleryKinds = { photos: 'IMAGE', videos: 'VIDEO', files: 'FILE', audio: 'AUDIO' } as const;
/** How much one gallery request may decrypt and return. */
export const galleryLimits = { items: 40, batch: 200, scan: 1000 };

export const processing = {
  concurrency: 2,
  attempts: 3,
  leaseMs: 5 * 60_000,
  /** Stored directories without a living row are removed after this long. */
  orphanMs: 60 * 60_000,
};

const iso = (value: Date | null) => (value ? value.toISOString() : null);
const partsOf = (size: number) => Math.ceil(size / mediaLimits.partBytes);

class ScanUnavailable extends Error {}

/**
 * Media and file sharing (MA-DEC-038). An upload goes: PENDING, UPLOADING (parts arrive and
 * are encrypted at once), UPLOADED, VALIDATING (scan and checks), PROCESSING, READY. Only a
 * READY upload of the caller, for this conversation, becomes an attachment, and only an
 * attachment of a message the reader can see is ever served. Everything goes through this
 * API: no storage address, name or credential leaves it.
 */
export class MediaService {
  private readonly vault: MediaVault;
  private active = 0;
  private again = false;
  private stopped = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly messenger: MessengerService,
    private readonly config: MediaConfig,
    /** Audit trail: event, object id and code. Never names, types or content. */
    private readonly audit: (event: string, objectId: string, detail?: string) => void = () => {},
    private readonly changed: () => void = () => {},
    private readonly onError: (error: unknown) => void = () => {},
  ) {
    this.vault = new MediaVault(config.storage);
    messenger.mediaReleased = (ids) => void this.purge(ids);
    messenger.scanRecording = async (audio) =>
      (await config.scanner.scan(Readable.from([audio]))) === 'clean';
  }

  private get store() {
    return this.messenger.store;
  }

  /** What a client needs to check a file before it starts sending it. */
  limits() {
    const { maxBytes, quotaBytes } = this.config;
    return {
      partBytes: mediaLimits.partBytes,
      posterBytes: mediaLimits.posterBytes,
      attachmentsPerMessage: mediaLimits.attachmentsPerMessage,
      quotaBytes,
      maxBytes: {
        image: maxBytes.IMAGE,
        video: maxBytes.VIDEO,
        audio: maxBytes.AUDIO,
        file: maxBytes.FILE,
      },
      fileExtensions: [...fileTypes.keys()],
    };
  }

  // ─── uploading ─────────────────────────────────────────────────────────────

  /** Starts an upload. The same clientUploadId returns the same upload. */
  async start(
    principal: Principal,
    conversationId: string,
    input: {
      clientUploadId: string;
      kind: MediaKind;
      name: string;
      size: number;
      durationMs?: number | undefined;
      width?: number | undefined;
      height?: number | undefined;
    },
  ): Promise<{ upload: UploadView; created: boolean }> {
    await this.messenger.limits.consume('upload', principal.accountId);
    const { peer } = await this.messenger.requireMember(principal.accountId, conversationId);
    const owner = principal.accountId;
    const previous = await this.store.read((client) =>
      client.mediaObject.findUnique({
        where: {
          ownerAccountId_clientUploadId: {
            ownerAccountId: owner,
            clientUploadId: input.clientUploadId,
          },
        },
      }),
    );
    if (previous) return { upload: this.replayed(previous, conversationId, input), created: false };

    const name = safeFileName(input.name);
    if (!name || nameProblem(input.kind, name))
      throw new MessengerError('VALIDATION_FAILED', 'UNSUPPORTED_TYPE');
    if (input.size > this.config.maxBytes[input.kind])
      throw new MessengerError('VALIDATION_FAILED', 'FILE_TOO_LARGE');
    await this.messenger.requireActive(peer.accountId);
    if ((await this.messenger.blockedBetween(null, owner, peer.accountId)).any)
      throw new MessengerError('FORBIDDEN', 'CANNOT_MESSAGE');

    const id = uuidv7();
    const key = newMediaKey();
    const manifest: MediaManifest = {
      v: 1,
      key: key.toString('base64'),
      name,
      mimeType: '',
      sha256: '',
      content: { variant: 'original', size: input.size },
      thumbnail: null,
      width: null,
      height: null,
      durationMs: null,
      animated: false,
      hint: {
        durationMs: input.durationMs ?? null,
        width: input.width ?? null,
        height: input.height ?? null,
      },
      posterSize: 0,
    };
    key.fill(0);
    try {
      const row = await this.store.tx(async (tx) => {
        // One account's uploads start one after another, so the quota holds.
        await tx.$queryRaw`
          SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(hashtextextended(${owner}, 38))) l`;
        const [use] = await tx.$queryRaw<Array<{ bytes: bigint; open: bigint }>>`
          SELECT coalesce(sum(size), 0)::bigint AS bytes,
                 count(*) FILTER (WHERE expires_at IS NOT NULL)::bigint AS open
            FROM messenger.media_object
           WHERE owner_account_id = ${owner}::uuid AND state = ANY(${[...openStates]}::text[])`;
        if (Number(use!.open) >= mediaLimits.openUploads)
          throw new MessengerError('STATE_CONFLICT', 'TOO_MANY_UPLOADS');
        if (Number(use!.bytes) + input.size > this.config.quotaBytes)
          throw new MessengerError('STATE_CONFLICT', 'STORAGE_FULL');
        return tx.mediaObject.create({
          data: {
            id,
            ownerAccountId: owner,
            conversationId,
            clientUploadId: input.clientUploadId,
            kind: input.kind,
            size: input.size,
            expiresAt: new Date(Date.now() + mediaLimits.uploadTtlMs),
            ...this.messenger.content.seal(mediaId(id), 1, JSON.stringify(manifest)),
          },
        });
      });
      return { upload: this.uploadView(row), created: true };
    } catch (error) {
      if (!(error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')) throw error;
      const winner = await this.store.read((client) =>
        client.mediaObject.findFirst({
          where: { ownerAccountId: owner, clientUploadId: input.clientUploadId },
        }),
      );
      if (!winner) throw error;
      return { upload: this.replayed(winner, conversationId, input), created: false };
    }
  }

  private replayed(
    row: MediaObject,
    conversationId: string,
    input: { kind: MediaKind; size: number },
  ): UploadView {
    const declared = row.state === 'READY' ? null : Number(row.size);
    if (
      row.conversationId !== conversationId ||
      row.kind !== input.kind ||
      (declared !== null && declared !== input.size)
    )
      throw new MessengerError('STATE_CONFLICT', 'IDEMPOTENCY_MISMATCH');
    return this.uploadView(row);
  }

  /** The caller's own upload; someone else's answers like one that does not exist. */
  private async own(principal: Principal, uploadId: string): Promise<MediaObject> {
    const row = await this.store.read((client) =>
      client.mediaObject.findUnique({ where: { id: uploadId } }),
    );
    if (!row || row.ownerAccountId !== principal.accountId) throw new MessengerError('NOT_FOUND');
    await this.messenger.requireMember(principal.accountId, row.conversationId);
    return row;
  }

  async status(principal: Principal, uploadId: string): Promise<UploadView> {
    return this.uploadView(await this.own(principal, uploadId));
  }

  /**
   * One part, in order. A part that is stored already answers as if it had just arrived, so a
   * lost answer is simply sent again and an upload continues where it stopped.
   */
  async part(
    principal: Principal,
    uploadId: string,
    part: number,
    sha256: string,
    data: Buffer,
  ): Promise<UploadView> {
    await this.messenger.limits.consume('uploadPart', principal.accountId);
    const row = await this.own(principal, uploadId);
    if (row.state !== 'PENDING' && row.state !== 'UPLOADING') {
      if (part < row.receivedParts && !this.isOver(row)) return this.uploadView(row);
      throw new MessengerError('STATE_CONFLICT', 'UPLOAD_CLOSED');
    }
    const size = Number(row.size);
    const parts = partsOf(size);
    const expected =
      part < parts - 1 ? mediaLimits.partBytes : size - (parts - 1) * mediaLimits.partBytes;
    if (part >= parts || data.length !== expected)
      throw new MessengerError('VALIDATION_FAILED', 'WRONG_PART');
    if (part < row.receivedParts) return this.uploadView(row);
    if (part > row.receivedParts) throw new MessengerError('STATE_CONFLICT', 'PART_OUT_OF_ORDER');
    const digest = createHash('sha256').update(data).digest();
    if (!timingSafeEqual(digest, Buffer.from(sha256, 'hex')))
      throw new MessengerError('VALIDATION_FAILED', 'DAMAGED_PART');
    const manifest = openManifest(this.messenger.content, row)!;
    if (part === 0) {
      // Says no at once instead of after the whole file. Checked again after the upload.
      const problem = headProblem(row.kind as MediaKind, manifest.name, data.subarray(0, 8192));
      if (problem) {
        await this.end(row.id, 'FAILED', problem);
        throw new MessengerError('VALIDATION_FAILED', problem);
      }
    }
    const key = Buffer.from(manifest.key, 'base64');
    const at = { object: row.id, variant: 'original' as const, part };
    if (!(await this.vault.create(key, at, data))) {
      // Stored by a request that then stopped, or by one running right now.
      const from = part * mediaLimits.partBytes;
      const stored = await this.vault.read(key, row.id, 'original', size, from, from + data.length);
      if (!stored.equals(data)) throw new MessengerError('STATE_CONFLICT', 'UPLOAD_CLOSED');
    }
    await this.store.read((client) =>
      client.mediaObject.updateMany({
        where: { id: row.id, receivedParts: part, state: { in: ['PENDING', 'UPLOADING'] } },
        data: { receivedParts: part + 1, state: 'UPLOADING', updatedAt: new Date() },
      }),
    );
    return this.status(principal, uploadId);
  }

  /** The still picture for a video, taken by the sender's browser. Written anew later. */
  async poster(principal: Principal, uploadId: string, data: Buffer): Promise<UploadView> {
    await this.messenger.limits.consume('uploadPart', principal.accountId);
    const row = await this.own(principal, uploadId);
    if (row.kind !== 'VIDEO' || (row.state !== 'PENDING' && row.state !== 'UPLOADING'))
      throw new MessengerError('STATE_CONFLICT', 'UPLOAD_CLOSED');
    if (!data.length || data.length > mediaLimits.posterBytes || signatureOf(data) !== 'jpeg')
      throw new MessengerError('VALIDATION_FAILED', 'UNSUPPORTED_TYPE');
    const manifest = openManifest(this.messenger.content, row)!;
    if (manifest.posterSize) return this.uploadView(row);
    const key = Buffer.from(manifest.key, 'base64');
    if (!(await this.vault.create(key, { object: row.id, variant: 'poster', part: 0 }, data)))
      throw new MessengerError('STATE_CONFLICT', 'UPLOAD_CLOSED');
    manifest.posterSize = data.length;
    await this.store.read((client) =>
      client.mediaObject.updateMany({
        where: { id: row.id, revision: row.revision, state: { in: ['PENDING', 'UPLOADING'] } },
        data: this.sealed(row, manifest),
      }),
    );
    return this.status(principal, uploadId);
  }

  /** All parts are there: hands the file to checking. Repeating it changes nothing. */
  async complete(principal: Principal, uploadId: string): Promise<UploadView> {
    await this.messenger.limits.consume('upload', principal.accountId);
    const row = await this.own(principal, uploadId);
    if (row.state === 'PENDING' || row.state === 'UPLOADING') {
      if (row.receivedParts !== partsOf(Number(row.size)))
        throw new MessengerError('STATE_CONFLICT', 'UPLOAD_INCOMPLETE');
      await this.store.read((client) =>
        client.mediaObject.updateMany({
          where: { id: row.id, state: { in: ['PENDING', 'UPLOADING'] } },
          data: { state: 'UPLOADED', updatedAt: new Date() },
        }),
      );
      this.kick();
    }
    return this.status(principal, uploadId);
  }

  /** Gives an upload up. Once it belongs to a message, the message is what can be deleted. */
  async cancel(principal: Principal, uploadId: string): Promise<void> {
    await this.messenger.limits.consume('upload', principal.accountId);
    const row = await this.own(principal, uploadId);
    if (this.isOver(row)) return;
    if (!(await this.end(row.id, 'CANCELLED')))
      throw new MessengerError('STATE_CONFLICT', 'UPLOAD_USED');
  }

  private isOver(row: MediaObject) {
    return (overStates as readonly string[]).includes(row.state);
  }

  /** Ends an object no message uses. False when it is over already or in use. */
  private async end(
    id: string,
    state: 'FAILED' | 'CANCELLED' | 'QUARANTINED' | 'EXPIRED',
    failure: string | null = null,
    extra: { scanState?: string } = {},
  ): Promise<boolean> {
    const done = await this.store.tx(async (tx) => {
      const [row] = await lockObjects(tx, [id]);
      if (!row || this.isOver(row) || !row.expiresAt) return false;
      await tx.mediaObject.update({
        where: { id },
        data: { ...ended(state, failure), ...extra },
      });
      await this.announce(tx, row);
      return true;
    });
    if (done) {
      this.audit(`media.${state.toLowerCase()}`, id, failure ?? undefined);
      this.changed();
      await this.purge([id]);
    }
    return done;
  }

  private announce(tx: Tx, row: Pick<MediaObject, 'id' | 'ownerAccountId'>) {
    return outbox(tx, 'upload.updated', row.id, {
      uploadId: row.id,
      accountId: row.ownerAccountId,
    });
  }

  private sealed(row: MediaObject, manifest: MediaManifest) {
    const revision = row.revision + 1;
    return {
      revision,
      updatedAt: new Date(),
      ...this.messenger.content.seal(mediaId(row.id), revision, JSON.stringify(manifest)),
    };
  }

  uploadView(row: MediaObject): UploadView {
    const manifest = row.state === 'READY' ? openManifest(this.messenger.content, row) : null;
    let file: UploadView['file'] = null;
    if (manifest) {
      const { id, ...rest } = attachmentView({ id: row.id, kind: row.kind }, manifest);
      void id;
      file = rest;
    }
    return {
      id: row.id,
      clientUploadId: row.clientUploadId,
      conversationId: row.conversationId,
      kind: kindView[row.kind as MediaKind],
      state: row.state.toLowerCase() as UploadView['state'],
      failure: row.failure,
      size: Number(row.size),
      partSize: mediaLimits.partBytes,
      receivedParts: row.receivedParts,
      expiresAt: iso(row.expiresAt),
      file,
    };
  }

  /** For the outbox relay: the upload as its owner sees it now. */
  async uploadFor(accountId: string, uploadId: string): Promise<UploadView | null> {
    const row = await this.store.read((client) =>
      client.mediaObject.findUnique({ where: { id: uploadId } }),
    );
    return row && row.ownerAccountId === accountId ? this.uploadView(row) : null;
  }

  // ─── checking and processing ───────────────────────────────────────────────

  /** Starts the queue and the housekeeping. Work left by a crash is picked up here. */
  run(intervalMs = 60_000): void {
    this.kick();
    void this.sweep().catch(this.onError);
    this.timer = setInterval(() => {
      this.kick();
      void this.sweep().catch(this.onError);
    }, intervalMs);
    this.timer.unref();
  }

  stop(): void {
    this.stopped = true;
    clearInterval(this.timer);
  }

  /** Works through waiting uploads, at most `processing.concurrency` at a time. */
  kick(): void {
    this.again = true;
    while (!this.stopped && this.active < processing.concurrency) {
      this.active += 1;
      void this.drain().finally(() => {
        this.active -= 1;
        if (this.again && !this.active && !this.stopped) this.kick();
      });
    }
  }

  private async drain(): Promise<void> {
    try {
      for (;;) {
        this.again = false;
        if (this.stopped || !(await this.next())) return;
      }
    } catch (error) {
      this.again = false;
      this.onError(error);
    }
  }

  /** Claims and processes one upload. False when nothing is waiting. */
  private async next(): Promise<boolean> {
    const [claimed] = await this.store.read(
      (client) =>
        client.$queryRaw<Array<{ id: string }>>`
        UPDATE messenger.media_object
           SET state = 'VALIDATING', attempts = attempts + 1, updated_at = now(),
               claimed_until = now() + ${processing.leaseMs} * interval '1 millisecond'
         WHERE id = (
           SELECT id FROM messenger.media_object
            WHERE state IN ('UPLOADED', 'VALIDATING', 'PROCESSING')
              AND (claimed_until IS NULL OR claimed_until < now())
            ORDER BY updated_at
            LIMIT 1
              FOR UPDATE SKIP LOCKED)
     RETURNING id`,
    );
    if (!claimed) return false;
    const row = await this.store.read((client) =>
      client.mediaObject.findUniqueOrThrow({ where: { id: claimed.id } }),
    );
    if (this.isOver(row)) return true;
    if (row.attempts > processing.attempts) {
      await this.end(row.id, 'FAILED', 'PROCESSING_FAILED');
      return true;
    }
    try {
      await this.process(row);
    } catch (error) {
      if (error instanceof MalformedMedia) await this.end(row.id, 'FAILED', 'DAMAGED_FILE');
      else if (error instanceof RejectedFile) await this.end(row.id, 'FAILED', error.code);
      else if (row.attempts >= processing.attempts) {
        const unscanned = error instanceof ScanUnavailable;
        await this.end(
          row.id,
          'FAILED',
          unscanned ? 'SCAN_UNAVAILABLE' : 'PROCESSING_FAILED',
          unscanned ? { scanState: 'UNAVAILABLE' } : {},
        );
        this.onError(error);
      } else {
        // Tried again soon; a file nobody could scan is never let through.
        this.onError(error);
        await this.store.read((client) =>
          client.mediaObject.updateMany({
            where: { id: row.id, state: { in: ['VALIDATING', 'PROCESSING'] } },
            data: {
              state: 'UPLOADED',
              claimedUntil: new Date(Date.now() + 2000 * row.attempts),
            },
          }),
        );
        setTimeout(() => this.kick(), 2000 * row.attempts + 100).unref();
      }
    }
    return true;
  }

  private async process(row: MediaObject): Promise<void> {
    const manifest = openManifest(this.messenger.content, row)!;
    const key = Buffer.from(manifest.key, 'base64');
    const kind = row.kind as MediaKind;
    const size = manifest.content.size;
    const hash = createHash('sha256');
    const whole = this.vault.stream(key, row.id, 'original', size);
    // One pass over the file: the checksum and the scanner read the same bytes.
    let scanned = 0;
    const hashed = (async function* () {
      for await (const piece of whole) {
        hash.update(piece);
        scanned += piece.length;
        yield piece;
      }
    })();
    let verdict;
    try {
      verdict = await this.config.scanner.scan(hashed);
    } catch (error) {
      throw new ScanUnavailable('Scan failed', { cause: error });
    }
    if (verdict === 'infected') {
      await this.end(row.id, 'QUARANTINED', 'UNSAFE_FILE', { scanState: 'INFECTED' });
      return;
    }
    // "Clean" counts only for a scanner that has seen every byte.
    if (verdict !== 'clean' || scanned !== size) throw new ScanUnavailable('No verdict');

    const reader = this.vault.reader(key, row.id, 'original', size);
    const head = await reader.read(0, 64 * 1024);
    const problem = headProblem(kind, manifest.name, head);
    if (problem) throw new RejectedFile(problem);
    const going = await this.store.read((client) =>
      client.mediaObject.updateMany({
        where: { id: row.id, state: 'VALIDATING' },
        data: { state: 'PROCESSING', scanState: 'CLEAN', updatedAt: new Date() },
      }),
    );
    if (!going.count) return;

    const extension = extensionOf(manifest.name);
    const signature = signatureOf(head);
    let stored = size;
    if (kind === 'IMAGE') {
      const image = await processImage(await reader.read(0, size));
      await this.vault.save(key, row.id, 'display', image.display);
      await this.vault.save(key, row.id, 'thumbnail', image.thumbnail);
      manifest.name = `${manifest.name.slice(0, -(extension.length + 1))}.${image.extension}`;
      manifest.mimeType = image.mimeType;
      manifest.width = image.width;
      manifest.height = image.height;
      manifest.animated = image.animated;
      manifest.content = { variant: 'display', size: image.display.length };
      manifest.thumbnail = { size: image.thumbnail.length };
      manifest.sha256 = createHash('sha256').update(image.display).digest('base64');
      stored = image.display.length + image.thumbnail.length;
    } else if (kind === 'FILE') {
      manifest.mimeType = fileTypes.get(extension)!.mime;
      if (signature === 'zip') await checkZip(reader, extension);
      manifest.sha256 = hash.digest('base64');
    } else {
      const info = await probe(signature, reader);
      if (kind === 'VIDEO' ? !info.hasVideo : info.hasVideo)
        throw new RejectedFile('TYPE_MISMATCH');
      const { hint } = manifest;
      manifest.mimeType = info.mimeType;
      manifest.width = info.width ?? hint.width;
      manifest.height = info.height ?? hint.height;
      manifest.durationMs = info.durationMs ?? hint.durationMs;
      if (
        Math.max(manifest.width ?? 0, manifest.height ?? 0) > mediaLimits.videoSide ||
        (manifest.durationMs ?? 0) > mediaLimits.mediaDurationMs
      )
        throw new RejectedFile('MEDIA_TOO_LARGE');
      if (kind === 'VIDEO' && info.privateRanges.length) {
        manifest.sha256 = await this.blank(key, row.id, size, info.privateRanges);
      } else manifest.sha256 = hash.digest('base64');
      if (kind === 'VIDEO' && manifest.posterSize) {
        const poster = await this.vault.read(key, row.id, 'poster', manifest.posterSize);
        // A poster that cannot be read costs the picture, not the video.
        const thumbnail = await processPoster(poster).catch(() => null);
        if (thumbnail) {
          await this.vault.save(key, row.id, 'thumbnail', thumbnail);
          manifest.thumbnail = { size: thumbnail.length };
          stored += thumbnail.length;
        }
      }
    }
    key.fill(0);
    manifest.posterSize = 0;
    // A photo keeps only what was written anew: the original may say where it was taken. It
    // goes before the photo can be used, so a crash here costs the upload, not the privacy.
    if (kind === 'IMAGE') await this.config.storage.remove(row.id, 'original');
    const ready = await this.store.tx(async (tx) => {
      const done = await tx.mediaObject.updateMany({
        where: { id: row.id, state: 'PROCESSING', revision: row.revision },
        data: {
          ...this.sealed(row, manifest),
          state: 'READY',
          size: stored,
          claimedUntil: null,
        },
      });
      if (done.count) await this.announce(tx, row);
      return done.count > 0;
    });
    if (!ready) {
      // Cancelled meanwhile: whatever was just written goes too.
      const now = await this.store.read((client) =>
        client.mediaObject.findUnique({ where: { id: row.id } }),
      );
      if (now && this.isOver(now)) await this.purge([row.id]);
      return;
    }
    await this.config.storage.remove(row.id, 'poster').catch(this.onError);
    this.audit('media.ready', row.id);
    this.changed();
  }

  /** Turns boxes with places and device names into empty space, and returns the new checksum. */
  private async blank(
    key: Buffer,
    id: string,
    size: number,
    ranges: MediaInfo['privateRanges'],
  ): Promise<string> {
    const total = ranges.reduce((sum, range) => sum + range.end - range.start, 0);
    if (total > 8 * 1024 * 1024) throw new MalformedMedia('Too much metadata');
    await this.vault.patch(
      key,
      id,
      'original',
      size,
      ranges.flatMap((range) => [
        { at: range.typeAt, data: Buffer.from('free') },
        { at: range.start, data: Buffer.alloc(range.end - range.start) },
      ]),
    );
    const hash = createHash('sha256');
    for await (const piece of this.vault.stream(key, id, 'original', size)) hash.update(piece);
    return hash.digest('base64');
  }

  // ─── housekeeping ──────────────────────────────────────────────────────────

  /** Removes the stored bytes of objects that are over. Failures are repeated by `sweep`. */
  async purge(ids: readonly string[]): Promise<void> {
    for (const id of ids) {
      try {
        await this.config.storage.remove(id);
        await this.store.read((client) =>
          client.mediaObject.updateMany({
            where: { id, state: { in: [...overStates] } },
            data: { purgedAt: new Date() },
          }),
        );
      } catch (error) {
        this.onError(error);
      }
    }
  }

  /** Expires abandoned uploads, finishes purges, and removes stored bytes nobody knows. */
  async sweep(now = new Date()): Promise<{ expired: number; purged: number; orphans: number }> {
    const late = await this.store.read((client) =>
      client.mediaObject.findMany({
        where: { expiresAt: { lt: now }, state: { in: [...openStates] } },
        select: { id: true },
        take: 200,
      }),
    );
    let expired = 0;
    for (const { id } of late) if (await this.end(id, 'EXPIRED')) expired += 1;

    const left = await this.store.read((client) =>
      client.mediaObject.findMany({
        where: { purgedAt: null, state: { in: [...overStates] } },
        select: { id: true },
        take: 200,
      }),
    );
    await this.purge(left.map((row) => row.id));

    const stored = await this.config.storage.list(new Date(now.getTime() - processing.orphanMs));
    let orphans = 0;
    for (let at = 0; at < stored.length; at += 500) {
      const ids = stored.slice(at, at + 500);
      const alive = await this.store.read((client) =>
        client.mediaObject.findMany({
          where: { id: { in: ids }, state: { in: [...openStates] } },
          select: { id: true },
        }),
      );
      const known = new Set(alive.map((row) => row.id));
      for (const id of ids)
        if (!known.has(id)) {
          await this.config.storage.remove(id);
          this.audit('media.orphan-removed', id);
          orphans += 1;
        }
    }
    return { expired, purged: left.length, orphans };
  }

  // ─── messages ──────────────────────────────────────────────────────────────

  /**
   * Sends ready uploads as one message, with an optional caption. Nothing is stored unless
   * every upload is the caller's, for this conversation, checked, and not used before.
   */
  async send(
    principal: Principal,
    conversationId: string,
    input: {
      clientMessageId: string;
      uploadIds: string[];
      caption: string;
      replyToMessageId?: string | undefined;
    },
  ): Promise<{ message: MessageView; created: boolean }> {
    const { peer } = await this.messenger.requireMember(principal.accountId, conversationId);
    const hash = this.messenger.content.requestHash(
      input.clientMessageId,
      `media:${input.uploadIds.join(',')}\n${input.replyToMessageId ?? ''}\n${input.caption}`,
    );
    const previous = await this.messenger.findByClientId(
      principal.accountId,
      conversationId,
      input,
    );
    if (previous) return this.messenger.replay(previous, hash, principal.accountId);
    await this.messenger.limits.consume('send', principal.accountId);
    await this.messenger.requireActive(peer.accountId);
    if (input.replyToMessageId)
      await this.messenger.requireReplyable(principal, conversationId, input.replyToMessageId);

    const id = uuidv7();
    return this.messenger.insert(principal, conversationId, peer.accountId, {
      id,
      clientMessageId: input.clientMessageId,
      hash,
      kind: 'MEDIA',
      sealed: this.messenger.content.seal(id, 1, input.caption),
      replyToId: input.replyToMessageId,
      inTransaction: async (tx, sequence) => {
        const rows = new Map((await lockObjects(tx, input.uploadIds)).map((row) => [row.id, row]));
        for (const uploadId of input.uploadIds) {
          const row = rows.get(uploadId);
          if (
            !row ||
            row.ownerAccountId !== principal.accountId ||
            row.conversationId !== conversationId
          )
            throw new MessengerError('NOT_FOUND');
          if (row.state !== 'READY') throw new MessengerError('STATE_CONFLICT', 'UPLOAD_NOT_READY');
          if (!row.expiresAt) throw new MessengerError('STATE_CONFLICT', 'UPLOAD_USED');
        }
        await tx.mediaObject.updateMany({
          where: { id: { in: input.uploadIds } },
          data: { expiresAt: null, updatedAt: new Date() },
        });
        await tx.attachment.createMany({
          data: input.uploadIds.map((objectId, position) => ({
            id: uuidv7(),
            messageId: id,
            objectId,
            conversationId,
            sequence,
            kind: rows.get(objectId)!.kind,
            position,
          })),
        });
      },
    });
  }

  /**
   * One attachment's bytes for someone who can see its message now. Checked on every request,
   * ranges included: there are no addresses that keep working on their own.
   */
  async file(
    principal: Principal,
    messageId: string,
    attachmentId: string,
    variant: 'content' | 'thumbnail',
  ): Promise<{
    attachment: AttachmentView;
    mimeType: string;
    size: number;
    sha256: string | null;
    stream: (start: number, end: number) => AsyncGenerator<Buffer>;
  }> {
    await this.messenger.limits.consume('mediaRead', principal.accountId);
    const { message } = await this.messenger.visibleMessage(principal, messageId);
    if (message.kind !== 'MEDIA' || message.state !== 'VISIBLE')
      throw new MessengerError('NOT_FOUND');
    const attachment = await this.store.read((client) =>
      client.attachment.findUnique({ where: { id: attachmentId }, include: { object: true } }),
    );
    if (
      !attachment ||
      attachment.messageId !== message.id ||
      attachment.object.state !== 'READY' ||
      attachment.object.scanState !== 'CLEAN'
    )
      throw new MessengerError('NOT_FOUND');
    const manifest = openManifest(this.messenger.content, attachment.object)!;
    const small = variant === 'thumbnail';
    if (small && !manifest.thumbnail) throw new MessengerError('NOT_FOUND');
    const size = small ? manifest.thumbnail!.size : manifest.content.size;
    const stored = small ? 'thumbnail' : manifest.content.variant;
    const key = Buffer.from(manifest.key, 'base64');
    return {
      attachment: attachmentView(attachment, manifest),
      // Files are never given a type a browser would open.
      mimeType: small
        ? 'image/webp'
        : attachment.kind === 'FILE'
          ? 'application/octet-stream'
          : manifest.mimeType,
      size,
      sha256: small ? null : manifest.sha256,
      stream: (start, end) => this.vault.stream(key, attachment.objectId, stored, size, start, end),
    };
  }

  // ─── gallery ───────────────────────────────────────────────────────────────

  /**
   * What was shared in a conversation, newest first, as this member can see it: nothing they
   * hid, cleared or that was deleted. File names are sealed, so a search reads a limited
   * number of them per request and `nextCursor` continues from there.
   */
  async gallery(
    principal: Principal,
    conversationId: string,
    input: { type: GalleryType; cursor?: string | undefined; q?: string | undefined },
  ): Promise<{ items: GalleryItem[]; nextCursor: string | null }> {
    await this.messenger.limits.consume('gallery', principal.accountId);
    const { member } = await this.messenger.requireMember(principal.accountId, conversationId);
    const wanted = input.q ? nameForSearch(input.q) : null;
    const visible = {
      state: 'VISIBLE',
      sequence: { gt: member.clearedSequence },
      hiddenFor: { none: { accountId: principal.accountId } },
    };
    let [sequence, position] = (input.cursor ?? `${Number.MAX_SAFE_INTEGER}.0`)
      .split('.')
      .map(Number) as [number, number];
    const base = (message: Message) => ({
      messageId: message.id,
      sequence: Number(message.sequence),
      senderAccountId: message.senderAccountId,
      mine: message.senderAccountId === principal.accountId,
      createdAt: message.createdAt.toISOString(),
    });

    if (input.type === 'voice') {
      const rows = await this.store.read((client) =>
        client.message.findMany({
          where: {
            conversationId,
            kind: 'VOICE',
            AND: [visible, { sequence: { lt: BigInt(sequence) } }],
          },
          orderBy: { sequence: 'desc' },
          take: galleryLimits.items + 1,
        }),
      );
      const page = rows.slice(0, galleryLimits.items);
      const views = await this.messenger.messageViews(page, principal.accountId);
      return {
        items: page.map((row, index) => ({
          ...base(row),
          attachment: null,
          voice: views[index]!.voice,
        })),
        nextCursor: rows.length > page.length ? `${page.at(-1)!.sequence}.0` : null,
      };
    }

    const items: GalleryItem[] = [];
    const take = wanted ? galleryLimits.batch : galleryLimits.items + 1;
    for (let scanned = 0; scanned < galleryLimits.scan;) {
      const rows = await this.store.read((client) =>
        client.attachment.findMany({
          where: {
            conversationId,
            kind: galleryKinds[input.type as keyof typeof galleryKinds],
            message: visible,
            OR: [
              { sequence: { lt: BigInt(sequence) } },
              { sequence: BigInt(sequence), position: { gt: position } },
            ],
          },
          include: { object: true, message: true },
          orderBy: [{ sequence: 'desc' }, { position: 'asc' }],
          take,
        }),
      );
      for (const row of rows) {
        if (items.length === galleryLimits.items)
          return { items, nextCursor: `${sequence}.${position}` };
        scanned += 1;
        sequence = Number(row.sequence);
        position = row.position;
        const manifest = openManifest(this.messenger.content, row.object);
        if (!manifest || (wanted && !nameForSearch(manifest.name).includes(wanted))) continue;
        items.push({
          ...base(row.message),
          attachment: attachmentView(row, manifest),
          voice: null,
        });
      }
      if (rows.length < take) return { items, nextCursor: null };
    }
    return { items, nextCursor: `${sequence}.${position}` };
  }
}

class RejectedFile extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

const nameForSearch = (text: string) => text.normalize('NFC').toLowerCase().replace(/\s+/g, ' ');

function probe(
  signature: ReturnType<typeof signatureOf>,
  reader: Parameters<typeof probeMp4>[0],
): Promise<MediaInfo> {
  switch (signature) {
    case 'isobmff':
      return probeMp4(reader);
    case 'ebml':
      return probeWebm(reader);
    case 'ogg':
      return probeOgg(reader);
    case 'wav':
      return probeWav(reader);
    case 'flac':
      return probeFlac(reader);
    case 'mp3':
      return probeMp3(reader);
    case 'aac':
      return probeAac(reader);
    default:
      throw new MalformedMedia('Unsupported media');
  }
}
