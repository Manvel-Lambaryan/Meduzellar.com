import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DatabaseHealthService } from './database-health.service.js';
import { DatabaseModule } from './database.module.js';
import { HealthController } from './health.controller.js';
import type { IdentityConfig } from './identity/identity.config.js';
import { IdentityModule } from './identity/identity.module.js';
import { MarketplaceModule } from './marketplace/marketplace.module.js';
import type { MessengerConfig } from './messenger/messenger.config.js';
import { MessengerModule } from './messenger/messenger.module.js';
import { ProfileModule } from './professional-network/profile.module.js';
import { DenyByDefaultGuard } from './security.js';

@Module({})
export class AppModule {
  /** Identity routes exist only when a validated identity configuration is passed. */
  static create(
    identity?: IdentityConfig,
    messenger?: MessengerConfig,
    professionalProfile = false,
    marketplace = false,
  ): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DatabaseModule,
        ...(identity ? [IdentityModule.register(identity)] : []),
        ...(identity && messenger
          ? [MessengerModule.register(messenger, undefined, professionalProfile)]
          : []),
        ...(identity && professionalProfile ? [ProfileModule] : []),
        ...(identity && marketplace ? [MarketplaceModule] : []),
      ],
      controllers: [HealthController],
      providers: [DatabaseHealthService, { provide: APP_GUARD, useClass: DenyByDefaultGuard }],
    };
  }
}
