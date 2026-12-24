/** Builds the AI Studio's services (MA-DEC-044) once per process. */
import type { Redis } from 'ioredis';
import type { IdentityConfig } from '../../identity/identity.config.js';
import { IdentityError } from '../../identity/errors.js';
import { RateLimits } from '../../identity/protection.js';
import type { OwnerDatabaseService } from '../../owner-database.service.js';
import type { AiConfig } from '../ai.config.js';
import { AiError } from '../errors.js';
import { GeminiEmbeddings } from '../gemini.embeddings.js';
import { GeminiProvider } from '../gemini.provider.js';
import type { AssistantStudio } from '../pipeline.js';
import { ToolEngine } from '../tools/engine.js';
import { UsageRecorder } from '../usage.js';
import { StudioAccess } from './access.js';
import { AnswerService } from './answers.js';
import { StudioDatabase } from './database.js';
import { defaultConfig } from './configuration.js';
import { EvaluationService } from './evaluation.js';
import { FeedbackService } from './feedback.js';
import { KnowledgeService } from './knowledge.js';
import { ConfigurationStore } from './releases.js';
import type { RehearsalDeps } from './rehearsal.js';

export type Assistant = {
  limits: RateLimits;
  provider: GeminiProvider | undefined;
  studio: Studio | undefined;
};

export type Studio = AssistantStudio & {
  access: StudioAccess;
  configuration: ConfigurationStore;
  knowledge: KnowledgeService;
  feedback: FeedbackService;
  evaluation: EvaluationService;
  rehearsal: RehearsalDeps;
};

export function createAssistant(
  config: AiConfig,
  identity: IdentityConfig,
  redis: Redis | undefined,
  database: OwnerDatabaseService | undefined,
): Assistant {
  const limits = new RateLimits(identity.codePepper, redis, {
    aiMonth: config.monthlyMessages,
    aiDay: config.dailyRequests,
    ...(config.studio ? { aiEmbedDay: config.studio.dailyEmbeddings } : {}),
  });
  const connection = config.apiKey ? { apiKey: config.apiKey, baseUrl: config.baseUrl } : undefined;
  const provider = connection
    ? new GeminiProvider({
        ...connection,
        model: config.model,
        maxOutputTokens: config.maxOutputTokens,
      })
    : undefined;
  if (!config.studio || !database) return { limits, provider, studio: undefined };

  const db = new StudioDatabase(database);
  const embeddings = connection
    ? new GeminiEmbeddings({ ...connection, model: config.studio.embeddingModel })
    : undefined;
  const spendEmbeddings = async (texts: number) => {
    try {
      await limits.consume('aiEmbedDay', 'all', Math.max(1, texts));
    } catch (error) {
      if (error instanceof IdentityError && error.code === 'RATE_LIMITED') {
        throw new AiError('AI_DAILY_LIMIT', error.detail.retryAfter);
      }
      throw error;
    }
  };
  const access = new StudioAccess(config.studio.ownerIds, db);
  const configuration = new ConfigurationStore(db, defaultConfig(config.model));
  const tools = new ToolEngine(db);
  const usage = new UsageRecorder(db, identity.codePepper);
  const answers = new AnswerService(db, embeddings, spendEmbeddings);
  const knowledge = new KnowledgeService(db, configuration, embeddings, spendEmbeddings);
  const assistantStudio: AssistantStudio = {
    live: () => configuration.live(),
    role: (accountId) => access.role(accountId),
    db,
    answers,
    tools,
    embeddings,
    spendEmbeddings,
    usage,
  };
  const rehearsal: RehearsalDeps = { studio: assistantStudio, provider, config, limits };
  return {
    limits,
    provider,
    studio: {
      ...assistantStudio,
      access,
      configuration,
      knowledge,
      feedback: new FeedbackService(db, answers, knowledge),
      evaluation: new EvaluationService(db, configuration, rehearsal),
      rehearsal,
    },
  };
}
