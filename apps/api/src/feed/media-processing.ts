import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdtemp, rm, open, unlink, stat, readFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { limits } from './contracts.js';

export type Output = {
  key: string;
  variant: string;
  mime: string;
  width: number;
  height: number;
  bytes: number;
  digest: string;
  duration?: number;
  audio?: boolean;
};
export type Bytes = AsyncIterable<Uint8Array>;
// Implementations must isolate keys, refuse conflicting writes, and confirm durable
// persistence of the exact immutable bytes before acknowledging put().
export interface PrivateStore {
  append(key: string, offset: number, part: Buffer): Promise<void>;
  read(key: string, start?: number, length?: number): Bytes;
  put(key: string, stream: Bytes): Promise<void>;
  durable(key: string, digest: string): Promise<boolean>;
  // Removal of an already absent, exclusively scoped object must succeed.
  removeExclusive(key: string, asset: string): Promise<void>;
}
export const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
export async function integrity(stream: Bytes, max: number) {
  let bytes = 0;
  const digest = createHash('sha256');
  for await (const chunk of stream) {
    bytes += chunk.length;
    if (bytes > max) throw Error('SIZE');
    digest.update(chunk);
  }
  return { bytes, digest: digest.digest('hex') };
}
export function videoPlan(width: number, height: number, duration: number) {
  if (
    ![width, height].every((n) => Number.isInteger(n) && n >= 2) ||
    !Number.isFinite(duration) ||
    duration <= 0 ||
    duration > limits.video.seconds ||
    Math.max(width, height) > limits.video.longEdge ||
    Math.min(width, height) > limits.video.shortEdge
  )
    throw Error('VIDEO_LIMIT');
  const edge = Math.min(width, height);
  return [edge, ...limits.upload.videos.filter((n) => n < edge)].map((n, i) => ({
    variant: i ? n + 'p' : 'master',
    width: Math.round((width * n) / edge),
    height: Math.round((height * n) / edge),
  }));
}
export async function verifyOutputs(store: PrivateStore, outputs: Output[], prefix: string) {
  const master = outputs.find((o) => o.variant === 'master');
  if (!master || !outputs.every((o) => o.key === prefix + '/' + o.variant)) throw Error('OUTPUT');
  const video = master.mime === 'video/webm';
  const required = video
    ? videoPlan(master.width, master.height, master.duration ?? 0).map((x) => x.variant)
    : [
        'master',
        'thumbnail',
        ...limits.upload.images
          .filter((n) => n < Math.max(master.width, master.height))
          .map(String),
      ];
  if (
    (!video && Math.max(master.width, master.height) > limits.image.longEdge) ||
    required.some((name) => !outputs.some((o) => o.variant === name))
  )
    throw Error('OUTPUT');
  for (const o of outputs) {
    const check = await integrity(store.read(o.key), o.bytes);
    if (
      !o.bytes ||
      o.digest !== check.digest ||
      o.bytes !== check.bytes ||
      !(await store.durable(o.key, o.digest))
    )
      throw Error('PERSISTENCE');
  }
}
export async function processAsset(
  store: PrivateStore,
  input: { id: string; mime: string; bytes: number; digest: string; metadata: { frame?: number } },
  job: string,
) {
  const dir = await mkdtemp('/tmp/mdz-feed-');
  const prefix = input.id + '/' + job;
  const outputs: Output[] = [];
  const source = dir + '/source';
  async function persist(path: string, info: Omit<Output, 'bytes' | 'digest' | 'key'>) {
    const key = prefix + '/' + info.variant;
    const check = await integrity(
      createReadStream(path),
      info.mime === 'video/webm' ? limits.video.bytes : limits.image.bytes,
    );
    await store.put(key, createReadStream(path));
    outputs.push({ ...info, ...check, key });
  }
  try {
    const digest = createHash('sha256');
    let count = 0;
    async function* verified() {
      for await (const chunk of store.read(input.id + '/source')) {
        count += chunk.byteLength;
        if (count > input.bytes) throw Error('SIZE');
        digest.update(chunk);
        yield chunk;
      }
    }
    await pipeline(verified(), createWriteStream(source, { flags: 'wx', mode: 0o600 }));
    if (count !== input.bytes || digest.digest('hex') !== input.digest) throw Error('INTEGRITY');
    const file = await open(source, 'r');
    const bytes = Buffer.alloc(32);
    try {
      await file.read(bytes, 0, 32, 0);
    } finally {
      await file.close();
    }
    const hex = bytes.toString('hex');
    const mime = hex.startsWith('ffd8ff')
      ? 'image/jpeg'
      : hex.startsWith('89504e470d0a1a0a')
        ? 'image/png'
        : hex.startsWith('52494646') && bytes.toString('ascii', 8, 12) === 'WEBP'
          ? 'image/webp'
          : hex.startsWith('1a45dfa3')
            ? 'video/webm'
            : bytes.toString('ascii', 4, 8) === 'ftyp'
              ? 'video/mp4'
              : null;
    if (!mime || mime !== input.mime) throw Error('FORMAT');
    const config = { limitInputPixels: limits.upload.pixels, failOn: 'warning' as const };
    // A headerless frame is given in memory with `raw`: the decoder cannot work its layout
    // out, and does not accept it from a file path.
    async function image(
      path: string | Buffer,
      variant: string,
      edge: number,
      raw?: { width: number; height: number; channels: 4 },
    ) {
      const out = dir + '/' + variant + '.webp';
      const info = await sharp(path, raw ? { ...config, raw } : config)
        .timeout({ seconds: 25 })
        .rotate()
        .resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
        .toColourspace('srgb')
        .webp({ quality: 88 })
        .toFile(out);
      const decoded = await sharp(out, config)
        .timeout({ seconds: 25 })
        .raw()
        .toBuffer({ resolveWithObject: true });
      if (
        decoded.info.width !== info.width ||
        decoded.info.height !== info.height ||
        Math.max(info.width, info.height) > edge
      )
        throw Error('IMAGE_OUTPUT');
      await persist(out, { variant, mime: 'image/webp', width: info.width, height: info.height });
    }
    if (mime.startsWith('image/')) {
      const meta = await sharp(source, config).metadata();
      if ('image/' + meta.format !== mime || (meta.pages ?? 1) !== 1) throw Error('FORMAT');
      await image(source, 'master', limits.image.longEdge);
      for (const size of limits.upload.images)
        if (size < Math.max(meta.width, meta.height)) await image(source, String(size), size);
      await image(source, 'thumbnail', 160);
    } else {
      const run = async (program: string, args: string[]) =>
        promisify(execFile)(
          '/usr/bin/prlimit',
          ['--as=3221225472', '--cpu=180', '--fsize=500000000', '--', program, ...args],
          {
            cwd: dir,
            // A closed environment for the sandboxed tool; the cast only satisfies typings that
            // require NODE_ENV (Next's, in the test compilation).
            env: {
              HOME: dir,
              PATH: '/usr/bin',
              GST_REGISTRY: dir + '/registry',
              LC_ALL: 'C',
            } as unknown as NodeJS.ProcessEnv,
            timeout: 120000,
            killSignal: 'SIGKILL',
            maxBuffer: 65536,
          },
        );
      const probe = async (path: string) => {
        const { stdout } = await run('/usr/bin/python3', ['-I', '-c', probeScript, path]);
        return JSON.parse(stdout) as {
          width: number;
          height: number;
          duration: number;
          video: string;
          audio: string;
          rotation: string;
        };
      };
      const media = await probe(source);
      const plan = videoPlan(media.width, media.height, media.duration);
      const demux = mime === 'video/webm' ? 'matroskademux' : 'qtdemux';
      const decoder =
        media.video === 'video/x-vp8'
          ? 'vp8dec'
          : media.video === 'video/x-vp9'
            ? 'vp9dec'
            : media.video === 'video/x-h264'
              ? 'avdec_h264 max-threads=2'
              : '';
      const audio =
        media.audio === 'audio/x-opus'
          ? 'opusdec'
          : media.audio === 'audio/mpeg'
            ? 'aacparse ! avdec_aac'
            : '';
      if (!decoder || (media.audio && !audio)) throw Error('CODEC');
      const launch = async (line: string) =>
        run('/usr/bin/gst-launch-1.0', ['-q', ...line.trim().split(/\s+/)]);
      for (const item of plan) {
        const path = dir + '/' + item.variant + '.webm';
        const args =
          'filesrc location=source ! ' +
          demux +
          ' name=d webmmux name=m ! filesink location=' +
          item.variant +
          '.webm d.video_0 ! queue ! ' +
          decoder +
          ' ! videoconvert ! videoflip method=' +
          media.rotation +
          ' ! videoscale ! video/x-raw,format=I420,width=' +
          item.width +
          ',height=' +
          item.height +
          ',pixel-aspect-ratio=1/1 ! vp8enc threads=2 deadline=1 target-bitrate=' +
          Math.min(12000000, Math.max(300000, item.width * item.height * 2)) +
          ' ! queue ! m.video_0 ' +
          (audio
            ? 'd.audio_0 ! queue ! ' +
              audio +
              ' ! audioconvert ! audioresample ! opusenc ! queue ! m.audio_0'
            : '');
        await launch(args);
        const check = await probe(path);
        if (
          check.width !== item.width ||
          check.height !== item.height ||
          !!check.audio !== !!audio ||
          Math.abs(check.duration - media.duration) > 0.15 ||
          check.duration > limits.video.seconds
        )
          throw Error('VIDEO_OUTPUT');
        await launch(
          'filesrc location=' +
            item.variant +
            '.webm ! matroskademux name=q q.video_0 ! queue ! vp8dec ! fakesink ' +
            (audio ? 'q.audio_0 ! queue ! opusdec ! fakesink' : ''),
        );
        await persist(path, {
          ...item,
          mime: 'video/webm',
          duration: check.duration,
          audio: !!audio,
        });
        if (item.variant !== 'master') await unlink(path);
      }
      try {
        const frame = input.metadata.frame ?? 0;
        if (frame >= media.duration) throw Error('FRAME');
        await run('/usr/bin/python3', [
          '-I',
          '-c',
          posterScript,
          dir + '/master.webm',
          String(frame),
        ]);
        // The frame has the master's verified size: four bytes a pixel, no row padding.
        const { width, height } = plan[0]!;
        const frameData = await rawFrame(dir + '/poster.rgba', width, height);
        await image(frameData.pixels, 'poster', 1280, frameData.raw);
      } catch {
        /* Poster failure never invalidates verified playback. */
      }
    }
    await verifyOutputs(store, outputs, prefix);
    return outputs;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
/** The headerless RGBA frame and its layout; refused when its size is not exactly that. */
export async function rawFrame(path: string, width: number, height: number) {
  if ((await stat(path)).size !== width * height * 4) throw Error('POSTER_FRAME');
  return { pixels: await readFile(path), raw: { width, height, channels: 4 as const } };
}
// Only fixed local files enter the isolated GStreamer subprocess. No shell or user URI.
const gst = `
import sys,gi
gi.require_version('Gst','1.0')
from gi.repository import Gst
Gst.init(None)
`;
const probeScript =
  gst +
  `
import json
gi.require_version('GstPbutils','1.0')
from gi.repository import GstPbutils
d=GstPbutils.Discoverer.new(10*Gst.SECOND).discover_uri(Gst.filename_to_uri(sys.argv[1]))
vs=d.get_video_streams()
au=d.get_audio_streams()
assert len(vs)==1 and len(au)<=1 and not d.get_subtitle_streams()
v=vs[0]
w,h=v.get_width(),v.get_height()
assert v.get_par_num()==v.get_par_denom() and v.get_framerate_num()<=60*v.get_framerate_denom()
tags=v.get_tags()
orientation=tags.get_string('image-orientation')[1] if tags else None
r={None:'none','rotate-0':'none','rotate-90':'clockwise','rotate-180':'rotate-180','rotate-270':'counterclockwise'}[orientation]
if r in ['clockwise','counterclockwise']:w,h=h,w
def codec(x):return x.get_caps().get_structure(0).get_name()
print(json.dumps(dict(width=w,height=h,duration=d.get_duration()/Gst.SECOND,video=codec(v),audio=codec(au[0]) if au else '',rotation=r)))
`;
const posterScript =
  gst +
  `
p=Gst.parse_launch("filesrc location=master.webm ! matroskademux ! vp8dec ! videoconvert ! video/x-raw,format=RGBA ! appsink name=s sync=false max-buffers=1")
p.set_state(Gst.State.PAUSED)
assert p.get_state(5*Gst.SECOND)[0]==Gst.StateChangeReturn.SUCCESS
if float(sys.argv[2]):
  assert p.seek_simple(Gst.Format.TIME,Gst.SeekFlags.FLUSH|Gst.SeekFlags.ACCURATE,int(float(sys.argv[2])*Gst.SECOND))
  assert p.get_state(10*Gst.SECOND)[0]==Gst.StateChangeReturn.SUCCESS
sample=p.get_by_name('s').emit('pull-preroll')
assert sample
b=sample.get_buffer()
with open('poster.rgba','wb') as f:f.write(b.extract_dup(0,b.get_size()))
p.set_state(Gst.State.NULL)
`;
