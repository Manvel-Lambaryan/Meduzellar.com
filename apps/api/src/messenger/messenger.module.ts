import { type DynamicModule, Inject, Logger, Module, type OnModuleDestroy } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { IdentityAccess } from '../identity/access.js';
import { IDENTITY_ACCESS } from '../identity/identity.controller.js';
import { connectRedis } from '../identity/protection.js';
import { OwnerDatabaseService } from '../owner-database.service.js';
import { MessageContent } from './content.js';
import { MESSENGER_LIMITS, MessengerController, OUTBOX_RELAY } from './messenger.controller.js';
import type { MessengerConfig } from './messenger.config.js';
import { MessengerLimits } from './limits.js';
import { MessengerService } from './messenger.service.js';
import {
  MESSENGER_ACCESS,
  MESSENGER_REDIS,
  MESSENGER_SERVICE,
  MessengerGateway,
  PRESENCE,
  Presence,
  SOCKET_TICKETS,
  SocketTickets,
} from './realtime.js';
import { OutboxRelay } from './relay.js';
import { MessengerStore } from './store.js';

const log = new Logger('Messenger');

class MessengerLifecycle implements OnModuleDestroy {
  constructor(
    @Inject(MESSENGER_REDIS) private readonly redis: Redis,
    @Inject(OUTBOX_RELAY) private readonly relay: OutboxRelay,
  ) {}

  onModuleDestroy(): void {
    this.relay.stop();
    this.redis.disconnect();
  }
}

/**
 * Messenger private messaging (MA-DEC-022). Built only when MESSENGER_ENABLED=1 with a
 * validated configuration; uses Identity only through IDENTITY_ACCESS.
 */
@Module({})
export class MessengerModule {
  static register(
    config: MessengerConfig,
    redis: Redis = connectRedis(config.redisUrl),
  ): DynamicModule {
    return {
      module: MessengerModule,
      controllers: [MessengerController],
      providers: [
        { provide: MESSENGER_REDIS, useValue: redis },
        { provide: MESSENGER_ACCESS, useExisting: IDENTITY_ACCESS },
        {
          provide: MessengerStore,
          inject: [OwnerDatabaseService],
          useFactory: (database: OwnerDatabaseService) => new MessengerStore(database),
        },
        { provide: MESSENGER_LIMITS, useFactory: () => new MessengerLimits(redis) },
        { provide: PRESENCE, useFactory: () => new Presence(redis) },
        { provide: SOCKET_TICKETS, useFactory: () => new SocketTickets(redis) },
        {
          provide: MESSENGER_SERVICE,
          inject: [MessengerStore, MESSENGER_ACCESS, MESSENGER_LIMITS, PRESENCE],
          useFactory: (
            store: MessengerStore,
            access: IdentityAccess,
            limits: MessengerLimits,
            presence: Presence,
          ) =>
            new MessengerService(
              store,
              new MessageContent(config.kek, config.kekId),
              access,
              limits,
              presence,
            ),
        },
        MessengerGateway,
        {
          provide: OUTBOX_RELAY,
          inject: [MessengerStore, MESSENGER_SERVICE, MessengerGateway],
          useFactory: (
            store: MessengerStore,
            service: MessengerService,
            gateway: MessengerGateway,
          ) => {
            const relay = new OutboxRelay(store, service, gateway, (error) =>
              log.warn(
                `Outbox relay pass failed (${error instanceof Error ? error.name : 'error'})`,
              ),
            );
            relay.start();
            return relay;
          },
        },
        MessengerLifecycle,
      ],
    };
  }
}
