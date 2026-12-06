import { type DynamicModule, Inject, Module, type OnModuleDestroy } from '@nestjs/common';
import type { Redis } from 'ioredis';
import {
  FileMailbox,
  MemoryMailbox,
  ResendEmailSender,
  type MessageSender,
} from '../notifications/messaging.js';
import { OwnerDatabaseService } from '../owner-database.service.js';
import {
  IDENTITY_CONFIG,
  IDENTITY_SERVICE,
  IdentityController,
  OAUTH_SERVICE,
  SESSIONS,
} from './identity.controller.js';
import type { IdentityConfig } from './identity.config.js';
import { IdentityService } from './identity.service.js';
import { OAuthService } from './oauth.service.js';
import { GoogleOidc, type OidcProvider } from './oidc.js';
import { PwnedPasswordsRange, RateLimits, TurnstileCheck, connectRedis } from './protection.js';
import { Sessions } from './sessions.js';
import { IdentityStore } from './store.js';

const REDIS = Symbol('REDIS');

function sender(kind: IdentityConfig['smsAdapter'], directory: string): MessageSender {
  return kind === 'memory' ? new MemoryMailbox() : new FileMailbox(directory);
}

function emailSender(config: IdentityConfig): MessageSender {
  if (config.emailAdapter === 'resend' && config.resend)
    return new ResendEmailSender(config.resend);
  if (config.emailAdapter === 'resend') throw new Error('Resend is not configured');
  return sender(config.emailAdapter, `${config.mailboxDirectory}/email`);
}

class RedisLifecycle implements OnModuleDestroy {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onModuleDestroy(): Promise<void> {
    this.redis.disconnect();
  }
}

/** Identity (B-01). Built only when IDENTITY_ENABLED=1, from a validated configuration. */
@Module({})
export class IdentityModule {
  static register(config: IdentityConfig): DynamicModule {
    return {
      module: IdentityModule,
      controllers: [IdentityController],
      providers: [
        { provide: IDENTITY_CONFIG, useValue: config },
        { provide: REDIS, useFactory: () => connectRedis(config.redisUrl) },
        RedisLifecycle,
        {
          provide: IdentityStore,
          inject: [OwnerDatabaseService],
          useFactory: (database: OwnerDatabaseService) => new IdentityStore(database),
        },
        {
          provide: SESSIONS,
          inject: [IdentityStore, REDIS],
          useFactory: (store: IdentityStore, redis: Redis) => new Sessions(store, redis),
        },
        {
          provide: RateLimits,
          inject: [REDIS],
          useFactory: (redis: Redis) =>
            new RateLimits(config.codePepper, redis, { smsGlobalDaily: config.smsDailyLimit }),
        },
        {
          provide: 'EMAIL_SENDER',
          useFactory: () => emailSender(config),
        },
        {
          provide: IDENTITY_SERVICE,
          inject: [IdentityStore, SESSIONS, RateLimits, 'EMAIL_SENDER'],
          useFactory: (
            store: IdentityStore,
            sessions: Sessions,
            limits: RateLimits,
            email: MessageSender,
          ) =>
            new IdentityService(
              config,
              store,
              sessions,
              limits,
              new TurnstileCheck(config.turnstileSecret),
              new PwnedPasswordsRange(),
              email,
              sender(config.smsAdapter, `${config.mailboxDirectory}/sms`),
            ),
        },
        {
          provide: OAUTH_SERVICE,
          inject: [IdentityStore, SESSIONS, RateLimits, IDENTITY_SERVICE, 'EMAIL_SENDER'],
          useFactory: (
            store: IdentityStore,
            sessions: Sessions,
            limits: RateLimits,
            identity: IdentityService,
            email: MessageSender,
          ) => {
            const providers = new Map<string, OidcProvider>();
            if (config.google)
              providers.set('google', new GoogleOidc(config.google, config.production));
            return new OAuthService(config, store, sessions, limits, identity, email, providers);
          },
        },
      ],
    };
  }
}
