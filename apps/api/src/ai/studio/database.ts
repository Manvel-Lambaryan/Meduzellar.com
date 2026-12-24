/** AI Studio's access to its own schema, through the `custom_ai` owner role only. */
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { uuidv7 } from '../../identity/crypto.js';
import type { OwnerDatabaseService } from '../../owner-database.service.js';

export type Tx = Omit<
  PrismaClient,
  '$connect' | '$disconnect' | '$on' | '$transaction' | '$extends' | '$use'
>;

export class StudioDatabase {
  constructor(private readonly database: OwnerDatabaseService) {}

  read<T>(operation: (client: PrismaClient) => Promise<T>): Promise<T> {
    return this.database.withOwner('custom_ai', operation);
  }

  tx<T>(operation: (tx: Tx) => Promise<T>): Promise<T> {
    return this.read((client) => client.$transaction(operation, { maxWait: 2500, timeout: 5000 }));
  }
}

/** Who did what to which record. Never content: ids, versions and settings only. */
export async function audit(
  tx: Tx,
  actorId: string,
  action: string,
  entity: string,
  entityId?: string | number,
  details: Prisma.InputJsonObject = {},
): Promise<void> {
  await tx.aiAuditEvent.create({
    data: {
      id: uuidv7(),
      actorId,
      action,
      entity,
      entityId: entityId === undefined ? null : String(entityId),
      details,
    },
  });
}
