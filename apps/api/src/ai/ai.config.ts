/**
 * AI Assistant configuration (MA-DEC-043): Google Gemini on its Free Tier, development only.
 * Off unless AI_ASSISTANT_ENABLED=1, and the API refuses to start with it in production. A
 * missing key does not stop the API: the assistant then answers that it is not configured.
 */

import { accountIds } from '../marketplace/enabled.js';

/**
 * Text models with a Free Tier (Google's pricing page, checked 2026-12-24). Whether a request
 * is billed depends on the billing tier of the key's Google project; this list only keeps
 * paid-only models (Pro) out.
 */
export const freeTierModels = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite', // Google shuts it down on 2027-05-07.
  'gemini-3.6-flash',
  'gemini-3.8-flash',
] as const;

export type FreeTierModel = (typeof freeTierModels)[number];

export const geminiApiUrl = 'https://generativelanguage.googleapis.com/';

/** Embedding models with a Free Tier (Google's pricing page, checked 2026-12-24). */
export const embeddingModels = ['gemini-embedding-2', 'gemini-embedding-001'] as const;
export type EmbeddingModel = (typeof embeddingModels)[number];
export const embeddingDimensions = 768;

/** AI Studio (MA-DEC-044): development only, like the assistant. */
export interface StudioConfig {
  /** Accounts that own the studio and give others roles (AI_STUDIO_OWNER_IDS). */
  readonly ownerIds: ReadonlySet<string>;
  readonly embeddingModel: EmbeddingModel;
  /** Embedded texts from all accounts together in one day. */
  readonly dailyEmbeddings: number;
}

export interface AiConfig {
  /** Undefined when no key is configured. Never logged, never sent to a client. */
  readonly apiKey: string | undefined;
  readonly model: FreeTierModel;
  readonly baseUrl: string;
  /** Questions per account in one calendar month. */
  readonly monthlyMessages: number;
  /** Requests to Google from all accounts together in one day. */
  readonly dailyRequests: number;
  readonly maxOutputTokens: number;
  /** The longest one answer may take. */
  readonly timeoutMs: number;
  /** The longest silence while it is written; below the web proxy's 30 s. */
  readonly idleTimeoutMs: number;
  /** Undefined when the studio is off. */
  readonly studio?: StudioConfig | undefined;
}

type Env = Record<string, string | undefined>;

function bounded(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = /^\d{1,7}$/.test(raw) ? Number(raw) : Number.NaN;
  if (!(value >= min && value <= max)) {
    throw new Error(`${name} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

/** Only a test on this computer may point the client elsewhere: the key goes with the request. */
function testUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\/?$/.test(raw)) {
    throw new Error('AI_GEMINI_BASE_URL must be a loopback HTTP origin');
  }
  return raw;
}

function studioConfig(env: Env): StudioConfig | undefined {
  if (env.AI_STUDIO_ENABLED !== '1') return undefined;
  if (!env.MDZ_DATABASE_CUSTOM_AI_URL) {
    throw new Error('AI Studio requires MDZ_DATABASE_CUSTOM_AI_URL');
  }
  const embeddingModel = env.GEMINI_EMBEDDING_MODEL?.trim() || embeddingModels[0];
  if (!(embeddingModels as readonly string[]).includes(embeddingModel)) {
    throw new Error(`GEMINI_EMBEDDING_MODEL must be one of: ${embeddingModels.join(', ')}`);
  }
  return {
    ownerIds: accountIds(env.AI_STUDIO_OWNER_IDS),
    embeddingModel: embeddingModel as EmbeddingModel,
    dailyEmbeddings: bounded(env, 'AI_DAILY_EMBEDDINGS', 1000, 1, 100_000),
  };
}

/** Undefined when the assistant is off. The values themselves never appear in an error. */
export function readAiConfig(env: Env, identityEnabled: boolean): AiConfig | undefined {
  if (env.AI_ASSISTANT_ENABLED !== '1') return undefined;
  if (env.NODE_ENV === 'production' || env.VERCEL === '1') {
    throw new Error('The AI Assistant is not authorized in production');
  }
  if (!identityEnabled) throw new Error('The AI Assistant requires Identity');
  const model = env.GEMINI_MODEL?.trim() || freeTierModels[0];
  if (!(freeTierModels as readonly string[]).includes(model)) {
    throw new Error(`GEMINI_MODEL must be a Free Tier model: ${freeTierModels.join(', ')}`);
  }
  return {
    apiKey: env.GEMINI_API_KEY?.trim() || undefined,
    model: model as FreeTierModel,
    baseUrl: testUrl(env.AI_GEMINI_BASE_URL) ?? geminiApiUrl,
    monthlyMessages: bounded(env, 'AI_MONTHLY_MESSAGES', 20, 1, 1000),
    dailyRequests: bounded(env, 'AI_DAILY_REQUESTS', 100, 1, 1500),
    maxOutputTokens: bounded(env, 'AI_MAX_OUTPUT_TOKENS', 2048, 64, 8192),
    timeoutMs: 60_000,
    idleTimeoutMs: 25_000,
    studio: studioConfig(env),
  };
}
