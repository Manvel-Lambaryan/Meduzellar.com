import { randomUUID } from 'node:crypto';
import { IdentityError } from '../identity/errors.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { OwnerDatabaseService } from '../owner-database.service.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
type Sql = Pick<Tx, '$queryRaw' | '$executeRaw'>;
/** Any client that can read, such as another Network module's open transaction. */
type Reader = { $queryRaw<T>(strings: TemplateStringsArray, ...values: unknown[]): Promise<T> };

export const maxRelationshipBatch = 100;
const pageSize = 50;

export type RelationshipStatus = {
  accountId: string;
  following: boolean;
  followedBy: boolean;
  connection: 'none' | 'connected' | 'request-sent' | 'request-received';
};

export type NoticeKind = 'FOLLOW' | 'CONNECTION_REQUEST' | 'CONNECTION_ACCEPTED';
export type Notice = {
  id: string;
  actorId: string;
  kind: NoticeKind;
  createdAt: Date;
  read: boolean;
};

type Ports = { activeAccounts(ids: readonly string[]): Promise<Set<string>> };

/**
 * The only writer of follows, connections and connection requests (Network). Every write is
 * bound to the signed-in actor, takes the pair's lock first and is refused while a block
 * exists in either direction. Blocks themselves are owned by Messenger and remove
 * relationships inside their own transaction (see the migration).
 *
 * Accepting a connection creates one connection and both follows; unfollowing keeps the
 * connection and removing a connection keeps the follows (owner rule, SHARED_DEPENDENCIES_HY).
 */
export class RelationshipService {
  constructor(
    private readonly database: Pick<OwnerDatabaseService, 'withOwner'>,
    private readonly identity: Ports,
    /** 60 changes a minute per account, counted across API instances; fails closed. */
    private readonly limits: { consume(name: 'networkMutation', subject: string): Promise<void> },
  ) {}

  follow(actor: string, target: string): Promise<RelationshipStatus> {
    return this.write(actor, target, true, async (tx) => {
      if (await insertFollow(tx, actor, target)) await notify(tx, target, actor, 'FOLLOW');
    });
  }

  unfollow(actor: string, target: string): Promise<RelationshipStatus> {
    return this.write(actor, target, false, async (tx) => {
      await tx.$executeRaw`UPDATE professional_network.follow
        SET ended_at = now(), end_reason = 'UNFOLLOWED'
        WHERE follower_id = ${actor}::uuid AND followee_id = ${target}::uuid AND ended_at IS NULL`;
    });
  }

  requestConnection(actor: string, target: string): Promise<RelationshipStatus> {
    return this.write(actor, target, true, async (tx) => {
      const { connection } = await statusOf(tx, actor, target);
      // A repeat is the same request. A request the other side already sent is never
      // accepted on the actor's behalf: they must accept it explicitly.
      if (connection === 'connected' || connection === 'request-sent') return;
      if (connection === 'request-received') throw new IdentityError('STATE_CONFLICT');
      await tx.$executeRaw`INSERT INTO professional_network.connection_request
        (id, requester_id, recipient_id) VALUES (${randomUUID()}::uuid, ${actor}::uuid, ${target}::uuid)`;
      await notify(tx, target, actor, 'CONNECTION_REQUEST');
    });
  }

  cancelRequest(actor: string, target: string): Promise<RelationshipStatus> {
    return this.write(actor, target, false, async (tx) => {
      await decide(tx, actor, target, 'CANCELLED');
      await withdraw(tx, target, actor, 'CONNECTION_REQUEST');
    });
  }

  declineRequest(actor: string, target: string): Promise<RelationshipStatus> {
    return this.write(actor, target, false, async (tx) => {
      await decide(tx, target, actor, 'DECLINED');
      await withdraw(tx, actor, target, 'CONNECTION_REQUEST');
    });
  }

  acceptRequest(actor: string, target: string): Promise<RelationshipStatus> {
    return this.write(actor, target, true, async (tx) => {
      const { connection } = await statusOf(tx, actor, target);
      if (connection === 'connected') return;
      if (connection !== 'request-received') throw new IdentityError('NOT_FOUND');
      await decide(tx, target, actor, 'ACCEPTED');
      const [low, high] = [actor, target].sort() as [string, string];
      await tx.$executeRaw`INSERT INTO professional_network.connection (id, low_id, high_id)
        VALUES (${randomUUID()}::uuid, ${low}::uuid, ${high}::uuid)`;
      await insertFollow(tx, actor, target);
      await insertFollow(tx, target, actor);
      await withdraw(tx, actor, target, 'CONNECTION_REQUEST');
      await notify(tx, target, actor, 'CONNECTION_ACCEPTED');
    });
  }

  removeConnection(actor: string, target: string): Promise<RelationshipStatus> {
    return this.write(actor, target, false, async (tx) => {
      const [low, high] = [actor, target].sort() as [string, string];
      await tx.$executeRaw`UPDATE professional_network.connection
        SET ended_at = now(), end_reason = 'REMOVED'
        WHERE low_id = ${low}::uuid AND high_id = ${high}::uuid AND ended_at IS NULL`;
    });
  }

  /** The actor's own relationship with up to 100 accounts, in one query. */
  async statuses(
    actor: string,
    targets: readonly string[],
    within?: Reader,
  ): Promise<RelationshipStatus[]> {
    const ids = [...new Set(targets)];
    if (ids.length > maxRelationshipBatch) throw new IdentityError('VALIDATION_FAILED');
    if (!ids.length) return [];
    if (within) return statusRows(within, actor, ids);
    return this.database.withOwner('professional_network', (client) =>
      statusRows(client, actor, ids),
    );
  }

  async connections(actor: string, cursor: string | null) {
    const rows = await this.database.withOwner(
      'professional_network',
      (client) => client.$queryRaw<Array<{ id: string; other: string }>>`
        SELECT id, CASE WHEN low_id = ${actor}::uuid THEN high_id ELSE low_id END AS other
          FROM professional_network.connection
         WHERE ended_at IS NULL AND (low_id = ${actor}::uuid OR high_id = ${actor}::uuid)
           AND (${cursor}::uuid IS NULL OR id < ${cursor}::uuid)
         ORDER BY id DESC LIMIT ${pageSize + 1}`,
    );
    return this.page(rows);
  }

  async requests(actor: string, direction: 'incoming' | 'outgoing', cursor: string | null) {
    const incoming = direction === 'incoming';
    const rows = await this.database.withOwner(
      'professional_network',
      (client) => client.$queryRaw<Array<{ id: string; other: string }>>`
        SELECT id, CASE WHEN ${incoming}::boolean THEN requester_id ELSE recipient_id END AS other
          FROM professional_network.connection_request
         WHERE state = 'PENDING'
           AND CASE WHEN ${incoming}::boolean THEN recipient_id ELSE requester_id END = ${actor}::uuid
           AND (${cursor}::uuid IS NULL OR id < ${cursor}::uuid)
         ORDER BY id DESC LIMIT ${pageSize + 1}`,
    );
    return this.page(rows);
  }

  /** Changes whenever one of the viewer's relationships changes; differs between viewers. */
  async revision(viewer: string, within?: Reader): Promise<string> {
    const read = (client: Reader) => client.$queryRaw<Array<{ revision: bigint }>>`
      SELECT COALESCE((SELECT revision FROM professional_network.relationship_revision
                        WHERE account_id = ${viewer}::uuid), 0)::bigint AS revision`;
    const [row] = within
      ? await read(within)
      : await this.database.withOwner('professional_network', read);
    if (!row) throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    return `${viewer}:${row.revision}`;
  }

  /**
   * The viewer's notices, newest first. Only ids come from here; whether the other person may
   * still be named is decided by the reader at the moment of reading.
   */
  async notices(viewer: string): Promise<Notice[]> {
    // Only while what it announces still stands: a follow, request or connection that was
    // undone, or removed by a block, is not told again after an unblock (D02).
    return this.database.withOwner(
      'professional_network',
      (client) => client.$queryRaw<Notice[]>`
        SELECT n.id::text, n.actor_id::text AS "actorId", n.kind, n.created_at AS "createdAt",
               n.read_at IS NOT NULL AS read
          FROM professional_network.network_notice n
         WHERE n.recipient_id = ${viewer}::uuid
           AND CASE n.kind
                 WHEN 'FOLLOW' THEN EXISTS(
                   SELECT 1 FROM professional_network.follow f
                    WHERE f.follower_id = n.actor_id AND f.followee_id = n.recipient_id
                      AND f.ended_at IS NULL)
                 WHEN 'CONNECTION_REQUEST' THEN EXISTS(
                   SELECT 1 FROM professional_network.connection_request r
                    WHERE r.requester_id = n.actor_id AND r.recipient_id = n.recipient_id
                      AND r.state = 'PENDING')
                 ELSE EXISTS(
                   SELECT 1 FROM professional_network.connection c
                    WHERE c.low_id = LEAST(n.actor_id, n.recipient_id)
                      AND c.high_id = GREATEST(n.actor_id, n.recipient_id)
                      AND c.ended_at IS NULL)
               END
         ORDER BY n.created_at DESC, n.id DESC LIMIT ${pageSize}`,
    );
  }

  async markNoticesRead(viewer: string, through: Date): Promise<void> {
    await this.database.withOwner(
      'professional_network',
      (client) => client.$executeRaw`UPDATE professional_network.network_notice
         SET read_at = now()
       WHERE recipient_id = ${viewer}::uuid AND read_at IS NULL AND created_at <= ${through}`,
    );
  }

  private async page(rows: Array<{ id: string; other: string }>) {
    const items = rows.slice(0, pageSize);
    const active = await this.identity.activeAccounts(items.map((row) => row.other));
    return {
      items: items.filter((row) => active.has(row.other)).map((row) => ({ accountId: row.other })),
      nextCursor: rows.length > pageSize ? items.at(-1)!.id : null,
    };
  }

  private async write(
    actor: string,
    target: string,
    /** True when the write adds something: refused while blocked or for an inactive target. */
    adds: boolean,
    operation: (tx: Tx) => Promise<void>,
  ): Promise<RelationshipStatus> {
    if (actor === target) throw new IdentityError('VALIDATION_FAILED');
    await this.limits.consume('networkMutation', actor);
    const active = await this.identity.activeAccounts([actor, target]);
    if (!active.has(actor)) throw new IdentityError('FORBIDDEN');
    if (adds && !active.has(target)) throw new IdentityError('NOT_FOUND');
    return this.database.withOwner('professional_network', (client) =>
      client.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT professional_network.lock_pair(${actor}::uuid, ${target}::uuid)`;
        if (adds) {
          const [row] = await tx.$queryRaw<Array<{ open: boolean }>>`
            SELECT professional_network.pair_open(${actor}::uuid, ${target}::uuid) AS open`;
          // The same answer whichever side blocked.
          if (!row?.open) throw new IdentityError('FORBIDDEN');
        }
        await operation(tx);
        return statusOf(tx, actor, target);
      }),
    );
  }
}

/**
 * One notice per person and kind. A repeat while unread changes nothing, and a read one comes
 * back at most once a day, so following and unfollowing cannot be used to nag.
 */
async function notify(tx: Sql, recipient: string, actor: string, kind: NoticeKind) {
  await tx.$executeRaw`INSERT INTO professional_network.network_notice AS n
    (id, recipient_id, actor_id, kind)
    VALUES (${randomUUID()}::uuid, ${recipient}::uuid, ${actor}::uuid, ${kind})
    ON CONFLICT (recipient_id, actor_id, kind) DO UPDATE SET created_at = now(), read_at = NULL
      WHERE n.read_at < now() - interval '1 day'`;
}

async function withdraw(tx: Sql, recipient: string, actor: string, kind: NoticeKind) {
  await tx.$executeRaw`DELETE FROM professional_network.network_notice
    WHERE recipient_id = ${recipient}::uuid AND actor_id = ${actor}::uuid AND kind = ${kind}`;
}

/** True when a follow was created now, not already there. */
async function insertFollow(tx: Sql, follower: string, followee: string) {
  const added =
    await tx.$executeRaw`INSERT INTO professional_network.follow (id, follower_id, followee_id)
    VALUES (${randomUUID()}::uuid, ${follower}::uuid, ${followee}::uuid)
    ON CONFLICT (follower_id, followee_id) WHERE ended_at IS NULL DO NOTHING`;
  return added === 1;
}

async function decide(
  tx: Sql,
  requester: string,
  recipient: string,
  state: 'ACCEPTED' | 'DECLINED' | 'CANCELLED',
) {
  await tx.$executeRaw`UPDATE professional_network.connection_request
    SET state = ${state}, decided_at = now()
    WHERE requester_id = ${requester}::uuid AND recipient_id = ${recipient}::uuid
      AND state = 'PENDING'`;
}

function statusRows(client: Reader, actor: string, ids: string[]) {
  return client.$queryRaw<RelationshipStatus[]>`
    SELECT t.id::text AS "accountId",
      EXISTS(SELECT 1 FROM professional_network.follow f
              WHERE f.follower_id = ${actor}::uuid AND f.followee_id = t.id
                AND f.ended_at IS NULL) AS following,
      EXISTS(SELECT 1 FROM professional_network.follow f
              WHERE f.follower_id = t.id AND f.followee_id = ${actor}::uuid
                AND f.ended_at IS NULL) AS "followedBy",
      CASE
        WHEN EXISTS(SELECT 1 FROM professional_network.connection c
                     WHERE c.low_id = LEAST(${actor}::uuid, t.id)
                       AND c.high_id = GREATEST(${actor}::uuid, t.id)
                       AND c.ended_at IS NULL) THEN 'connected'
        WHEN EXISTS(SELECT 1 FROM professional_network.connection_request r
                     WHERE r.requester_id = ${actor}::uuid AND r.recipient_id = t.id
                       AND r.state = 'PENDING') THEN 'request-sent'
        WHEN EXISTS(SELECT 1 FROM professional_network.connection_request r
                     WHERE r.requester_id = t.id AND r.recipient_id = ${actor}::uuid
                       AND r.state = 'PENDING') THEN 'request-received'
        ELSE 'none'
      END AS connection
    FROM unnest(${ids}::uuid[]) AS t(id)`;
}

async function statusOf(tx: Sql, actor: string, target: string) {
  const [status] = await statusRows(tx, actor, [target]);
  if (!status) throw new IdentityError('DEPENDENCY_UNAVAILABLE');
  return status;
}
