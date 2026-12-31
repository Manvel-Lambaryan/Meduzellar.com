import { Module } from '@nestjs/common';
import type { IdentityAccess } from '../identity/access.js';
import { IDENTITY_ACCESS } from '../identity/identity.controller.js';
import { RateLimits } from '../identity/protection.js';
import { OwnerDatabaseService } from '../owner-database.service.js';
import { RELATIONSHIP_SERVICE, RelationshipController } from './relationships.controller.js';
import { RelationshipService } from './relationships.service.js';

/** Professional Network's relationships. Needs the Identity module. */
@Module({
  controllers: [RelationshipController],
  providers: [
    {
      provide: RELATIONSHIP_SERVICE,
      inject: [OwnerDatabaseService, IDENTITY_ACCESS, RateLimits],
      useFactory: (database: OwnerDatabaseService, identity: IdentityAccess, limits: RateLimits) =>
        new RelationshipService(database, identity, limits),
    },
  ],
  exports: [RELATIONSHIP_SERVICE],
})
export class RelationshipsModule {}
