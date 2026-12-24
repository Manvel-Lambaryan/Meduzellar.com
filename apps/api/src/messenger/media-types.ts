/**
 * Which files Messenger accepts (MA-DEC-038) and how it recognizes them. Nothing the client
 * says is trusted: the extension must be on the list, and the bytes must be what it promises.
 */

export type MediaKind = 'IMAGE' | 'VIDEO' | 'AUDIO' | 'FILE';
export const mediaKinds: readonly MediaKind[] = ['IMAGE', 'VIDEO', 'AUDIO', 'FILE'];

const MiB = 1024 * 1024;

/** Conservative development limits; the reasons are in MESSENGER_MEDIA_2026-12-12.md. */
export const mediaLimits = {
  /** One request body. Below the web proxy's 10 MB body limit. */
  partBytes: 4 * MiB,
  posterBytes: 2 * MiB,
  maxBytes: { IMAGE: 20 * MiB, VIDEO: 100 * MiB, AUDIO: 50 * MiB, FILE: 100 * MiB },
  attachmentsPerMessage: 10,
  /** Uploads an account may have that no message uses yet. */
  openUploads: 30,
  quotaBytes: 2048 * MiB,
  /** How long an upload waits for its message. */
  uploadTtlMs: 24 * 3_600_000,
  imagePixels: 50_000_000,
  imageSide: 16_384,
  /** All frames of an animation together; above it only the first frame is kept. */
  animationPixels: 120_000_000,
  videoSide: 8192,
  mediaDurationMs: 4 * 3_600_000,
  previewSide: 2560,
  thumbnailSide: 640,
  nameLength: 180,
} as const;

/** What the first bytes of a file say it is; more exact than its extension. */
export type Signature =
  | 'jpeg'
  | 'png'
  | 'webp'
  | 'gif'
  | 'isobmff'
  | 'ebml'
  | 'ogg'
  | 'mp3'
  | 'aac'
  | 'wav'
  | 'flac'
  | 'pdf'
  | 'zip'
  | 'executable'
  | 'unknown';

const starts = (data: Uint8Array, bytes: readonly number[], at = 0) =>
  data.length >= at + bytes.length && bytes.every((byte, index) => data[at + index] === byte);
const ascii = (data: Uint8Array, text: string, at = 0) =>
  starts(
    data,
    [...text].map((c) => c.charCodeAt(0)),
    at,
  );

export function signatureOf(data: Uint8Array): Signature {
  if (
    ascii(data, 'MZ') ||
    starts(data, [0x7f, 0x45, 0x4c, 0x46]) ||
    // Mach-O, both byte orders, and universal binaries (also Java classes).
    starts(data, [0xfe, 0xed, 0xfa, 0xce]) ||
    starts(data, [0xfe, 0xed, 0xfa, 0xcf]) ||
    starts(data, [0xce, 0xfa, 0xed, 0xfe]) ||
    starts(data, [0xcf, 0xfa, 0xed, 0xfe]) ||
    starts(data, [0xca, 0xfe, 0xba, 0xbe]) ||
    // Windows shortcut; OLE compound files (msi, and Office files that may carry macros).
    starts(data, [0x4c, 0x00, 0x00, 0x00, 0x01, 0x14, 0x02, 0x00]) ||
    starts(data, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
  )
    return 'executable';
  if (starts(data, [0xff, 0xd8, 0xff])) return 'jpeg';
  if (starts(data, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (ascii(data, 'GIF87a') || ascii(data, 'GIF89a')) return 'gif';
  if (ascii(data, 'RIFF') && ascii(data, 'WEBP', 8)) return 'webp';
  if (ascii(data, 'RIFF') && ascii(data, 'WAVE', 8)) return 'wav';
  if (ascii(data, 'ftyp', 4)) return 'isobmff';
  if (starts(data, [0x1a, 0x45, 0xdf, 0xa3])) return 'ebml';
  if (ascii(data, 'OggS')) return 'ogg';
  if (ascii(data, 'fLaC')) return 'flac';
  if (ascii(data, 'ID3')) return 'mp3';
  if (ascii(data, '%PDF-')) return 'pdf';
  if (starts(data, [0x50, 0x4b, 0x03, 0x04]) || starts(data, [0x50, 0x4b, 0x05, 0x06]))
    return 'zip';
  // MPEG audio frame sync: layer III is MP3, layer 0 is AAC (ADTS).
  if (data.length > 2 && data[0] === 0xff && (data[1]! & 0xe0) === 0xe0) {
    const layer = (data[1]! >> 1) & 3;
    if (layer === 1) return 'mp3';
    if (layer === 0 && (data[1]! & 0xf0) === 0xf0) return 'aac';
  }
  return 'unknown';
}

type FileType = { mime: string; signatures: readonly Signature[] | 'text' };

const office = 'application/vnd.openxmlformats-officedocument.';
const text = (mime = 'text/plain'): FileType => ({ mime, signatures: 'text' });

/** Extensions a FILE attachment may have. Everything not here is refused. */
export const fileTypes: ReadonlyMap<string, FileType> = new Map<string, FileType>([
  ['pdf', { mime: 'application/pdf', signatures: ['pdf'] }],
  ['docx', { mime: `${office}wordprocessingml.document`, signatures: ['zip'] }],
  ['xlsx', { mime: `${office}spreadsheetml.sheet`, signatures: ['zip'] }],
  ['pptx', { mime: `${office}presentationml.presentation`, signatures: ['zip'] }],
  ['zip', { mime: 'application/zip', signatures: ['zip'] }],
  ['jpg', { mime: 'image/jpeg', signatures: ['jpeg'] }],
  ['jpeg', { mime: 'image/jpeg', signatures: ['jpeg'] }],
  ['png', { mime: 'image/png', signatures: ['png'] }],
  ['webp', { mime: 'image/webp', signatures: ['webp'] }],
  ['gif', { mime: 'image/gif', signatures: ['gif'] }],
  ['heic', { mime: 'image/heic', signatures: ['isobmff'] }],
  ['avif', { mime: 'image/avif', signatures: ['isobmff'] }],
  ['mp4', { mime: 'video/mp4', signatures: ['isobmff'] }],
  ['m4v', { mime: 'video/mp4', signatures: ['isobmff'] }],
  ['mov', { mime: 'video/quicktime', signatures: ['isobmff'] }],
  ['webm', { mime: 'video/webm', signatures: ['ebml'] }],
  ['mp3', { mime: 'audio/mpeg', signatures: ['mp3'] }],
  ['m4a', { mime: 'audio/mp4', signatures: ['isobmff'] }],
  ['aac', { mime: 'audio/aac', signatures: ['aac'] }],
  ['ogg', { mime: 'audio/ogg', signatures: ['ogg'] }],
  ['oga', { mime: 'audio/ogg', signatures: ['ogg'] }],
  ['opus', { mime: 'audio/ogg', signatures: ['ogg'] }],
  ['wav', { mime: 'audio/wav', signatures: ['wav'] }],
  ['flac', { mime: 'audio/flac', signatures: ['flac'] }],
  ['txt', text()],
  ['log', text()],
  ['md', text('text/markdown')],
  ['csv', text('text/csv')],
  ['tsv', text('text/tab-separated-values')],
  ['json', text('application/json')],
  ...(
    'ts tsx jsx mjs cjs py rb go rs java kt swift c h cpp hpp cc cs php sql css scss less ' +
    'yaml yml toml ini xml prisma graphql proto dart lua r scala ex exs vue svelte tex srt vtt'
  )
    .split(' ')
    .map((extension): [string, FileType] => [extension, text()]),
]);

const audioExtensions = new Set('mp3 m4a aac ogg oga opus wav flac webm'.split(' '));
const imageExtensions = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);
const videoExtensions = new Set(['mp4', 'm4v', 'webm']);

/**
 * Types that run something when opened, on some system. Refused as the extension (they are not
 * on the list above) and anywhere in the name: "invoice.exe.pdf" is a trick, not a document.
 */
const runnable = new Set(
  (
    'exe scr bat cmd ps1 psm1 vbs vbe jse wsf wsh hta msi msp cpl lnk pif jar apk ipa dmg pkg ' +
    'app deb rpm appimage dll sys reg docm xlsm pptm dotm xltm xlam ppam'
  ).split(' '),
);

/** Invisible and direction-changing characters that make a name show another extension. */
const hiddenCharacters =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u001F\u007F-\u009F\u061C\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF\uFFF9-\uFFFB]/g;

/**
 * A name that is safe to show, store and offer for download on any system: no path, control
 * or direction characters, no characters Windows refuses, no leading dots, limited length.
 * Letters of every script stay. Empty when nothing usable is left.
 */
export function safeFileName(raw: string): string {
  const base = raw
    .normalize('NFC')
    .replace(hiddenCharacters, '')
    .split(/[\\/]/)
    .at(-1)!
    .replace(/[<>:"|?*]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+|[. ]+$/g, '');
  if (!base) return '';
  const extension = extensionOf(base);
  const stem = extension ? base.slice(0, -(extension.length + 1)) : base;
  const kept = [...stem].slice(0, mediaLimits.nameLength - extension.length - 1).join('');
  // Device names Windows still reserves, with any extension.
  const safe = /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(kept.split('.')[0]!) ? `_${kept}` : kept;
  return extension ? `${safe}.${base.slice(-extension.length)}` : safe;
}

/** Lower-case extension, or ''. */
export function extensionOf(name: string): string {
  return /[^.]\.([A-Za-z0-9]{1,10})$/.exec(name)?.[1]?.toLowerCase() ?? '';
}

/** Whether this name may be uploaded as this kind. `null` when it may. */
export function nameProblem(kind: MediaKind, name: string): 'UNSUPPORTED_TYPE' | null {
  const parts = name.toLowerCase().split('.').slice(1);
  const extension = extensionOf(name);
  if (parts.some((part) => runnable.has(part.trim()))) return 'UNSUPPORTED_TYPE';
  const allowed =
    kind === 'IMAGE'
      ? imageExtensions.has(extension)
      : kind === 'VIDEO'
        ? videoExtensions.has(extension)
        : kind === 'AUDIO'
          ? audioExtensions.has(extension)
          : fileTypes.has(extension);
  return allowed ? null : 'UNSUPPORTED_TYPE';
}

const signaturesByKind: Record<Exclude<MediaKind, 'FILE'>, readonly Signature[]> = {
  // Any of the four, whatever the extension says: the stored picture is written anew.
  IMAGE: ['jpeg', 'png', 'webp', 'gif'],
  VIDEO: ['isobmff', 'ebml'],
  AUDIO: ['mp3', 'isobmff', 'aac', 'ogg', 'wav', 'flac', 'ebml'],
};

/** Checks the first bytes against the kind and the extension. `null` when they agree. */
export function headProblem(
  kind: MediaKind,
  name: string,
  head: Uint8Array,
): 'UNSUPPORTED_TYPE' | 'TYPE_MISMATCH' | null {
  const signature = signatureOf(head);
  if (signature === 'executable') return 'UNSUPPORTED_TYPE';
  if (kind === 'IMAGE') return signaturesByKind.IMAGE.includes(signature) ? null : 'TYPE_MISMATCH';
  const extension = extensionOf(name);
  // An audio .webm is listed as video for files; both are EBML.
  const type = fileTypes.get(extension);
  if (!type) return 'UNSUPPORTED_TYPE';
  if (kind !== 'FILE' && !signaturesByKind[kind].includes(signature)) return 'TYPE_MISMATCH';
  if (type.signatures === 'text') return looksLikeText(head) ? null : 'TYPE_MISMATCH';
  return type.signatures.includes(signature) ? null : 'TYPE_MISMATCH';
}

/** UTF-8 or UTF-16 text: no NUL or other binary control bytes. `head` may end mid-character. */
export function looksLikeText(head: Uint8Array): boolean {
  if (starts(head, [0xff, 0xfe]) || starts(head, [0xfe, 0xff])) return true;
  for (const byte of head)
    if (byte === 0x7f || (byte < 0x20 && ![0x09, 0x0a, 0x0c, 0x0d, 0x1b].includes(byte)))
      return false;
  return true;
}

/** `Content-Disposition` with an ASCII fallback and the real name (RFC 6266, RFC 8187). */
export function contentDisposition(type: 'inline' | 'attachment', name: string): string {
  const fallback = name
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '_')
    .replace(/["\\%;]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
