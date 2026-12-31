import { recheckRequestActor, scopeSnapshot } from './privacy.js';
import { openAudienceOf } from './open-audience.js';
import { id, personal } from './contracts.js';
import { createHash } from 'node:crypto';
import type { Actor } from '../identity/actor.js';
import type { FeedRepository, Posts } from './repository.js';
import type { FeedService } from './service.js';
import type { Scope } from './privacy.js';
import { noticeThreads } from './notification-thread.js';
import { readLinked, showLinked, type LinkedAccess } from './linked.js';

const day = 86_400_000;
const retention = 90 * day;
const batchSize = 100;
const batchesPerSegment = 10;
const templates = {
  'post-reaction': 'reaction',
  'comment-reaction': 'reaction',
  comment: 'comment',
  reply: 'reply',
  mention: 'mention',
  repost: 'repost',
  thoughts: 'repost',
  pin: 'pin',
  'poll-deadline': 'poll',
  'poll-closed': 'poll',
} as const;
type EventKind = keyof typeof templates;
type Category = (typeof templates)[EventKind] | 'draft';
const priority: Record<Category, number> = {
  reaction: 0,
  comment: 1,
  reply: 2,
  mention: 3,
  repost: 0,
  pin: 0,
  poll: 0,
  draft: 0,
};

export type NotificationSource =
  { kind: 'post'; id: string } | { kind: 'draft'; id: string; version: number };
export type Notice = {
  key: string;
  action: string;
  object: string;
  actor: string | null;
  actorKind: 'person' | 'office' | null;
  kind: Category;
  at: number;
  target: { post: string; comment: string | null } | null;
  href?: string;
  template?: 'poll-author' | 'poll-participant';
  source?: NotificationSource;
};
type Cursor = { at: string; id: string; version?: number };
export type Candidate = { source: NotificationSource; recipient: string; cursor: Cursor };
type EventRow = {
  id: string;
  post_id: string;
  comment_id: string | null;
  kind: EventKind;
  source_id: string | null;
  event_key: string | null;
  created_at: Date;
  recipient: string;
  poll_author: boolean | null;
};

const isId = (value: unknown): value is string => id.safeParse(value).success;
function wrapperKey(row: EventRow) {
  return row.kind === 'thoughts' ? row.event_key?.split(':')[3] : undefined;
}

function stamp(scope: Scope | null) {
  if (!scope) return null;
  return createHash('sha256')
    .update(JSON.stringify(scopeSnapshot(scope)))
    .digest('hex');
}

class ProjectionError extends Error {
  constructor(readonly status: 'stale' | 'unavailable' | 'continuation') {
    super(status);
  }
}

export class FeedNotifications {
  constructor(
    private readonly repo: Pick<FeedRepository, 'transaction'>,
    private readonly feed: Pick<FeedService, 'notificationScope'>,
    private readonly linked?: LinkedAccess,
  ) {}

  // Internal source scan. Start a fresh scan after reaching the end so a late
  // commit or interrupted scan can be rediscovered. The shared sink deduplicates.
  async candidates(kind: NotificationSource['kind'], after?: Cursor) {
    return this.repo.transaction(async ({ sql }) => {
      if (kind === 'post') {
        const rows = await sql.$queryRaw<Pick<EventRow, 'id' | 'created_at' | 'recipient'>[]>`
          SELECT e.id,e.created_at,coalesce(e.recipient_id,p.author_id) AS recipient
          FROM professional_network.feed_event e JOIN professional_network.feed_post p ON p.id=e.post_id
          WHERE e.processed_at IS NULL AND e.created_at>now()-interval '90 days' AND e.created_at<=now()
            AND (e.recipient_id IS NOT NULL OR (e.kind IN ('poll-deadline','poll-closed') AND p.author_kind='person'))
            AND (${after?.at ?? null}::timestamptz IS NULL OR (e.created_at,e.id)>(${after?.at ?? null}::timestamptz,${after?.id ?? null}::uuid))
          ORDER BY e.created_at,e.id LIMIT ${batchSize}::int`;
        return rows.map((row): Candidate => ({
          source: { kind, id: row.id },
          recipient: row.recipient,
          cursor: { at: row.created_at.toISOString(), id: row.id },
        }));
      }
      const rows = await sql.$queryRaw<
        { draft_id: string; at: Date; version: number; actor_id: string }[]
      >`
        SELECT e.draft_id,e.at,e.version,d.actor_id FROM professional_network.feed_draft_event e
        JOIN professional_network.feed_draft d ON d.id=e.draft_id AND d.version=e.version
        WHERE e.kind='expiration-warning' AND d.actor_kind='person' AND d.disposition='active'
          AND d.published_id IS NULL AND d.expires_at>now() AND d.warned_at IS NOT NULL
          AND (${after?.at ?? null}::timestamptz IS NULL OR (e.at,e.draft_id,e.version)>(${after?.at ?? null}::timestamptz,${after?.id ?? null}::uuid,${after?.version ?? 0}::int))
        ORDER BY e.at,e.draft_id,e.version LIMIT ${batchSize}::int`;
      return rows.map((row): Candidate => ({
        source: { kind, id: row.draft_id, version: row.version },
        recipient: row.actor_id,
        cursor: { at: row.at.toISOString(), id: row.draft_id, version: row.version },
      }));
    });
  }

  async pollCompletions(after?: Cursor) {
    return this.repo.transaction(async ({ sql }) => {
      const rows = await sql.$queryRaw<{ id: string; created_at: Date }[]>`
        SELECT e.id,e.created_at FROM professional_network.feed_event e
        JOIN professional_network.feed_poll b ON b.post_id=e.post_id
        JOIN professional_network.feed_post p ON p.id=e.post_id
        WHERE p.state='active' AND e.processed_at IS NULL AND e.created_at>now()-interval '90 days'
          AND e.created_at<=now() AND ((e.kind='poll-deadline' AND b.closed_at IS NULL AND b.deadline<=now())
            OR (e.kind='poll-closed' AND b.closed_at IS NOT NULL))
          AND (${after?.at ?? null}::timestamptz IS NULL OR (e.created_at,e.id)>(${after?.at ?? null}::timestamptz,${after?.id ?? null}::uuid))
        ORDER BY e.created_at,e.id LIMIT ${batchSize}::int`;
      return rows.map((row) => ({
        source: { kind: 'post' as const, id: row.id },
        cursor: { at: row.created_at.toISOString(), id: row.id },
      }));
    });
  }

  // Routing addresses stay within the trusted worker. Revalidate each candidate
  // with prepare() before delivery, including current identity and audience.
  async pollRecipients(source: NotificationSource, after?: string) {
    if (source.kind !== 'post' || !isId(source.id) || (after !== undefined && !isId(after)))
      return [];
    return this.repo.transaction(async ({ sql }) => {
      const rows = await sql.$queryRaw<{ recipient: string; created_at: Date }[]>`
        WITH completed AS MATERIALIZED (
          SELECT e.created_at,p.id,p.author_kind,p.author_id,b.closed_at,b.deadline
          FROM professional_network.feed_event e
          JOIN professional_network.feed_post p ON p.id=e.post_id
          JOIN professional_network.feed_poll b ON b.post_id=e.post_id
          WHERE e.id=${source.id}::uuid AND p.state='active' AND e.created_at>now()-interval '90 days'
            AND e.created_at<=now() AND ((e.kind='poll-deadline' AND b.closed_at IS NULL AND b.deadline<=now())
              OR (e.kind='poll-closed' AND b.closed_at IS NOT NULL))
        )
        SELECT destination.recipient,c.created_at FROM completed c
        CROSS JOIN LATERAL (
          SELECT c.author_id AS recipient WHERE c.author_kind='person' AND
            (${after ?? null}::uuid IS NULL OR c.author_id>${after ?? null}::uuid)
          UNION ALL
          (SELECT v.actor_id AS recipient FROM professional_network.feed_vote v
            WHERE v.post_id=c.id AND v.actor_kind='person'
              AND (${after ?? null}::uuid IS NULL OR v.actor_id>${after ?? null}::uuid)
              AND (c.author_kind<>'person' OR v.actor_id<>c.author_id)
              AND v.created_at<c.deadline AND (c.closed_at IS NULL OR v.created_at<=c.closed_at)
              AND EXISTS (SELECT 1 FROM professional_network.feed_selection s
                WHERE s.post_id=v.post_id AND s.actor_kind=v.actor_kind AND s.actor_id=v.actor_id
                OFFSET 0)
            ORDER BY v.actor_id LIMIT ${batchSize}::int)
        ) destination
        ORDER BY destination.recipient LIMIT ${batchSize}::int`;
      return rows.map((row): Candidate => ({
        source,
        recipient: row.recipient,
        cursor: { at: row.created_at.toISOString(), id: row.recipient },
      }));
    });
  }

  async accessStamp(actor: Actor) {
    const scope = await this.feed.notificationScope(personal(actor));
    await recheckRequestActor(actor);
    return stamp(scope);
  }

  async prepare(actor: Actor, refs: readonly NotificationSource[]): Promise<Notice[]> {
    if (refs.length > batchSize || refs.some((ref) => !isId(ref.id))) return [];
    try {
      return (await this.prepareBatches(actor, [refs]))[0] ?? [];
    } catch (error) {
      if (error instanceof ProjectionError) return [];
      throw error;
    }
  }

  async prepareBatches(actor: Actor, batches: readonly (readonly NotificationSource[])[]) {
    const viewer = personal(actor);
    if (
      batches.length > batchesPerSegment ||
      batches.some((batch) => batch.length > batchSize || batch.some((ref) => !isId(ref.id)))
    )
      throw new ProjectionError('unavailable');
    const scope = await this.feed.notificationScope(viewer);
    if (!scope) throw new ProjectionError('unavailable');
    const initial = stamp(scope);
    const offices = new Set(scope.offices);
    return this.repo.transaction(async (posts) => {
      // Cache only the bounded set of post IDs authorized by Posts.read under
      // the Feed's shared post locks. The cache never leaves this transaction.
      const available = new Map<string, { visibility: string; linked: boolean }>();
      const resolved = [];
      for (const refs of batches)
        resolved.push(await this.resolveBatch(posts, viewer, scope, refs, available, offices));
      await openAudienceOf(scope)?.verify();
      if (
        initial !== (await this.accessStamp(actor)) ||
        (scope.validUntil !== undefined && scope.validUntil <= Date.now())
      )
        throw new ProjectionError('stale');
      return resolved;
    });
  }

  private async resolveBatch(
    posts: Posts,
    viewer: string,
    scope: Scope,
    refs: readonly NotificationSource[],
    available: Map<string, { visibility: string; linked: boolean }>,
    offices: Set<string>,
  ) {
    const postsRequested = refs.filter((ref) => ref.kind === 'post').map((ref) => ref.id);
    const draftsRequested = refs.filter((ref) => ref.kind === 'draft');
    const drafts =
      draftsRequested.length && !scope.denied?.includes('draft')
        ? await posts.sql.$queryRaw<{ id: string; version: number; at: Date }[]>`
          SELECT d.id,e.version,e.at FROM professional_network.feed_draft d
          JOIN professional_network.feed_draft_event e ON e.draft_id=d.id AND e.version=d.version
          JOIN jsonb_to_recordset(${JSON.stringify(draftsRequested)}::jsonb) AS r(id uuid,version int)
            ON r.id=d.id AND r.version=e.version
          WHERE d.actor_kind='person' AND d.actor_id=${viewer}::uuid AND d.disposition='active'
          AND d.published_id IS NULL AND d.warned_at IS NOT NULL AND d.expires_at>now() AND e.kind='expiration-warning'`
        : [];
    const result: Notice[] = drafts.map((d) => {
      const key = 'feed:draft:' + d.id + ':' + d.version;
      return {
        key,
        action: key,
        object: d.id,
        actor: null,
        actorKind: null,
        kind: 'draft',
        at: +d.at,
        target: null,
        source: { kind: 'draft', id: d.id, version: d.version },
      };
    });
    if (!postsRequested.length) return result;
    const rows = await posts.sql.$queryRaw<EventRow[]>`
        SELECT e.*,(p.author_kind='person' AND p.author_id=${viewer}::uuid) AS poll_author
        FROM (SELECT DISTINCT value::uuid AS id FROM jsonb_array_elements_text(${JSON.stringify(postsRequested)}::jsonb)) refs
        CROSS JOIN LATERAL (
          SELECT source.* FROM professional_network.feed_event source WHERE source.id=refs.id OFFSET 0
        ) e
        JOIN professional_network.feed_post p ON p.id=e.post_id
        LEFT JOIN professional_network.feed_poll b ON b.post_id=e.post_id AND e.kind IN ('poll-deadline','poll-closed')
        WHERE e.created_at>now()-interval '90 days' AND e.created_at<=now()
          AND (e.recipient_id=${viewer}::uuid OR (e.recipient_id IS NULL AND
            ((e.kind='poll-deadline' AND b.closed_at IS NULL AND b.deadline<=now())
              OR (e.kind='poll-closed' AND b.closed_at IS NOT NULL)) AND
            ((p.author_kind='person' AND p.author_id=${viewer}::uuid) OR EXISTS (
              SELECT 1 FROM professional_network.feed_vote v WHERE v.post_id=b.post_id AND v.actor_kind='person'
              AND v.actor_id=${viewer}::uuid AND v.created_at<b.deadline AND (b.closed_at IS NULL OR v.created_at<=b.closed_at)
              AND EXISTS (SELECT 1 FROM professional_network.feed_selection s
                WHERE s.post_id=v.post_id AND s.actor_kind=v.actor_kind AND s.actor_id=v.actor_id)
            ))))
        ORDER BY e.created_at,e.id
        FOR SHARE OF p`;
    if (!rows.length) return result;
    const postIds = [
      ...new Set(
        rows.flatMap((row) => {
          const wrap = wrapperKey(row);
          return isId(wrap) ? [row.post_id, wrap] : [row.post_id];
        }),
      ),
    ];
    const wrappers = rows.map(wrapperKey).filter(isId);
    if (wrappers.length)
      await posts.sql.$queryRaw`SELECT id FROM professional_network.feed_post
          WHERE id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(wrappers)}::jsonb))
          ORDER BY id FOR SHARE`;
    const unresolved = postIds.filter((key) => !available.has(key));
    if (unresolved.length) {
      const authorized = await posts.read(viewer, scope, null, null, unresolved.length, unresolved);
      const linked = await readLinked(
        posts.sql,
        authorized.map((post) => post.id),
      );
      const withLinks = new Set(linked.map((entry) => entry.post));
      for (const post of authorized)
        available.set(post.id, { visibility: post.visibility, linked: withLinks.has(post.id) });
    }
    const linkedIds = postIds.filter((key) => available.get(key)?.linked);
    const links = linkedIds.length
      ? await showLinked(this.linked, viewer, await readLinked(posts.sql, linkedIds))
      : null;
    // Everyone a notice could name: who acted on these posts, and who caused each event.
    await posts.admitActors(
      scope,
      postIds.filter((key) => available.has(key)),
    );
    await posts.admitPeople(
      scope,
      rows.flatMap((row) => (row.source_id && isId(row.source_id) ? [row.source_id] : [])),
    );
    const people = new Set(scope.publicAuthors);
    const chains = await noticeThreads(posts.sql, viewer, scope, [
      ...new Set(rows.flatMap((row) => (row.comment_id ? [row.comment_id] : []))),
    ]);
    const accessible = (key: string) =>
      available.has(key) && !links?.get(key)?.some((link) => !link.available);
    for (const row of rows) {
      if (
        !Object.hasOwn(templates, row.kind) ||
        !accessible(row.post_id) ||
        (row.comment_id && !chains.has(row.comment_id))
      )
        continue;
      const kind = templates[row.kind];
      if (
        (kind !== 'poll' && !row.source_id) ||
        (['comment', 'reply', 'pin', 'comment-reaction'].includes(row.kind) && !row.comment_id)
      )
        continue;
      const actorKind = row.source_id
        ? row.event_key?.split(':')[3]?.startsWith('office-')
          ? 'office'
          : 'person'
        : null;
      if (
        row.source_id === viewer ||
        (row.source_id &&
          (!actorKind || !(actorKind === 'person' ? people : offices).has(row.source_id)))
      )
        continue;
      const wrap = wrapperKey(row);
      if (
        row.kind === 'thoughts' &&
        (!isId(wrap) || !accessible(wrap) || available.get(wrap)?.visibility !== 'Public')
      )
        continue;
      if (kind === 'repost' && available.get(row.post_id)?.visibility !== 'Public') continue;
      const key = kind === 'poll' ? 'feed:poll:' + row.post_id : 'feed:event:' + row.id;
      const destination = wrap ?? row.post_id;
      result.push({
        key,
        action: key,
        object: row.comment_id && kind === 'reaction' ? row.comment_id : row.post_id,
        actor: row.source_id,
        actorKind,
        kind,
        at: +row.created_at,
        target: { post: destination, comment: row.comment_id },
        source: { kind: 'post', id: row.id },
        href:
          '/network' +
          (kind === 'poll' ? '?poll=results' : row.comment_id ? '?comment=' + row.comment_id : '') +
          '#' +
          destination,
        ...(kind === 'poll'
          ? {
              template: row.poll_author ? ('poll-author' as const) : ('poll-participant' as const),
            }
          : {}),
      });
    }
    return [...new Map(result.map((n) => [n.key, n])).values()];
  }
}

// The shared system owns read receipts and snapshot ordering. Receipt keys are
// immutable event occurrences, so a later member of a previously read group is unread.
export function groupNotices(
  recipient: string,
  notices: readonly Notice[],
  receipts: ReadonlySet<string>,
  now: number,
  history: ReadonlyMap<string, string> = new Map(),
) {
  const actions = new Map<string, Notice>();
  // Receipts end an earlier unread window. At the same authoritative instant,
  // apply the receipts first so random event IDs cannot split simultaneous arrivals.
  const compare = (a: Notice, b: Notice) =>
    a.at - b.at ||
    Number(receipts.has(b.key)) - Number(receipts.has(a.key)) ||
    (a.key < b.key ? -1 : Number(a.key > b.key));
  const ordered = [...notices].sort(compare);
  for (const event of ordered) {
    if (event.actor === recipient || event.at <= now - retention || event.at > now) continue;
    const prior = actions.get(event.action);
    if (!prior || priority[event.kind] > priority[prior.kind]) actions.set(event.action, event);
  }
  const windows = new Map<string, { items: Notice[]; actors: Set<string | null> }>();
  const groups: Notice[][] = [];
  const archived = new Map<string, Notice[]>();
  for (const event of [...actions.values()].sort(compare)) {
    if (event.kind !== 'reaction' && event.kind !== 'comment') {
      groups.push([event]);
      continue;
    }
    const key = event.kind + ':' + event.object;
    if (receipts.has(event.key)) {
      windows.delete(key);
      const cohort = history.get(event.key);
      if (cohort) {
        const identity = JSON.stringify([key, cohort]);
        const previous = archived.get(identity);
        if (previous) previous.push(event);
        else {
          const group = [event];
          archived.set(identity, group);
          groups.push(group);
        }
      } else groups.push([event]);
      continue;
    }
    const previous = windows.get(key);
    if (
      previous &&
      event.at - previous.items[0]!.at < (event.kind === 'reaction' ? day : 600_000)
    ) {
      if (event.kind !== 'reaction' || !previous.actors.has(event.actor)) {
        previous.items.push(event);
        previous.actors.add(event.actor);
      }
    } else {
      const items = [event];
      groups.push(items);
      windows.set(key, { items, actors: new Set([event.actor]) });
    }
  }
  const units = groups
    .flatMap((items) =>
      items[0]?.kind === 'comment' &&
      items.length < 5 &&
      !(receipts.has(items[0].key) && history.has(items[0].key))
        ? items.map((n) => [n])
        : [items],
    )
    .map((items) => ({
      keys: items.map((n) => n.key),
      actors: [...new Set(items.flatMap((n) => (n.actor ? [n.actor] : [])))].slice(0, 2),
      total: items.length,
      read: receipts.has(items[0]!.key),
      kind: items[0]!.kind,
    }));
  const unread = units.filter((unit) => !unit.read).length;
  return { units, unread, badge: unread > 99 ? '99+' : String(unread) };
}

export interface SharedFeedNoticeDelivery {
  // Return a fresh authenticated Actor for the internal recipient. Preferences
  // must be checked again by the sink atomically with its acceptance.
  actor(recipient: string): Promise<Actor | null>;
  preference(actor: Actor, kind: Category): Promise<boolean>;
  offer(entry: {
    key: string;
    recipient: string;
    source: NotificationSource;
  }): Promise<'acknowledged' | 'temporary' | 'rejected'>;
}

export async function offerFeedNotice(
  feed: FeedNotifications,
  candidate: Candidate,
  shared?: SharedFeedNoticeDelivery,
) {
  if (!shared) return 'unconfigured';
  const actor = await shared.actor(candidate.recipient);
  if (actor?.kind !== 'active' || actor.accountId !== candidate.recipient) return 'unavailable';
  const [notice] = await feed.prepare(actor, [candidate.source]);
  if (!notice || !(await shared.preference(actor, notice.kind))) return 'unavailable';
  // Deliver only a reference. The sink must resolve it again before display.
  return shared.offer({
    key: notice.key,
    recipient: candidate.recipient,
    source: candidate.source,
  });
}

export interface SharedFeedReadState {
  version(actor: Actor): Promise<SnapshotVersion>;
  snapshot(actor: Actor): Promise<{
    revision: string;
    read: ReadonlySet<string>;
    // Only persisted membership from an acknowledged displayed cohort belongs here.
    history?: ReadonlyMap<string, string>;
  }>;
  enabled(actor: Actor): Promise<ReadonlySet<Category>>;
  // The read and resource revisions must both be compared atomically with the write.
  acknowledge(
    actor: Actor,
    version: SnapshotVersion,
    eventKeys: readonly string[],
  ): Promise<'acknowledged' | 'stale'>;
  time(): number;
}

// The legacy projection can collect one bounded segment. Large inventories
// use the shared snapshot writer, which owns the complete aggregation.
const maxLegacyRefs = 10_000;
type NoticePreparation = Pick<FeedNotifications, 'prepare' | 'accessStamp'> &
  Partial<Pick<FeedNotifications, 'prepareBatches'>>;
type Inventory = readonly NotificationSource[] | AsyncIterable<readonly NotificationSource[]>;
type Incomplete = { status: 'stale' | 'unavailable' | 'continuation' };
type Group = ReturnType<typeof groupNotices>['units'][number];

function failure(error: unknown): Incomplete {
  return { status: error instanceof ProjectionError ? error.status : 'unavailable' };
}
async function readStamp(feed: NoticePreparation, actor: Actor) {
  const value = await feed.accessStamp(actor);
  if (!value) throw new ProjectionError('unavailable');
  return value;
}
async function checkStamp(feed: NoticePreparation, actor: Actor, expected: string) {
  if (expected !== (await feed.accessStamp(actor))) throw new ProjectionError('stale');
}
async function* sourceBatches(inventory: Inventory) {
  if (Symbol.asyncIterator in inventory) {
    for await (const refs of inventory) {
      if (!refs.length || refs.length > batchSize) throw new ProjectionError('continuation');
      yield refs;
    }
  } else {
    for (let start = 0; start < inventory.length; start += batchSize)
      yield inventory.slice(start, start + batchSize);
  }
}

async function* prepareInventory(feed: NoticePreparation, actor: Actor, inventory: Inventory) {
  const pending: (readonly NotificationSource[])[] = [];
  async function prepare(batches: readonly (readonly NotificationSource[])[]) {
    if (feed.prepareBatches) {
      const result = await feed.prepareBatches(actor, batches);
      if (result.length !== batches.length) throw new ProjectionError('unavailable');
      return result;
    }
    const prepared = [];
    for (const refs of batches) prepared.push(await feed.prepare(actor, refs));
    return prepared;
  }
  for await (const refs of sourceBatches(inventory)) {
    if (refs.some((ref) => !isId(ref.id))) throw new ProjectionError('unavailable');
    pending.push(refs);
    if (!feed.prepareBatches || pending.length === batchesPerSegment) {
      const output = await prepare(pending);
      for (const [i, notices] of output.entries()) yield { refs: pending[i]!, notices };
      pending.length = 0;
    }
  }
  if (pending.length) {
    const output = await prepare(pending);
    for (const [i, notices] of output.entries()) yield { refs: pending[i]!, notices };
  }
}

export async function projectFeedInbox(
  feed: NoticePreparation,
  actor: Actor,
  refs: readonly NotificationSource[],
  shared?: SharedFeedReadState,
): Promise<
  | (ReturnType<typeof groupNotices> & {
      status: 'ready' | 'empty';
      revision: string;
      version: SnapshotVersion;
    })
  | Incomplete
> {
  const recipient = personal(actor);
  if (!shared) return { status: 'unavailable' };
  if (refs.length > maxLegacyRefs) return { status: 'continuation' };
  try {
    const initial = await readStamp(feed, actor);
    const version = await readVersion(shared, actor);
    const [{ revision, read, history }, categories] = await Promise.all([
      shared.snapshot(actor),
      shared.enabled(actor),
    ]);
    if (revision !== version.read || !sameVersion(version, await readVersion(shared, actor)))
      return { status: 'stale' };
    const notices: Notice[] = [];
    for await (const batch of prepareInventory(feed, actor, refs))
      notices.push(...batch.notices.filter((entry) => categories.has(entry.kind)));
    const projection = groupNotices(recipient, notices, read, shared.time(), history);
    await checkStamp(feed, actor, initial);
    if (!sameVersion(version, await readVersion(shared, actor))) return { status: 'stale' };
    return {
      status: projection.units.length ? 'ready' : 'empty',
      revision,
      version,
      ...projection,
    };
  } catch (error) {
    return failure(error);
  }
}

// Compatibility path for a trusted server-side selection. Browser callers
// must use the recipient-bound token and anchor in acknowledgeFeedCohort.
export async function acknowledgeFeedNotices(
  feed: NoticePreparation,
  actor: Actor,
  refs: readonly NotificationSource[],
  selection: { anchor: string; group: boolean; revision: string; displayed: readonly string[] },
  shared: SharedFeedReadState,
) {
  if (selection.displayed.length > batchSize) return 'unavailable';
  const projection = await projectFeedInbox(feed, actor, refs, shared);
  if (projection.status === 'stale') return 'stale';
  if (projection.status !== 'ready') return 'unavailable';
  if (projection.revision !== selection.revision) return 'stale';
  const unit = projection.units.find((candidate) => candidate.keys.includes(selection.anchor));
  if (!unit || !selection.displayed.includes(selection.anchor)) return 'unavailable';
  const displayed = new Set(selection.displayed);
  const keys = selection.group ? unit.keys.filter((key) => displayed.has(key)) : [selection.anchor];
  try {
    return await shared.acknowledge(actor, projection.version, keys);
  } catch {
    return 'unavailable';
  }
}

export type SnapshotVersion = { read: string; resources: string };
export type SnapshotContext = { access: string; version: SnapshotVersion; at: number };
type CompactGroup = Omit<Group, 'keys'> & { anchor: string };
export type SnapshotPage = {
  context: SnapshotContext;
  token: string | null;
  next: number | null;
  units: CompactGroup[];
  badge: string;
  unread: number;
};
export type SnapshotMember = { key: string; source: NotificationSource };
export type SnapshotEntry = SnapshotMember & { notice: Notice };
type SnapshotCohort = {
  context: SnapshotContext;
  members: AsyncIterable<readonly SnapshotMember[]>;
};

// Owned by shared Notifications. A root holds immutable, indexed membership,
// read-group receipts and aggregates; a child token identifies only one page.
// Version.resources must cover Feed visibility/content changes and preferences.
// Staged batches are invisible until seal / a single atomic receipt commit.
export interface SharedFeedCohorts extends SharedFeedReadState {
  begin(actor: Actor, context: SnapshotContext): Promise<string>;
  append(actor: Actor, root: string, entries: readonly SnapshotEntry[]): Promise<void>;
  seal(actor: Actor, root: string): Promise<void>;
  discard(actor: Actor, root: string): Promise<void>;
  page(actor: Actor, token: string, offset: number): Promise<SnapshotPage | null>;
  cohort(actor: Actor, token: string, anchor: string): Promise<SnapshotCohort | null>;
  acknowledgeCohort(
    actor: Actor,
    token: string,
    anchor: string,
    revision: SnapshotVersion,
    batches: AsyncIterable<readonly string[]>,
  ): Promise<'acknowledged' | 'stale' | 'unavailable'>;
}

function sameVersion(a: SnapshotVersion, b: SnapshotVersion) {
  return a.read === b.read && a.resources === b.resources;
}
async function readVersion(shared: SharedFeedReadState, actor: Actor) {
  const version = await shared.version?.(actor);
  if (
    typeof version?.read !== 'string' ||
    !version.read ||
    typeof version.resources !== 'string' ||
    !version.resources
  )
    throw new ProjectionError('unavailable');
  return { read: version.read, resources: version.resources };
}
function validToken(value: string) {
  return !!value && value.length <= 256;
}
function sourceKey(ref: NotificationSource) {
  return ref.kind === 'draft' ? 'feed:draft:' + ref.id + ':' + ref.version : 'feed:event:' + ref.id;
}
function entriesFor(
  refs: readonly NotificationSource[],
  notices: readonly Notice[],
  categories: ReadonlySet<Category>,
) {
  const byKey = new Map(refs.map((ref) => [sourceKey(ref), ref]));
  return notices
    .filter((n) => categories.has(n.kind))
    .map((notice) => {
      const source = notice.source ?? byKey.get(notice.key);
      if (!source) throw new ProjectionError('unavailable');
      return { notice, key: notice.key, source };
    });
}

export async function projectFeedPage(
  feed: NoticePreparation,
  actor: Actor,
  refs: Inventory,
  shared?: SharedFeedCohorts,
  continuation?: { token: string; offset: number },
): Promise<(Omit<SnapshotPage, 'context'> & { status: 'ready' | 'empty' }) | Incomplete> {
  personal(actor);
  const offset = continuation?.offset ?? 0;
  if (
    !shared ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    (continuation && !validToken(continuation.token))
  )
    return { status: 'unavailable' };
  let root: string | undefined;
  let completed = false;
  try {
    const access = await readStamp(feed, actor);
    const version = await readVersion(shared, actor);
    if (!continuation) {
      const categories = await shared.enabled(actor);
      root = await shared.begin(actor, { access, version, at: shared.time() });
      for await (const batch of prepareInventory(feed, actor, refs))
        await shared.append(actor, root, entriesFor(batch.refs, batch.notices, categories));
      await shared.seal(actor, root);
    }
    const result = await shared.page(actor, continuation?.token ?? root!, offset);
    if (!result) return { status: 'stale' };
    const { context, ...page } = result;
    await checkStamp(feed, actor, access);
    if (
      context.access !== access ||
      !sameVersion(context.version, version) ||
      !sameVersion(version, await readVersion(shared, actor))
    )
      return { status: 'stale' };
    completed = page.token !== null;
    return { status: page.units.length ? 'ready' : 'empty', ...page };
  } catch (error) {
    return failure(error);
  } finally {
    if (root && !completed) await shared.discard(actor, root).catch(() => {});
  }
}

export async function acknowledgeFeedCohort(
  feed: NoticePreparation,
  actor: Actor,
  token: string,
  anchor: string,
  shared?: SharedFeedCohorts,
) {
  personal(actor);
  if (!shared || !validToken(token) || !validToken(anchor)) return 'unavailable';
  try {
    const cohort = await shared.cohort(actor, token, anchor);
    if (!cohort) return 'unavailable';
    const access = await readStamp(feed, actor);
    const version = await readVersion(shared, actor);
    const categories = await shared.enabled(actor);
    async function* eligibleMembers() {
      const pending: (readonly SnapshotMember[])[] = [];
      async function* verify(batches: readonly (readonly SnapshotMember[])[]) {
        async function* refs() {
          for (const batch of batches) yield batch.map((member) => member.source);
        }
        let index = 0;
        for await (const { notices } of prepareInventory(feed, actor, refs())) {
          const allowed = new Set(notices.filter((n) => categories.has(n.kind)).map((n) => n.key));
          yield batches[index++]!.filter((member) => allowed.has(member.key)).map(
            (member) => member.key,
          );
        }
      }
      for await (const members of cohort!.members) {
        pending.push(members);
        if (!feed.prepareBatches || pending.length === batchesPerSegment) {
          yield* verify(pending);
          pending.length = 0;
        }
      }
      if (pending.length) yield* verify(pending);
      await checkStamp(feed, actor, access);
      if (!sameVersion(version, await readVersion(shared!, actor)))
        throw new ProjectionError('stale');
    }
    return await shared.acknowledgeCohort(actor, token, anchor, version, eligibleMembers());
  } catch (error) {
    return error instanceof ProjectionError && error.status === 'stale' ? 'stale' : 'unavailable';
  }
}
