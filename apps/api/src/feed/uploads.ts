import {
  partSizes,
  partLength,
  negotiate,
  confirmedParts,
  type Plan,
  type MultipartStore,
} from './multipart.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { id, limits } from './contracts.js';
import { deny } from './operations.js';
import type { FeedRepository, Sql } from './repository.js';
import {
  hash,
  integrity,
  processAsset,
  verifyOutputs,
  type PrivateStore,
  type Output,
} from './media-processing.js';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const startUpload = z
  .strictObject({
    requestId: id,
    partBytes: z
      .union([z.literal(partSizes[0]), z.literal(partSizes[1]), z.literal(partSizes[2])])
      .optional(),
    mime: z.enum(['image/jpeg', 'image/png', 'image/webp', 'video/webm', 'video/mp4']),
    bytes: z.number().int().positive(),
    digest,
    frame: z.number().nonnegative().lt(limits.video.seconds).optional(),
  })
  .refine(
    (v) => v.bytes <= (v.mime.startsWith('image/') ? limits.image.bytes : limits.video.bytes),
  );
const captions = z
  .strictObject({
    language: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/),
    format: z.enum(['srt', 'vtt']),
    text: z.string().min(1).max(10000),
  })
  .refine((v) => {
    const lines = v.text.replaceAll('\r', '').trim();
    if (lines.includes(String.fromCharCode(0))) return false;
    if (v.format === 'vtt' && !lines.startsWith('WEBVTT\n\n')) return false;
    return lines
      .replace(/^WEBVTT\n\n/, '')
      .split(/\n{2,}/)
      .every((cue) => {
        const parts =
          /^(?:\d+\n)?(\d{2}:[0-5]\d:[0-5]\d[.,]\d{3}) --> (\d{2}:[0-5]\d:[0-5]\d[.,]\d{3})\n([\s\S]+)$/.exec(
            cue,
          );
        return (
          !!parts &&
          !/[<>]/u.test(parts[3]!) &&
          parts[1]! < parts[2]! &&
          [parts[1], parts[2]].every((t) => t!.includes(v.format === 'vtt' ? '.' : ','))
        );
      });
  });
export const uploadAction = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('part'),
    offset: z.number().int().nonnegative(),
    data: z
      .string()
      .min(4)
      .max((limits.upload.part * 4) / 3),
    digest,
  }),
  z.strictObject({ action: z.enum(['finish', 'retry', 'cancel', 'sync']) }),
  z.strictObject({
    action: z.literal('authorize'),
    parts: z
      .array(
        z.strictObject({
          number: z.number().int().positive(),
          bytes: z.number().int().positive(),
          sha256: digest,
        }),
      )
      .min(1)
      .max(3),
  }),
  z.strictObject({
    action: z.literal('metadata'),
    alt: z.string().max(limits.upload.alt).optional(),
    captions: captions.nullable().optional(),
    cover: id.nullable().optional(),
  }),
]);
export type Asset = {
  id: string;
  owner_id: string;
  owner_kind: string;
  mime: string;
  digest: string;
  bytes: number;
  received: number;
  state: string;
  job: string | null;
  attempts: number;
  failure: string | null;
  metadata: {
    multipart?: Plan;
    alt?: string;
    frame?: number;
    captions?: z.infer<typeof captions>;
    cover?: string;
  };
  outputs: Output[] | null;
  cleaned: boolean;
};
export type StorageRuntime = {
  store: PrivateStore;
  multipart?: MultipartStore;
  enqueue: (id: string, job: string) => Promise<void>;
};
export function publicMedia(asset: Asset) {
  return {
    id: asset.id,
    alt: asset.metadata.alt,
    captions: asset.metadata.captions,
    cover: asset.metadata.cover,
    variants:
      asset.outputs?.map(({ variant, width, height, mime, duration, bytes, audio }) => ({
        variant,
        width,
        height,
        mime,
        duration,
        bytes,
        audio,
      })) ?? [],
  };
}
function status(a: Asset) {
  return {
    id: a.id,
    multipart: a.metadata.multipart,
    received: a.received,
    bytes: a.bytes,
    state: a.state,
    failure: a.failure,
    resumable: ['CREATED', 'UPLOADING'].includes(a.state),
    media: a.state === 'READY' ? publicMedia(a) : null,
  };
}
async function locked(sql: Sql, key: string, owner?: string) {
  const [row] = await sql.$queryRaw<
    Asset[]
  >`SELECT * FROM professional_network.feed_media WHERE id=${key}::uuid AND (${owner ?? null}::uuid IS NULL OR (owner_kind='person' AND owner_id=${owner ?? null}::uuid)) FOR UPDATE`;
  if (!row) deny('NOT_FOUND');
  return row;
}
export async function assets(
  sql: Sql,
  store: PrivateStore | undefined,
  owner: string,
  ids: string[],
  comments = false,
) {
  if (!ids.length) return [];
  if (!store) deny('DEPENDENCY_UNAVAILABLE');
  if (
    ids.length > (comments ? limits.comment.images : limits.post.media) ||
    new Set(ids).size !== ids.length
  )
    deny('VALIDATION_FAILED');
  const rows = await sql.$queryRaw<
    Asset[]
  >`SELECT * FROM professional_network.feed_media WHERE owner_kind='person' AND owner_id=${owner}::uuid AND state='READY' AND id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)) ORDER BY id FOR SHARE`;
  if (rows.length !== ids.length) deny('STATE_CONFLICT');
  const videos = rows.filter((r) => r.mime.startsWith('video/')).length;
  if (videos > (comments ? 0 : limits.post.videos) || rows.length - videos > limits.post.images)
    deny('VALIDATION_FAILED');
  for (const r of rows) {
    const master = r.outputs?.find((o) => o.variant === 'master');
    if (!master || !(await store.durable(master.key, master.digest)))
      deny('DEPENDENCY_UNAVAILABLE');
  }
  return ids.map((key) => rows.find((r) => r.id === key)!);
}
export class Uploads {
  constructor(
    private readonly repo: Pick<FeedRepository, 'transaction'>,
    private readonly runtime: StorageRuntime,
  ) {}
  supportsMultipart() {
    return !!this.runtime.multipart;
  }
  async start(owner: string, input: z.infer<typeof startUpload>) {
    return this.repo.transaction(async ({ sql }) => {
      await sql.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${owner},1))`;
      const [existing] = await sql.$queryRaw<
        Asset[]
      >`SELECT * FROM professional_network.feed_media WHERE owner_kind='person' AND owner_id=${owner}::uuid AND request_id=${input.requestId}::uuid`;
      if (existing) {
        if (
          existing.digest !== input.digest ||
          existing.mime !== input.mime ||
          existing.bytes !== input.bytes ||
          existing.metadata.frame !== input.frame ||
          (input.partBytes !== undefined &&
            existing.metadata.multipart?.partBytes !== input.partBytes)
        )
          deny('STATE_CONFLICT');
        return status(existing);
      }
      const [usage] = await sql.$queryRaw<
        { bytes: bigint; n: number }[]
      >`SELECT coalesce(sum(bytes),0) bytes,count(*)::int n FROM professional_network.feed_media m WHERE owner_kind='person' AND owner_id=${owner}::uuid AND state NOT IN ('EXPIRED','CANCELLED') AND NOT EXISTS(SELECT 1 FROM professional_network.feed_item WHERE ref=m.id::text AND kind IN ('image','video')) AND NOT EXISTS(SELECT 1 FROM professional_network.feed_comment_image WHERE ref=m.id)`;
      const bytes = Number(usage!.bytes) + input.bytes;
      if (bytes > limits.draft.personal[1]) deny('STATE_CONFLICT');
      const multipart = this.runtime.multipart
        ? negotiate(input.bytes, this.runtime.multipart.capabilities, input.partBytes)
        : undefined;
      const [row] = await sql.$queryRaw<
        Asset[]
      >`INSERT INTO professional_network.feed_media(id,owner_kind,owner_id,request_id,mime,bytes,digest,state,metadata) VALUES(${randomUUID()}::uuid,'person',${owner}::uuid,${input.requestId}::uuid,${input.mime},${input.bytes}::int,${input.digest},'CREATED',${JSON.stringify({ frame: input.frame, multipart })}::jsonb) RETURNING *`;
      return {
        ...status(row!),
        warning: bytes >= limits.draft.personal[1] * limits.draft.warningRatio,
      };
    });
  }
  async act(owner: string, key: string, cmd?: z.infer<typeof uploadAction>) {
    let row = await this.repo.transaction(async ({ sql }) => {
      const a = await locked(sql, key, owner);
      const expired =
        await sql.$executeRaw`UPDATE professional_network.feed_media SET state='EXPIRED' WHERE id=${key}::uuid AND state IN ('CREATED','UPLOADING') AND touched<=clock_timestamp()-make_interval(hours=>${limits.draft.uploadHours}::int)`;
      if (expired) return { ...a, state: 'EXPIRED' };
      const plan = a.metadata.multipart;
      const provider = this.runtime.multipart;
      if (
        plan &&
        ['CREATED', 'UPLOADING'].includes(a.state) &&
        (!cmd || ['sync', 'authorize', 'finish'].includes(cmd.action))
      ) {
        if (!provider) deny('DEPENDENCY_UNAVAILABLE');
        await provider.open(key, plan);
        const confirmed = confirmedParts(plan, await provider.confirmed(key));
        if (confirmed.bytes < a.received) deny('STATE_CONFLICT');
        if (confirmed.bytes > a.received)
          await sql.$executeRaw`UPDATE professional_network.feed_media SET received=${confirmed.bytes}::int,state='UPLOADING',touched=clock_timestamp() WHERE id=${key}::uuid`;
        const progress = { ...a, received: confirmed.bytes };
        if (!cmd || cmd.action === 'sync')
          return { ...progress, confirmed: confirmed.parts.map((p) => p.number) };
        if (cmd.action === 'authorize') {
          const seen = new Set<number>();
          const tickets = [];
          for (const part of cmd.parts) {
            if (seen.has(part.number) || part.bytes !== partLength(plan, part.number))
              deny('VALIDATION_FAILED');
            seen.add(part.number);
            const existing = confirmed.parts.find((p) => p.number === part.number);
            if (existing && existing.sha256 !== part.sha256) deny('STATE_CONFLICT');
            if (!existing)
              tickets.push({ number: part.number, ...(await provider.authorize(key, part)) });
          }
          return { ...progress, confirmed: confirmed.parts.map((p) => p.number), tickets };
        }
        if (confirmed.bytes !== a.bytes) deny('STATE_CONFLICT');
        return { ...progress, finalize: confirmed.parts };
      }
      if (cmd?.action === 'authorize' || cmd?.action === 'sync') deny('STATE_CONFLICT');

      if (!cmd) return a;
      if (cmd.action === 'part') {
        if (plan) deny('FORBIDDEN');
        const bytes = Buffer.from(cmd.data, 'base64');
        if (
          bytes.length > limits.upload.part ||
          bytes.toString('base64') !== cmd.data ||
          hash(bytes) !== cmd.digest ||
          cmd.offset + bytes.length > a.bytes
        )
          deny('VALIDATION_FAILED');
        if (!['CREATED', 'UPLOADING'].includes(a.state) || cmd.offset > a.received)
          deny('STATE_CONFLICT');
        if (cmd.offset < a.received) {
          if (cmd.offset + bytes.length > a.received) deny('STATE_CONFLICT');
          const old = await integrity(
            this.runtime.store.read(key + '/source', cmd.offset, bytes.length),
            bytes.length,
          );
          if (old.digest !== cmd.digest) deny('STATE_CONFLICT');
          return a;
        }
        if (cmd.offset + bytes.length < a.bytes && bytes.length !== limits.upload.part)
          deny('VALIDATION_FAILED');
        await this.runtime.store.append(key + '/source', cmd.offset, bytes);
        await sql.$executeRaw`UPDATE professional_network.feed_media SET received=received+${bytes.length}::int,state='UPLOADING',touched=clock_timestamp() WHERE id=${key}::uuid`;
      } else if (cmd.action === 'cancel') {
        if (a.state === 'READY' || a.state === 'EXPIRED') deny('STATE_CONFLICT');
        await sql.$executeRaw`UPDATE professional_network.feed_media SET state='CANCELLED',job=CASE WHEN state IN ('VALIDATING','PROCESSING') THEN job END,touched=clock_timestamp() WHERE id=${key}::uuid`;
      } else if (cmd.action === 'metadata') {
        if (a.state !== 'READY') deny('STATE_CONFLICT');
        const fields = { alt: cmd.alt, cover: cmd.cover, captions: cmd.captions };
        if (
          a.mime.startsWith('image/')
            ? fields.cover !== undefined || fields.captions !== undefined
            : fields.alt !== undefined
        )
          deny('VALIDATION_FAILED');
        if (fields.cover) await assets(sql, this.runtime.store, owner, [fields.cover], true);
        await sql.$executeRaw`UPDATE professional_network.feed_media SET metadata=jsonb_strip_nulls(metadata||${JSON.stringify(fields)}::jsonb) WHERE id=${key}::uuid`;
      } else {
        if (['UPLOADED', 'PROCESSING', 'VALIDATING', 'READY'].includes(a.state)) return a;
        if (
          a.received !== a.bytes ||
          a.attempts >= limits.upload.attempts ||
          a.state !== (cmd.action === 'finish' ? 'UPLOADING' : 'FAILED')
        )
          deny('STATE_CONFLICT');
        await sql.$executeRaw`UPDATE professional_network.feed_media SET state='UPLOADED',failure=NULL,job=${randomUUID()}::uuid,touched=clock_timestamp() WHERE id=${key}::uuid`;
      }
      return locked(sql, key, owner);
    });
    if ('finalize' in row && row.finalize) {
      const provider = this.runtime.multipart;
      if (!provider) deny('DEPENDENCY_UNAVAILABLE');
      // The storage operation and full-object read can take longer than a database transaction.
      // Recheck the row after verification so cancellation or expiry cannot enqueue an asset.
      await provider.complete(key, row.finalize);
      const check = await integrity(this.runtime.store.read(key + '/source'), row.bytes);
      if (
        check.bytes !== row.bytes ||
        check.digest !== row.digest ||
        !(await this.runtime.store.durable(key + '/source', row.digest))
      )
        deny('STATE_CONFLICT');
      row = await this.repo.transaction(async ({ sql }) => {
        const current = await locked(sql, key, owner);
        if (['UPLOADED', 'PROCESSING', 'VALIDATING', 'READY'].includes(current.state))
          return current;
        const updated =
          await sql.$executeRaw`UPDATE professional_network.feed_media SET received=bytes,state='UPLOADED',job=${randomUUID()}::uuid,touched=clock_timestamp() WHERE id=${key}::uuid AND state IN ('CREATED','UPLOADING') AND touched>clock_timestamp()-make_interval(hours=>${limits.draft.uploadHours}::int)`;
        if (!updated) deny('STATE_CONFLICT');
        return locked(sql, key, owner);
      });
    }
    if (row.state === 'UPLOADED' && row.job && cmd) await this.runtime.enqueue(key, row.job);
    if (row.metadata.multipart && ['CANCELLED', 'EXPIRED'].includes(row.state) && !row.job) {
      if (!this.runtime.multipart) deny('DEPENDENCY_UNAVAILABLE');
      await this.runtime.multipart.abort(key);
    }
    return {
      ...status(row),
      ...('confirmed' in row ? { confirmed: row.confirmed } : {}),
      ...('tickets' in row ? { tickets: row.tickets } : {}),
    };
  }
  async work(key: string, job: string) {
    const claim = await this.repo.transaction(async ({ sql }) => {
      const [a] = await sql.$queryRaw<
        Asset[]
      >`UPDATE professional_network.feed_media SET state='VALIDATING',attempts=attempts+1,touched=clock_timestamp() WHERE id=${key}::uuid AND state='UPLOADED' AND job=${job}::uuid RETURNING *`;
      return a;
    });
    if (!claim) return;
    try {
      const changed = await this.repo.transaction(
        ({ sql }) =>
          sql.$executeRaw`UPDATE professional_network.feed_media SET state='PROCESSING' WHERE id=${key}::uuid AND job=${job}::uuid AND state='VALIDATING'`,
      );
      if (!changed) return;
      const outputs = await processAsset(this.runtime.store, claim, job);
      await this.repo.transaction(
        ({ sql }) =>
          sql.$executeRaw`UPDATE professional_network.feed_media SET state='READY',outputs=${JSON.stringify(outputs)}::jsonb,job=NULL,touched=clock_timestamp() WHERE id=${key}::uuid AND state='PROCESSING' AND job=${job}::uuid`,
      );
    } catch (error) {
      const code =
        error instanceof Error &&
        [
          'INTEGRITY',
          'SIZE',
          'FORMAT',
          'CODEC',
          'VIDEO_LIMIT',
          'PERSISTENCE',
          'VIDEO_OUTPUT',
          'IMAGE_OUTPUT',
        ].includes(error.message)
          ? error.message
          : 'PROCESSING';
      await this.repo.transaction(
        ({ sql }) =>
          sql.$executeRaw`UPDATE professional_network.feed_media SET state='FAILED',failure=${code},job=NULL WHERE id=${key}::uuid AND job=${job}::uuid AND state<>'CANCELLED'`,
      );
    } finally {
      await this.repo.transaction(
        ({ sql }) =>
          sql.$executeRaw`UPDATE professional_network.feed_media SET job=NULL WHERE id=${key}::uuid AND job=${job}::uuid AND state='CANCELLED'`,
      );
    }
  }
  async resumeQueued() {
    const jobs = await this.repo.transaction(
      ({ sql }) =>
        sql.$queryRaw<
          { id: string; job: string }[]
        >`SELECT id,job FROM professional_network.feed_media WHERE state='UPLOADED' AND job IS NOT NULL ORDER BY touched LIMIT 20`,
    );
    for (const { id, job } of jobs) await this.runtime.enqueue(id, job);
  }
  async sweep() {
    const pending = await this.repo.transaction(async ({ sql }) => {
      await sql.$executeRaw`UPDATE professional_network.feed_media SET state='EXPIRED' WHERE state IN ('CREATED','UPLOADING') AND touched<=clock_timestamp()-make_interval(hours=>${limits.draft.uploadHours}::int)`;
      await sql.$executeRaw`UPDATE professional_network.feed_media SET state='FAILED',job=NULL,failure='INTERRUPTED' WHERE state IN ('PROCESSING','VALIDATING') AND touched<clock_timestamp()-make_interval(mins=>${limits.upload.leaseMinutes}::int)`;
      return sql.$queryRaw<
        { id: string; owner_id: string }[]
      >`SELECT id,owner_id FROM professional_network.feed_media WHERE owner_kind='person' AND state IN ('EXPIRED','CANCELLED') AND job IS NULL AND NOT cleaned AND metadata ? 'multipart' ORDER BY touched LIMIT 20`;
    });
    if (this.runtime.multipart)
      for (const { id, owner_id } of pending) await this.cleanupSource(id, owner_id);
  }
  // Eligibility is informational. A future deleting worker must rerun this predicate
  // under the same asset lock and retire the asset before touching durable bytes.
  async hasRetainedReferences(assetId: string) {
    return this.repo.transaction(async ({ sql }) => {
      await locked(sql, assetId);
      const [result] = await sql.$queryRaw<{ retained: boolean }[]>`
        SELECT EXISTS(SELECT 1 FROM professional_network.feed_item WHERE ref=${assetId} AND kind IN ('image','video'))
        OR EXISTS(SELECT 1 FROM professional_network.feed_comment_image WHERE ref=${assetId}::uuid)
        OR EXISTS(SELECT 1 FROM professional_network.feed_draft_media WHERE ref=${assetId}::uuid)
        OR EXISTS(SELECT 1 FROM professional_network.feed_media WHERE metadata->>'cover'=${assetId} OR (id=${assetId}::uuid AND job IS NOT NULL)) retained`;
      return result!.retained;
    });
  }
  async cleanupSource(key: string, owner: string) {
    return this.repo.transaction(async ({ sql }) => {
      const a = await locked(sql, key, owner);
      if (a.job || a.cleaned || !['READY', 'CANCELLED', 'EXPIRED'].includes(a.state)) return false;
      if (a.state === 'READY') {
        const outputs = a.outputs ?? [];
        const prefix = outputs[0]?.key.split('/').slice(0, 2).join('/');
        if (!prefix || !prefix.startsWith(key + '/') || !id.safeParse(prefix.split('/')[1]).success)
          return false;
        await verifyOutputs(this.runtime.store, outputs, prefix);
      }
      if (a.metadata.multipart && a.state !== 'READY') {
        if (!this.runtime.multipart) deny('DEPENDENCY_UNAVAILABLE');
        await this.runtime.multipart.abort(key);
      }
      await this.runtime.store.removeExclusive(key + '/source', key);
      await sql.$executeRaw`UPDATE professional_network.feed_media SET cleaned=true WHERE id=${key}::uuid`;
      return true;
    });
  }
}
