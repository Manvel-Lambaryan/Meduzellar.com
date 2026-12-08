import { Module } from '@nestjs/common';
import { OwnerDatabaseService } from '../owner-database.service.js';
import { PROFILE_SERVICE, ProfileController } from './profile.controller.js';
import { ProfileService } from './profile.service.js';

/** Professional Network (B-03a). Needs the Identity module, which provides the actor. */
@Module({
  controllers: [ProfileController],
  providers: [
    {
      provide: PROFILE_SERVICE,
      inject: [OwnerDatabaseService],
      useFactory: (database: OwnerDatabaseService) => new ProfileService(database),
    },
  ],
})
export class ProfileModule {}
