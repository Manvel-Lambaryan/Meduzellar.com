/**
 * Gemini embeddings (MA-DEC-044). Each text is sent as its own content so it gets its own
 * vector: for multimodal embedding models the SDK merges a list of strings into one. The
 * newer model takes its task as a text prefix; the older one as `taskType`.
 */
import { AiError } from './errors.js';
import { geminiError } from './gemini-errors.js';
import { connectGemini, type GeminiConnection } from './gemini.provider.js';
import { embeddingDimensions, type EmbeddingModel } from './ai.config.js';
import type { EmbeddingProvider, EmbeddingPurpose } from './provider.js';

const batchSize = 32;

export function embeddingInput(
  model: EmbeddingModel,
  item: { text: string; title?: string },
  purpose: EmbeddingPurpose,
): string {
  if (model !== 'gemini-embedding-2') return item.text;
  return purpose === 'query'
    ? `task: search result | query: ${item.text}`
    : `title: ${item.title?.trim() || 'none'} | text: ${item.text}`;
}

export function unit(vector: readonly number[]): number[] {
  const length = Math.hypot(...vector);
  return length > 0 ? vector.map((value) => value / length) : [...vector];
}

export class GeminiEmbeddings implements EmbeddingProvider {
  readonly dimensions = embeddingDimensions;
  private client: ReturnType<typeof connectGemini> | undefined;

  constructor(private readonly options: GeminiConnection & { model: EmbeddingModel }) {}

  get model(): EmbeddingModel {
    return this.options.model;
  }

  async embed(
    items: readonly { text: string; title?: string }[],
    purpose: EmbeddingPurpose,
    signal: AbortSignal = AbortSignal.timeout(30_000),
  ): Promise<number[][]> {
    const vectors: number[][] = [];
    try {
      this.client ??= connectGemini(this.options);
      const client = await this.client;
      for (let start = 0; start < items.length; start += batchSize) {
        const batch = items.slice(start, start + batchSize);
        const response = await client.models.embedContent({
          model: this.options.model,
          contents: batch.map((item) => ({
            role: 'user',
            parts: [{ text: embeddingInput(this.options.model, item, purpose) }],
          })),
          config: {
            outputDimensionality: this.dimensions,
            abortSignal: signal,
            ...(this.options.model === 'gemini-embedding-001'
              ? { taskType: purpose === 'query' ? 'RETRIEVAL_QUERY' : 'RETRIEVAL_DOCUMENT' }
              : {}),
          },
        });
        const embeddings = response.embeddings ?? [];
        if (
          embeddings.length !== batch.length ||
          embeddings.some((embedding) => embedding.values?.length !== this.dimensions)
        ) {
          throw new AiError('AI_UNAVAILABLE', undefined, 'unexpected embedding shape');
        }
        vectors.push(...embeddings.map((embedding) => unit(embedding.values!)));
      }
    } catch (error) {
      if (error instanceof AiError) throw error;
      throw signal.aborted ? new AiError('AI_TIMEOUT', undefined, 'timeout') : geminiError(error);
    }
    return vectors;
  }
}
