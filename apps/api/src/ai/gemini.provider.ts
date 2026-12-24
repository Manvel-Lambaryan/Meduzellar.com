/**
 * Google Gemini through the official `@google/genai` SDK (MA-DEC-043/044). One request per
 * question: no retries and no automatic continuation or function calling; a proposed call is
 * only reported, never run here. The key travels only in the request header, to the configured
 * base URL.
 */
import { geminiError } from './gemini-errors.js';
import type { AiChunk, AiFinish, AiMessage, AiProvider, AiRequest, ToolCall } from './provider.js';

type GenAi = typeof import('@google/genai', { with: { 'resolution-mode': 'import' } });
type Client = InstanceType<GenAi['GoogleGenAI']>;
type Response = import('@google/genai', {
  with: { 'resolution-mode': 'import' },
}).GenerateContentResponse;
type Content = import('@google/genai', { with: { 'resolution-mode': 'import' } }).Content;

/** The SDK is ESM-only and the API compiles to CommonJS, so it is loaded on first use. */
export const loadGenAi = (): Promise<GenAi> => import('@google/genai');

export type GeminiConnection = { apiKey: string; baseUrl: string };

/** One client with every choice fixed, so no environment variable can change where keys go. */
export const connectGemini = ({ apiKey, baseUrl }: GeminiConnection): Promise<Client> =>
  loadGenAi().then(
    ({ GoogleGenAI }) =>
      new GoogleGenAI({
        apiKey,
        vertexai: false,
        apiVersion: 'v1',
        httpOptions: { baseUrl, retryOptions: { attempts: 1 } },
      }),
  );

const blockedReasons = new Set([
  'SAFETY',
  'RECITATION',
  'LANGUAGE',
  'BLOCKLIST',
  'PROHIBITED_CONTENT',
  'SPII',
  'IMAGE_SAFETY',
  'IMAGE_PROHIBITED_CONTENT',
  'IMAGE_RECITATION',
  'MODEL_ARMOR',
]);

function finishOf(response: Response): AiFinish | undefined {
  if (response.promptFeedback?.blockReason) return 'blocked';
  const reason: string | undefined = response.candidates?.[0]?.finishReason;
  if (!reason) return undefined;
  if (reason === 'STOP') return 'stop';
  if (reason === 'MAX_TOKENS') return 'length';
  return blockedReasons.has(reason) ? 'blocked' : 'other';
}

/** The answer's words and proposed calls only: the model's thoughts are never passed on. */
export function toChunk(response: Response): AiChunk {
  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const chunk: AiChunk = {
    text: parts.map((part) => (part.thought ? '' : (part.text ?? ''))).join(''),
  };
  const calls = parts.flatMap((part): ToolCall[] => {
    const call = part.functionCall;
    if (!call?.name) return [];
    return [
      {
        name: call.name,
        args: (call.args ?? {}) as Record<string, unknown>,
        ...(call.id ? { id: call.id } : {}),
        ...(part.thoughtSignature ? { signature: part.thoughtSignature } : {}),
      },
    ];
  });
  if (calls.length) chunk.calls = calls;
  const finish = finishOf(response);
  if (finish) chunk.finish = finish;
  const usage = response.usageMetadata;
  if (usage) {
    chunk.usage = {
      ...(usage.promptTokenCount !== undefined ? { input: usage.promptTokenCount } : {}),
      ...(usage.candidatesTokenCount !== undefined ? { output: usage.candidatesTokenCount } : {}),
      ...(usage.thoughtsTokenCount !== undefined ? { thoughts: usage.thoughtsTokenCount } : {}),
    };
  }
  return chunk;
}

/**
 * The history in Gemini's shape. An earlier action goes back as the call the model made, the
 * app's report of the outcome and a short closing line, as a function-calling chat records it.
 */
export function toContents(messages: readonly AiMessage[]): Content[] {
  const contents: Content[] = [];
  for (const { role, text, call } of messages) {
    if (!call) {
      contents.push({ role, parts: [{ text }] });
      continue;
    }
    contents.push({
      role: 'model',
      parts: [
        ...(text ? [{ text }] : []),
        {
          functionCall: {
            name: call.name,
            args: call.args,
            ...(call.id ? { id: call.id } : {}),
          },
          ...(call.signature ? { thoughtSignature: call.signature } : {}),
        },
      ],
    });
    contents.push({
      role: 'user',
      parts: [
        {
          functionResponse: {
            name: call.name,
            response: { outcome: call.outcome },
            ...(call.id ? { id: call.id } : {}),
          },
        },
      ],
    });
    contents.push({ role: 'model', parts: [{ text: '(The app reported that outcome.)' }] });
  }
  return contents;
}

async function* chunks(responses: AsyncGenerator<Response>): AsyncGenerator<AiChunk> {
  try {
    for await (const response of responses) yield toChunk(response);
  } catch (error) {
    throw geminiError(error);
  }
}

/** Whether this key can use a model; asks for its description, which costs no quota. */
export async function checkModel(connection: GeminiConnection, model: string): Promise<void> {
  try {
    const client = await connectGemini(connection);
    await client.models.get({ model, config: { abortSignal: AbortSignal.timeout(10_000) } });
  } catch (error) {
    throw geminiError(error);
  }
}

export class GeminiProvider implements AiProvider {
  private client: Promise<Client> | undefined;

  constructor(
    private readonly options: GeminiConnection & { model: string; maxOutputTokens: number },
  ) {}

  private connect(): Promise<Client> {
    this.client ??= connectGemini(this.options);
    return this.client;
  }

  async stream({
    system,
    messages,
    signal,
    model,
    temperature,
    maxOutputTokens,
    tools,
  }: AiRequest) {
    try {
      const client = await this.connect();
      const responses = await client.models.generateContentStream({
        model: model ?? this.options.model,
        contents: toContents(messages),
        config: {
          systemInstruction: system,
          maxOutputTokens: Math.min(
            maxOutputTokens ?? this.options.maxOutputTokens,
            this.options.maxOutputTokens,
          ),
          ...(temperature === undefined ? {} : { temperature }),
          abortSignal: signal,
          automaticFunctionCalling: { disable: true },
          automaticContinuation: false,
          ...(tools?.length
            ? {
                tools: [
                  {
                    functionDeclarations: tools.map(({ name, description, parameters }) => ({
                      name,
                      description,
                      parametersJsonSchema: parameters,
                    })),
                  },
                ],
              }
            : {}),
        },
      });
      return chunks(responses);
    } catch (error) {
      throw geminiError(error);
    }
  }
}
