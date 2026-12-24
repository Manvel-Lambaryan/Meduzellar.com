/** The boundary between the application and a model service (MA-DEC-043/044). */

/** A function call the model proposed. `signature` must go back unchanged with the call. */
export type ToolCall = {
  id?: string;
  name: string;
  args: Record<string, unknown>;
  signature?: string;
};

/** One turn of the conversation. `call` is an earlier action and how it ended. */
export type AiMessage = {
  role: 'user' | 'model';
  text: string;
  call?: ToolCall & { outcome: 'succeeded' | 'failed' | 'cancelled' | 'unknown' };
};

/** How the service ended an answer. */
export type AiFinish = 'stop' | 'length' | 'blocked' | 'other';

export type AiChunk = {
  text: string;
  calls?: ToolCall[];
  finish?: AiFinish;
  usage?: { input?: number; output?: number; thoughts?: number };
};

/** What the model is offered; `parameters` is a JSON Schema object. */
export type ToolDeclaration = {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type AiRequest = {
  system: string;
  messages: readonly AiMessage[];
  signal: AbortSignal;
  model?: string;
  temperature?: number;
  maxOutputTokens?: number;
  tools?: readonly ToolDeclaration[];
};

export interface AiProvider {
  /** One request, no retries. Rejects with an AiError; the stream does too. */
  stream(request: AiRequest): Promise<AsyncIterable<AiChunk>>;
}

export type EmbeddingPurpose = 'query' | 'document';

export interface EmbeddingProvider {
  readonly model: string;
  readonly dimensions: number;
  /** One vector of length 1 per item, in order. Rejects with an AiError. */
  embed(
    items: readonly { text: string; title?: string }[],
    purpose: EmbeddingPurpose,
    signal?: AbortSignal,
  ): Promise<number[][]>;
}
