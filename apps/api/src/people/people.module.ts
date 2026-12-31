import { Module } from '@nestjs/common';
import type { IdentityAccess } from '../identity/access.js';
import { IDENTITY_ACCESS } from '../identity/identity.controller.js';
import { RateLimits } from '../identity/protection.js';
import { DirectoryModule, MessengerDirectory } from '../messenger/public.js';
import { OwnerDatabaseService } from '../owner-database.service.js';
import {
  ProfileService,
  RELATIONSHIP_SERVICE,
  RelationshipsModule,
  type RelationshipService,
} from '../professional-network/public.js';
import { PeopleController } from './people.controller.js';
import { PeopleService } from './people.service.js';

/** Composes Messenger's and Professional Network's public contracts; owns no data. */
@Module({
  imports: [DirectoryModule, RelationshipsModule],
  controllers: [PeopleController],
  providers: [
    {
      provide: PeopleService,
      inject: [
        IDENTITY_ACCESS,
        MessengerDirectory,
        OwnerDatabaseService,
        RELATIONSHIP_SERVICE,
        RateLimits,
      ],
      useFactory: (
        identity: IdentityAccess,
        directory: MessengerDirectory,
        database: OwnerDatabaseService,
        relationships: RelationshipService,
        limits: RateLimits,
      ) =>
        new PeopleService({
          identity,
          directory,
          profiles: new ProfileService(database),
          relationships,
          limits,
        }),
    },
  ],
})
export class PeopleModule {}
