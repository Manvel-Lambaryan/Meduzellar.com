import { z } from 'zod';
import { id } from './contracts.js';
const label = z.string().trim().min(1).max(100);
const instant = z.string().datetime({ offset: true });
export const types = [
  'text',
  'media',
  'project',
  'repository',
  'article',
  'poll',
  'achievement',
  'thoughts',
] as const;
export const views = ['recommended', 'latest', 'following', 'projects'] as const;
export const filters = z
  .strictObject({
    view: z.enum(views).default('recommended'),
    query: z.string().trim().max(200).default(''),
    sort: z.enum(['relevant', 'latest', 'reactions', 'discussed']).default('relevant'),
    types: z.array(z.enum(types)).max(types.length).default([]),
    authors: z.array(id).max(20).default([]),
    authorKinds: z
      .array(z.enum(['person', 'office']))
      .max(2)
      .default([]),
    formats: z
      .array(z.enum(['text', 'image', 'video', 'combined']))
      .max(4)
      .default([]),
    topics: z.array(label).max(12).default([]),
    technologies: z.array(label).max(12).default([]),
    languages: z
      .array(z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/))
      .max(8)
      .default([]),
    from: instant.optional(),
    to: instant.optional(),
  })
  .refine((x) => !x.from || !x.to || Date.parse(x.from) < Date.parse(x.to));
export const pageRequest = z.strictObject({
  filters,
  cursor: z.string().max(80).optional(),
  anchor: id.optional(),
  weak: z.boolean().default(false),
});
export const refreshRequest = z.strictObject({
  filters,
  since: instant,
  loaded: z.array(id).max(100).default([]),
});
export const control = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('preference'),
    kind: z.enum(['topic', 'type']),
    subject: label,
    weight: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  }),
  z.strictObject({ action: z.literal('reset') }),
  z.strictObject({
    action: z.literal('feedback'),
    kind: z.enum(['hide', 'less', 'more', 'uninterested']),
    post: id,
    request: id,
  }),
  z.strictObject({ action: z.literal('undo'), request: id }),
  z.strictObject({ action: z.literal('search'), term: z.string().trim().min(1).max(200) }),
  z.strictObject({ action: z.literal('forget'), term: z.string().trim().min(1).max(200) }),
  z.strictObject({ action: z.literal('clear-history') }),
  z.strictObject({ action: z.literal('history'), enabled: z.boolean() }),
]);
export type Filters = z.infer<typeof filters>;
export type Control = z.infer<typeof control>;
