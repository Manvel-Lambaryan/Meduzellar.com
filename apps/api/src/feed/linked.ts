import { z } from 'zod';
import type { Row } from './contracts.js';
import type { Sql } from './repository.js';
import { deny } from './privacy.js';
const kinds = ['project', 'repository', 'article', 'achievement'] as const;
const caps = { project: 3, repository: 3, article: 1, achievement: 5 };
export const linkedInput = z
  .array(
    z.strictObject({
      kind: z.enum(kinds),
      id: z
        .string()
        .min(1)
        .max(128)
        .regex(/^[a-zA-Z0-9_-]+$/),
    }),
  )
  .max(12)
  .refine(
    (values) =>
      new Set(values.map(key)).size === values.length &&
      kinds.every((k) => values.filter((v) => v.kind === k).length <= caps[k]),
  );
export type LinkRef = { kind: (typeof kinds)[number]; id: string };
type Association = { post: string; ref: LinkRef };
export interface LinkedAccess {
  // Verify existence, permission to associate, and the destination audience.
  permits(actor: string, visibility: Row['visibility'], refs: readonly LinkRef[]): Promise<boolean>;
  // Return only safe viewer-authorized display fields. Map keys pair post and ref.
  display(
    viewer: string | null,
    associations: readonly Association[],
  ): Promise<ReadonlyMap<string, { title: string }>>;
}
function key(ref: LinkRef) {
  return ref.kind + ':' + ref.id;
}
export async function readLinked(sql: Sql, posts: string[]) {
  if (!posts.length) return [];
  const rows = await sql.$queryRaw<{ post_id: string; kind: LinkRef['kind']; ref: string }[]>`
  SELECT post_id,kind,ref FROM professional_network.feed_item
  WHERE post_id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(posts)}::jsonb))
    AND kind IN ('project','repository','article','achievement') ORDER BY post_id,position`;
  return rows.map((r) => ({ post: r.post_id, ref: { kind: r.kind, id: r.ref } }));
}
export async function verifyLinks(
  port: LinkedAccess | undefined,
  actor: string,
  visibility: Row['visibility'],
  refs: LinkRef[],
) {
  if (!refs.length) return;
  if (!port) deny('DEPENDENCY_UNAVAILABLE');
  if (!(await port.permits(actor, visibility, refs))) deny();
}
export async function showLinked(
  port: LinkedAccess | undefined,
  viewer: string | null,
  associations: Association[],
) {
  const allowed =
    port && associations.length ? await port.display(viewer, associations) : undefined;
  const result = new Map<
    string,
    ({ available: false } | { available: true; kind: LinkRef['kind']; id: string; title: string })[]
  >();
  for (const entry of associations) {
    const list = result.get(entry.post) ?? [],
      meta = allowed?.get(entry.post + ':' + key(entry.ref));
    list.push(meta ? { available: true, ...entry.ref, title: meta.title } : { available: false });
    result.set(entry.post, list);
  }
  return result;
}
