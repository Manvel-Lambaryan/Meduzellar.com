import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { DatabaseHealthService } from './database-health.service.js';
import { DatabaseModule } from './database.module.js';
import { HealthController } from './health.controller.js';
import type { IdentityConfig } from './identity/identity.config.js';
import { IdentityModule } from './identity/identity.module.js';
import type { MessengerConfig } from './messenger/messenger.config.js';
import { MessengerModule } from './messenger/messenger.module.js';
import { DenyByDefaultGuard } from './security.js';

@Module({})
export class AppModule {
  /**
   * Identity routes exist only when a validated identity configuration is passed; Messenger
   * routes and its socket gateway only with a validated Messenger configuration too.
   */
  static create(identity?: IdentityConfig, messenger?: MessengerConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DatabaseModule,
        ...(identity ? [IdentityModule.register(identity)] : []),
        ...(identity && messenger ? [MessengerModule.register(messenger)] : []),
      ],
      controllers: [HealthController],
      providers: [DatabaseHealthService, { provide: APP_GUARD, useClass: DenyByDefaultGuard }],
    };
  }
}
