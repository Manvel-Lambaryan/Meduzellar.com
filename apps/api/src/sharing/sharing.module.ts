import { type DynamicModule, Logger, Module } from '@nestjs/common';
import { FeedModule, FeedService } from '../feed/public.js';
import { RateLimits } from '../identity/protection.js';
import { MESSENGER_SERVICE, type MessengerService } from '../messenger/public.js';
import { ShareController } from './share.controller.js';
import { ShareService } from './share.service.js';

const log = new Logger('Sharing');

/** Exists only where both Messenger and Feed do; see share.service.ts. */
@Module({})
export class SharingModule {
  /** The same Messenger module object the application imports, so there is one instance. */
  static register(messenger: DynamicModule): DynamicModule {
    return {
      module: SharingModule,
      imports: [messenger, FeedModule],
      controllers: [ShareController],
      providers: [
        {
          provide: ShareService,
          inject: [FeedService, MESSENGER_SERVICE, RateLimits],
          useFactory: (feed: FeedService, service: MessengerService, limits: RateLimits) =>
            new ShareService({
              feed,
              messenger: service,
              limits,
              unexpected: (error) =>
                log.warn(`Share failed (${error instanceof Error ? error.name : 'error'})`),
            }),
        },
      ],
    };
  }
}
