/* eslint-disable no-undef, @typescript-eslint/no-require-imports -- CommonJS, so Jest and node --test both load it */
/* Small, valid media files built by hand, so tests need no binaries in the repository. */
const { Buffer } = require('node:buffer');

const box = (type, ...parts) => {
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length + 8, 0);
  head.write(type, 4, 'latin1');
  return Buffer.concat([head, body]);
};
const u32 = (...values) => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => out.writeUInt32BE(value >>> 0, index * 4));
  return out;
};

/** An MP4 with one track. `place` goes into `udta`, as phones write GPS positions. */
function mp4({
  width = 640,
  height = 360,
  durationMs = 2500,
  codec = 'avc1',
  handler = 'vide',
  turned = false,
  place = '',
  media = 5000,
  moov = true,
} = {}) {
  const mvhd = box('mvhd', u32(0, 0, 0, 1000, durationMs), Buffer.alloc(80));
  const matrix = turned
    ? u32(0, 0x10000, 0, -0x10000, 0, 0, 0, 0, 0x40000000)
    : u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
  const tkhd = box(
    'tkhd',
    u32(0, 0, 0, 1, 0, durationMs, 0, 0, 0, 0),
    matrix,
    u32(width * 65536, height * 65536),
  );
  const hdlr = box('hdlr', u32(0, 0), Buffer.from(handler), Buffer.alloc(13));
  const stsd = box('stsd', u32(0, 1), box(codec, Buffer.alloc(78)));
  const trak = box('trak', tkhd, box('mdia', hdlr, box('minf', box('stbl', stsd))));
  const udta = place ? [box('udta', box('\xa9xyz', Buffer.from(place)))] : [];
  return Buffer.concat([
    box('ftyp', Buffer.from('isom'), u32(512), Buffer.from('isomavc1')),
    ...(moov ? [box('moov', mvhd, trak, ...udta)] : []),
    box('mdat', Buffer.alloc(media, 7)),
  ]);
}

const element = (id, body, unknown = false) => {
  const size = Buffer.alloc(8);
  size.writeBigUInt64BE(unknown ? 0x01ffffffffffffffn : 0x0100000000000000n + BigInt(body.length));
  return Buffer.concat([Buffer.from(id, 'hex'), size, body]);
};

function webm({
  codec = 'V_VP8',
  durationMs = 1500,
  width = 320,
  height = 240,
  doc = 'webm',
} = {}) {
  const number = (value) => Buffer.from([value >> 8, value & 255]);
  const duration = Buffer.alloc(8);
  duration.writeDoubleBE(durationMs);
  const info = element(
    '1549a966',
    Buffer.concat([
      element('2ad7b1', Buffer.from([0x0f, 0x42, 0x40])),
      ...(durationMs ? [element('4489', duration)] : []),
    ]),
  );
  const track = element(
    'ae',
    Buffer.concat([
      element('86', Buffer.from(codec)),
      ...(codec.startsWith('V')
        ? [
            element(
              'e0',
              Buffer.concat([element('b0', number(width)), element('ba', number(height))]),
            ),
          ]
        : []),
    ]),
  );
  return Buffer.concat([
    element('1a45dfa3', element('4282', Buffer.from(doc))),
    element(
      '18538067',
      Buffer.concat([
        info,
        element('1654ae6b', track),
        element('1f43b675', Buffer.alloc(3000, 3), true),
      ]),
      true,
    ),
  ]);
}

function wav({ seconds = 2, rate = 8000 } = {}) {
  const samples = Buffer.alloc(seconds * rate * 2);
  for (let i = 0; i < seconds * rate; i++)
    samples.writeInt16LE(Math.round(Math.sin((i * 2 * Math.PI * 440) / rate) * 12000), i * 2);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0);
  head.writeUInt32LE(36 + samples.length, 4);
  head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(rate, 24);
  head.writeUInt32LE(rate * 2, 28);
  head.writeUInt16LE(2, 32);
  head.writeUInt16LE(16, 34);
  head.write('data', 36);
  head.writeUInt32LE(samples.length, 40);
  return Buffer.concat([head, samples]);
}

/** A ZIP of stored (uncompressed) entries. */
function zip(entries) {
  const locals = [];
  const directory = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const file = Buffer.from(name);
    const data = Buffer.from(content);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(file.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(file.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, file, data);
    directory.push(central, file);
    offset += 30 + file.length + data.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, list, end]);
}

const pdf = (pad = 0) =>
  Buffer.concat([
    Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n'),
    Buffer.alloc(pad, 37),
    Buffer.from('\ntrailer<</Root 1 0 R>>\n%%EOF\n'),
  ]);

/** The harmless standard antivirus test string, in pieces so no scanner reports this file. */
const eicar = () =>
  Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$' + 'EICAR-STANDARD-' + 'ANTIVIRUS-TEST-FILE!$H+H*');

module.exports = { mp4, webm, wav, zip, pdf, eicar };
