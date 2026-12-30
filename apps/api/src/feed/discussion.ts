import { canComment } from './privacy.js';
import { createHash } from 'node:crypto';
import { id as eventRecipient, limits } from './contracts.js';
import {
  allowed,
  deny,
  event,
  owns,
  page,
  type Context,
  type Command,
  type Query,
} from './operations.js';
import { reactions, totals } from './engagement.js';

type Comment = {
  id: string;
  actor_kind: string;
  actor_id: string;
  parent_id: string | null;
  body: string;
  code: string | null;
  language: string | null;
  created_at: Date;
  version: number;
  hidden: boolean;
  pin: number | null;
  images: string[];
};
export async function discussion(c: Context, op: Query | Command) {
  const { sql, post, viewer, ports } = c;
  if (op.action === 'summary' && !op.commentId) return totals(c);
  const rows = await sql.$queryRaw<
    Comment[]
  >`SELECT m.*,coalesce(a.images,ARRAY[]::uuid[]) images FROM professional_network.feed_comment m LEFT JOIN
 (SELECT comment_id,array_agg(ref ORDER BY position) images FROM professional_network.feed_comment_image WHERE comment_id IN (SELECT id FROM professional_network.feed_comment WHERE post_id=${post.id}::uuid) GROUP BY comment_id) a ON a.comment_id=m.id WHERE m.post_id=${post.id}::uuid ORDER BY m.created_at,m.id`;
  const byId = new Map(rows.map((r) => [r.id, r]));
  const children = new Map<string, Comment[]>();
  for (const r of rows)
    if (r.parent_id) {
      const list = children.get(r.parent_id) ?? [];
      list.push(r);
      children.set(r.parent_id, list);
    }
  function tree(root: Comment) {
    const nodes = new Set([root]);
    for (const node of nodes) for (const child of children.get(node.id) ?? []) nodes.add(child);
    return [...nodes];
  }
  const hidden = new Set<string>();
  for (const r of rows) if (r.hidden) hidden.add(r.id);
  for (const key of hidden) for (const child of children.get(key) ?? []) hidden.add(child.id);
  const own = (r: Comment) => r.actor_kind === 'person' && r.actor_id === viewer;
  const accessible = (r: Comment) => allowed(c, r.actor_id, r.actor_kind);
  const visible = (r: Comment) => accessible(r) && !hidden.has(r.id);
  const shown = rows.filter(visible);
  const owner = owns(c);
  const id = 'commentId' in op ? op.commentId : undefined;
  const target = id ? byId.get(id) : undefined;
  const manage =
    op.action === 'hide' ||
    op.action === 'impact' ||
    op.action === 'delete' ||
    (op.action === 'comment' && !('requestId' in op));
  if (
    id &&
    (!target || !accessible(target) || (hidden.has(id) && !(manage && (owner || own(target)))))
  )
    deny('NOT_FOUND');
  if (op.action === 'sharing' && target)
    return {
      link: '/network?comment=' + target.id + '#' + post.id,
      external: post.visibility === 'Public',
      messenger: false,
    };
  if (op.action === 'reaction' || op.action === 'reactors') return reactions(c, op, target);
  if (op.action === 'summary') return reactions(c, op, target);
  if (op.action === 'impact' || op.action === 'delete') {
    if (!target || (!owner && !own(target))) deny();
    const nodes = tree(target);
    if (nodes.some((n) => !accessible(n) || (hidden.has(n.id) && !owner && !own(n)))) deny();
    const confirmation = createHash('sha256')
      .update(
        JSON.stringify([post.id, viewer, nodes.map((n) => [n.id, n.version, n.hidden, n.pin])]),
      )
      .digest('hex');
    if (op.action === 'impact')
      return { affected: nodes.length, descendants: nodes.length - 1, confirmation };
    if (!('confirmation' in op) || op.confirmation !== confirmation) deny('STATE_CONFLICT');
    await sql.$executeRaw`DELETE FROM professional_network.feed_comment WHERE id=${target.id}::uuid AND post_id=${post.id}::uuid`;
    return { deleted: nodes.length, total: shown.length - nodes.filter(visible).length };
  }
  if (op.action === 'pins') {
    if (!owner) deny();
    const current = rows
      .filter((r) => r.pin)
      .sort((a, b) => a.pin! - b.pin!)
      .map((r) => r.id);
    if (JSON.stringify(current) !== JSON.stringify(op.previous)) deny('STATE_CONFLICT');
    if (
      new Set(op.order).size !== op.order.length ||
      op.order.some((key) => {
        const n = byId.get(key);
        return !n || !visible(n) || n.parent_id !== null;
      })
    )
      deny('VALIDATION_FAILED');
    await sql.$executeRaw`UPDATE professional_network.feed_comment SET pin=NULL WHERE post_id=${post.id}::uuid AND pin IS NOT NULL`;
    for (const [i, key] of op.order.entries()) {
      await sql.$executeRaw`UPDATE professional_network.feed_comment SET pin=${i + 1}::int WHERE id=${key}::uuid`;
      if (!current.includes(key)) await event(c, 'pin', key, byId.get(key)!.actor_id);
    }
    for (const key of current)
      if (!op.order.includes(key)) await event(c, 'pin', key, byId.get(key)!.actor_id, false);
    return { pins: op.order };
  }
  if (op.action === 'hide') {
    if (!owner || !target) deny();
    await sql.$executeRaw`UPDATE professional_network.feed_comment SET hidden=${op.hidden},pin=CASE WHEN ${op.hidden} THEN NULL ELSE pin END WHERE id=${target.id}::uuid`;
    if (op.hidden) await event(c, 'pin', target.id, target.actor_id, false);
    return { hidden: op.hidden };
  }
  if (op.action === 'report') {
    if (!target || own(target) || !viewer) deny();
    if (!ports.report) deny('DEPENDENCY_UNAVAILABLE');
    await ports.report(viewer, target.id, op.reason);
    return { reported: true };
  }
  if (op.action === 'edit' || (op.action === 'comment' && 'requestId' in op)) {
    if (!viewer) deny();
    const editing = op.action === 'edit';
    if (editing && (!target || !own(target))) deny();
    if (!editing && !canComment(c.scope, c.post)) deny();
    const key = editing ? op.commentId : op.requestId;
    const parentId = editing ? target!.parent_id : op.parentId;
    const parent = parentId ? byId.get(parentId) : undefined;
    if (parentId && (!parent || !visible(parent))) deny('NOT_FOUND');
    if (op.images.length && !(await ports.verifyImages?.(viewer, op.images, limits.image)))
      deny('DEPENDENCY_UNAVAILABLE');
    if (editing) {
      if (op.version !== target!.version) deny('STATE_CONFLICT');
      await sql.$executeRaw`UPDATE professional_network.feed_comment SET body=${op.text},code=${op.code ?? null},language=${op.language ?? null},version=version+1,updated_at=clock_timestamp() WHERE id=${key}::uuid`;
      await sql.$executeRaw`DELETE FROM professional_network.feed_comment_image WHERE comment_id=${key}::uuid`;
      await sql.$executeRaw`DELETE FROM professional_network.feed_translation WHERE comment_id=${key}::uuid`;
    } else {
      // Keep a receipt after cascading comment deletion so a delayed retry cannot recreate it.
      const claimed =
        await sql.$executeRaw`INSERT INTO professional_network.feed_request(actor_kind,actor_id,request_id,fingerprint,post_id,version,created_at)
 VALUES('person',${viewer}::uuid,${key}::uuid,'comment',${post.id}::uuid,1,now()) ON CONFLICT DO NOTHING`;
      if (!claimed && !byId.has(key)) deny('STATE_CONFLICT');
      const inserted =
        await sql.$executeRaw`INSERT INTO professional_network.feed_comment(id,post_id,parent_id,actor_kind,actor_id,body,code,language,hidden,version,created_at,updated_at)
 VALUES(${key}::uuid,${post.id}::uuid,${parentId ?? null}::uuid,'person',${viewer}::uuid,${op.text},${op.code ?? null},${op.language ?? null},false,1,clock_timestamp(),clock_timestamp()) ON CONFLICT(id) DO NOTHING`;
      if (!inserted) {
        const prior = byId.get(key);
        if (
          !prior ||
          !own(prior) ||
          !visible(prior) ||
          prior.body !== op.text ||
          prior.code !== (op.code ?? null) ||
          prior.language !== (op.language ?? null) ||
          prior.parent_id !== (parentId ?? null) ||
          JSON.stringify(prior.images) !== JSON.stringify(op.images)
        )
          deny('STATE_CONFLICT');
        return { id: key, version: prior.version };
      }
    }
    for (const [i, ref] of op.images.entries())
      await sql.$executeRaw`INSERT INTO professional_network.feed_comment_image VALUES (${key}::uuid,${i + 1}::int,${ref}::uuid)`;
    const recipients = new Map<string, string>();
    if (post.author_kind === 'person') recipients.set(post.author_id, 'comment');
    if (parent?.actor_kind === 'person') recipients.set(parent.actor_id, 'reply');
    const prior = new Map<string, { id: string; kind: string; created_at: Date }>();
    if (editing) {
      const rows = await sql.$queryRaw<
        { id: string; kind: string; created_at: Date; recipient_id: string }[]
      >`
        SELECT id,kind,created_at,recipient_id FROM professional_network.feed_event
        WHERE comment_id=${key}::uuid AND source_id=${viewer}::uuid AND kind IN ('mention','reply','comment')`;
      for (const row of rows) prior.set(row.recipient_id, row);
    }
    const mentioned = ports.mentions
      ? [...new Set(await ports.mentions(viewer, op.text))]
          .filter((recipient) => eventRecipient.safeParse(recipient).success)
          .slice(0, limits.comment.mentions)
      : [];
    for (const recipient of mentioned)
      if (allowed(c, recipient)) recipients.set(recipient, 'mention');
    for (const [recipient, old] of prior) {
      if (recipients.get(recipient) !== old.kind)
        await event(c, old.kind, key, recipient, false, 'discussion');
    }
    for (const [recipient, kind] of recipients) {
      const old = prior.get(recipient);
      if (old?.kind === kind || (editing && !old && kind !== 'mention')) continue;
      await event(c, kind, key, recipient, true, 'discussion', 'person', old);
    }
    return { id: key, version: editing ? op.version + 1 : 1 };
  }
  const counts = new Map<string, number>();
  const grouped = await sql.$queryRaw<
    { comment_id: string; n: number }[]
  >`SELECT r.comment_id,count(*)::int n FROM professional_network.feed_comment_reaction r JOIN professional_network.feed_comment m ON m.id=r.comment_id WHERE m.post_id=${post.id}::uuid AND ((r.actor_kind='person' AND (r.actor_id=${viewer}::uuid OR ${JSON.stringify(c.scope.publicAuthors)}::jsonb ? r.actor_id::text)) OR (r.actor_kind='office' AND ${JSON.stringify(c.scope.offices)}::jsonb ? r.actor_id::text)) GROUP BY r.comment_id`;
  for (const r of grouped) counts.set(r.comment_id, r.n);
  const render = (r: Comment) => {
    const parent = r.parent_id ? byId.get(r.parent_id) : undefined;
    const linked = parent && visible(parent);
    return {
      id: r.id,
      author: { id: r.actor_id, kind: r.actor_kind },
      text: r.body,
      code: r.code,
      language: r.language,
      images: r.images,
      hidden: hidden.has(r.id),
      pin: r.pin,
      version: r.version,
      createdAt: r.created_at.toISOString(),
      reactions: counts.get(r.id) ?? 0,
      parentId: linked ? parent.id : null,
      unavailableParent: !!parent && !linked,
      replyTo: linked ? parent.actor_id : null,
      level: r.parent_id ? 1 : 0,
    };
  };
  if (op.action === 'comment' || op.action === 'thread') {
    if (!target) deny('NOT_FOUND');
    if (op.action === 'comment') return render(target);
    const ancestors: Comment[] = [];
    let node: Comment | undefined = target;
    const visited = new Set<string>();
    while (node && !visited.has(node.id)) {
      visited.add(node.id);
      if (visible(node)) ancestors.unshift(node);
      node = node.parent_id ? byId.get(node.parent_id) : undefined;
    }
    return { items: ancestors.map(render) };
  }
  if (op.action !== 'comments' && op.action !== 'hidden') deny('VALIDATION_FAILED');
  if (op.action === 'hidden' && !viewer) deny();
  const shownIds = new Set(shown.map((r) => r.id));
  const list =
    op.action === 'hidden'
      ? rows.filter((r) => hidden.has(r.id) && accessible(r) && (owner || own(r)))
      : shown.filter((r) =>
          target ? r.parent_id === target.id : !r.parent_id || !shownIds.has(r.parent_id),
        );
  if (!target && op.action === 'comments') {
    const score = (r: Comment) =>
      (counts.get(r.id) ?? 0) +
      (op.sort === 'TOP' ? 0 : (children.get(r.id)?.filter(visible).length ?? 0));
    list.sort(
      (a, b) =>
        (a.pin ?? 4) - (b.pin ?? 4) ||
        (op.sort === 'MOST_RECENT' ? 0 : score(b) - score(a)) ||
        +b.created_at - +a.created_at ||
        b.id.localeCompare(a.id),
    );
  }
  const result = page(list, op, (r) => r.id);
  return { ...result, total: shown.length, items: result.items.map(render) };
}
