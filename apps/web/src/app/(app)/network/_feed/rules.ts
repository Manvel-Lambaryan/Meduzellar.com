/** Shared only by the Feed editor and Feed domain checks. No HTML is accepted. */
export const limits = {
  text: 5000,
  comment: 2000,
  code: 5000,
  images: 10,
  videos: 3,
  media: 13,
  imageBytes: 20_000_000,
  videoBytes: 500_000_000,
  seconds: 600,
  alt: 500,
  project: 3,
  repository: 3,
  article: 1,
  achievement: 5,
  mentions: 10,
  tags: 5,
} as const;
export const days = [1, 3, 7, 14, 30] as const;
export const reactions = {
  Like: '👍',
  Celebrate: '👏',
  Support: '🤝',
  Love: '❤️',
  Insightful: '💡',
  Funny: '😂',
} as const;
export type Reaction = keyof typeof reactions;
export type Poll = { question: string; options: string[]; multiple: boolean; days: number };
export type Audience = 'Public' | 'Connections' | 'Followers' | 'Only Me' | 'Office Members';
export type Responses =
  'Everyone' | 'Connections' | 'Followers' | 'Connections or followers' | 'Off';
export type Reference = { kind: 'project' | 'repository' | 'article' | 'achievement'; id: string };
export type Draft = {
  text: string;
  tags: string;
  poll: Poll | null;
  audience: Audience;
  responses: Responses;
  download: boolean;
  links: Reference[];
  primary: string;
  missing: string[];
};
export const blank = (): Draft => ({
  text: '',
  tags: '',
  poll: null,
  audience: 'Connections',
  responses: 'Everyone',
  download: false,
  links: [],
  primary: 'text',
  missing: [],
});
export const hasWork = (d: Draft) =>
  !!(
    d.text.trim() ||
    d.tags.trim() ||
    d.links.length ||
    d.missing.length ||
    d.poll?.question.trim() ||
    d.poll?.options.some((x) => x.trim())
  );
export const lengthOf = (text: string) => Array.from(text).length;
export const fold = (s: string) => s.normalize('NFKC').trim().toLowerCase();
export function tagsFor(text: string, tags: string) {
  return [
    ...new Set(
      [...(text.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? []), ...tags.split(/[,\s]+/u)]
        .map((x) => fold(x.replace(/^#/, '')))
        .filter(Boolean),
    ),
  ];
}
export function safeLink(raw: string) {
  try {
    const u = new URL(raw);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password ? u.href : null;
  } catch {
    return null;
  }
}
export function pollError(p: Poll) {
  if (!p.question.trim() || lengthOf(p.question) > 200)
    return 'Enter a question of up to 200 characters.';
  if (!days.some((n) => n === p.days) || typeof p.multiple !== 'boolean')
    return 'Choose a valid voting period and mode.';
  if (
    p.options.length < 2 ||
    p.options.length > 6 ||
    p.options.some((s) => !s.trim() || lengthOf(s) > 80) ||
    new Set(p.options.map(fold)).size !== p.options.length
  )
    return 'Enter 2–6 distinct options, up to 80 characters each.';
  return null;
}
export function contentError(d: Draft, media: number) {
  if (lengthOf(d.text) > limits.text) return 'Shorten your post to 5,000 characters.';
  if ((d.text.match(/(?:^|[^\p{L}\p{N}_])@[\p{L}\p{N}_.-]+/gu)?.length ?? 0) > limits.mentions)
    return 'Use up to 10 mentions.';
  const tags = tagsFor(d.text, d.tags);
  if (tags.length > 5 || tags.some((t) => !/^([\p{L}\p{M}\p{N}_])+$/u.test(t)))
    return 'Use up to five hashtags with letters, numbers and underscores.';
  if (d.missing.length) return 'Select the missing files again or remove them.';
  if (d.poll && pollError(d.poll)) return pollError(d.poll);
  if (!Number.isInteger(media) || media < 0 || media > limits.media)
    return 'Use up to 13 media items.';
  const ids = d.links.map((l) => l.kind + ':' + l.id);
  if (
    new Set(ids).size !== ids.length ||
    d.links.some(
      (l) =>
        !['project', 'repository', 'article', 'achievement'].includes(l.kind) ||
        !l.id ||
        d.links.filter((x) => x.kind === l.kind).length > limits[l.kind],
    )
  )
    return 'Check the attached items.';
  if (
    ![
      ...(d.text.trim() ? ['text'] : []),
      ...(media ? ['media'] : []),
      ...(d.poll ? ['poll'] : []),
      ...ids,
    ].includes(d.primary)
  )
    return 'Choose a primary item or add text.';
  return null;
}
export function commentError(text: string, code: string, images: number) {
  if (
    !Number.isInteger(images) ||
    images < 0 ||
    images > 2 ||
    lengthOf(text) > 2000 ||
    lengthOf(code) > 5000
  )
    return 'Use up to 2,000 characters, 2 images and 5,000 characters of code.';
  if ((text.match(/(?:^|\s)@[\p{L}\p{N}_.-]+/gu)?.length ?? 0) > 5)
    return 'Use up to five mentions.';
  return text.trim() || code.trim() || images ? null : 'Add text, an image or code.';
}
export function validateMedia(
  kind: 'image' | 'video',
  bytes: number,
  width: number,
  height: number,
  seconds = 0,
) {
  const video = kind === 'video';
  if (
    !['video', 'image'].includes(kind) ||
    ![bytes, width, height].every((n) => Number.isSafeInteger(n) && n > 0)
  )
    return 'Could not verify this file.';
  if (bytes > (video ? limits.videoBytes : limits.imageBytes))
    return video ? 'Video exceeds 500 MB.' : 'Image exceeds 20 MB.';
  if (video && (!Number.isFinite(seconds) || seconds <= 0 || seconds > 600))
    return 'Video must be at most 10 minutes.';
  if (Math.max(width, height) > (video ? 3840 : 4096) || (video && Math.min(width, height) > 2160))
    return video ? 'Video exceeds 4K UHD.' : 'Image exceeds 4,096 pixels.';
  return null;
}
export function renditions(kind: 'image' | 'video', width: number, height: number) {
  const size = kind === 'image' ? Math.max(width, height) : Math.min(width, height);
  return (kind === 'image' ? [320, 640, 1280] : [360, 480, 720, 1080, 1440, 2160]).filter(
    (n) => n <= size,
  );
}
export const day = 86400000;
export function draftQuota(kind: 'personal' | 'office' | 'employee', count: number, bytes: number) {
  const [max, capacity] =
    kind === 'personal' ? [50, 5e9] : kind === 'office' ? [200, 20e9] : [20, 2e9];
  return {
    max,
    capacity,
    full: count >= max || bytes >= capacity,
    warn: count >= max * 0.8 || bytes >= capacity * 0.8,
  };
}
export function timeLabel(time: number, now: number) {
  const minutes = Math.floor((now - time) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return minutes + 'm';
  if (minutes < 1440) return Math.floor(minutes / 60) + 'h';
  if (minutes < 10080) return Math.floor(minutes / 1440) + 'd';
  const date = new Date(time);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }),
  });
}

export function reaction(current: Reaction | undefined, choice: Reaction) {
  if (!Object.hasOwn(reactions, choice)) throw Error('Invalid reaction');
  return current === choice ? undefined : choice;
}
