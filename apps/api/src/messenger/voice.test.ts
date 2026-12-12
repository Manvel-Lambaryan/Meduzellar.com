import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { byteRange } from './messenger.controller';
import { schemas } from './rules';
import {
  decodeWaveform,
  LocalVoiceStorage,
  openAudio,
  parseManifest,
  sealAudio,
  sniffAudio,
  voiceStorageFrom,
} from './voice';

const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(60, 1)]);
const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(60, 1)]);
const mp4 = Buffer.concat([
  Buffer.from([0, 0, 0, 0x20]),
  Buffer.from('ftypM4A '),
  Buffer.alloc(60),
]);

describe('voice messages (MA-DEC-035)', () => {
  test('the container comes from the bytes, not from what the client declares', () => {
    expect(sniffAudio(webm)).toBe('audio/webm');
    expect(sniffAudio(ogg)).toBe('audio/ogg');
    expect(sniffAudio(mp4)).toBe('audio/mp4');
    expect(sniffAudio(Buffer.from('<svg onload=alert(1)></svg>'))).toBeNull();
    expect(sniffAudio(Buffer.from('ID3\u0003 mp3 data here'))).toBeNull();
    expect(sniffAudio(Buffer.alloc(4))).toBeNull();
  });

  test('audio is sealed to its message id', () => {
    const audio = Buffer.from('hello voice');
    const { object, key } = sealAudio('m-1', audio);
    expect(object.includes(audio)).toBe(false);
    expect(openAudio('m-1', key, object).toString()).toBe('hello voice');
    expect(() => openAudio('m-2', key, object)).toThrow();
  });

  test('byte ranges: single ranges only, clamped, invalid ones refused', () => {
    expect(byteRange(undefined, 100)).toBeNull();
    expect(byteRange('bytes=0-', 100)).toEqual({ start: 0, end: 99 });
    expect(byteRange('bytes=10-19', 100)).toEqual({ start: 10, end: 19 });
    expect(byteRange('bytes=90-500', 100)).toEqual({ start: 90, end: 99 });
    expect(byteRange('bytes=-10', 100)).toEqual({ start: 90, end: 99 });
    expect(byteRange('bytes=100-', 100)).toBe('invalid');
    expect(byteRange('bytes=5-1', 100)).toBe('invalid');
    expect(byteRange('bytes=0-1,5-6', 100)).toBe('invalid');
    expect(byteRange('items=0-1', 100)).toBe('invalid');
  });

  test('upload metadata is validated', () => {
    const id = '0192f0c4-7b1a-7c3e-8f00-000000000001';
    expect(schemas.voice.safeParse({ clientMessageId: id, durationMs: '1500' }).success).toBe(true);
    expect(schemas.voice.safeParse({ clientMessageId: id, durationMs: '100' }).success).toBe(false);
    expect(schemas.voice.safeParse({ clientMessageId: id, durationMs: '300001' }).success).toBe(
      false,
    );
    expect(
      schemas.voice.safeParse({ clientMessageId: id, durationMs: '900', waveform: 'a'.repeat(87) })
        .success,
    ).toBe(false);
    expect(
      schemas.voice.safeParse({ clientMessageId: id, durationMs: '900', extra: '1' }).success,
    ).toBe(false);
    expect(decodeWaveform(Buffer.from([0, 128, 255]).toString('base64url'))).toEqual([0, 128, 255]);
  });

  test('a manifest must be complete', () => {
    expect(() => parseManifest('{"v":1}')).toThrow();
    expect(() =>
      parseManifest(
        JSON.stringify({
          v: 1,
          key: 'k',
          mimeType: 'text/html',
          size: 1,
          durationMs: 1,
          waveform: [],
        }),
      ),
    ).toThrow();
  });

  test('local storage writes, reads and removes objects named by message id only', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'mz-voice-'));
    const storage = new LocalVoiceStorage(dir);
    const id = '0192f0c4-7b1a-7c3e-8f00-000000000002';
    await storage.put(id, Buffer.from('abc'));
    expect((await storage.get(id))?.toString()).toBe('abc');
    expect(readdirSync(dir)).toEqual([`${id}.voice`]);
    await storage.remove(id);
    expect(await storage.get(id)).toBeNull();
    await expect(storage.put('../escape', Buffer.from('x'))).rejects.toThrow();
  });

  test('no voice storage in production', () => {
    expect(voiceStorageFrom({}, true)).toBeNull();
    expect(voiceStorageFrom({ MESSENGER_VOICE: '0' }, false)).toBeNull();
    expect(voiceStorageFrom({}, false)).toBeInstanceOf(LocalVoiceStorage);
  });
});
