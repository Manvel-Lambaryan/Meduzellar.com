import { deny, type Context, type Scope } from './operations.js';
import { canSeeIdentity } from './privacy.js';
import type { Sql } from './repository.js';

type Node = {
  id: string;
  parent_id: string | null;
  actor_id: string;
  actor_kind: string;
  hidden: boolean;
  depth: number;
};

export async function noticeThreads(
  sql: Sql,
  viewer: string | null,
  scope: Scope,
  ids: string[],
  postId: string | null = null,
) {
  if (!ids.length) return new Map<string, Node[]>();
  const rows = await sql.$queryRaw<(Node & { target: string })[]>`
    WITH RECURSIVE chain AS (
      SELECT m.id AS target,m.post_id,m.id,m.parent_id,m.actor_id,m.actor_kind,m.hidden,0 AS depth,ARRAY[m.id] AS seen
      FROM professional_network.feed_comment m
      WHERE (${postId}::uuid IS NULL OR m.post_id=${postId}::uuid) AND m.id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb))
      UNION ALL
      SELECT chain.target,m.post_id,m.id,m.parent_id,m.actor_id,m.actor_kind,m.hidden,chain.depth+1,chain.seen||m.id
      FROM chain JOIN professional_network.feed_comment m ON m.post_id=chain.post_id AND m.id=chain.parent_id
      WHERE chain.depth<63 AND NOT m.id=ANY(chain.seen)
    ) SELECT target,id,parent_id,actor_id,actor_kind,hidden,depth FROM chain ORDER BY target,depth DESC`;
  const result = new Map<string, Node[]>();
  for (const row of rows) {
    const list = result.get(row.target) ?? [];
    list.push(row);
    result.set(row.target, list);
  }
  for (const [key, chain] of result)
    if (
      chain[0]?.parent_id !== null ||
      chain.some((n) => n.hidden || !canSeeIdentity(viewer, scope, n.actor_id, n.actor_kind))
    )
      result.delete(key);
  return result;
}

export async function notificationThread(c: Context, id?: string) {
  if (!id) deny('NOT_FOUND');
  const key = id.toLowerCase();
  const chain = (await noticeThreads(c.sql, c.viewer, c.scope, [key], c.post.id)).get(key);
  if (!chain) deny('NOT_FOUND');
  const rows = await c.sql.$queryRaw<{ id: string; text: string }[]>`
    SELECT id,body AS text FROM professional_network.feed_comment WHERE post_id=${c.post.id}::uuid
    AND id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(chain.map((n) => n.id))}::jsonb))`;
  const texts = new Map(rows.map((r) => [r.id, r.text]));
  if (texts.size !== chain.length) deny('NOT_FOUND');
  return {
    items: chain.map((n) => ({
      id: n.id,
      text: texts.get(n.id)!,
      // Every node passed the identity check above, so naming its writer reveals nothing new.
      author: { kind: n.actor_kind, id: n.actor_id },
    })),
  };
}
