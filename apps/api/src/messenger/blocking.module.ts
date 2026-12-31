import { Module } from '@nestjs/common';
import { BLOCKING_SOURCE } from '../contracts/blocking.js';
import type { IdentityAccess } from '../identity/access.js';
import { IDENTITY_ACCESS } from '../identity/identity.controller.js';
import { OwnerDatabaseService } from '../owner-database.service.js';
import { MessengerBlockingSource } from './blocking-source.js';
import { MessengerStore } from './store.js';

/**
 * Provides the authoritative blocking source to modules that show one person's content to
 * another. It does not depend on Messenger being switched on: if the blocks cannot be read,
 * the source fails and its callers refuse.
 */
@Module({
  providers: [
    {
      provide: BLOCKING_SOURCE,
      inject: [OwnerDatabaseService, IDENTITY_ACCESS],
      useFactory: (database: OwnerDatabaseService, identity: IdentityAccess) =>
        new MessengerBlockingSource(new MessengerStore(database), identity),
    },
  ],
  exports: [BLOCKING_SOURCE],
})
export class BlockingModule {}
