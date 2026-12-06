import type { Prisma } from '../generated/prisma/client.js';
import { keyedHash, uuidv7 } from './crypto.js';
import type { Tx } from './store.js';

/**
 * Security events (who did what, with a keyed hash of the IP, never the IP) and the
 * transactional outbox of `identity.*` integration events. Both write inside the caller's
 * transaction, so they commit or roll back with the change they describe.
 */
export class IdentityAudit {
  constructor(private readonly pepper: Buffer) {}

  async event(tx: Tx, accountId: string | null, type: string, ip?: string): Promise<void> {
    await tx.securityEvent.create({
      data: {
        id: uuidv7(),
        accountId,
        type,
        ipHash: ip ? keyedHash(this.pepper, 'ip', ip) : null,
      },
    });
  }

  async outbox(
    tx: Tx,
    type: string,
    accountId: string,
    payload: Prisma.InputJsonValue,
    correlationId?: string,
  ): Promise<void> {
    await tx.outboxEvent.create({
      data: {
        id: uuidv7(),
        type,
        aggregateId: accountId,
        payload,
        correlationId: correlationId ?? null,
      },
    });
  }
}
