/**
 * What a published configuration contains (MA-DEC-044): the assistant's identity, behavior,
 * instructions, model settings, retrieval settings and approved-answer matching. A release is
 * one JSON document, so publishing and rolling back change everything at once.
 */
import { z } from 'zod';
import { freeTierModels, type FreeTierModel } from '../ai.config.js';

export const languages = ['en', 'hy', 'ru'] as const;
export type Language = (typeof languages)[number];
export const languageNames: Record<Language, string> = {
  en: 'English',
  hy: 'Armenian',
  ru: 'Russian',
};

export const instructionCategories = [
  'identity',
  'communication',
  'platform',
  'formatting',
  'security',
  'privacy',
  'language',
  'brand',
  'restricted',
] as const;
export type InstructionCategory = (typeof instructionCategories)[number];
export const categoryNames: Record<InstructionCategory, string> = {
  identity: 'Identity',
  communication: 'Communication',
  platform: 'Platform knowledge',
  formatting: 'Answer formatting',
  security: 'Security',
  privacy: 'Privacy',
  language: 'Language behavior',
  brand: 'Brand positioning',
  restricted: 'Restricted behavior',
};

const line = (max: number) => z.string().trim().max(max);
const text = (max: number) =>
  z
    .string()
    .max(max)
    .transform((value) => value.replace(/\r\n?/g, '\n').trim());

export const instruction = z.strictObject({
  id: z.uuid(),
  title: line(120).pipe(z.string().min(1)),
  category: z.enum(instructionCategories),
  text: text(4000).pipe(z.string().min(1)),
  enabled: z.boolean(),
});
export type Instruction = z.infer<typeof instruction>;

export const releaseConfig = z.strictObject({
  identity: z.strictObject({
    name: line(60).pipe(z.string().min(2)),
    description: text(500),
    brand: text(1000),
    personality: text(500),
    positioning: text(1000),
    languages: z.array(z.enum(languages)).min(1).max(languages.length),
    defaultLanguage: z.enum(['auto', ...languages]),
    providerDisclosure: z.enum(['when-asked', 'proactive']),
  }),
  behavior: z.strictObject({
    formality: z.enum(['casual', 'neutral', 'formal']),
    conciseness: z.enum(['brief', 'balanced', 'thorough']),
    technicalDepth: z.enum(['plain', 'balanced', 'technical']),
    greeting: z.enum(['none', 'brief', 'warm']),
    followUps: z.boolean(),
    formatting: z.enum(['plain', 'markdown']),
    uncertainty: z.enum(['state', 'ask']),
    unsupportedFeatures: text(500),
    competitors: z.enum(['factual', 'decline']),
    terminology: z
      .array(z.strictObject({ term: line(60).pipe(z.string().min(1)), guidance: line(200) }))
      .max(30),
  }),
  instructions: z.array(instruction).max(40),
  model: z.strictObject({
    provider: z.literal('gemini'),
    model: z.enum(freeTierModels),
    /** Null keeps the model's own default, which Google recommends for Gemini 3 models. */
    temperature: z.number().min(0).max(2).nullable(),
    maxOutputTokens: z.int().min(64).max(8192),
    timeoutSeconds: z.int().min(10).max(120),
    idleTimeoutSeconds: z.int().min(5).max(28),
    retries: z.int().min(0).max(1),
    streaming: z.boolean(),
    contextTurns: z.int().min(2).max(40),
    contextChars: z.int().min(2000).max(48_000),
    /** For cost estimates only; null shows no estimate. */
    pricing: z
      .strictObject({
        inputPerMillion: z.number().min(0).max(1000),
        outputPerMillion: z.number().min(0).max(1000),
      })
      .nullable(),
  }),
  retrieval: z.strictObject({
    enabled: z.boolean(),
    chunkChars: z.int().min(300).max(4000),
    overlapChars: z.int().min(0).max(800),
    topK: z.int().min(1).max(12),
    minSimilarity: z.number().min(0).max(1),
    contextChars: z.int().min(1000).max(20_000),
  }),
  answers: z.strictObject({
    semanticThreshold: z.number().min(0.5).max(0.999),
    referenceThreshold: z.number().min(0).max(0.999),
    maxReferences: z.int().min(0).max(5),
  }),
});
export type ReleaseConfig = z.infer<typeof releaseConfig>;

/** What applies before anything is published. */
export function defaultConfig(model: FreeTierModel): ReleaseConfig {
  return {
    identity: {
      name: 'Meduzellar AI Assistant',
      description:
        'The assistant built into Meduzellar, a platform for messaging, professional profiles, jobs and a marketplace.',
      brand:
        'Meduzellar brings messaging, professional profiles, a marketplace and jobs together in one place.',
      personality: 'Helpful, calm, precise and honest.',
      positioning:
        'When someone asks why they should use Meduzellar, explain the value of having these areas together, using only documented features, and say what is still in development.',
      languages: ['en', 'hy', 'ru'],
      defaultLanguage: 'auto',
      providerDisclosure: 'when-asked',
    },
    behavior: {
      formality: 'neutral',
      conciseness: 'balanced',
      technicalDepth: 'balanced',
      greeting: 'brief',
      followUps: true,
      formatting: 'markdown',
      uncertainty: 'state',
      unsupportedFeatures:
        'Say that Meduzellar does not offer it yet, and mention the closest documented feature if there is one.',
      competitors: 'factual',
      terminology: [{ term: 'Meduzellar', guidance: 'The platform name. Never translate it.' }],
    },
    instructions: [
      {
        id: '0199a000-0000-7000-8000-000000000001',
        title: 'Use documented Meduzellar facts',
        category: 'platform',
        text: 'Answer questions about Meduzellar from the knowledge provided. Respect the status of a feature (Available, Beta, In development, Planned, Unavailable) and mention it when it matters. If the knowledge does not cover a question about Meduzellar, say you do not have that information.',
        enabled: true,
      },
      {
        id: '0199a000-0000-7000-8000-000000000002',
        title: 'Readable answers',
        category: 'formatting',
        text: 'Use short lists, headings and tables only when they help. Put code in fenced blocks with a language name.',
        enabled: true,
      },
      {
        id: '0199a000-0000-7000-8000-000000000003',
        title: 'Consequential advice',
        category: 'restricted',
        text: 'Do not present yourself as a professional adviser on medical, legal or financial matters. Suggest a specialist for decisions with serious consequences.',
        enabled: true,
      },
    ],
    model: {
      provider: 'gemini',
      model,
      temperature: null,
      maxOutputTokens: 2048,
      timeoutSeconds: 60,
      idleTimeoutSeconds: 25,
      retries: 0,
      streaming: true,
      contextTurns: 20,
      contextChars: 24_000,
      pricing: null,
    },
    retrieval: {
      enabled: true,
      chunkChars: 1200,
      overlapChars: 150,
      topK: 6,
      minSimilarity: 0.5,
      contextChars: 8000,
    },
    answers: { semanticThreshold: 0.88, referenceThreshold: 0.7, maxReferences: 3 },
  };
}

type Plain = Record<string, unknown>;
const isPlain = (value: unknown): value is Plain =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A stored configuration with any setting added since it was saved filled in from the defaults.
 * Undefined when it still is not valid.
 */
export function readStoredConfig(
  stored: unknown,
  defaults: ReleaseConfig,
): ReleaseConfig | undefined {
  const merged: Plain = { ...(isPlain(stored) ? stored : {}) };
  for (const [section, value] of Object.entries(defaults) as [string, unknown][]) {
    const current = merged[section];
    if (current === undefined) merged[section] = value;
    else if (isPlain(value) && isPlain(current)) merged[section] = { ...value, ...current };
  }
  const result = releaseConfig.safeParse(merged);
  return result.success ? result.data : undefined;
}
