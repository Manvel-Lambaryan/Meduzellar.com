import { type DynamicModule, Inject, Logger, Module, type OnModuleDestroy } from '@nestjs/common';
import type { Redis } from 'ioredis';
import type { IdentityConfig } from '../identity/identity.config.js';
import { IDENTITY_CONFIG } from '../identity/identity.controller.js';
import { connectRedis } from '../identity/protection.js';
import { OwnerDatabaseService } from '../owner-database.service.js';
import type { AiConfig } from './ai.config.js';
import { AiController } from './ai.controller.js';
import { AiService } from './ai.service.js';
import { AI_CONFIG, AI_LIMITS, AI_SERVICE } from './ai.tokens.js';
import { createAssistant, type Assistant } from './studio/container.js';
import { StudioContentController } from './studio/content.controller.js';
import { StudioQualityController } from './studio/quality.controller.js';
import { StudioController } from './studio/studio.controller.js';
import { STUDIO } from './studio/studio.base.js';

const AI_REDIS = Symbol('AI_REDIS');
const ASSISTANT = Symbol('ASSISTANT');

class AiRedisLifecycle implements OnModuleDestroy {
  constructor(@Inject(AI_REDIS) private readonly redis: Redis) {}

  async onModuleDestroy(): Promise<void> {
    this.redis.disconnect();
  }
}

/**
 * The AI Assistant (MA-DEC-043) and, when configured, AI Studio (MA-DEC-044). Needs the
 * Identity module, which provides the actor.
 */
@Module({})
export class AiModule {
  static register(config: AiConfig): DynamicModule {
    const studio = config.studio !== undefined;
    return {
      module: AiModule,
      controllers: [
        AiController,
        ...(studio ? [StudioController, StudioContentController, StudioQualityController] : []),
      ],
      providers: [
        { provide: AI_CONFIG, useValue: config },
        {
          provide: AI_REDIS,
          inject: [IDENTITY_CONFIG],
          useFactory: (identity: IdentityConfig) => connectRedis(identity.redisUrl, 'assistant'),
        },
        AiRedisLifecycle,
        {
          provide: ASSISTANT,
          inject: [IDENTITY_CONFIG, AI_REDIS, OwnerDatabaseService],
          useFactory: (identity: IdentityConfig, redis: Redis, database: OwnerDatabaseService) => {
            new Logger('Assistant').log(
              `Google Gemini, model ${config.model}, key configured: ${config.apiKey ? 'yes' : 'no'}, studio: ${studio ? 'on' : 'off'}`,
            );
            return createAssistant(config, identity, redis, database);
          },
        },
        {
          provide: AI_LIMITS,
          inject: [ASSISTANT],
          useFactory: (assistant: Assistant) => assistant.limits,
        },
        {
          provide: AI_SERVICE,
          inject: [ASSISTANT],
          useFactory: (assistant: Assistant) =>
            new AiService(
              config,
              assistant.limits,
              assistant.provider,
              undefined,
              assistant.studio,
            ),
        },
        ...(studio
          ? [
              {
                provide: STUDIO,
                inject: [ASSISTANT],
                useFactory: (assistant: Assistant) => assistant.studio,
              },
            ]
          : []),
      ],
    };
  }
}
