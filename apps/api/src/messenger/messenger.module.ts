import {
  type DynamicModule,
  Inject,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { IdentityAccess } from '../identity/access.js';
import { IDENTITY_ACCESS } from '../identity/identity.controller.js';
import { connectRedis } from '../identity/protection.js';
import { OwnerDatabaseService } from '../owner-database.service.js';
import { CallService } from './calls.js';
import { MessageContent } from './content.js';
import { MessageInteractions } from './interactions.js';
import {
  MESSENGER_INTERACTIONS,
  MESSENGER_LIMITS,
  MESSENGER_MEDIA,
  MessengerController,
  OUTBOX_RELAY,
} from './messenger.controller.js';
import type { MessengerConfig } from './messenger.config.js';
import { MessengerLimits } from './limits.js';
import { MediaService } from './media.js';
import { ProfileService } from '../professional-network/public.js';
import { MessengerService } from './messenger.service.js';
import {
  CALLS,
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

class MessengerLifecycle implements OnApplicationBootstrap, OnModuleDestroy {
  private unsubscribe: (() => void) | undefined;

  constructor(
    @Inject(MESSENGER_REDIS) private readonly redis: Redis,
    @Inject(OUTBOX_RELAY) private readonly relay: OutboxRelay,
    @Inject(MESSENGER_ACCESS) private readonly access: IdentityAccess,
    @Inject(MESSENGER_SERVICE) private readonly messenger: MessengerService,
    @Optional() @Inject(MESSENGER_MEDIA) private readonly media: MediaService | null = null,
  ) {}

  /**
   * Every ACTIVE account gets a public profile (MA-DEC-027): at once when it signs in or is
   * activated, and accounts activated earlier in one background pass at start-up. Failures
   * are logged without details and never stop the API.
   */
  onApplicationBootstrap(): void {
    this.media?.run();
    this.unsubscribe = this.access.onAccountActive((accountId) =>
      this.messenger.ensureProfile(accountId).then(
        () => undefined,
        (error: unknown) =>
          log.warn(
            `Profile provisioning failed (${error instanceof Error ? error.name : 'error'})`,
          ),
      ),
    );
    void this.messenger.provisionMissingProfiles().then(
      (created) => created && log.log(`Created ${created} missing Messenger profiles`),
      (error: unknown) =>
        log.warn(`Profile catch-up failed (${error instanceof Error ? error.name : 'error'})`),
    );
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.relay.stop();
    this.media?.stop();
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
    redis: Redis = connectRedis(config.redisUrl, 'messenger'),
    professionalProfiles = false,
  ): DynamicModule {
    // Media finishes in the background: its events are published at once through this.
    let relay: OutboxRelay | undefined;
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
          inject: [
            MessengerStore,
            MESSENGER_ACCESS,
            MESSENGER_LIMITS,
            PRESENCE,
            OwnerDatabaseService,
          ],
          useFactory: (
            store: MessengerStore,
            access: IdentityAccess,
            limits: MessengerLimits,
            presence: Presence,
            database: OwnerDatabaseService,
          ) =>
            new MessengerService(
              store,
              new MessageContent(config.kek, config.kekId),
              access,
              limits,
              presence,
              // Shared professional summaries (MA-DEC-034), only where B-03a is enabled.
              professionalProfiles ? new ProfileService(database) : null,
              config.voice,
            ),
        },
        {
          provide: MESSENGER_INTERACTIONS,
          inject: [MESSENGER_SERVICE],
          useFactory: (service: MessengerService) => new MessageInteractions(service),
        },
        {
          // Media and files (MA-DEC-038); null where they are off (production).
          provide: MESSENGER_MEDIA,
          inject: [MESSENGER_SERVICE],
          useFactory: (service: MessengerService) =>
            config.media
              ? new MediaService(
                  service,
                  config.media,
                  (event, objectId, detail) =>
                    log.log(`${event} ${objectId}${detail ? ` ${detail}` : ''}`),
                  () => relay?.kick(),
                  (error) =>
                    log.warn(
                      `Media processing failed (${error instanceof Error ? error.name : 'error'})`,
                    ),
                )
              : null,
        },
        {
          // One-to-one voice calls (MA-DEC-036); null where they are off (production).
          provide: CALLS,
          inject: [MessengerStore, MESSENGER_SERVICE, MESSENGER_LIMITS],
          useFactory: (
            store: MessengerStore,
            service: MessengerService,
            limits: MessengerLimits,
          ) =>
            config.calls
              ? new CallService(redis, store, service, limits, config.calls, (error) =>
                  log.warn(
                    `Call bookkeeping failed (${error instanceof Error ? error.name : 'error'})`,
                  ),
                )
              : null,
        },
        MessengerGateway,
        {
          provide: OUTBOX_RELAY,
          inject: [MessengerStore, MESSENGER_SERVICE, MessengerGateway, MESSENGER_MEDIA],
          useFactory: (
            store: MessengerStore,
            service: MessengerService,
            gateway: MessengerGateway,
            media: MediaService | null,
          ) => {
            relay = new OutboxRelay(
              store,
              service,
              gateway,
              (error) =>
                log.warn(
                  `Outbox relay pass failed (${error instanceof Error ? error.name : 'error'})`,
                ),
              media ? (accountId, uploadId) => media.uploadFor(accountId, uploadId) : null,
            );
            relay.start();
            return relay;
          },
        },
        MessengerLifecycle,
      ],
      // For the sharing module, which writes messages through the same service and relay.
      exports: [MESSENGER_SERVICE, OUTBOX_RELAY],
    };
  }
}
