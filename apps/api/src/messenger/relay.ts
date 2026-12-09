import type { MessengerService, OutboxType } from './messenger.service.js';
import type { MessengerStore } from './store.js';

/** Where events go: one account's sockets (all its tabs and devices). */
export type RealtimeSink = {
  toAccount(accountId: string, event: string, payload: unknown): void;
  /** A block between these accounts was added or removed: drop cached typing targets. */
  blockChanged?(accountIds: readonly string[]): void;
};

type Emission = { accountId: string; event: string; payload: unknown };
type Row = { id: string; type: OutboxType; payload: Record<string, unknown> };

/**
 * Transactional outbox relay (CT §4.1): reads committed, unpublished events, turns them into
 * per-account socket events from the current database state, and marks them published.
 * At-least-once: clients de-duplicate by message id and revision. `FOR UPDATE SKIP LOCKED`
 * lets several API instances relay without sending one event twice at the same time.
 * Events are emitted only after the batch is marked published, so a crash can lose a live
 * event but never invent one; clients recover anything missed from history by sequence.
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
    // Claim and mark in one short transaction; build the events after commit, so the
    // transaction never waits on another connection of the same (small) owner pool.
    const rows = await this.store.tx(async (tx) => {
      const claimed = await tx.$queryRaw<Row[]>`
        SELECT id, type, payload
          FROM messenger.outbox_event
         WHERE published_at IS NULL
         ORDER BY created_at, id
         LIMIT ${limit}
           FOR UPDATE SKIP LOCKED`;
      if (claimed.length)
        await tx.messengerOutboxEvent.updateMany({
          where: { id: { in: claimed.map((row) => row.id) } },
          data: { publishedAt: new Date() },
        });
      return claimed;
    });
    for (const row of rows) {
      try {
        if (row.type === 'block.changed')
          this.sink.blockChanged?.([
            String(row.payload.accountId),
            String(row.payload.otherAccountId),
          ]);
        for (const emission of await this.emissionsFor(row))
          this.sink.toAccount(emission.accountId, emission.event, emission.payload);
      } catch (error) {
        // One bad event never blocks the rest; clients resynchronize by sequence.
        this.onError(error);
      }
    }
    return rows.length;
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
            .catch(() => null);
          if (conversation)
            out.push({ accountId, event: 'conversation.created', payload: { conversation } });
        }
        return out;
      }
      case 'message.created':
      case 'message.updated':
      case 'message.deleted': {
        const message = await this.store.read((client) =>
          client.message.findUnique({
            where: { id: String(payload.messageId) },
            include: {
              hiddenFor: { select: { accountId: true } },
              conversation: { select: { members: { select: { accountId: true } } } },
            },
          }),
        );
        if (!message) return [];
        const hidden = new Set(message.hiddenFor.map((h) => h.accountId));
        return message.conversation.members
          .filter((member) => !hidden.has(member.accountId))
          .map((member) => ({
            accountId: member.accountId,
            event: row.type,
            payload: { message: this.service.messageView(message, member.accountId) },
          }));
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
        return members.map((member) => ({
          accountId: member.accountId,
          event: 'receipt.updated',
          payload: {
            conversationId,
            accountId: payload.accountId,
            delivered: payload.delivered,
            read: payload.read,
          },
        }));
      }
      case 'block.changed':
        // Only the person who blocked is told; the blocked person learns nothing new.
        return [
          {
            accountId: String(payload.accountId),
            event: 'block.changed',
            payload: { accountId: payload.otherAccountId, blocked: payload.blocked },
          },
        ];
      default:
        return [];
    }
  }
}
