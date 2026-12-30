import { z } from 'zod';
import { id, limits, visibility } from './contracts.js';
const bounded = (max: number) =>
  z
    .string()
    .refine(
      (s) =>
        Array.from(s).length <= max &&
        !s.includes(String.fromCharCode(0)) &&
        !/[\uD800-\uDFFF]/u.test(s),
    );
const reference = z.strictObject({
  kind: z.enum(['project', 'repository', 'article', 'achievement']),
  id: bounded(128).refine((s) => !!s.trim()),
});
export const draftBody = z
  .strictObject({
    text: bounded(limits.post.text),
    tags: bounded(500),
    poll: z
      .strictObject({
        question: bounded(limits.poll.question),
        options: z.array(bounded(limits.poll.option)).max(limits.poll.max),
        multiple: z.boolean(),
        days: z.number().refine((n) => limits.poll.days.some((d) => d === n)),
      })
      .nullable(),
    audience: visibility.or(z.literal('Office Members')),
    responses: z.enum(['Everyone', 'Connections', 'Followers', 'Connections or followers', 'Off']),
    download: z.boolean(),
    links: z.array(reference).max(12),
    primary: bounded(145),
    missing: z.array(bounded(255)).max(limits.post.media),
    media: z.array(id).max(limits.post.media).default([]),
  })
  .refine((x) => {
    const unique = new Set(x.links.map((r) => r.kind + ':' + r.id));
    const tags = new Set(
      [...(x.text.match(/#[\p{L}\p{M}\p{N}_]+/gu) ?? []), ...x.tags.split(/[,\s]+/)]
        .map((v) => v.replace(/^#/, '').normalize('NFKC').toLowerCase())
        .filter(Boolean),
    );
    const mentions = x.text.match(/(?:^|[^\p{L}\p{N}_])@[\p{L}\p{N}_.-]+/gu) ?? [];
    return (
      tags.size <= limits.post.tags &&
      mentions.length <= limits.post.mentions &&
      unique.size === x.links.length &&
      ['project', 'repository', 'article', 'achievement'].every(
        (k, i) =>
          x.links.filter((r) => r.kind === k).length <=
          [
            limits.post.projects,
            limits.post.repositories,
            limits.post.articles,
            limits.post.achievements,
          ][i]!,
      ) &&
      new Set(x.media).size === x.media.length &&
      !!(
        x.text.trim() ||
        x.tags.trim() ||
        x.media.length ||
        x.missing.length ||
        x.links.length ||
        x.poll?.question.trim() ||
        x.poll?.options.some((o) => o.trim())
      )
    );
  });
export type DraftBody = z.infer<typeof draftBody>;
export const draftQuery = z.strictObject({
  office: id.optional(),
  search: bounded(200).optional(),
  order: z.enum(['newest', 'oldest']).default('newest'),
  cursor: z.string().max(80).optional(),
});
export const draftSave = z
  .strictObject({
    version: z.number().int().min(0),
    office: id.optional(),
    body: draftBody.optional(),
    transfer: id.optional(),
    parts: z.number().int().min(1).max(8).optional(),
  })
  .refine((x) => (x.body ? !x.transfer && !x.parts : !!x.transfer && !!x.parts));
export const draftAction = z.strictObject({
  version: z.number().int().positive(),
  action: z.enum(['keep', 'delete', 'publish', 'share', 'transfer']),
  confirmed: z.boolean().optional(),
  employee: id.optional(),
  office: id.optional(),
});
export const chunkInput = z.strictObject({
  transfer: id,
  part: z.number().int().min(0).max(7),
  body: z
    .string()
    .min(1)
    .refine(
      (s) =>
        Buffer.byteLength(s) <= 12000 &&
        !s.includes(String.fromCharCode(0)) &&
        !/[\uD800-\uDFFF]/u.test(s),
    ),
});
