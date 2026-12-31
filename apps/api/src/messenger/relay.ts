import type { MessengerService, OutboxType } from './messenger.service.js';
import type { MessengerStore } from './store.js';

export type UploadReader = (accountId: string, uploadId: string) => Promise<unknown>;

/** Where events go: one account's sockets (all its tabs and devices). */
export type RealtimeSink = {
  toAccount(accountId: string, event: string, payload: unknown): void;
  /** False while the transport cannot publish: events then stay pending in PostgreSQL. */
  ready?(): boolean;
  /** Resolves once the transport has accepted everything emitted before this call. */
  confirm?(): Promise<void>;
  /**
   * A block between these accounts was added or removed: drop cached typing targets, and
   * while one is `blocked`, end their call. A rejection leaves the event to be retried.
   */
  blockChanged?(accountIds: readonly string[], blocked: boolean): void | Promise<void>;
  /** This person changed who may see them online or typing (MA-DEC-037). */
  privacyChanged?(accountId: string): void;
};

type Emission = { accountId: string; event: string; payload: unknown };
type Row = { id: string; type: OutboxType; payload: Record<string, unknown> };
type Claimed = Row & { createdAt: Date; claimedUntil: Date };

/** How long one relay owns a claimed event before another may take it over. */
export const outboxLeaseMs = 15_000;
/** A repeatedly failing event is retried less and less often, but never dropped. */
const maxBackoffMs = 10 * 60_000;

/**
 * Transactional outbox relay (CT §4.1): leases committed, unpublished events, turns them into
 * per-account socket events from the current database state, and marks them published only
 * after the transport accepted them. A relay that dies in between leaves its lease to expire,
 * and another publishes the event again.
 *
 * Delivery is at-least-once as far as the transport: duplicates are possible, and clients
 * de-duplicate by message id, sequence and revision. It is not end-to-end: Socket.IO and Redis
 * pub/sub acknowledge nothing from the receiving device, so clients still reconcile against
 * authoritative APIs. No transaction stays open while anything is published.
 *
 * `claimed_until` is both the lease and the fencing token: completing or renewing requires
 * the exact value this relay wrote, so a stale relay cannot complete another's claim.
 */
export class OutboxRelay {
  private running: Promise<void> | null = null;
  private again = false;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly store: MessengerStore,
    private readonly service: MessengerService,
    private readonly sink: RealtimeSink,
    private readonly onError: (error: unknown) => void = () => {},
    /** An upload as its owner sees it (MA-DEC-038); absent where media is off. */
    private readonly upload: UploadReader | null = null,
    private readonly leaseMs = outboxLeaseMs,
  ) {}

  /** Starts the safety-net poll (events from requests on other instances or after a crash). */
  start(intervalMs = 1000): void {
    this.timer = setInterval(() => this.kick(), intervalMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  /** Asks for a flush now; concurrent calls collapse into one more pass. */
  kick(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          while ((await this.flush()) > 0);
        } while (this.again);
      } catch (error) {
        this.onError(error);
      } finally {
        this.running = null;
      }
    })();
    return this.running;
  }

  /** One batch. Returns how many events it published. */
  async flush(limit = 50): Promise<number> {
    if (this.sink.ready?.() === false) return 0;
    let renewedAt = performance.now();
    const rows = await this.claim(limit);
    if (!rows.length) return 0;
    let token = rows[0]!.claimedUntil;
    const held = new Set(rows.map((row) => row.id));
    const published: string[] = [];
    const failed: string[] = [];
    for (const row of rows) {
      // A slow batch keeps its lease; whatever another relay took over meanwhile is left to it.
      if (performance.now() - renewedAt > this.leaseMs / 3) {
        renewedAt = performance.now();
        const renewed = await this.renew([...held], token);
        held.clear();
        for (const entry of renewed) held.add(entry.id);
        token = renewed[0]?.claimedUntil ?? token;
      }
      if (!held.has(row.id)) continue;
      if (await this.publishRow(row)) published.push(row.id);
      else {
        failed.push(row.id);
        held.delete(row.id);
      }
    }
    if (failed.length) await this.postpone(failed, token);
    if (!published.length) return 0;
    try {
      await this.sink.confirm?.();
    } catch (error) {
      // Not known to have left this process: the lease expires and they are published again.
      this.onError(error);
      return 0;
    }
    return this.complete(published, token);
  }

  /** Takes pending events nobody holds, in one short transaction. */
  private async claim(limit: number): Promise<Claimed[]> {
    const rows = await this.store.tx(
      (tx) => tx.$queryRaw<Claimed[]>`
        UPDATE messenger.outbox_event
           SET claimed_until = now() + ${this.leaseMs} * interval '1 millisecond'
         WHERE id IN (
           SELECT id FROM messenger.outbox_event
            WHERE published_at IS NULL AND (claimed_until IS NULL OR claimed_until <= now())
            ORDER BY created_at, id
            LIMIT ${limit}
              FOR UPDATE SKIP LOCKED)
        RETURNING id, type, payload, created_at AS "createdAt", claimed_until AS "claimedUntil"`,
    );
    // UPDATE … RETURNING promises no order.
    return rows.sort(
      (x, y) => x.createdAt.getTime() - y.createdAt.getTime() || x.id.localeCompare(y.id),
    );
  }

  private renew(ids: string[], token: Date) {
    return this.store.tx(
      (tx) => tx.$queryRaw<Array<{ id: string; claimedUntil: Date }>>`
        UPDATE messenger.outbox_event
           SET claimed_until = now() + ${this.leaseMs} * interval '1 millisecond'
         WHERE id = ANY(${ids}::uuid[]) AND claimed_until = ${token}::timestamptz
           AND published_at IS NULL
        RETURNING id, claimed_until AS "claimedUntil"`,
    );
  }

  /** Marks only the events still under this relay's own claim. */
  private complete(ids: string[], token: Date): Promise<number> {
    return this.store.tx(
      (tx) => tx.$executeRaw`
        UPDATE messenger.outbox_event SET published_at = now()
         WHERE id = ANY(${ids}::uuid[]) AND claimed_until = ${token}::timestamptz
           AND published_at IS NULL`,
    );
  }

  /** Failed events wait about as long as they are old, between one lease and ten minutes. */
  private postpone(ids: string[], token: Date): Promise<number> {
    return this.store.tx(
      (tx) => tx.$executeRaw`
        UPDATE messenger.outbox_event
           SET claimed_until = now() + LEAST(
                 GREATEST(now() - created_at, ${this.leaseMs} * interval '1 millisecond'),
                 ${maxBackoffMs} * interval '1 millisecond')
         WHERE id = ANY(${ids}::uuid[]) AND claimed_until = ${token}::timestamptz
           AND published_at IS NULL`,
    );
  }

  /**
   * Publishes one event, retrying an observed failure once: visibility is rebuilt and
   * successful enqueues are skipped. False when it must be published again later.
   */
  private async publishRow(row: Row): Promise<boolean> {
    const sent = new Set<string>();
    let invalidated = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      let failed = false;
      try {
        if (!invalidated) {
          await this.invalidate(row);
          invalidated = true;
        }
      } catch (error) {
        failed = true;
        this.onError(error);
      }
      try {
        for (const emission of await this.emissionsFor(row)) {
          if (sent.has(emission.accountId)) continue;
          try {
            this.sink.toAccount(emission.accountId, emission.event, emission.payload);
            sent.add(emission.accountId);
          } catch (error) {
            failed = true;
            this.onError(error);
          }
        }
      } catch (error) {
        failed = true;
        this.onError(error);
      }
      if (!failed) return true;
    }
    return false;
  }

  /** What the server itself must forget or stop because of this event. */
  private async invalidate(row: Row): Promise<void> {
    if (row.type === 'profile.updated') this.sink.privacyChanged?.(String(row.payload.accountId));
    if (row.type !== 'block.changed') return;
    const ids = [String(row.payload.accountId), String(row.payload.otherAccountId)] as const;
    await this.sink.blockChanged?.(ids, (await this.blocks(ids[0], ids[1])).length > 0);
  }

  /** The blocks between two people now, either way: a retried event may be out of date. */
  private blocks(a: string, b: string) {
    return this.store.read((client) =>
      client.messengerBlock.findMany({
        where: {
          OR: [
            { blockerAccountId: a, blockedAccountId: b },
            { blockerAccountId: b, blockedAccountId: a },
          ],
        },
        select: { blockerAccountId: true },
      }),
    );
  }

  private async emissionsFor(row: Row): Promise<Emission[]> {
    const payload = row.payload;
    const conversationId = String(payload.conversationId ?? '');
    switch (row.type) {
      case 'conversation.created': {
        const members = (payload.members as string[] | undefined) ?? [];
        const out: Emission[] = [];
        for (const accountId of members) {
          const conversation = await this.service
            .conversationFor({ accountId, sessionId: '' }, conversationId)
            .catch((error: unknown) => {
              if (error instanceof Error && 'code' in error && error.code === 'NOT_FOUND')
                return null;
              throw error;
            });
          if (conversation)
            out.push({ accountId, event: 'conversation.created', payload: { conversation } });
        }
        return out;
      }
      case 'message.created':
      case 'message.updated':
      case 'message.deleted':
      case 'reaction.changed': {
        const message = await this.store.read((client) =>
          client.message.findUnique({
            where: { id: String(payload.messageId) },
            include: {
              hiddenFor: { select: { accountId: true } },
              conversation: {
                select: { members: { select: { accountId: true, clearedSequence: true } } },
              },
            },
          }),
        );
        if (!message) return [];
        const hidden = new Set(message.hiddenFor.map((h) => h.accountId));
        const out: Emission[] = [];
        for (const member of message.conversation.members) {
          // Nothing about a message the member hid or cleared away.
          if (hidden.has(member.accountId) || message.sequence <= member.clearedSequence) continue;
          const view = await this.service.oneView(message, member.accountId);
          out.push({
            accountId: member.accountId,
            event: row.type,
            payload:
              row.type === 'reaction.changed'
                ? {
                    conversationId,
                    messageId: view.id,
                    reactions: view.reactions,
                    reactionVersion: view.reactionVersion,
                  }
                : { message: view },
          });
        }
        return out;
      }
      case 'pins.changed': {
        const conversation = await this.store.read((client) =>
          client.conversation.findUnique({
            where: { id: conversationId },
            select: { pinsVersion: true, members: { select: { accountId: true } } },
          }),
        );
        // Only that something changed: each member reads the pins they may see.
        return (conversation?.members ?? []).map((member) => ({
          accountId: member.accountId,
          event: 'pins.changed',
          payload: { conversationId, version: conversation!.pinsVersion },
        }));
      }
      case 'conversation.updated': {
        const accountId = String(payload.accountId);
        const conversation = await this.service
          .conversationFor({ accountId, sessionId: '' }, conversationId)
          .catch((error: unknown) => {
            if (error instanceof Error && 'code' in error && error.code === 'NOT_FOUND')
              return null;
            throw error;
          });
        return conversation
          ? [{ accountId, event: 'conversation.updated', payload: { conversation } }]
          : [];
      }
      case 'profile.updated': {
        const accountId = String(payload.accountId);
        const profile = await this.service.profileOf(accountId);
        return profile ? [{ accountId, event: 'profile.updated', payload: { profile } }] : [];
      }
      case 'upload.updated': {
        // Only the uploader's own sockets: state and name, no storage address.
        const accountId = String(payload.accountId);
        const upload = await this.upload?.(accountId, String(payload.uploadId));
        return upload ? [{ accountId, event: 'upload.updated', payload: { upload } }] : [];
      }
      case 'message.hidden':
        return [
          {
            accountId: String(payload.accountId),
            event: 'message.hidden',
            payload: { conversationId, messageId: payload.messageId },
          },
        ];
      case 'receipt.updated': {
        const members = await this.store.read((client) =>
          client.conversationMember.findMany({
            where: { conversationId },
            select: { accountId: true },
          }),
        );
        const reader = String(payload.accountId);
        const own = await this.service.ownReceipt(reader, conversationId);
        // Read at delivery time: a receipt queued before a block never crosses it. Only the
        // reader's own devices hear about it then.
        const peer = members.find((member) => member.accountId !== reader);
        const blocked = peer ? (await this.blocks(reader, peer.accountId)).length > 0 : false;
        const told = blocked ? members.filter((member) => member.accountId === reader) : members;
        return told.map((member) => ({
          accountId: member.accountId,
          event: 'receipt.updated',
          payload: {
            conversationId,
            accountId: reader,
            // The reader's other tabs get their real cursors and unread count. The other member
            // gets only what the reader shares (MA-DEC-037).
            ...(member.accountId === reader
              ? own
              : {
                  delivered: payload.delivered,
                  read: payload.sharedRead ?? 0,
                }),
          },
        }));
      }
      case 'block.changed': {
        // Only the person who blocked is told; the blocked person learns nothing new. The
        // state is read now: a retried block must not come back after an unblock.
        const accountId = String(payload.accountId);
        const other = String(payload.otherAccountId);
        const blocks = await this.blocks(accountId, other);
        return [
          {
            accountId,
            event: 'block.changed',
            payload: {
              accountId: other,
              blocked: blocks.some((block) => block.blockerAccountId === accountId),
            },
          },
        ];
      }
      default:
        return [];
    }
  }
}
