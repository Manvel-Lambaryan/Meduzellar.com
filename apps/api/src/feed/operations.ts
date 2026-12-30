import type { LinkedAccess } from './linked.js';
import { canSeeIdentity, ownsPost, deny } from './privacy.js';
import { z } from 'zod';
import { id, limits, pollInput, type AudienceResolver, type Row } from './contracts.js';
import { randomUUID } from 'node:crypto';
import type { Sql } from './repository.js';
export const kinds = ['LIKE', 'CELEBRATE', 'SUPPORT', 'LOVE', 'INSIGHTFUL', 'FUNNY'] as const;
const reaction = z.enum(kinds);
const target = id.optional();
const version = z.number().int().positive();
const content = {
  text: z
    .string()
    .trim()
    .default('')
    .refine(
      (t) =>
        Array.from(t).length <= limits.comment.text &&
        (t.match(/@[\p{L}\p{N}_.-]+/gu)?.length ?? 0) <= limits.comment.mentions,
    ),
  code: z
    .string()
    .refine((t) => Array.from(t).length <= limits.comment.code)
    .optional(),
  language: z
    .string()
    .regex(/^[\w.+#-]{1,32}$/)
    .optional(),
  images: z.array(id).max(limits.comment.images).default([]),
};
export const write = z
  .discriminatedUnion('action', [
    z.strictObject({
      action: z.literal('reaction'),
      officeId: target,
      commentId: target,
      kind: reaction.nullable().default('LIKE'),
    }),
    z.strictObject({ action: z.literal('comment'), requestId: id, parentId: target, ...content }),
    z.strictObject({ action: z.literal('edit'), commentId: id, version, ...content }),
    z.strictObject({
      action: z.literal('delete'),
      commentId: id,
      confirmation: z.string().length(64),
    }),
    z.strictObject({ action: z.literal('hide'), commentId: id, hidden: z.boolean() }),
    z.strictObject({
      action: z.literal('pins'),
      order: z.array(id).max(limits.comment.pins),
      previous: z.array(id).max(limits.comment.pins),
    }),
    z.strictObject({
      action: z.literal('permission'),
      version,
      mode: z.enum(['Everyone', 'Connections', 'Followers', 'Connections or followers', 'Off']),
    }),
    z.strictObject({ action: z.literal('repost'), enabled: z.boolean() }),
    z.strictObject({ action: z.literal('save'), enabled: z.boolean() }),
    z.strictObject({ action: z.literal('messenger'), recipient: id }),
    z.strictObject({
      action: z.literal('report'),
      commentId: id,
      reason: z.string().trim().min(1).max(500),
    }),
    z.strictObject({
      action: z.literal('vote'),
      choices: z.array(z.number().int().min(1).max(limits.poll.max)).max(limits.poll.max),
    }),
    z.strictObject({ action: z.literal('close') }),
    z.strictObject({
      action: z.literal('edit-poll'),
      version: z.number().int().positive(),
      poll: pollInput,
    }),
    z.strictObject({
      action: z.literal('pin-post'),
      version: z.number().int().positive(),
      enabled: z.boolean(),
    }),
  ])
  .superRefine((v, ctx) => {
    if (v.action === 'comment' || v.action === 'edit') {
      if (
        !(v.text || v.code?.trim() || v.images.length) ||
        (!v.code && v.language) ||
        new Set(v.images).size !== v.images.length ||
        /[\uD800-\uDFFF]/u.test(v.text + (v.code ?? '')) ||
        (v.text + (v.code ?? '')).includes(String.fromCharCode(0))
      )
        ctx.addIssue({ code: 'custom', message: 'Invalid comment' });
    }
  });
export const read = z.strictObject({
  action: z.enum([
    'summary',
    'reactors',
    'comments',
    'hidden',
    'comment',
    'thread',
    'notification-thread',
    'impact',
    'poll',
    'poll-results',
    'sharing',
    'permissions',
  ]),
  commentId: target,
  kind: reaction.optional(),
  sort: z.enum(['MOST_RELEVANT', 'MOST_RECENT', 'TOP']).optional(),
  cursor: z.string().max(180).optional(),
  size: z.enum(['3', '20']).optional(),
});
export type Query = z.infer<typeof read>;
export type Command = z.infer<typeof write>;
export type Scope = Awaited<ReturnType<AudienceResolver['eligible']>>;
export type Integrations = {
  linked?: LinkedAccess;
  officePost?: (
    employee: string,
    office: string,
    action: 'publish' | 'edit' | 'delete' | 'archive' | 'restore' | 'visibility',
    post?: string,
  ) => Promise<boolean>;
  // Requires current role, action, target access, reciprocal blocks and a private employee audit.
  officeReaction?: (
    employee: string,
    office: string,
    post: string,
    comment: string | null,
  ) => Promise<boolean>;
  profiles?: (
    viewer: string,
    ids: string[],
  ) => Promise<Map<string, { name: string; avatar?: string }>>;
  mentions?: (viewer: string, text: string) => Promise<string[]>;
  verifyImages?: (viewer: string, refs: string[], caps: typeof limits.image) => Promise<boolean>;
  saved?: {
    state: (viewer: string, post: string) => Promise<boolean>;
    set: (viewer: string, post: string, enabled: boolean) => Promise<boolean>;
  };
  report?: (viewer: string, comment: string, reason: string) => Promise<void>;
  messenger?: (viewer: string, post: string, recipient: string) => Promise<boolean>;
};
export type Context = {
  sql: Sql;
  post: Row;
  viewer: string | null;
  scope: Scope;
  ports: Integrations;
  recipientAccess?: (
    recipient: string,
    source: string,
    sourceKind: 'person' | 'office',
  ) => Promise<boolean>;
};
export { deny };
export function allowed(c: Context, id: string, kind = 'person') {
  return canSeeIdentity(c.viewer, c.scope, id, kind);
}
export function owns(c: Context) {
  return ownsPost(c.viewer, c.post);
}
export function page<T>(rows: T[], q: Query, key: (item: T) => string) {
  const start = q.cursor ? rows.findIndex((r) => key(r) === q.cursor) + 1 : 0;
  if (q.cursor && !start) deny('STATE_CONFLICT');
  const items = rows.slice(start, start + Number(q.size ?? 20));
  return { items, nextCursor: start + items.length < rows.length ? key(items.at(-1)!) : null };
}
export async function event(
  c: Context,
  kind: string,
  target: string | null,
  recipient: string | null,
  enabled = true,
  key = kind,
  sourceKind: 'person' | 'office' = 'person',
  prior?: { id: string; created_at: Date },
) {
  const eventKey = [c.post.id, target, c.viewer, key, recipient].join(':');
  if (!enabled) {
    await c.sql
      .$executeRaw`DELETE FROM professional_network.feed_event WHERE event_key=${eventKey}`;
    return;
  }
  if (!recipient || recipient === c.viewer || !id.safeParse(recipient).success) return;
  if (
    !c.viewer ||
    !c.recipientAccess ||
    !(await c.recipientAccess(recipient, c.viewer, sourceKind))
  )
    return;
  await c.sql
    .$executeRaw`INSERT INTO professional_network.feed_event(id,post_id,comment_id,kind,version,created_at,source_id,recipient_id,event_key)
 VALUES (${prior?.id ?? randomUUID()}::uuid,${c.post.id}::uuid,${target}::uuid,${kind},${c.post.version}::int,coalesce(${prior?.created_at.toISOString() ?? null}::timestamptz,now()),${c.viewer}::uuid,${recipient}::uuid,${eventKey}) ON CONFLICT(event_key) DO NOTHING`;
}

export async function postMentions(c: Context, text: string, editing = false) {
  const { viewer, ports, sql, post } = c;
  // An Office employee is never substituted for the public acting identity.
  if (!viewer || post.author_kind !== 'person' || (!editing && !ports.mentions)) return;
  const recipients = [...new Set((await ports.mentions?.(viewer, text)) ?? [])]
    .filter((recipient) => recipient !== viewer && id.safeParse(recipient).success)
    .slice(0, limits.post.mentions);
  const previous = await sql.$queryRaw<{ recipient_id: string }[]>`
    SELECT recipient_id FROM professional_network.feed_event WHERE post_id=${post.id}::uuid
    AND source_id=${viewer}::uuid AND comment_id IS NULL AND kind='mention'`;
  for (const row of previous)
    if (!recipients.includes(row.recipient_id))
      await event(c, 'mention', null, row.recipient_id, false);
  for (const recipient of recipients) await event(c, 'mention', null, recipient);
}
