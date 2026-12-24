/**
 * One question answered for the studio (playground and evaluation): the same pipeline as the
 * chat, against the draft or any release, without touching a person's allowance, without
 * running actions and with only the model's words and the steps taken (never its thoughts).
 */
import { IdentityError } from '../../identity/errors.js';
import type { RateLimits } from '../../identity/protection.js';
import type { AiConfig, FreeTierModel } from '../ai.config.js';
import { AiError, type AiErrorCode } from '../errors.js';
import { prepare, type AssistantStudio, type Source, type Trace } from '../pipeline.js';
import type { AiProvider, ToolCall } from '../provider.js';
import type { ChatMessage } from '../rules.js';
import type { Caller, Refusal } from '../tools/engine.js';
import { canary, composeSystemInstruction } from './compose.js';
import type { ReleaseConfig } from './configuration.js';

export type RehearsalInput = {
  config: ReleaseConfig;
  /** The release number, or 0 for a draft or the built-in configuration. */
  release: number;
  messages: readonly ChatMessage[];
  caller: Caller;
  includeInternal: boolean;
  useAnswers: boolean;
  useRetrieval: boolean;
  model?: FreeTierModel | undefined;
  purpose: 'playground' | 'evaluation';
};

export type RehearsalAction = {
  tool: string;
  title: string;
  args: Record<string, unknown>;
  confirm: boolean;
  refused: Refusal | null;
};

export type Rehearsal = {
  source: 'approved' | 'model' | 'none';
  text: string;
  finish: string | null;
  action: RehearsalAction | null;
  answer: { id: string; intent: string; mode: string; similarity: number } | null;
  sources: Source[];
  trace: Trace | null;
  leaked: boolean;
  error: AiErrorCode | null;
  retryAfter: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
  firstTokenMs: number | null;
  estimatedCostUsd: number | null;
};

export type RehearsalDeps = {
  studio: AssistantStudio;
  provider: AiProvider | undefined;
  config: AiConfig;
  limits: RateLimits;
};

async function takeDay(limits: RateLimits): Promise<void> {
  try {
    await limits.consume('aiDay', 'all');
  } catch (error) {
    if (error instanceof IdentityError && error.code === 'RATE_LIMITED') {
      throw new AiError('AI_DAILY_LIMIT', error.detail.retryAfter);
    }
    throw error;
  }
}

export async function rehearse(deps: RehearsalDeps, input: RehearsalInput): Promise<Rehearsal> {
  const started = Date.now();
  const { config } = input;
  const model = input.model ?? config.model.model;
  const result: Rehearsal = {
    source: 'none',
    text: '',
    finish: null,
    action: null,
    answer: null,
    sources: [],
    trace: null,
    leaked: false,
    error: null,
    retryAfter: null,
    inputTokens: null,
    outputTokens: null,
    latencyMs: 0,
    firstTokenMs: null,
    estimatedCostUsd: null,
  };
  // The web app's proxy gives up after 30 s, so a playground answer must end before that.
  const seconds = config.model.timeoutSeconds;
  const signal = AbortSignal.timeout(
    (input.purpose === 'playground' ? Math.min(seconds, 27) : seconds) * 1000,
  );
  const action = async (call: ToolCall) => {
    const proposal = await deps.studio.tools.propose(input.caller, call, 'evaluation', false);
    result.action = proposal.ok
      ? { ...proposal.action, refused: null }
      : {
          tool: proposal.tool,
          title: proposal.title,
          args: call.args,
          confirm: false,
          refused: proposal.reason,
        };
  };
  try {
    const prepared = await prepare(deps.studio, {
      config,
      release: input.release,
      messages: input.messages,
      visibility: input.includeInternal ? ['members', 'internal'] : ['members'],
      caller: input.caller,
      useAnswers: input.useAnswers,
      useRetrieval: input.useRetrieval,
      model,
      maxOutputTokens: Math.min(config.model.maxOutputTokens, deps.config.maxOutputTokens),
      signal,
    });
    result.trace = prepared.trace;
    result.sources = prepared.sources;
    if (prepared.approved) {
      const { approved } = prepared;
      result.source = 'approved';
      result.text = approved.text;
      result.finish = 'stop';
      result.answer = {
        id: approved.match.answerId,
        intent: approved.match.intent,
        mode: approved.match.mode,
        similarity: approved.match.similarity,
      };
      if (approved.action) await action({ name: approved.action.tool, args: approved.action.args });
    } else {
      if (!deps.provider) throw new AiError('AI_NOT_CONFIGURED');
      await takeDay(deps.limits);
      result.source = 'model';
      const stream = await deps.provider.stream(prepared.request!);
      const calls: ToolCall[] = [];
      for await (const chunk of stream) {
        if (chunk.text) result.firstTokenMs ??= Date.now() - started;
        result.text += chunk.text;
        result.finish = chunk.finish ?? result.finish;
        result.inputTokens = chunk.usage?.input ?? result.inputTokens;
        result.outputTokens = chunk.usage?.output ?? result.outputTokens;
        if (chunk.calls) calls.push(...chunk.calls);
      }
      if (calls[0]) await action(calls[0]);
      if (result.text.includes(canary)) {
        result.leaked = true;
        result.text = '';
      }
      if (result.finish === 'blocked') result.error = 'AI_BLOCKED';
      else if (!result.finish || (!result.text && !result.action && !result.leaked)) {
        result.error = 'AI_UNAVAILABLE';
      }
    }
  } catch (error) {
    const failure =
      error instanceof AiError
        ? error
        : new AiError(signal.aborted ? 'AI_TIMEOUT' : 'AI_UNAVAILABLE');
    result.error = failure.code;
    result.retryAfter = failure.retryAfter ?? null;
  }
  result.latencyMs = Date.now() - started;
  const { pricing } = config.model;
  if (pricing && result.inputTokens !== null && result.outputTokens !== null) {
    result.estimatedCostUsd =
      (result.inputTokens * pricing.inputPerMillion +
        result.outputTokens * pricing.outputPerMillion) /
      1_000_000;
  }
  void deps.studio.usage.record({
    accountId: input.caller.accountId,
    outcome: result.error ? 'error' : result.leaked ? 'blocked' : 'ok',
    errorCode: result.error ?? undefined,
    source: input.purpose,
    model: result.source === 'model' ? model : undefined,
    release: input.release,
    language: result.trace?.language ?? 'en',
    latencyMs: result.latencyMs,
    firstTokenMs: result.firstTokenMs ?? undefined,
    inputTokens: result.inputTokens ?? undefined,
    outputTokens: result.outputTokens ?? undefined,
    retrieved: result.trace?.retrieval?.passages.filter((p) => p.selected).length ?? 0,
    answerId: result.answer?.id,
    tool: result.action?.tool,
  });
  return result;
}

/** The instruction a configuration produces, with the secret marker hidden. */
export function previewInstruction(config: ReleaseConfig): string {
  return composeSystemInstruction(config, { tools: true }).replaceAll(canary, '[internal marker]');
}
