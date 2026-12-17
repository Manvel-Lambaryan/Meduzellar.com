import type { AttachmentView } from './api';

/** Pure rules for attachments (MA-DEC-038): kinds, names, sizes and album layout. */

export type AttachmentKind = AttachmentView['kind'];

export const imageTypes = 'image/jpeg,image/png,image/webp,image/gif';
export const videoTypes = 'video/mp4,video/webm,.mp4,.m4v,.webm';
export const audioTypes = '.mp3,.m4a,.aac,.ogg,.oga,.opus,.wav,.flac,audio/*';
export const documentTypes = '.pdf,.docx,.xlsx,.pptx,.txt,.csv,.md,.json,.zip';

const images = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);
const videos = new Set(['mp4', 'm4v', 'webm']);
const audios = new Set(['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac']);
const texts = new Set(
  (
    'txt log md csv tsv json ts tsx jsx mjs cjs py rb go rs java kt swift c h cpp hpp cc cs php ' +
    'sql css scss less yaml yml toml ini xml prisma graphql proto dart lua r scala ex exs vue ' +
    'svelte tex srt vtt'
  ).split(' '),
);

export const extensionOf = (name: string) =>
  /[^.]\.([A-Za-z0-9]{1,10})$/.exec(name)?.[1]?.toLowerCase() ?? '';

/** How a dropped or pasted file is sent unless the person chooses otherwise. */
export function kindOf(name: string, type = ''): AttachmentKind {
  const extension = extensionOf(name);
  if (images.has(extension)) return 'image';
  if (audios.has(extension) || (extension === 'webm' && type.startsWith('audio/'))) return 'audio';
  if (videos.has(extension)) return 'video';
  return 'file';
}

/** Plain text, which can be shown without opening or running anything. */
export const isText = (name: string) => texts.has(extensionOf(name));

export type FileIcon = 'filePdf' | 'fileText' | 'fileTable' | 'fileSlides' | 'fileCode' | 'fileZip';

export function fileIcon(name: string): FileIcon | 'image' | 'video' | 'music' | 'file' {
  const extension = extensionOf(name);
  if (extension === 'pdf') return 'filePdf';
  if (['docx', 'txt', 'md', 'log', 'tex'].includes(extension)) return 'fileText';
  if (['xlsx', 'csv', 'tsv'].includes(extension)) return 'fileTable';
  if (extension === 'pptx') return 'fileSlides';
  if (extension === 'zip') return 'fileZip';
  if (texts.has(extension)) return 'fileCode';
  const kind = ['heic', 'avif'].includes(extension)
    ? 'image'
    : extension === 'mov'
      ? 'video'
      : kindOf(name);
  return kind === 'audio' ? 'music' : kind;
}

/** "820 B", "12 KB", "3.4 MB". */
export function sizeText(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 999.5 && unit < units.length - 1) {
    value /= 1000;
    unit += 1;
  }
  return `${value < 10 ? Math.round(value * 10) / 10 : Math.round(value)} ${units[unit]}`;
}

const words = {
  image: ['Photo', 'photos'],
  video: ['Video', 'videos'],
  audio: ['Audio', 'audio files'],
  file: ['File', 'files'],
} as const;

/** What a message holds, in a word: "Photo", "3 videos", "report.pdf", "4 attachments". */
export function attachmentsLabel(
  attachments: ReadonlyArray<Pick<AttachmentView, 'kind' | 'name'>>,
): string {
  const first = attachments[0];
  if (!first) return 'Attachment';
  if (attachments.length === 1)
    return first.kind === 'file' || first.kind === 'audio' ? first.name : words[first.kind][0];
  return attachments.every((item) => item.kind === first.kind)
    ? `${attachments.length} ${words[first.kind][1]}`
    : `${attachments.length} attachments`;
}

/** Width divided by height, kept between a tall phone picture and a wide panorama. */
export function ratioOf(item: { width: number | null; height: number | null }): number {
  const ratio = item.width && item.height ? item.width / item.height : 1;
  return Math.min(1.9, Math.max(0.62, ratio));
}

/**
 * Rows of an album: each row holds one to three pictures of one height, so the block keeps a
 * straight edge whatever the shapes. Returns how many pictures go into each row.
 */
export function albumRows(ratios: readonly number[]): number[] {
  const count = ratios.length;
  if (count <= 1) return count ? [1] : [];
  // Two wide pictures would be thin strips side by side.
  if (count === 2) return ratios.every((ratio) => ratio > 1.45) ? [1, 1] : [2];
  if (count === 3) return ratios[0]! > 1 ? [1, 2] : [3];
  const rows: number[] = [];
  let left = count;
  while (left > 0) {
    const row = left === 4 || left === 2 ? 2 : Math.min(3, left);
    rows.push(row);
    left -= row;
  }
  // The smaller row first: larger pictures on top.
  return rows.reverse();
}
