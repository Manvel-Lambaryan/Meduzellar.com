import { type DynamicModule, Inject, Logger, Module, type OnModuleDestroy } from '@nestjs/common';
import type { Redis } from 'ioredis';
import {
  FileMailbox,
  LocalCopySender,
  MemoryMailbox,
  type MessageSender,
} from '../notifications/messaging.js';
import { ResendEmail, ResendError } from '../notifications/resend.js';
import { SmtpEmail, SmtpError } from '../notifications/smtp.js';
import { TwilioError, TwilioSms } from '../notifications/twilio.js';
import { OwnerDatabaseService } from '../owner-database.service.js';
import { IdentityAccess } from './access.js';
import {
  CookieJar,
  IDENTITY_ACCESS,
  IDENTITY_CONFIG,
  IDENTITY_SERVICE,
  IdentityController,
  OAUTH_SERVICE,
  SESSIONS,
} from './identity.controller.js';
import { IDENTITY_ACTORS, IdentityActors } from './actor.js';
import type { IdentityConfig } from './identity.config.js';
import { IdentityService } from './identity.service.js';
import { OAuthService } from './oauth.service.js';
import { GitHubOAuth } from './github.js';
import { GoogleOidc, type OidcProvider } from './oidc.js';
import { PwnedPasswordsRange, RateLimits, TurnstileCheck, connectRedis } from './protection.js';
import { Sessions } from './sessions.js';
import { IdentityStore } from './store.js';

const REDIS = Symbol('REDIS');

const log = new Logger('Identity');

function providerReason(error: unknown): string {
  return error instanceof ResendError || error instanceof SmtpError || error instanceof TwilioError
    ? error.reason
    : 'error';
}

/**
 * Builds the sender for one channel. In production a real provider sends directly and its
 * failures reach `deliver()`. Outside production every message is also kept in the local
 * mailbox, so a provider that refuses a test address (Resend's test sender, a Twilio trial
 * account) never blocks local work.
 */
function messageSender(
  config: IdentityConfig,
  channel: 'email' | 'sms',
  provider: MessageSender | undefined,
  development: 'file' | 'memory',
): MessageSender {
  const directory = `${config.mailboxDirectory}/${channel}`;
  if (!provider) return development === 'memory' ? new MemoryMailbox() : new FileMailbox(directory);
  if (config.production) return provider;
  return new LocalCopySender(provider, new FileMailbox(directory), (message, error) => {
    log.warn(
      `Provider did not send ${channel} ${message.purpose} (${providerReason(error)}); the code is in the local mailbox`,
    );
  });
}

function emailSender(config: IdentityConfig): MessageSender {
  const provider = config.smtp
    ? new SmtpEmail(config.smtp)
    : config.resend
      ? new ResendEmail(config.resend)
      : undefined;
  return messageSender(
    config,
    'email',
    provider,
    config.emailAdapter === 'memory' ? 'memory' : 'file',
  );
}

function smsSender(config: IdentityConfig): MessageSender {
  // Phone numbers are off: nothing may reach this sender (the service checks first).
  if (config.smsAdapter === 'none') {
    return {
      send: () => Promise.reject(new Error('SMS is turned off (SMS_ADAPTER=none)')),
    };
  }
  const provider = config.twilio ? new TwilioSms(config.twilio) : undefined;
  return messageSender(config, 'sms', provider, config.smsAdapter === 'memory' ? 'memory' : 'file');
}

class RedisLifecycle implements OnModuleDestroy {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async onModuleDestroy(): Promise<void> {
    this.redis.disconnect();
  }
}

/**
 * Identity (B-01). Built only when IDENTITY_ENABLED=1, from a validated configuration.
 * Global so other modules can inject its one public contract, IDENTITY_ACCESS.
 */
@Module({})
export class IdentityModule {
  static register(config: IdentityConfig): DynamicModule {
    return {
      module: IdentityModule,
      global: true,
      exports: [IDENTITY_ACCESS, IDENTITY_ACTORS, IDENTITY_CONFIG, RateLimits],
      controllers: [IdentityController],
      providers: [
        { provide: IDENTITY_CONFIG, useValue: config },
        { provide: REDIS, useFactory: () => connectRedis(config.redisUrl, 'identity') },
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
          provide: IDENTITY_ACCESS,
          inject: [IdentityStore, SESSIONS],
          useFactory: (store: IdentityStore, sessions: Sessions) =>
            new IdentityAccess(new CookieJar(config), sessions, store),
        },
        {
          provide: IDENTITY_ACTORS,
          inject: [SESSIONS, IdentityStore],
          useFactory: (sessions: Sessions, store: IdentityStore) =>
            new IdentityActors(sessions, store),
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
              new TurnstileCheck({
                secret: config.turnstileSecret,
                hostname: new URL(config.publicOrigin).hostname,
                strict: config.production,
              }),
              new PwnedPasswordsRange(),
              email,
              smsSender(config),
            ),
        },
        {
          provide: OAUTH_SERVICE,
          inject: [IdentityStore, SESSIONS, RateLimits, 'EMAIL_SENDER'],
          useFactory: (
            store: IdentityStore,
            sessions: Sessions,
            limits: RateLimits,
            email: MessageSender,
          ) => {
            const providers = new Map<string, OidcProvider>();
            if (config.google)
              providers.set('google', new GoogleOidc(config.google, config.production));
            if (config.github) providers.set('github', new GitHubOAuth(config.github));
            return new OAuthService(config, store, sessions, limits, email, providers);
          },
        },
      ],
    };
  }
}
