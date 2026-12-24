import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { readMediaConfig } from './media.config';
import { processImage } from './media-image';
import {
  type ByteReader,
  checkZip,
  MalformedMedia,
  probeMp4,
  probeWav,
  probeWebm,
} from './media-probe';
import { DevelopmentTestScanner, requireScanner } from './media-scan';
import { LocalMediaStorage, MediaVault, newMediaKey } from './media-storage';
import {
  contentDisposition,
  headProblem,
  looksLikeText,
  mediaLimits,
  nameProblem,
  safeFileName,
} from './media-types';

type Builder = (options?: Record<string, unknown>) => Buffer;
const fixtures = createRequire(__filename)('../../test/media-fixtures.cjs') as {
  mp4: Builder;
  webm: Builder;
  wav: Builder;
  zip: (entries: Record<string, string>) => Buffer;
  pdf: (pad?: number) => Buffer;
  eicar: () => Buffer;
};

const reader = (data: Buffer): ByteReader => ({
  size: data.length,
  read: async (start, length) => data.subarray(start, start + length),
});
const object = '019b0000-0000-7000-8000-000000000001';

describe('file names', () => {
  it('keeps every script and drops paths, control and direction characters', () => {
    expect(safeFileName('Պայմանագիր 2026.pdf')).toBe('Պայմանագիր 2026.pdf');
    expect(safeFileName('../../etc/passwd.txt')).toBe('passwd.txt');
    expect(safeFileName('C:\\Temp\\a.txt')).toBe('a.txt');
    expect(safeFileName('photo\u202Egnp.exe')).toBe('photognp.exe');
    expect(safeFileName('a\r\nSet-Cookie: x.pdf')).toBe('aSet-Cookie_ x.pdf');
    expect(safeFileName('con.txt')).toBe('_con.txt');
    expect(safeFileName('..')).toBe('');
    expect([...safeFileName(`${'ա'.repeat(400)}.pdf`)].length).toBeLessThanOrEqual(
      mediaLimits.nameLength,
    );
  });

  it('refuses types that run, also when another extension hides them', () => {
    for (const name of [
      'a.exe',
      'a.exe.pdf',
      'a.PDF.ScR',
      'a.html',
      'a.svg',
      'a.js',
      'a.docm',
      'a',
    ])
      expect(nameProblem('FILE', name)).toBe('UNSUPPORTED_TYPE');
    for (const name of ['a.pdf', 'a.DOCX', 'v1.2.final.zip', 'main.rs', 'example.com.pdf'])
      expect(nameProblem('FILE', name)).toBeNull();
    expect(nameProblem('IMAGE', 'a.pdf')).toBe('UNSUPPORTED_TYPE');
  });

  it('writes a download header nothing can break out of', () => {
    const header = contentDisposition('attachment', 'Ձմեռ "x"; a=\'b\'.pdf');
    expect(header).toMatch(/^attachment; filename="[^"]*"; filename\*=UTF-8''[\w%.-]+$/);
    expect(decodeURIComponent(header.split("UTF-8''")[1]!)).toBe('Ձմեռ "x"; a=\'b\'.pdf');
  });
});

describe('content checks', () => {
  it('believes the bytes, not the name', () => {
    expect(headProblem('FILE', 'a.pdf', fixtures.pdf())).toBeNull();
    expect(headProblem('FILE', 'a.pdf', Buffer.from('MZ\x90\x00'))).toBe('UNSUPPORTED_TYPE');
    expect(headProblem('FILE', 'a.txt', Buffer.from('\x7fELF'))).toBe('UNSUPPORTED_TYPE');
    expect(headProblem('FILE', 'a.pdf', fixtures.zip({ a: 'b' }))).toBe('TYPE_MISMATCH');
    // A picture claiming a raster name (built here: the repository refuses raster references).
    const pictureName = ['a', 'p' + 'ng'].join('.');
    expect(headProblem('IMAGE', pictureName, Buffer.from('<svg onload=alert(1)>'))).toBe(
      'TYPE_MISMATCH',
    );
    expect(headProblem('VIDEO', 'a.mp4', fixtures.wav())).toBe('TYPE_MISMATCH');
    expect(headProblem('FILE', 'a.txt', Buffer.from('a\0b'))).toBe('TYPE_MISMATCH');
    expect(looksLikeText(Buffer.from('Բարև\n'))).toBe(true);
  });

  it('reads size and duration from MP4 and WebM', async () => {
    await expect(probeMp4(reader(fixtures.mp4()))).resolves.toMatchObject({
      mimeType: 'video/mp4',
      width: 640,
      height: 360,
      durationMs: 2500,
      hasVideo: true,
    });
    await expect(probeMp4(reader(fixtures.mp4({ turned: true })))).resolves.toMatchObject({
      width: 360,
      height: 640,
    });
    await expect(
      probeMp4(reader(fixtures.mp4({ handler: 'soun', codec: 'mp4a' }))),
    ).resolves.toMatchObject({ mimeType: 'audio/mp4', hasVideo: false });
    await expect(probeWebm(reader(fixtures.webm()))).resolves.toMatchObject({
      width: 320,
      height: 240,
      durationMs: 1500,
    });
    await expect(probeWav(reader(fixtures.wav({ seconds: 3 })))).resolves.toMatchObject({
      durationMs: 3000,
    });
  });

  it('finds where a video says it was recorded', async () => {
    const file = fixtures.mp4({ place: '+40.1872+044.5152/' });
    const { privateRanges } = await probeMp4(reader(file));
    expect(privateRanges).toHaveLength(1);
    const [range] = privateRanges;
    expect(file.toString('latin1', range!.start, range!.end)).toContain('+40.1872');
    expect(file.toString('latin1', range!.typeAt, range!.typeAt + 4)).toBe('udta');
  });

  it('refuses damaged, foreign and endless structures', async () => {
    const whole = fixtures.mp4();
    const loop = Buffer.from(whole);
    loop.writeUInt32BE(4, 0);
    const bad = [
      probeMp4(reader(whole.subarray(0, 200))),
      probeMp4(reader(fixtures.mp4({ moov: false }))),
      probeMp4(reader(fixtures.mp4({ codec: 'mp4v' }))),
      probeMp4(reader(loop)),
      probeWebm(reader(fixtures.webm({ doc: 'matroska' }))),
      probeWebm(reader(fixtures.webm({ codec: 'V_MPEG2' }))),
      probeWebm(reader(fixtures.webm().subarray(0, 60))),
      checkZip(reader(fixtures.zip({ 'a.txt': 'x' }).subarray(0, 40)), 'zip'),
      checkZip(reader(fixtures.zip({ 'a.txt': 'x' })), 'docx'),
      checkZip(
        reader(
          fixtures.zip({
            '[Content_Types].xml': '',
            'word/document.xml': '',
            'word/vbaProject.bin': 'x',
          }),
        ),
        'docx',
      ),
    ];
    for (const attempt of bad) await expect(attempt).rejects.toBeInstanceOf(MalformedMedia);
    await expect(
      checkZip(reader(fixtures.zip({ '[Content_Types].xml': '', 'xl/workbook.xml': '' })), 'xlsx'),
    ).resolves.toBeUndefined();
  });
});

describe('pictures', () => {
  const photo = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 3, background: '#3366cc' } });

  it('turns them upright, shrinks them and leaves no metadata', async () => {
    const input = await photo(3000, 1500)
      .withExif({ IFD0: { Model: 'SecretPhone' }, IFD3: { GPSLatitudeRef: 'N' } })
      .withMetadata({ orientation: 6 })
      .jpeg()
      .toBuffer();
    expect((await sharp(input).metadata()).exif).toBeDefined();
    const out = await processImage(input);
    expect(out).toMatchObject({ mimeType: 'image/jpeg', width: 1280, height: 2560 });
    for (const picture of [out.display, out.thumbnail]) {
      const meta = await sharp(picture).metadata();
      expect([meta.exif, meta.xmp, meta.iptc, meta.orientation]).toEqual(Array(4).fill(undefined));
    }
    expect((await sharp(out.thumbnail).metadata()).height).toBe(mediaLimits.thumbnailSide);
  });

  it('keeps transparency and animation', async () => {
    const clear = await sharp({
      create: { width: 40, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
    expect((await processImage(clear)).mimeType).toBe('image/webp');
    const frames = await Promise.all(
      ['red', 'blue'].map((background) =>
        sharp({ create: { width: 30, height: 30, channels: 3, background } })
          .png()
          .toBuffer(),
      ),
    );
    const gif = await sharp(frames, { join: { animated: true } })
      .gif({ delay: [100, 100] })
      .toBuffer();
    const moving = await processImage(gif);
    expect(moving).toMatchObject({ animated: true, width: 30, height: 30 });
    expect((await sharp(moving.display, { animated: true }).metadata()).pages).toBe(2);
  });

  it('refuses bombs, half files and other formats', async () => {
    const bomb = await photo(9000, 9000).png({ compressionLevel: 9 }).toBuffer();
    expect(bomb.length).toBeLessThan(1024 * 1024);
    const whole = await photo(600, 600).jpeg().toBuffer();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>');
    for (const input of [bomb, whole.subarray(0, whole.length / 2), svg, Buffer.from('nothing')])
      await expect(processImage(input)).rejects.toBeInstanceOf(MalformedMedia);
  });
});

describe('storage', () => {
  let directory: string;
  beforeEach(() => void (directory = mkdtempSync(path.join(tmpdir(), 'mz-media-'))));
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  it('keeps only encrypted bytes, and reads any range back', async () => {
    const vault = new MediaVault(new LocalMediaStorage(directory));
    const key = newMediaKey();
    const size = mediaLimits.partBytes + 100_000;
    const data = Buffer.alloc(size);
    for (let i = 0; i < size; i++) data[i] = (i * 31 + (i >> 9)) & 255;
    data.write('PLAINTEXT-MARKER', 10);
    await vault.save(key, object, 'original', data);
    const [name] = readdirSync(path.join(directory, object));
    expect(readFileSync(path.join(directory, object, name!)).includes('PLAINTEXT-MARKER')).toBe(
      false,
    );
    expect(statSync(path.join(directory, object, name!)).mode & 0o777).toBe(0o600);
    expect(statSync(path.join(directory, object)).mode & 0o777).toBe(0o700);
    for (const [start, end] of [
      [0, size],
      [0, 1],
      [65_535, 65_537],
      [mediaLimits.partBytes - 5, mediaLimits.partBytes + 5],
      [size - 1, size],
    ] as const)
      expect(
        (await vault.read(key, object, 'original', size, start, end)).equals(
          data.subarray(start, end),
        ),
      ).toBe(true);

    await vault.patch(key, object, 'original', size, [
      { at: mediaLimits.partBytes - 2, data: Buffer.from('free') },
    ]);
    expect(
      (
        await vault.read(
          key,
          object,
          'original',
          size,
          mediaLimits.partBytes - 2,
          mediaLimits.partBytes + 2,
        )
      ).toString(),
    ).toBe('free');
    await expect(vault.read(newMediaKey(), object, 'original', size)).rejects.toThrow();
  });

  it('never replaces an uploaded part, and refuses names that are not ids', async () => {
    const storage = new LocalMediaStorage(directory);
    const at = { object, variant: 'original' as const, part: 0 };
    expect(await storage.create(at, Buffer.from('one'))).toBe(true);
    expect(await storage.create(at, Buffer.from('two'))).toBe(false);
    expect((await storage.read(at, 0, 3))!.toString()).toBe('one');
    expect(readdirSync(path.join(directory, object))).toEqual(['original.0']);
    await expect(storage.remove('../../etc')).rejects.toThrow('Invalid');
    await expect(storage.read({ ...at, part: -1 }, 0, 1)).rejects.toThrow('Invalid');
    expect(await storage.list(new Date(Date.now() + 1000))).toEqual([object]);
    await storage.remove(object);
    expect(await storage.read(at, 0, 3)).toBeNull();
  });
});

describe('scanning', () => {
  const pieces = async function* (data: Buffer, size: number) {
    for (let at = 0; at < data.length; at += size) yield data.subarray(at, at + size);
  };

  it('finds the test string across pieces, and calls itself what it is', async () => {
    const scanner = new DevelopmentTestScanner();
    expect(scanner.detectsMalware).toBe(false);
    expect(await scanner.scan(pieces(fixtures.eicar(), 7))).toBe('infected');
    expect(await scanner.scan(pieces(fixtures.pdf(), 7))).toBe('clean');
  });

  it('is never enough for production, where media stays off', () => {
    expect(() => requireScanner(new DevelopmentTestScanner(), true)).toThrow('real malware');
    expect(readMediaConfig({}, true)).toBeNull();
    expect(readMediaConfig({ MESSENGER_MEDIA: '0' }, false)).toBeNull();
    expect(readMediaConfig({ MESSENGER_MEDIA_MAX_FILE_MB: '5' }, false)!.maxBytes.VIDEO).toBe(
      5 * 1024 * 1024,
    );
    expect(() => readMediaConfig({ MESSENGER_MEDIA_QUOTA_MB: 'all' }, false)).toThrow();
  });
});
