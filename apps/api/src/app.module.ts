import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import type { AiConfig } from './ai/ai.config.js';
import { AiModule } from './ai/ai.module.js';
import { DatabaseHealthService } from './database-health.service.js';
import { DatabaseModule } from './database.module.js';
import { SharingModule } from './sharing/sharing.module.js';
import { FeedModule } from './feed/feed.module.js';
import { HealthController } from './health.controller.js';
import type { IdentityConfig } from './identity/identity.config.js';
import { IdentityModule } from './identity/identity.module.js';
import { MarketplaceModule } from './marketplace/marketplace.module.js';
import type { MessengerConfig } from './messenger/messenger.config.js';
import { MessengerModule } from './messenger/messenger.module.js';
import { OrganizationsModule } from './organizations/organizations.module.js';
import { PeopleModule } from './people/people.module.js';
import { ProfileModule } from './professional-network/profile.module.js';
import { RelationshipsModule } from './professional-network/relationships.module.js';
import { DenyByDefaultGuard } from './security.js';

@Module({})
export class AppModule {
  /** Identity routes exist only when a validated identity configuration is passed. */
  static create(
    identity?: IdentityConfig,
    messenger?: MessengerConfig,
    professionalProfile = false,
    marketplace = false,
    workspaces = false,
    ai?: AiConfig,
  ): DynamicModule {
    const messaging =
      identity && messenger
        ? MessengerModule.register(messenger, undefined, professionalProfile)
        : null;
    return {
      module: AppModule,
      imports: [
        DatabaseModule,
        ...(identity ? [IdentityModule.register(identity)] : []),
        ...(messaging ? [messaging] : []),
        ...(identity && professionalProfile
          ? [ProfileModule, RelationshipsModule, PeopleModule]
          : []),
        ...(identity && professionalProfile ? [FeedModule] : []),
        // Posts shared into private conversations need both.
        ...(messaging && professionalProfile ? [SharingModule.register(messaging)] : []),
        ...(identity && marketplace ? [MarketplaceModule] : []),
        ...(identity && workspaces ? [OrganizationsModule] : []),
        ...(identity && ai ? [AiModule.register(ai)] : []),
      ],
      controllers: [HealthController],
      providers: [DatabaseHealthService, { provide: APP_GUARD, useClass: DenyByDefaultGuard }],
    };
  }
}
