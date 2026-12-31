import { linkedInput } from './linked.js';
import type { AccountAccess, FeedAction } from './privacy.js';
import { z } from 'zod';
import type { AudienceAccess } from './open-audience.js';
import { IdentityError } from '../identity/errors.js';
import type { Actor } from '../identity/actor.js';

export const limits = {
  post: {
    text: 5000,
    images: 10,
    videos: 3,
    media: 13,
    projects: 3,
    repositories: 3,
    articles: 1,
    polls: 1,
    achievements: 5,
    mentions: 10,
    tags: 5,
    previews: 1,
  },
  upload: {
    part: 9216,
    attempts: 3,
    leaseMinutes: 30,
    pixels: 32000000,
    alt: 500,
    images: [320, 640, 1280],
    videos: [360, 480, 720, 1080, 1440, 2160],
  },
  image: { bytes: 20_000_000, longEdge: 4096 },
  video: { bytes: 500_000_000, seconds: 600, longEdge: 3840, shortEdge: 2160 },
  comment: { text: 2000, mentions: 5, images: 2, snippets: 1, code: 5000, pins: 3 },
  poll: { question: 200, min: 2, max: 6, option: 80, days: [1, 3, 7, 14, 30], defaultDays: 7 },
  draft: {
    personal: [50, 5e9],
    office: [200, 20e9],
    employee: [20, 2e9],
    expirationDays: 60,
    warnDays: 7,
    warningRatio: 0.8,
    uploadHours: 24,
    quarantineDays: 30,
  },
  recoveryDays: 30,
  page: 10,
  weakPage: 5,
} as const;
export const visibility = z.enum(['Public', 'Connections', 'Followers', 'Only Me']);
export type Visibility = z.infer<typeof visibility>;
export const id = z
  .string()
  .uuid()
  .transform((x) => x.toLowerCase());
const text = z
  .string()
  .trim()
  .min(1)
  .refine((value) => {
    if (
      Array.from(value).length > limits.post.text ||
      value.includes(String.fromCharCode(0)) ||
      /[\uD800-\uDFFF]/u.test(value)
    )
      return false;
    const tags = value.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? [];
    const mentions = value.match(/(?:^|[^\p{L}\p{N}_])@[\p{L}\p{N}_.-]+/gu) ?? [];
    return (
      new Set(tags.map((t) => t.normalize('NFKC').toLowerCase())).size <= limits.post.tags &&
      mentions.length <= limits.post.mentions
    );
  });
const bounded = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .refine((x) => Array.from(x).length <= max && !x.includes(String.fromCharCode(0)));
export const pollInput = z
  .object({
    question: bounded(limits.poll.question),
    options: z
      .array(bounded(limits.poll.option))
      .min(limits.poll.min)
      .max(limits.poll.max)
      .refine((a) => new Set(a.map((x) => x.normalize('NFKC').toLowerCase())).size === a.length),
    days: z
      .number()
      .refine((n) => limits.poll.days.some((d) => d === n))
      .default(limits.poll.defaultDays),
    multiple: z.boolean().default(false),
  })
  .strict();
export const create = z
  .object({
    requestId: id,
    text: text.or(z.literal('')).default(''),
    visibility: visibility.or(z.literal('Office Members')),
    office: id.optional(),
    links: linkedInput.optional(),
    poll: pollInput.optional(),
    originalId: id.optional(),
    media: z.array(id).max(limits.post.media).optional(),
  })
  .strict()
  .refine(
    (x) =>
      !!(x.text || x.poll || x.media?.length || x.links?.length) &&
      !(x.poll && x.originalId) &&
      (x.office
        ? ['Public', 'Followers', 'Office Members'].includes(x.visibility)
        : x.visibility !== 'Office Members'),
  );
export type Publication = z.infer<typeof create>;
export const edit = z
  .object({ text: text.or(z.literal('')), media: z.array(id).max(limits.post.media).optional() })
  .strict();
export const visibilityChange = z
  .object({ visibility: visibility.or(z.literal('Office Members')) })
  .strict();
export const empty = z.object({}).strict();
export const page = z
  .object({
    cursor: z.string().max(80).optional(),
    weak: z.literal('1').optional(),
    stream: z.enum(['following', 'projects', 'for-you']).optional(),
    search: z.string().trim().max(200).optional(),
  })
  .strict();
export type Change =
  | { action: 'edit'; text: string; media?: string[] | undefined }
  | { action: 'visibility'; visibility: Row['visibility'] }
  | { action: 'archive' | 'delete' | 'restore' };
export function precondition(header: string | undefined) {
  if (!header) throw new IdentityError('PRECONDITION_REQUIRED');
  if (!/^(?:[1-9]\d{0,8}|"[1-9]\d{0,8}")$/.test(header))
    throw new IdentityError('VALIDATION_FAILED');
  return Number(header.replaceAll('"', ''));
}
export function personal(actor: Actor) {
  if (actor.kind === 'anonymous') throw new IdentityError('UNAUTHENTICATED');
  if (actor.kind !== 'active' || actor.intent !== 'USER') throw new IdentityError('FORBIDDEN');
  return actor.accountId;
}
// A future adapter must resolve these sets afresh, excluding blocked, restricted,
// unavailable and unknown authors. No client-supplied relationship claims.
export interface AudienceResolver {
  /** Required when `eligible` answers with `openAudience`. */
  readonly access?: AudienceAccess;
  eligible(viewer: string | null): Promise<{
    publicAuthors: string[];
    connections: string[];
    following: string[];
    offices: string[];
    followedOffices: string[];
    memberships: string[];
    /** Required: a snapshot that does not say who is blocked is refused. */
    blockedPeople: string[];
    blockedOffices: string[];
    status?: AccountAccess;
    denied?: FeedAction[];
    eligibleProjects?: string[];
    followedProjects?: string[];
    excludedRecommendationAuthors?: string[];
    revision?: string;
    validUntil?: number;
    /**
     * Anyone's Public content may be visible, so the lists start empty: people are authorized
     * as the request reads them, through `access` below.
     */
    openAudience?: boolean;
  }>;
}
export type Row = {
  id: string;
  author_id: string;
  author_kind: 'person' | 'office';
  body: string;
  downloads: boolean;
  comments: string;
  primary_kind: string;
  visibility: Visibility | 'Office Members';
  state: 'active' | 'archived' | 'deleted' | 'removed';
  version: number;
  content_version: number;
  created_at: Date;
  updated_at: Date;
  deleted_at: Date | null;
};
export function present(p: Row) {
  return {
    id: p.id,
    author: { kind: p.author_kind, id: p.author_id },
    text: p.body,
    kind: p.primary_kind,
    comments: p.comments,
    visibility: p.visibility,
    state: p.state,
    version: p.version,
    contentVersion: p.content_version,
    createdAt: p.created_at.toISOString(),
    updatedAt: p.updated_at.toISOString(),
  };
}
export function decode(cursor: string | undefined) {
  if (!cursor) return null;
  const date = new Date(cursor.slice(0, 24)),
    key = id.safeParse(cursor.slice(25));
  if (
    !key.success ||
    cursor[24] !== '_' ||
    !Number.isFinite(+date) ||
    date.toISOString() !== cursor.slice(0, 24) ||
    date.getUTCFullYear() < 1
  )
    throw new IdentityError('VALIDATION_FAILED');
  return { date, id: key.data };
}
