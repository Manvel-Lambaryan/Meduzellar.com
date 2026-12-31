/** @jest-environment ./apps/api/test/feed/memory.mjs */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import sharp from 'sharp';
import { Posts, type Sql } from './repository.js';
import { create, limits } from './contracts.js';
import { hash, videoPlan, type PrivateStore } from './media-processing.js';
import { Uploads } from './uploads.js';
import { FeedService } from './service.js';
import { write } from './operations.js';
import { multipartFixture } from '../../test/feed/multipart-fixture.js';
import { negotiate, partSizes, partLength } from './multipart.js';
import { processAsset } from './media-processing.js';

// Every relationship snapshot must say who is blocked; these fixtures block nobody.
const noBlocks = { blockedPeople: [] as string[], blockedOffices: [] as string[] };
const owner = { kind: 'active', intent: 'USER', accountId: randomUUID() } as const;
const other = { ...owner, accountId: randomUUID() };
declare function createFeedDatabase(): MemoryDatabase;
type Connection = {
  query: (sql: string, args?: unknown[]) => Promise<{ rows: unknown[]; affectedRows?: number }>;
};
interface MemoryDatabase extends Connection {
  exec: (sql: string) => Promise<unknown>;
  transaction<T>(fn: (conn: Connection) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
function adapter(conn: Connection): Sql {
  const run = (strings: TemplateStringsArray, args: unknown[]) =>
    conn.query(
      strings.reduce((sql, s, i) => sql + (i ? '$' + i : '') + s, ''),
      args,
    );
  return {
    async $queryRaw<T>(strings: TemplateStringsArray, ...args: unknown[]) {
      return (await run(strings, args)).rows as T;
    },
    async $executeRaw(strings, ...args) {
      return (await run(strings, args)).affectedRows ?? 0;
    },
  };
}
describe('isolated media lifecycle', () => {
  let db: MemoryDatabase;
  const repo = {
    transaction: <T>(work: (posts: Posts) => Promise<T>) =>
      db.transaction(async (conn) => {
        await conn.query('SET LOCAL ROLE mdz_api_professional_network');
        return work(new Posts(adapter(conn)));
      }),
  };
  beforeAll(async () => {
    db = createFeedDatabase();
    await db.exec(
      'CREATE ROLE mdz_owner_professional_network; CREATE ROLE mdz_api_professional_network; CREATE SCHEMA professional_network AUTHORIZATION mdz_owner_professional_network; GRANT USAGE ON SCHEMA professional_network TO mdz_api_professional_network;',
    );
    await db.exec(
      readFileSync(
        join(
          __dirname,
          '../../prisma/migrations/20261208000100_professional_profile/migration.sql',
        ),
        'utf8',
      ),
    );
    await db.query(
      "INSERT INTO professional_network.professional_profile(account_id,onboarding_state) VALUES ($1,'SKIPPED')",
      [owner.accountId],
    );
    await db.exec(
      readFileSync(
        join(__dirname, '../../prisma/migrations/20261227000100_network_feed/migration.sql'),
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        join(__dirname, '../../prisma/migrations/20261227000200_feed_engagement/migration.sql'),
        'utf8',
      ),
    );
    await db.exec(
      readFileSync(
        join(__dirname, '../../prisma/migrations/20261228000100_feed_media/migration.sql'),
        'utf8',
      ),
    );
  }, 30000);
  afterAll(async () => {
    await db?.close();
  });

  const objects = new Map<string, Buffer>();
  let failPersistence = false;
  const store: PrivateStore = {
    async append(key, offset, part) {
      const old = objects.get(key) ?? Buffer.alloc(0);
      if (
        offset > old.length ||
        (offset < old.length && !old.subarray(offset, offset + part.length).equals(part))
      )
        throw Error('OVERLAP');
      if (offset === old.length) objects.set(key, Buffer.concat([old, part]));
    },
    async *read(key, start = 0, length = Infinity) {
      const value = objects.get(key);
      if (!value) throw Error('MISSING');
      yield value.subarray(start, start + length);
    },
    async put(key, stream) {
      const chunks = [];
      for await (const value of stream) chunks.push(Buffer.from(value));
      objects.set(key, Buffer.concat(chunks));
    },
    async durable(key, digest) {
      const value = objects.get(key);
      return !failPersistence && !!value && hash(value) === digest;
    },
    async removeExclusive(key, asset) {
      if (key !== asset + '/source') throw Error('WRONG_KEY');
      objects.delete(key);
    },
  };
  const jobs: { id: string; job: string }[] = [];
  const runtime = {
    store,
    enqueue: async (id: string, job: string) => {
      jobs.push({ id, job });
    },
  };
  const uploads = new Uploads(repo, runtime);
  const feed = new FeedService(
    repo,
    {
      eligible: async () => ({
        ...noBlocks,
        publicAuthors: [owner.accountId, other.accountId],
        connections: [],
        following: [],
        offices: [],
        followedOffices: [],
        memberships: [],
      }),
    },
    {},
    runtime,
  );
  const start = (bytes: Buffer, mime: 'image/png' | 'image/jpeg' | 'video/webm') =>
    uploads.start(owner.accountId, {
      requestId: randomUUID(),
      mime,
      bytes: bytes.length,
      digest: hash(bytes),
    });
  const part = (id: string, bytes: Buffer, offset: number) =>
    uploads.act(owner.accountId, id, {
      action: 'part',
      data: bytes.toString('base64'),
      offset,
      digest: hash(bytes),
    });
  async function send(id: string, bytes: Buffer) {
    for (let i = 0; i < bytes.length; i += limits.upload.part)
      await part(id, bytes.subarray(i, i + limits.upload.part), i);
  }
  async function work(id: string) {
    const request = [...jobs].reverse().find((q) => q.id === id)!;
    await uploads.work(id, request.job);
    return uploads.act(owner.accountId, id);
  }
  const image = () =>
    sharp({
      create: {
        width: 256,
        height: 4200,
        channels: 4,
        background: { r: 50, g: 120, b: 80, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();
  test('resume, duplicate ranges, actual WebP output and authorized post/comment delivery', async () => {
    const input = await image();
    const { id } = await start(input, 'image/png');
    await expect(uploads.act(other.accountId, id)).rejects.toThrow('NOT_FOUND');
    await expect(
      feed.publish(
        owner,
        create.parse({ requestId: randomUUID(), visibility: 'Public', media: [id] }),
      ),
    ).rejects.toThrow('STATE_CONFLICT');
    const chunk = input.subarray(0, limits.upload.part);
    await part(id, chunk, 0);
    await part(id, chunk, 0);
    expect(await uploads.act(owner.accountId, id)).toMatchObject({ received: chunk.length });
    await send(id, input);
    await uploads.act(owner.accountId, id, { action: 'finish' });
    await uploads.act(owner.accountId, id, { action: 'finish' });
    const started = performance.now();
    const ready = await work(id);
    expect(ready).toMatchObject({
      state: 'READY',
      media: {
        variants: expect.arrayContaining([
          {
            variant: 'master',
            width: 250,
            height: 4096,
            mime: 'image/webp',
            bytes: expect.any(Number),
            duration: undefined,
            audio: undefined,
          },
        ]),
      },
    });
    process.stderr.write(
      JSON.stringify({
        fixture: 'image',
        elapsedMs: Math.round(performance.now() - started),
        sourceBytes: input.length,
        outputs: ready.media?.variants.map((x) => [x.variant, x.bytes]),
      }) + '\n',
    );
    expect(JSON.stringify(ready)).not.toContain('/source');
    expect(await uploads.cleanupSource(id, owner.accountId)).toBe(true);
    expect(objects.has(id + '/source')).toBe(false);
    const p = await feed.publish(
      owner,
      create.parse({ requestId: randomUUID(), visibility: 'Public', media: [id] }),
    );
    expect(await feed.mediaList(other, p.id)).toMatchObject([{ id }]);
    await expect(feed.delivery(other, p.id, id, 'master', undefined, true)).rejects.toThrow(
      'FORBIDDEN',
    );
    expect((await feed.delivery(owner, p.id, id, 'master', undefined, true)).output.width).toBe(
      250,
    );
    const comment = randomUUID();
    await feed.execute(
      owner,
      p.id,
      write.parse({ action: 'comment', requestId: comment, images: [id] }),
    );
    await feed.execute(
      owner,
      p.id,
      write.parse({ action: 'hide', commentId: comment, hidden: true }),
    );
    await expect(feed.delivery(owner, p.id, id, 'master', comment)).rejects.toThrow('NOT_FOUND');
    await feed.change(owner, p.id, 1, { action: 'archive' });
    await expect(feed.delivery(other, p.id, id, 'master')).rejects.toThrow('NOT_FOUND');
    await feed.change(owner, p.id, 2, { action: 'restore' });
    await feed.delivery(other, p.id, id, 'master');
    await feed.change(owner, p.id, 3, { action: 'delete' });
    await expect(feed.delivery(owner, p.id, id, 'master')).rejects.toThrow('NOT_FOUND');
    await feed.change(owner, p.id, 4, { action: 'restore' });
    await feed.delivery(owner, p.id, id, 'master');
    await feed.downloads(owner, p.id, 5, true);
    await feed.delivery(other, p.id, id, 'master', undefined, true);
    await feed.change(owner, p.id, 6, { action: 'visibility', visibility: 'Only Me' });
    await expect(feed.delivery(other, p.id, id, 'master', undefined, true)).rejects.toThrow(
      'NOT_FOUND',
    );
  }, 30000);
  test('failure keeps source; cancellation and 24-hour expiry clean only that source', async () => {
    const input = await image();
    const bad = await start(input, 'image/jpeg');
    await send(bad.id, input);
    await uploads.act(owner.accountId, bad.id, { action: 'finish' });
    expect(await work(bad.id)).toMatchObject({ state: 'FAILED', failure: 'FORMAT' });
    expect(await uploads.cleanupSource(bad.id, owner.accountId)).toBe(false);
    expect(objects.has(bad.id + '/source')).toBe(true);
    const good = await start(input, 'image/png');
    await send(good.id, input);
    await uploads.act(owner.accountId, good.id, { action: 'finish' });
    failPersistence = true;
    try {
      expect(await work(good.id)).toMatchObject({ state: 'FAILED', failure: 'PERSISTENCE' });
    } finally {
      failPersistence = false;
    }
    expect(objects.has(good.id + '/source')).toBe(true);
    await uploads.act(owner.accountId, good.id, { action: 'retry' });
    expect(await work(good.id)).toMatchObject({ state: 'READY' });
    const expired = await start(input, 'image/png');
    await part(expired.id, input.subarray(0, limits.upload.part), 0);
    await db.query(
      "UPDATE professional_network.feed_media SET touched=now()-interval '25 hours' WHERE id=$1",
      [expired.id],
    );
    await uploads.sweep();
    expect(await uploads.act(owner.accountId, expired.id)).toMatchObject({ state: 'EXPIRED' });
    await uploads.cleanupSource(expired.id, owner.accountId);
    expect(objects.has(expired.id + '/source')).toBe(false);
    await uploads.act(owner.accountId, bad.id, { action: 'cancel' });
    await uploads.cleanupSource(bad.id, owner.accountId);
    expect(objects.has(good.id + '/source')).toBe(true);
  }, 30000);
  test('actual VP8/Opus transcoding, poster, output limits and video-only post', async () => {
    const dir = await mkdtemp('/tmp/mdz-feed-fixture-');
    try {
      const spec =
        'webmmux name=m ! filesink location=test.webm videotestsrc num-buffers=10 ! video/x-raw,width=320,height=180,framerate=10/1 ! vp8enc deadline=1 ! queue ! m.video_0 audiotestsrc num-buffers=45 ! audioconvert ! audioresample ! opusenc ! queue ! m.audio_0';
      execFileSync('/usr/bin/gst-launch-1.0', ['-q', ...spec.split(' ')], {
        cwd: dir,
        env: {
          HOME: dir,
          PATH: '/usr/bin',
          GST_REGISTRY: dir + '/registry',
        } as unknown as NodeJS.ProcessEnv,
        timeout: 10000,
      });
      const input = await readFile(dir + '/test.webm');
      const { id } = await start(input, 'video/webm');
      await send(id, input);
      await uploads.act(owner.accountId, id, { action: 'finish' });
      const begin = performance.now();
      const ready = await work(id);
      expect(ready).toMatchObject({
        state: 'READY',
        media: {
          variants: expect.arrayContaining([
            expect.objectContaining({ variant: 'master', width: 320, height: 180, audio: true }),
            expect.objectContaining({ variant: 'poster' }),
          ]),
        },
      });
      process.stderr.write(
        JSON.stringify({
          fixture: 'video',
          elapsedMs: Math.round(performance.now() - begin),
          sourceBytes: input.length,
          outputs: ready.media?.variants.map((x) => [x.variant, x.bytes]),
        }) + '\n',
      );
      expect(videoPlan(2160, 3840, 600)).toMatchObject([
        { variant: 'master', width: 2160, height: 3840 },
        ...videoPlan(2160, 3840, 600).slice(1),
      ]);
      expect(() => videoPlan(2160, 3840, 601)).toThrow();
      const png = await image();
      const still = await start(png, 'image/png');
      await send(still.id, png);
      await uploads.act(owner.accountId, still.id, { action: 'finish' });
      expect(await work(still.id)).toMatchObject({ state: 'READY' });
      const mixed = await feed.publish(
        owner,
        create.parse({ requestId: randomUUID(), visibility: 'Public', media: [still.id, id] }),
      );
      expect(await feed.mediaList(owner, mixed.id)).toMatchObject([{ id: still.id }, { id }]);
      await feed.change(owner, mixed.id, 1, {
        action: 'edit',
        text: 'Updated gallery',
        media: [id, still.id],
      });
      expect(await feed.mediaList(owner, mixed.id)).toMatchObject([{ id }, { id: still.id }]);
      await expect(
        feed.publish(
          owner,
          create.parse({ requestId: randomUUID(), visibility: 'Public', media: [id, id] }),
        ),
      ).rejects.toThrow();
      const p = await feed.publish(
        owner,
        create.parse({ requestId: randomUUID(), visibility: 'Public', media: [id] }),
      );
      expect(await feed.mediaList(owner, p.id)).toMatchObject([{ id }]);
      await expect(
        feed.execute(
          owner,
          p.id,
          write.parse({ action: 'comment', requestId: randomUUID(), images: [id] }),
        ),
      ).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 45000);
  test('rollback preserves the temporary source and metadata is stripped after rotation', async () => {
    const input = await sharp({
      create: { width: 71, height: 35, channels: 3, background: 'green' },
    })
      .withMetadata({ orientation: 6, exif: { IFD0: { Artist: 'Synthetic fixture' } } })
      .jpeg()
      .toBuffer();
    const { id } = await start(input, 'image/jpeg');
    await send(id, input);
    await uploads.act(owner.accountId, id, { action: 'finish' });
    const rollback = new Uploads(
      {
        transaction: (work) =>
          repo.transaction((posts) => {
            const sql: Sql = {
              $queryRaw: posts.sql.$queryRaw,
              async $executeRaw(strings, ...values) {
                const changed = await posts.sql.$executeRaw(strings, ...values);
                if (strings.join('').includes("SET state='READY'"))
                  throw Error('isolated rollback');
                return changed;
              },
            };
            return work(new Posts(sql));
          }),
      },
      runtime,
    );
    await rollback.work(id, [...jobs].reverse().find((job) => job.id === id)!.job);
    expect(await uploads.act(owner.accountId, id)).toMatchObject({ state: 'FAILED' });
    expect(await uploads.cleanupSource(id, owner.accountId)).toBe(false);
    expect(objects.get(id + '/source')).toEqual(input);
    await uploads.act(owner.accountId, id, { action: 'retry' });
    const ready = await work(id);
    expect(ready).toMatchObject({
      state: 'READY',
      media: {
        variants: expect.arrayContaining([
          expect.objectContaining({ variant: 'master', width: 35, height: 71 }),
        ]),
      },
    });
    const master = [...objects.entries()]
      .filter(([key]) => key.startsWith(id + '/') && key.endsWith('/master'))
      .at(-1)!;
    const metadata = await sharp(master[1]).metadata();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.orientation).toBeUndefined();
  });
  test('multipart negotiates provider limits and the final remainder', () => {
    const p = multipartFixture(store);
    expect(negotiate(500 * 1024 * 1024, p.capabilities)).toEqual({
      partBytes: partSizes[0],
      totalBytes: 500 * 1024 * 1024,
    });
    expect(negotiate(25 * 1024 * 1024, { ...p.capabilities, maxParts: 2 }).partBytes).toBe(
      partSizes[2],
    );
    expect(() => negotiate(100, { ...p.capabilities, shortFinal: false })).toThrow();
    expect(partLength(negotiate(partSizes[0] + 3, p.capabilities), 2)).toBe(3);
  });
  test('multipart out-of-order progress, ownership, duplicates and verified completion', async () => {
    const provider = multipartFixture(store);
    const multipart = new Uploads(repo, { ...runtime, multipart: provider });
    const first = Buffer.alloc(partSizes[0], 3),
      second = Buffer.from('last');
    const full = Buffer.concat([first, second]);
    const { id } = await multipart.start(owner.accountId, {
      requestId: randomUUID(),
      bytes: full.length,
      mime: 'video/webm',
      digest: hash(full),
    });
    const send = async (number: number, bytes: Buffer) => {
      await multipart.act(owner.accountId, id, {
        action: 'authorize',
        parts: [{ number, bytes: bytes.length, sha256: hash(bytes) }],
      });
      provider.putPart(id, number, bytes);
    };
    await expect(multipart.act(other.accountId, id, { action: 'finish' })).rejects.toThrow(
      'NOT_FOUND',
    );
    await send(2, second);
    provider.putPart(id, 2, second);
    expect(await multipart.act(owner.accountId, id)).toMatchObject({ received: 4, confirmed: [2] });
    await expect(multipart.act(owner.accountId, id, { action: 'finish' })).rejects.toThrow(
      'STATE_CONFLICT',
    );
    await expect(send(2, Buffer.from('fake'))).rejects.toThrow('STATE_CONFLICT');
    await send(1, first);
    expect(await multipart.act(owner.accountId, id, { action: 'finish' })).toMatchObject({
      state: 'UPLOADED',
      received: full.length,
    });
    expect(await multipart.act(owner.accountId, id, { action: 'finish' })).toMatchObject({
      state: 'UPLOADED',
    });
    expect(objects.get(id + '/source')).toEqual(full);
    expect(new Set(jobs.filter((j) => j.id === id).map((j) => j.job)).size).toBe(1);
  });
  test('multipart cancellation wins during full-object verification', async () => {
    let began!: () => void;
    let resume!: () => void;
    const checking = new Promise<void>((resolve) => {
      began = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      resume = resolve;
    });
    const provider = multipartFixture(store);
    const pausedStore = {
      ...store,
      async durable(key: string, digest: string) {
        if (key.endsWith('/source')) {
          began();
          await gate;
        }
        return store.durable(key, digest);
      },
    };
    const multipart = new Uploads(repo, { ...runtime, store: pausedStore, multipart: provider });
    const bytes = Buffer.from('synthetic');
    const { id } = await multipart.start(owner.accountId, {
      requestId: randomUUID(),
      mime: 'image/png',
      bytes: bytes.length,
      digest: hash(bytes),
    });
    await multipart.act(owner.accountId, id, {
      action: 'authorize',
      parts: [{ number: 1, bytes: bytes.length, sha256: hash(bytes) }],
    });
    provider.putPart(id, 1, bytes);
    const finish = multipart.act(owner.accountId, id, { action: 'finish' });
    const rejection = expect(finish).rejects.toThrow('STATE_CONFLICT');
    await checking;
    try {
      expect(await multipart.act(owner.accountId, id, { action: 'cancel' })).toMatchObject({
        state: 'CANCELLED',
      });
    } finally {
      resume();
    }
    await rejection;
    expect(jobs.some((job) => job.id === id)).toBe(false);
    await multipart.cleanupSource(id, owner.accountId);
    expect(objects.has(id + '/source')).toBe(false);
  });
  test('multipart expiry and cancellation revoke unused parts', async () => {
    const provider = multipartFixture(store);
    const multipart = new Uploads(repo, { ...runtime, multipart: provider });
    const bytes = Buffer.from('synthetic');
    for (const action of ['cancel', 'expire']) {
      const { id } = await multipart.start(owner.accountId, {
        requestId: randomUUID(),
        bytes: bytes.length,
        mime: 'image/png',
        digest: hash(bytes),
      });
      const cmd = {
        action: 'authorize',
        parts: [{ number: 1, bytes: bytes.length, sha256: hash(bytes) }],
      } as const;
      await multipart.act(owner.accountId, id, { ...cmd, parts: [...cmd.parts] });
      if (action === 'cancel') await multipart.act(owner.accountId, id, { action: 'cancel' });
      else {
        await db.query(
          "UPDATE professional_network.feed_media SET touched=now()-interval '25 hours' WHERE id=$1",
          [id],
        );
        await multipart.sweep();
      }
      expect(() => provider.putPart(id, 1, bytes)).toThrow();
      await expect(
        multipart.act(owner.accountId, id, { ...cmd, parts: [...cmd.parts] }),
      ).rejects.toThrow();
      expect(objects.has(id + '/source')).toBe(false);
    }
  });
  test.each([
    ['webp', 17, 17],
    ['png', 2048, 2],
    ['jpeg', 2, 1024],
  ] as const)('decodes real %s at %ix%i without upscale', async (format, width, height) => {
    const input = await sharp({
      create: { width, height, channels: 4, background: { r: 10, g: 30, b: 50, alpha: 0.5 } },
    })
      .toFormat(format)
      .toBuffer();
    const id = randomUUID();
    objects.set(id + '/source', input);
    const outputs = await processAsset(
      store,
      { id, mime: 'image/' + format, bytes: input.length, digest: hash(input), metadata: {} },
      randomUUID(),
    );
    const master = outputs.find((o) => o.variant === 'master')!;
    expect(master).toMatchObject({ width, height });
    const decoded = await sharp(objects.get(master.key)!).metadata();
    expect(decoded.format).toBe('webp');
    if (format !== 'jpeg') expect(decoded.hasAlpha).toBe(true);
  });
  test.each([
    ['vp9', 640, 360],
    ['h264', 720, 1280],
    ['vp8', 1280, 720],
    ['vp8', 1920, 1080],
    ['vp8', 3840, 2160],
  ] as const)(
    'transcodes short %s %ix%i fixture',
    async (codec, width, height) => {
      const dir = await mkdtemp('/tmp/mdz-feed-codec-');
      try {
        const encoder =
          codec === 'h264'
            ? 'x264enc threads=2 speed-preset=ultrafast tune=zerolatency ! video/x-h264,stream-format=avc,alignment=au ! mp4mux'
            : codec + 'enc threads=2 deadline=1 ! webmmux';
        const inputType = codec === 'h264' ? 'video/mp4' : 'video/webm';
        const spec =
          'videotestsrc num-buffers=3 pattern=black ! video/x-raw,format=I420,width=' +
          width +
          ',height=' +
          height +
          ',framerate=10/1 ! ' +
          encoder +
          ' ! filesink location=fixture';
        execFileSync('/usr/bin/gst-launch-1.0', ['-q', ...spec.split(' ')], {
          cwd: dir,
          env: {
            HOME: dir,
            PATH: '/usr/bin',
            GST_REGISTRY: dir + '/registry',
          } as unknown as NodeJS.ProcessEnv,
          timeout: 18000,
        });
        const input = await readFile(dir + '/fixture'),
          id = randomUUID(),
          job = randomUUID();
        objects.set(id + '/source', input);
        const begin = performance.now();
        const output = await processAsset(
          store,
          { id, mime: inputType, bytes: input.length, digest: hash(input), metadata: {} },
          job,
        );
        expect(output[0]).toMatchObject({
          variant: 'master',
          width,
          height,
          mime: 'video/webm',
          audio: false,
        });
        expect(output.filter((o) => o.mime === 'video/webm').map((o) => o.variant)).toEqual(
          videoPlan(width, height, 0.3).map((o) => o.variant),
        );
        expect(output.find((o) => o.variant === 'poster')).toBeDefined();
        process.stderr.write(
          JSON.stringify({
            codec,
            width,
            height,
            elapsed: Math.round(performance.now() - begin),
            input: input.length,
            output: output.map((o) => [o.variant, o.bytes]),
          }) + '\n',
        );
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
    60000,
  );
});
