import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { rawFrame } from './media-processing.js';

// The poster's frame comes from GStreamer as bare RGBA bytes, top row first, no padding.
describe('raw poster frame', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'mdz-frame-'));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  test('keeps channel order, orientation and an odd width', async () => {
    const [red, green, blue, white, black, grey] = [
      [255, 0, 0, 255],
      [0, 255, 0, 255],
      [0, 0, 255, 255],
      [255, 255, 255, 255],
      [0, 0, 0, 255],
      [128, 128, 128, 255],
    ];
    const bytes = Buffer.from([red, green, blue, white, black, grey].flat() as number[]);
    const file = path.join(dir, 'ok.rgba');
    await writeFile(file, bytes);
    const frame = await rawFrame(file, 3, 2);
    const { data, info } = await sharp(frame.pixels, { raw: frame.raw })
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels]).toEqual([3, 2, 4]);
    expect(data.equals(bytes)).toBe(true);
  });

  test.each([23, 25, 0])('refuses a frame of %i bytes for a 3×2 picture', async (size) => {
    const file = path.join(dir, `bad-${size}.rgba`);
    await writeFile(file, Buffer.alloc(size));
    await expect(rawFrame(file, 3, 2)).rejects.toThrow('POSTER_FRAME');
  });
});
