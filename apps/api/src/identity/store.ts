import type { Prisma, PrismaClient } from '../generated/prisma/client.js';
import type { OwnerDatabaseService } from '../owner-database.service.js';

export type Tx = Prisma.TransactionClient;

/** Identity's only path to its schema: the identity owner pool (ADR-014). */
export class IdentityStore {
  constructor(private readonly database: Pick<OwnerDatabaseService, 'withOwner'>) {}

  /** One short transaction; network calls (email, SMS, hashing) stay outside it. */
  tx<T>(operation: (tx: Tx) => Promise<T>): Promise<T> {
    return this.database.withOwner('identity', (client: PrismaClient) =>
      client.$transaction(operation, { maxWait: 2500, timeout: 5000 }),
    );
  }

  read<T>(operation: (client: PrismaClient) => Promise<T>): Promise<T> {
    return this.database.withOwner('identity', operation);
  }
}

/** Serializes concurrent work on one account (verification, rotation, activation). */
export async function lockAccount(tx: Tx, accountId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM identity.account WHERE id = ${accountId}::uuid FOR UPDATE`;
}
