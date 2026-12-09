import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { OwnerDatabaseService } from '../owner-database.service.js';

export type Tx = Prisma.TransactionClient;

/** Messenger's only path to its schema: the messenger owner pool (ADR-014). */
export class MessengerStore {
  constructor(private readonly database: Pick<OwnerDatabaseService, 'withOwner'>) {}

  tx<T>(operation: (tx: Tx) => Promise<T>): Promise<T> {
    return this.database.withOwner('messenger', (client: PrismaClient) =>
      client.$transaction(operation, { maxWait: 2500, timeout: 5000 }),
    );
  }

  read<T>(operation: (client: PrismaClient) => Promise<T>): Promise<T> {
    return this.database.withOwner('messenger', operation);
  }
}
