/** What a person may send, what reaches the model, and what the model is told (MA-DEC-043). */
import { z } from 'zod';
import { freeTierModels } from './ai.config.js';
import type { AiMessage } from './provider.js';
import { composeSystemInstruction } from './studio/compose.js';
import { defaultConfig } from './studio/configuration.js';
import { tools } from './tools/registry.js';

export const aiLimits = {
  /** The newest question, as typed. */
  messageChars: 4000,
  /** An earlier turn sent back as context (answers can be long). */
  turnChars: 32_000,
  turns: 60,
  /** What reaches the model: the newest turns first. */
  contextTurns: 20,
  contextChars: 24_000,
  /** The request body, larger than the API's usual 16 KB. */
  bodyBytes: 256 * 1024,
} as const;

export const chatRequest = z.strictObject({
  messages: z
    .array(
      z.strictObject({
        role: z.enum(['user', 'assistant']),
        text: z.string().max(aiLimits.turnChars),
        /** An action the app ran in an earlier answer, and how it ended (MA-DEC-044). */
        action: z
          .strictObject({
            tool: z.string().max(48),
            outcome: z.enum(['succeeded', 'failed', 'cancelled', 'pending']),
          })
          .optional(),
      }),
    )
    .min(1)
    .max(aiLimits.turns)
    .refine((messages) => {
      const last = messages.at(-1);
      return (
        last?.role === 'user' &&
        last.text.trim().length > 0 &&
        last.text.length <= aiLimits.messageChars
      );
    }),
});

export type ChatMessage = z.infer<typeof chatRequest>['messages'][number];

const outcomes = {
  succeeded: 'succeeded',
  failed: 'failed',
  cancelled: 'was cancelled by the person',
  pending: 'has no result yet',
} as const;

/** An earlier turn as the model reads it: actions are noted, only for known tools. */
function written({ role, text, action }: ChatMessage): string {
  const tool = role === 'assistant' && action ? tools.get(action.tool) : undefined;
  return tool
    ? `${text}\n(App note: the "${tool.title}" action ${outcomes[action!.outcome]}.)`.trim()
    : text;
}

/**
 * The newest turns that fit, oldest first, in the model's roles. The newest question always
 * goes; empty turns are dropped, neighbours of one role are joined, and the context starts
 * with a question.
 */
export function buildContext(
  messages: readonly ChatMessage[],
  limits: { contextTurns: number; contextChars: number } = aiLimits,
): AiMessage[] {
  const context: AiMessage[] = [];
  let chars = 0;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const { role } = messages[index]!;
    const text = written(messages[index]!);
    if (!text.trim()) continue;
    if (
      context.length &&
      (context.length >= limits.contextTurns || chars + text.length > limits.contextChars)
    ) {
      break;
    }
    chars += text.length;
    context.unshift({ role: role === 'assistant' ? 'model' : 'user', text });
  }
  const joined: AiMessage[] = [];
  for (const turn of context) {
    const last = joined.at(-1);
    if (last?.role === turn.role) last.text = `${last.text}\n\n${turn.text}`;
    else joined.push({ ...turn });
  }
  while (joined[0]?.role === 'model') joined.shift();
  return joined;
}

/** The built-in instruction, used until a configuration is published (MA-DEC-044). */
export const systemInstruction = composeSystemInstruction(defaultConfig(freeTierModels[0]));
