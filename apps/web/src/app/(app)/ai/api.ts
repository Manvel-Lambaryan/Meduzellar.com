/**
 * Same-origin client for the assistant's API (`/api/v1/ai`, forwarded by src/proxy.ts). The
 * answer arrives as server-sent events on the response to the question (MA-DEC-043).
 */
import { api } from '../../(auth)/api';
import type { ChatTurn } from './context';
import { eventSplitter } from './events';
import { readAction, readSources, type Source, type TurnAction } from './targets';

export type Allowance = { limit: number; used: number; remaining: number; resetsOn: string };

export type AssistantStatus = {
  provider: string;
  model: string;
  configured: boolean;
  allowance: Allowance;
  /** With AI Studio: the assistant's published name and this account's studio role. */
  name?: string;
  studio?: 'viewer' | 'editor' | 'admin' | 'owner' | null;
};

export const readStatus = () => api<AssistantStatus>('/api/v1/ai/status');

export type Finish = 'stop' | 'length' | 'other';

export type AnswerResult =
  | { kind: 'done'; finish: Finish; remaining?: number | undefined }
  | {
      kind: 'failed';
      code: string;
      retryAfter?: number | undefined;
      remaining?: number | undefined;
    }
  | { kind: 'cancelled' };

const offline = (): AnswerResult => ({
  kind: 'failed',
  code: typeof navigator !== 'undefined' && !navigator.onLine ? 'OFFLINE' : 'NETWORK',
});

async function refusal(response: Response): Promise<AnswerResult> {
  const body = (await response.json().catch(() => null)) as {
    error?: { code?: unknown; retryAfter?: unknown };
  } | null;
  const code = body?.error?.code;
  const retryAfter = body?.error?.retryAfter;
  return {
    kind: 'failed',
    code: response.status === 404 ? 'UNAVAILABLE' : typeof code === 'string' ? code : 'UNAVAILABLE',
    retryAfter: typeof retryAfter === 'number' ? retryAfter : undefined,
  };
}

type Listeners = {
  signal: AbortSignal;
  onText: (text: string) => void;
  onSources: (sources: Source[]) => void;
  onAction: (action: TurnAction) => void;
};

/** Sends the conversation and reports the answer as it is written. One request, no retries. */
export async function streamAnswer(
  messages: ChatTurn[],
  { signal, onText, onSources, onAction }: Listeners,
): Promise<AnswerResult> {
  try {
    const response = await fetch('/api/v1/ai/chat', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages }),
      signal,
    });
    if (!response.ok) return refusal(response);
    const reader = response.body?.getReader();
    if (!reader) return { kind: 'failed', code: 'UNAVAILABLE' };
    const decoder = new TextDecoder();
    const split = eventSplitter();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      for (const { event, data } of split(decoder.decode(value, { stream: true }))) {
        const payload = JSON.parse(data) as Record<string, unknown>;
        const remaining = typeof payload.remaining === 'number' ? payload.remaining : undefined;
        if (event === 'delta' && typeof payload.text === 'string') onText(payload.text);
        if (event === 'sources') onSources(readSources(payload.items));
        if (event === 'action') {
          const action = readAction(payload.action);
          if (action) onAction(action);
        }
        if (event === 'done') {
          return { kind: 'done', finish: payload.finish as Finish, remaining };
        }
        if (event === 'error') {
          return {
            kind: 'failed',
            code: String(payload.code),
            retryAfter: typeof payload.retryAfter === 'number' ? payload.retryAfter : undefined,
            remaining,
          };
        }
      }
    }
    // The connection closed before the answer said it was finished.
    return offline();
  } catch {
    return signal.aborted ? { kind: 'cancelled' } : offline();
  }
}

export type FeedbackKind = 'up' | 'down' | 'incorrect' | 'poor';

/** A rating or report: the question and answer go to the team because the person chose to. */
export const sendFeedback = (input: {
  kind: FeedbackKind;
  question: string;
  answer: string;
  comment?: string;
  sources?: Source[];
}) =>
  api('/api/v1/ai/feedback', {
    body: {
      ...input,
      question: input.question.slice(0, 4000),
      answer: input.answer.slice(0, 32_000),
      comment: input.comment ?? '',
      sources: (input.sources ?? []).slice(0, 12),
    },
  });
