import { randomUUID } from 'node:crypto';
import {
  allowed,
  deny,
  event,
  kinds,
  owns,
  type Context,
  type Command,
  type Query,
} from './operations.js';
import { id, type Row } from './contracts.js';
type Reaction = { actor_id: string; actor_kind: string; kind: string; created_at: Date };
export async function reactions(
  c: Context,
  op: Query | Extract<Command, { action: 'reaction' }>,
  target?: { id: string; actor_id: string; actor_kind: string },
) {
  const { sql, post, viewer } = c;
  const office = op.action === 'reaction' ? op.officeId : undefined;
  const actorKind = office ? 'office' : 'person',
    actorId = office ?? viewer;
  if (op.action === 'reaction') {
    if (
      office &&
      (!viewer ||
        !c.scope.offices.includes(office) ||
        (await c.ports.officeReaction?.(viewer, office, post.id, target?.id ?? null)) !== true)
    )
      deny();
    const owner = target?.actor_id ?? post.author_id;
    if (!viewer || ((target?.actor_kind ?? post.author_kind) === actorKind && actorId === owner))
      deny();
    const value = op.kind ? op.kind[0] + op.kind.slice(1).toLowerCase() : null;
    let contribution: number;
    if (target) {
      if (value) {
        contribution =
          await sql.$executeRaw`INSERT INTO professional_network.feed_comment_reaction VALUES (${target.id}::uuid,${actorKind},${actorId}::uuid,${value},clock_timestamp()) ON CONFLICT(comment_id,actor_kind,actor_id) DO NOTHING`;
        if (!contribution)
          await sql.$executeRaw`UPDATE professional_network.feed_comment_reaction SET kind=${value} WHERE comment_id=${target.id}::uuid AND actor_kind=${actorKind} AND actor_id=${actorId}::uuid AND kind<>${value}`;
      } else
        contribution =
          await sql.$executeRaw`DELETE FROM professional_network.feed_comment_reaction WHERE comment_id=${target.id}::uuid AND actor_kind=${actorKind} AND actor_id=${actorId}::uuid`;
    } else if (value) {
      contribution =
        await sql.$executeRaw`INSERT INTO professional_network.feed_post_reaction VALUES (${post.id}::uuid,${actorKind},${actorId}::uuid,${value},clock_timestamp()) ON CONFLICT(post_id,actor_kind,actor_id) DO NOTHING`;
      if (!contribution)
        await sql.$executeRaw`UPDATE professional_network.feed_post_reaction SET kind=${value} WHERE post_id=${post.id}::uuid AND actor_kind=${actorKind} AND actor_id=${actorId}::uuid AND kind<>${value}`;
    } else
      contribution =
        await sql.$executeRaw`DELETE FROM professional_network.feed_post_reaction WHERE post_id=${post.id}::uuid AND actor_kind=${actorKind} AND actor_id=${actorId}::uuid`;
    if (contribution && (target?.actor_kind ?? post.author_kind) === 'person')
      await event(
        office ? { ...c, viewer: office } : c,
        target ? 'comment-reaction' : 'post-reaction',
        target?.id ?? null,
        owner,
        !!value,
        actorKind + (target ? '-comment-reaction' : '-post-reaction'),
        actorKind,
      );
  }
  // Filter actors before aggregation and pagination. Only the authorized profile page
  // reaches the profile adapter, and private aggregate rows never leave the database.
  const profilesAllowed = JSON.stringify(c.scope.publicAuthors),
    offices = JSON.stringify(c.scope.offices);
  const ref = target?.id ?? post.id;
  if (op.action !== 'reactors') {
    const groups = await sql.$queryRaw<{ kind: string; n: number; mine: boolean }[]>`
 WITH reactions AS (
 SELECT actor_kind,actor_id,kind FROM professional_network.feed_post_reaction WHERE ${!target}::boolean AND post_id=${ref}::uuid
 UNION ALL
 SELECT actor_kind,actor_id,kind FROM professional_network.feed_comment_reaction WHERE ${!!target}::boolean AND comment_id=${ref}::uuid
 )
 SELECT upper(kind) AS kind,count(*)::int AS n,coalesce(bool_or(actor_kind=${actorKind} AND actor_id=${actorId}::uuid),false) AS mine FROM reactions
 WHERE (actor_kind='person' AND (actor_id=${viewer}::uuid OR ${profilesAllowed}::jsonb ? actor_id::text))
 OR (actor_kind='office' AND ${offices}::jsonb ? actor_id::text) GROUP BY kind`;
    const counts = Object.fromEntries(
      kinds.map((k) => [k, groups.find((g) => g.kind === k)?.n ?? 0]),
    );
    return {
      total: groups.reduce((n, g) => n + g.n, 0),
      counts,
      top: kinds
        .filter((k) => counts[k])
        .sort((a, b) => counts[b]! - counts[a]!)
        .slice(0, 3),
      mine: groups.find((g) => g.mine)?.kind ?? null,
    };
  }
  if (!viewer) deny();
  const size = Number(op.size ?? 20);
  const cursor = op.cursor?.split('_');
  if (
    cursor &&
    (cursor.length !== 3 ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cursor[0]!) ||
      !Number.isFinite(Date.parse(cursor[0]!)) ||
      new Date(cursor[0]!).toISOString() !== cursor[0] ||
      cursor[0]!.startsWith('0000') ||
      !['person', 'office'].includes(cursor[1]!) ||
      !id.safeParse(cursor[2]).success)
  )
    deny('VALIDATION_FAILED');
  const rows = await sql.$queryRaw<Reaction[]>`
 WITH reactions AS (
 SELECT actor_kind,actor_id,kind,created_at FROM professional_network.feed_post_reaction WHERE ${!target}::boolean AND post_id=${ref}::uuid
 UNION ALL
 SELECT actor_kind,actor_id,kind,created_at FROM professional_network.feed_comment_reaction WHERE ${!!target}::boolean AND comment_id=${ref}::uuid
 )
 SELECT actor_kind,actor_id,upper(kind) AS kind,created_at FROM reactions WHERE
 ((actor_kind='person' AND (actor_id=${viewer}::uuid OR ${profilesAllowed}::jsonb ? actor_id::text)) OR (actor_kind='office' AND ${offices}::jsonb ? actor_id::text))
 AND (${op.kind ?? null}::text IS NULL OR upper(kind)=${op.kind ?? null}::text)
 AND (${!cursor}::boolean OR (created_at,actor_kind,actor_id)<(${cursor?.[0] ?? null}::timestamptz,${cursor?.[1] ?? null}::text,${cursor?.[2] ?? null}::uuid))
 ORDER BY created_at DESC,actor_kind DESC,actor_id DESC LIMIT ${size + 1}`;
  const last = rows[size - 1];
  const result = {
    items: rows.slice(0, size),
    nextCursor:
      last && rows.length > size
        ? [last.created_at.toISOString(), last.actor_kind, last.actor_id].join('_')
        : null,
  };
  const profiles = await c.ports.profiles?.(
    viewer,
    result.items.filter((r) => r.actor_kind === 'person').map((r) => r.actor_id),
  );
  return {
    ...result,
    items: result.items.map((r) => {
      const profile = r.actor_kind === 'person' ? profiles?.get(r.actor_id) : undefined;
      return {
        actor: { kind: r.actor_kind, id: r.actor_id },
        kind: r.kind,
        ...(profile ? { name: profile.name, avatar: profile.avatar } : {}),
      };
    }),
  };
}
export async function repost(c: Context, wrapper: Row | null, enabled: boolean) {
  const { post, sql, viewer } = c;
  if (!viewer || post.visibility !== 'Public' || (!wrapper && owns(c))) deny();
  const changed = enabled
    ? await sql.$executeRaw`INSERT INTO professional_network.feed_repost(id,post_id,actor_kind,actor_id,kind,wrapper_id,created_at) VALUES(${randomUUID()}::uuid,${post.id}::uuid,'person',${viewer}::uuid,${wrapper ? 'thoughts' : 'simple'},${wrapper?.id ?? null}::uuid,clock_timestamp()) ON CONFLICT DO NOTHING`
    : await sql.$executeRaw`DELETE FROM professional_network.feed_repost WHERE post_id=${post.id}::uuid AND actor_kind='person' AND actor_id=${viewer}::uuid AND kind='simple'`;
  const kind = wrapper ? 'thoughts' : 'repost';
  if (changed && post.author_kind === 'person' && (!wrapper || wrapper.visibility === 'Public'))
    await event(c, kind, null, post.author_id, enabled, wrapper?.id ?? kind);
  return { reposted: enabled };
}
export async function totals(c: Context) {
  const [visible] = await c.sql.$queryRaw<{ n: number }[]>`
 WITH RECURSIVE hidden(id) AS (
 SELECT id FROM professional_network.feed_comment WHERE post_id=${c.post.id}::uuid AND hidden
 UNION
 SELECT child.id FROM professional_network.feed_comment child JOIN hidden ON child.parent_id=hidden.id WHERE child.post_id=${c.post.id}::uuid
 )
 SELECT count(*)::int n FROM professional_network.feed_comment m WHERE post_id=${c.post.id}::uuid AND NOT EXISTS(SELECT FROM hidden WHERE hidden.id=m.id)
 AND ((actor_kind='person' AND (actor_id=${c.viewer}::uuid OR ${JSON.stringify(c.scope.publicAuthors)}::jsonb ? actor_id::text))
 OR (actor_kind='office' AND ${JSON.stringify(c.scope.offices)}::jsonb ? actor_id::text))`;
  const comments = visible!.n;
  const { viewer, post, sql, scope } = c;
  const rows = await sql.$queryRaw<
    {
      actor_kind: string;
      actor_id: string;
      kind: string;
      visibility: string | null;
      state: string | null;
    }[]
  >`SELECT r.actor_kind,r.actor_id,r.kind,p.visibility,p.state FROM professional_network.feed_repost r LEFT JOIN professional_network.feed_post p ON p.id=r.wrapper_id WHERE r.post_id=${post.id}::uuid`;
  const shown = rows.filter(
    (r) =>
      post.visibility === 'Public' &&
      allowed(c, r.actor_id, r.actor_kind) &&
      (r.kind === 'simple' ||
        (r.state === 'active' &&
          (r.visibility === 'Public' ||
            (viewer &&
              (r.actor_id === viewer ||
                (r.visibility === 'Connections' && scope.connections.includes(r.actor_id)) ||
                (r.visibility === 'Followers' && scope.following.includes(r.actor_id))))))),
  );
  return {
    comments,
    reactions: await reactions(c, { action: 'summary' }),
    reposts: shown.length,
    reposted: shown.some(
      (x) => x.actor_kind === 'person' && x.actor_id === viewer && x.kind === 'simple',
    ),
    saved: viewer && c.ports.saved ? await c.ports.saved.state(viewer, post.id) : null,
  };
}
