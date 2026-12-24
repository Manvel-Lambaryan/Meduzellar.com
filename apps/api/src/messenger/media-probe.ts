/**
 * Reads just enough of a media file to know that it is what it claims, and its size and
 * duration (MA-DEC-038). Pure parsing with bounded reads: nothing is decoded or executed,
 * and no external program is started. Anything unexpected throws `MalformedMedia`.
 */

export class MalformedMedia extends Error {}

/** Random access to a stored object. Reads past the end return what there is. */
export type ByteReader = { size: number; read(start: number, length: number): Promise<Buffer> };

export type MediaInfo = {
  mimeType: string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  hasVideo: boolean;
  hasAudio: boolean;
  /** Byte ranges that only describe the recording (place, device): blanked before storing. */
  privateRanges: Array<{ start: number; end: number; typeAt: number }>;
};

/** Boxes a person cannot see but that may hold a place or a device name. */
const privateBoxes = new Set(['udta', 'meta', 'uuid']);
const containers = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'mvex']);
const videoCodecs = new Set(['avc1', 'avc3', 'hvc1', 'hev1', 'vp08', 'vp09', 'av01']);
const audioCodecs = new Set(['mp4a', 'Opus', 'fLaC', 'ac-3', 'ec-3', 'alac', '.mp3']);

type Box = { type: string; start: number; body: number; end: number };

async function boxes(reader: ByteReader, start: number, end: number, budget: { left: number }) {
  const found: Box[] = [];
  let at = start;
  while (at + 8 <= end) {
    if (--budget.left < 0) throw new MalformedMedia('Too many boxes');
    const header = await reader.read(at, 16);
    if (header.length < 8) throw new MalformedMedia('Truncated box');
    let size = header.readUInt32BE(0);
    const type = header.toString('latin1', 4, 8);
    let body = at + 8;
    if (size === 1) {
      if (header.length < 16) throw new MalformedMedia('Truncated box');
      size = Number(header.readBigUInt64BE(8));
      body = at + 16;
    } else if (size === 0) size = end - at;
    if (!Number.isSafeInteger(size) || size < body - at || at + size > end)
      throw new MalformedMedia('Box does not fit');
    found.push({ type, start: at, body, end: at + size });
    at += size;
  }
  return found;
}

/** MP4 family (ISO BMFF): `ftyp`, then `moov` with its tracks, anywhere in the file. */
export async function probeMp4(reader: ByteReader): Promise<MediaInfo> {
  const budget = { left: 5000 };
  const top = await boxes(reader, 0, reader.size, budget);
  const moov = top.find((box) => box.type === 'moov');
  if (top[0]?.type !== 'ftyp' || !moov) throw new MalformedMedia('No movie');
  if (!top.some((box) => box.type === 'mdat')) throw new MalformedMedia('No media data');
  const info: MediaInfo = {
    mimeType: 'video/mp4',
    width: null,
    height: null,
    durationMs: null,
    hasVideo: false,
    hasAudio: false,
    privateRanges: [],
  };
  const hide = (box: Box) =>
    info.privateRanges.push({ start: box.body, end: box.end, typeAt: box.start + 4 });
  for (const box of top) if (privateBoxes.has(box.type)) hide(box);

  let track: { width: number; height: number; handler: string; codec: string } | null = null;
  const walk = async (parent: Box, depth: number): Promise<void> => {
    if (depth > 6) throw new MalformedMedia('Nested too deep');
    for (const box of await boxes(reader, parent.body, parent.end, budget)) {
      if (privateBoxes.has(box.type)) {
        hide(box);
        continue;
      }
      if (box.type === 'trak') {
        track = { width: 0, height: 0, handler: '', codec: '' };
        await walk(box, depth + 1);
        const done = track as { width: number; height: number; handler: string; codec: string };
        if (done.handler === 'vide') {
          if (!videoCodecs.has(done.codec)) throw new MalformedMedia('Unsupported video codec');
          info.hasVideo = true;
          if (done.width && done.height && !info.width) {
            info.width = done.width;
            info.height = done.height;
          }
        } else if (done.handler === 'soun') {
          if (!audioCodecs.has(done.codec)) throw new MalformedMedia('Unsupported audio codec');
          info.hasAudio = true;
        }
        track = null;
      } else if (containers.has(box.type)) await walk(box, depth + 1);
      else if (box.type === 'mvhd' || box.type === 'mehd') {
        const data = await reader.read(box.body, 40);
        const long = data[0] === 1;
        if (box.type === 'mvhd') {
          if (data.length < (long ? 32 : 20)) throw new MalformedMedia('Truncated header');
          const scale = data.readUInt32BE(long ? 20 : 12);
          const length = long ? Number(data.readBigUInt64BE(24)) : data.readUInt32BE(16);
          timescale = scale;
          if (scale && length && length !== 0xffffffff)
            info.durationMs = Math.round((length / scale) * 1000);
        } else if (timescale && !info.durationMs) {
          const length = long ? Number(data.readBigUInt64BE(4)) : data.readUInt32BE(4);
          if (length) info.durationMs = Math.round((length / timescale) * 1000);
        }
      } else if (track && box.type === 'tkhd') {
        const data = await reader.read(box.body, 96);
        const at = data[0] === 1 ? 52 : 40;
        if (data.length < at + 44) throw new MalformedMedia('Truncated track');
        const width = data.readUInt32BE(at + 36) / 65536;
        const height = data.readUInt32BE(at + 40) / 65536;
        // The matrix's first value is 0 when the picture is turned by 90° or 270°.
        const turned = data.readInt32BE(at) === 0 && data.readInt32BE(at + 4) !== 0;
        track.width = Math.round(turned ? height : width);
        track.height = Math.round(turned ? width : height);
      } else if (track && box.type === 'hdlr') {
        track.handler = (await reader.read(box.body + 8, 4)).toString('latin1');
      } else if (track && box.type === 'stsd') {
        track.codec = (await reader.read(box.body + 12, 4)).toString('latin1');
      }
    }
  };
  let timescale = 0;
  await walk(moov, 0);
  if (!info.hasVideo && !info.hasAudio) throw new MalformedMedia('No tracks');
  if (!info.hasVideo) info.mimeType = 'audio/mp4';
  return info;
}

// ─── WebM ────────────────────────────────────────────────────────────────────

const ebml = {
  header: 0x1a45dfa3,
  docType: 0x4282,
  segment: 0x18538067,
  info: 0x1549a966,
  timecodeScale: 0x2ad7b1,
  duration: 0x4489,
  tracks: 0x1654ae6b,
  trackEntry: 0xae,
  codec: 0x86,
  video: 0xe0,
  width: 0xb0,
  height: 0xba,
  cluster: 0x1f43b675,
};

/** WebM: everything needed stands before the first cluster, within the first megabyte. */
export async function probeWebm(reader: ByteReader): Promise<MediaInfo> {
  const data = await reader.read(0, 1024 * 1024);
  const info: MediaInfo = {
    mimeType: 'video/webm',
    width: null,
    height: null,
    durationMs: null,
    hasVideo: false,
    hasAudio: false,
    privateRanges: [],
  };
  let docType = '';
  let scale = 1_000_000;
  let duration = 0;
  let sawCluster = false;
  let budget = 5000;

  const vint = (at: number, keepMarker: boolean) => {
    const first = data[at];
    if (first === undefined || first === 0) throw new MalformedMedia('Bad element');
    const length = Math.clz32(first) - 23;
    if (length > 8 || at + length > data.length) throw new MalformedMedia('Bad element');
    let value = keepMarker ? first : first & (0xff >> length);
    let unknown = !keepMarker && value === 0xff >> length;
    for (let index = 1; index < length; index++) {
      value = value * 256 + data[at + index]!;
      if (data[at + index] !== 0xff) unknown = false;
    }
    return { value, length, unknown };
  };
  const uint = (start: number, end: number) => {
    let value = 0;
    for (let at = start; at < end; at++) value = value * 256 + data[at]!;
    return value;
  };
  const walk = (start: number, end: number, depth: number): void => {
    if (depth > 6) throw new MalformedMedia('Nested too deep');
    let at = start;
    while (at < end && !sawCluster) {
      if (--budget < 0) throw new MalformedMedia('Too many elements');
      const id = vint(at, true);
      const size = vint(at + id.length, false);
      const body = at + id.length + size.length;
      if (id.value === ebml.cluster) {
        sawCluster = true;
        return;
      }
      const stop = size.unknown ? end : Math.min(body + size.value, end);
      switch (id.value) {
        case ebml.header:
        case ebml.segment:
        case ebml.info:
        case ebml.tracks:
        case ebml.trackEntry:
        case ebml.video:
          walk(body, stop, depth + 1);
          break;
        case ebml.docType:
          docType = data.toString('latin1', body, stop).replace(/\0+$/, '');
          break;
        case ebml.timecodeScale:
          scale = uint(body, stop) || scale;
          break;
        case ebml.duration:
          duration = stop - body === 4 ? data.readFloatBE(body) : data.readDoubleBE(body);
          break;
        case ebml.codec: {
          const codec = data.toString('latin1', body, stop);
          if (/^V_(VP8|VP9|AV1)$/.test(codec)) info.hasVideo = true;
          else if (/^A_(OPUS|VORBIS)$/.test(codec)) info.hasAudio = true;
          // Chrome's recorder writes H.264 into WebM; browsers that record it play it.
          else if (codec === 'V_MPEG4/ISO/AVC') info.hasVideo = true;
          else throw new MalformedMedia('Unsupported codec');
          break;
        }
        case ebml.width:
          info.width = uint(body, stop);
          break;
        case ebml.height:
          info.height = uint(body, stop);
          break;
        default:
      }
      at = stop;
    }
  };
  try {
    walk(0, Math.min(data.length, reader.size), 0);
  } catch (error) {
    if (error instanceof RangeError) throw new MalformedMedia('Truncated element');
    throw error;
  }
  if (docType !== 'webm') throw new MalformedMedia('Not WebM');
  if (!sawCluster || (!info.hasVideo && !info.hasAudio)) throw new MalformedMedia('No media');
  if (duration > 0 && Number.isFinite(duration))
    info.durationMs = Math.round((duration * scale) / 1_000_000);
  if (!info.hasVideo) info.mimeType = 'audio/webm';
  return info;
}

// ─── audio ───────────────────────────────────────────────────────────────────

const audioInfo = (mimeType: string, durationMs: number | null): MediaInfo => ({
  mimeType,
  width: null,
  height: null,
  durationMs,
  hasVideo: false,
  hasAudio: true,
  privateRanges: [],
});

export async function probeWav(reader: ByteReader): Promise<MediaInfo> {
  let at = 12;
  let byteRate = 0;
  for (let index = 0; index < 200 && at + 8 <= reader.size; index++) {
    const header = await reader.read(at, 24);
    if (header.length < 8) break;
    const type = header.toString('latin1', 0, 4);
    const size = header.readUInt32LE(4);
    if (type === 'fmt ') {
      if (header.length < 20) break;
      byteRate = header.readUInt32LE(16);
    }
    if (type === 'data') {
      if (!byteRate) break;
      const length = Math.min(size, reader.size - at - 8);
      return audioInfo('audio/wav', Math.round((length / byteRate) * 1000));
    }
    at += 8 + size + (size % 2);
  }
  throw new MalformedMedia('No audio data');
}

export async function probeFlac(reader: ByteReader): Promise<MediaInfo> {
  const data = await reader.read(0, 42);
  if (data.length < 42 || (data[4]! & 0x7f) !== 0) throw new MalformedMedia('No stream info');
  const rate = (data[18]! << 12) | (data[19]! << 4) | (data[20]! >> 4);
  const samples = (data[21]! & 0x0f) * 2 ** 32 + data.readUInt32BE(22);
  if (!rate) throw new MalformedMedia('No sample rate');
  return audioInfo('audio/flac', samples ? Math.round((samples / rate) * 1000) : null);
}

/** Ogg with Opus or Vorbis: the duration is the last page's position. */
export async function probeOgg(reader: ByteReader): Promise<MediaInfo> {
  const head = await reader.read(0, 128);
  const opus = head.includes('OpusHead');
  const vorbis = head.indexOf('\x01vorbis', 0, 'latin1');
  if (!opus && vorbis < 0) throw new MalformedMedia('Unsupported codec');
  const rate = opus ? 48_000 : head.length >= vorbis + 16 ? head.readUInt32LE(vorbis + 12) : 0;
  const tail = await reader.read(Math.max(0, reader.size - 70_000), 70_000);
  const last = tail.lastIndexOf('OggS');
  let durationMs: number | null = null;
  if (rate && last >= 0 && tail.length >= last + 14) {
    const position = Number(tail.readBigInt64LE(last + 6));
    if (position > 0) durationMs = Math.round((position / rate) * 1000);
  }
  return audioInfo('audio/ogg', durationMs);
}

const mp3Rates = [
  // kbit/s for layer III: MPEG 1, then MPEG 2 and 2.5
  [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
] as const;

/** MP3: the first frame, and its Xing/Info frame count when there is one. */
export async function probeMp3(reader: ByteReader): Promise<MediaInfo> {
  let at = 0;
  const tag = await reader.read(0, 10);
  if (tag.length === 10 && tag.toString('latin1', 0, 3) === 'ID3')
    at = 10 + ((tag[6]! << 21) | (tag[7]! << 14) | (tag[8]! << 7) | tag[9]!);
  const data = await reader.read(at, 8192);
  for (let i = 0; i + 4 < data.length; i++) {
    if (data[i] !== 0xff || (data[i + 1]! & 0xe6) !== 0xe2) continue;
    const version = (data[i + 1]! >> 3) & 3;
    const rateIndex = data[i + 2]! >> 4;
    const sampleIndex = (data[i + 2]! >> 2) & 3;
    if (version === 1 || rateIndex === 0 || rateIndex === 15 || sampleIndex === 3) continue;
    const first = version === 3;
    const kbits = mp3Rates[first ? 0 : 1][rateIndex]!;
    const rate = [44_100, 48_000, 32_000][sampleIndex]! / (first ? 1 : version === 2 ? 2 : 4);
    const frame = data.subarray(i, i + 200);
    const info = Math.max(frame.indexOf('Xing'), frame.indexOf('Info'));
    if (info > 0 && frame.length >= info + 12 && frame.readUInt32BE(info + 4) & 1) {
      const frames = frame.readUInt32BE(info + 8);
      return audioInfo('audio/mpeg', Math.round(((frames * (first ? 1152 : 576)) / rate) * 1000));
    }
    return audioInfo('audio/mpeg', Math.round((reader.size - at - i) / (kbits / 8)));
  }
  throw new MalformedMedia('No audio frame');
}

/** Raw AAC frames: the header is checked, the length is not known without decoding. */
export async function probeAac(reader: ByteReader): Promise<MediaInfo> {
  const data = await reader.read(0, 7);
  if (data.length < 7) throw new MalformedMedia('No audio frame');
  return audioInfo('audio/aac', null);
}

// ─── ZIP and Office ──────────────────────────────────────────────────────────

/**
 * The names in a ZIP's directory, without opening any entry. Archives stay opaque: this only
 * checks that the directory is there and, for Office files, what document they hold.
 */
export async function zipNames(reader: ByteReader, limit = 5000): Promise<string[]> {
  const tailSize = Math.min(reader.size, 65_557);
  const tail = await reader.read(reader.size - tailSize, tailSize);
  const at = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (at < 0 || tail.length < at + 22) throw new MalformedMedia('No archive directory');
  const count = tail.readUInt16LE(at + 10);
  const size = tail.readUInt32LE(at + 12);
  const offset = tail.readUInt32LE(at + 16);
  // ZIP64 archives keep the numbers elsewhere; they are accepted without a list.
  if (count === 0xffff || offset === 0xffffffff) return [];
  if (offset + size > reader.size) throw new MalformedMedia('Archive directory does not fit');
  const directory = await reader.read(offset, Math.min(size, 2 * 1024 * 1024));
  const names: string[] = [];
  let position = 0;
  while (names.length < Math.min(count, limit) && position + 46 <= directory.length) {
    if (directory.readUInt32LE(position) !== 0x02014b50)
      throw new MalformedMedia('Archive directory is damaged');
    const length = directory.readUInt16LE(position + 28);
    const skip = directory.readUInt16LE(position + 30) + directory.readUInt16LE(position + 32);
    names.push(directory.toString('utf8', position + 46, position + 46 + length));
    position += 46 + length + skip;
  }
  return names;
}

const officeParts: Record<string, string> = { docx: 'word/', xlsx: 'xl/', pptx: 'ppt/' };

/** An Office file must hold the document its extension names, and no macros. */
export async function checkZip(reader: ByteReader, extension: string): Promise<void> {
  const names = await zipNames(reader);
  const part = officeParts[extension];
  if (!part) return;
  if (!names.includes('[Content_Types].xml') || !names.some((name) => name.startsWith(part)))
    throw new MalformedMedia('Not an Office document');
  if (names.some((name) => /(^|\/)vbaProject\.bin$/i.test(name)))
    throw new MalformedMedia('Office document with macros');
}
