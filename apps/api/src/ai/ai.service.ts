/**
 * The assistant (MA-DEC-043/044): limits, one answer at a time per account, timeouts and the
 * stream of events. An approved answer needs no model; otherwise the pipeline prepares the
 * request and this relays the answer, stopping it if it leaks the instruction and turning a
 * proposed function call into a checked action. Nothing a person writes, or the model
 * answers, is stored or logged here.
 */
import { Logger } from '@nestjs/common';
import { IdentityError } from '../identity/errors.js';
import type { LimitName, RateLimits } from '../identity/protection.js';
import type { AiConfig } from './ai.config.js';
import { AiError, type AiErrorCode } from './errors.js';
import {
  prepare,
  questionOf,
  type Approved,
  type AssistantStudio,
  type PipelineInput,
  type Prepared,
  type Source,
} from './pipeline.js';
import type { AiChunk, AiFinish, AiProvider, AiRequest, ToolCall } from './provider.js';
import { detectLanguage } from './rag/text.js';
import { buildContext, systemInstruction, type ChatMessage } from './rules.js';
import { canary } from './studio/compose.js';
import { defaultConfig, type Language, type ReleaseConfig } from './studio/configuration.js';
import type { StudioRole } from './studio/access.js';
import type { Live } from './studio/releases.js';
import type { Match } from './studio/answers.js';
import type { Action, Caller, Refusal } from './tools/engine.js';
import type { UsageEntry, UsageOutcome } from './usage.js';

export type AiEvent =
  | { type: 'delta'; text: string }
  | { type: 'sources'; items: Source[] }
  | { type: 'action'; action: Action }
  | { type: 'done'; finish: Exclude<AiFinish, 'blocked'>; remaining?: number }
  | { type: 'error'; code: AiErrorCode; retryAfter?: number; remaining?: number };

export type AiStatus = {
  provider: 'Google Gemini';
  model: string;
  configured: boolean;
  allowance: { limit: number; used: number; remaining: number; resetsOn: string };
  /** With AI Studio: the assistant's published name and this account's studio role. */
  name?: string;
  studio?: StudioRole | null;
};

export type AskOptions = { intent?: 'USER' | 'OFFICE' | null };

const month = (now: Date) => now.toISOString().slice(0, 7);
const nextMonth = (now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 10);

/** Gemini's daily quotas reset at midnight Pacific time. */
export function secondsUntilPacificMidnight(now: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((entry) => entry.type === type)?.value ?? 0);
  return 86_400 - (part('hour') * 3600 + part('minute') * 60 + part('second'));
}

/** Fixed answers when a proposed or approved action may not run. */
export const refusals: Record<Refusal, Record<Language, string>> = {
  UNKNOWN: {
    en: "I couldn't work out that action. Could you say it another way?",
    hy: 'Չհաջողվեց հասկանալ այդ գործողությունը։ Կարո՞ղ եք այլ կերպ ասել։',
    ru: 'Не удалось понять это действие. Можете сказать иначе?',
  },
  INVALID: {
    en: "I couldn't work out that action. Could you say it another way?",
    hy: 'Չհաջողվեց հասկանալ այդ գործողությունը։ Կարո՞ղ եք այլ կերպ ասել։',
    ru: 'Не удалось понять это действие. Можете сказать иначе?',
  },
  DISABLED: {
    en: 'That action is turned off at the moment.',
    hy: 'Այդ գործողությունն այս պահին անջատված է։',
    ru: 'Это действие сейчас отключено.',
  },
  FORBIDDEN: {
    en: "Your account can't do that.",
    hy: 'Ձեր հաշիվը չի կարող դա անել։',
    ru: 'Ваш аккаунт не может это сделать.',
  },
  UNAVAILABLE: {
    en: "Meduzellar can't do that yet.",
    hy: 'Meduzellar-ը դեռ չի կարող դա անել։',
    ru: 'Meduzellar пока не умеет этого делать.',
  },
};

/** Shown instead of an answer that quoted the instruction. */
const leakedReason = 'instruction leak';

type Turn = {
  accountId: string;
  started: number;
  abort: AbortController;
  arm: () => void;
  settle: () => void;
  timers: { overallMs: number; idleMs: number };
};

type Run = Turn & {
  iterator: AsyncIterator<AiChunk>;
  first: IteratorResult<AiChunk>;
  monthKey: string;
  streaming: boolean;
  prepared: Prepared | undefined;
  caller: Caller | undefined;
  usage: Omit<UsageEntry, 'accountId' | 'outcome' | 'latencyMs'>;
};

export class AiService {
  private readonly log = new Logger('Assistant');
  /** Accounts whose answer is being written by this process. */
  private readonly answering = new Set<string>();
  private quotaBlockedUntil = 0;
  private readonly fallback: ReleaseConfig;

  constructor(
    private readonly config: AiConfig,
    private readonly limits: RateLimits,
    /** Undefined when no key is configured. */
    private readonly provider: AiProvider | undefined,
    private readonly now: () => Date = () => new Date(),
    /** Undefined: the built-in configuration, without knowledge, answers or actions. */
    private readonly studio?: AssistantStudio,
  ) {
    this.fallback = defaultConfig(config.model);
  }

  private monthKey(accountId: string): string {
    return `${accountId}:${month(this.now())}`;
  }

  async status(accountId: string): Promise<AiStatus> {
    const limit = this.config.monthlyMessages;
    const used = Math.min(await this.limits.used('aiMonth', this.monthKey(accountId)), limit);
    const status: AiStatus = {
      provider: 'Google Gemini',
      model: this.config.model,
      configured: this.provider !== undefined,
      allowance: { limit, used, remaining: limit - used, resetsOn: nextMonth(this.now()) },
    };
    if (!this.studio) return status;
    const live = await this.live(this.studio);
    const role = await this.studio.role(accountId).catch(() => null);
    return {
      ...status,
      model: live.release ? live.config.model.model : this.config.model,
      name: live.config.identity.name,
      studio: role,
    };
  }

  private async live(studio: AssistantStudio | undefined): Promise<Live> {
    try {
      return studio ? await studio.live() : { release: 0, config: this.fallback };
    } catch {
      this.log.warn('Published configuration unavailable; using the built-in one');
      return { release: 0, config: this.fallback };
    }
  }

  private async take(name: LimitName, subject: string, code: AiErrorCode): Promise<void> {
    try {
      await this.limits.consume(name, subject);
    } catch (error) {
      if (error instanceof IdentityError && error.code === 'RATE_LIMITED') {
        throw new AiError(code, error.detail.retryAfter);
      }
      throw error;
    }
  }

  private async spend(monthKey: string): Promise<void> {
    await this.take('aiMonth', monthKey, 'AI_ALLOWANCE_USED');
    try {
      await this.take('aiDay', 'all', 'AI_DAILY_LIMIT');
    } catch (error) {
      await this.refund(monthKey);
      throw error;
    }
  }

  /** A question that got no answer does not count against the person's month. */
  private async refund(monthKey: string): Promise<void> {
    await this.limits.reward('aiMonth', monthKey).catch(() => undefined);
  }

  private async remaining(accountId: string): Promise<{ remaining?: number }> {
    try {
      return { remaining: (await this.status(accountId)).allowance.remaining };
    } catch {
      return {};
    }
  }

  private failure(error: unknown, signal: AbortSignal): AiError {
    const failure =
      signal.reason === 'timeout'
        ? new AiError('AI_TIMEOUT', undefined, 'timeout')
        : error instanceof AiError
          ? error
          : new AiError('AI_UNAVAILABLE', undefined, 'unexpected');
    this.log.warn(
      `Gemini request failed: ${failure.code}${failure.reason ? ` (${failure.reason})` : ''}`,
    );
    if (failure.code !== 'AI_QUOTA_EXHAUSTED') return failure;
    // Asking again before the quota resets only fails, so nothing is sent until then.
    const seconds = secondsUntilPacificMidnight(this.now());
    this.quotaBlockedUntil = this.now().getTime() + seconds * 1000;
    return new AiError('AI_QUOTA_EXHAUSTED', seconds, failure.reason);
  }

  private quotaCheck(): void {
    const wait = this.quotaBlockedUntil - this.now().getTime();
    if (wait > 0) throw new AiError('AI_QUOTA_EXHAUSTED', Math.ceil(wait / 1000));
  }

  private record(
    turn: { accountId: string; started: number },
    entry: Run['usage'],
    outcome: UsageOutcome,
    errorCode?: string,
  ): void {
    void this.studio?.usage.record({
      ...entry,
      accountId: turn.accountId,
      outcome,
      errorCode,
      latencyMs: Date.now() - turn.started,
    });
  }

  /**
   * Checks the limits and answers. Failures before the first part of the answer reject, so the
   * caller can answer with an HTTP status; later ones arrive as an `error` event. The returned
   * stream must be read (or returned) for the account to be free again.
   */
  async answer(
    accountId: string,
    messages: readonly ChatMessage[],
    signal: AbortSignal,
    options: AskOptions = {},
  ): Promise<AsyncGenerator<AiEvent>> {
    const studio = this.studio;
    if (!studio) {
      if (!this.provider) throw new AiError('AI_NOT_CONFIGURED');
      this.quotaCheck();
    }
    if (this.answering.has(accountId)) throw new AiError('AI_IN_PROGRESS');
    this.answering.add(accountId);

    const started = Date.now();
    const abort = new AbortController();
    const cancel = () => abort.abort('cancelled');
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
    const timers = { overallMs: this.config.timeoutMs, idleMs: this.config.idleTimeoutMs };
    let overall: NodeJS.Timeout | undefined;
    let idle: NodeJS.Timeout | undefined;
    const arm = () => {
      clearTimeout(idle);
      idle = setTimeout(() => abort.abort('timeout'), timers.idleMs);
    };
    const settle = () => {
      clearTimeout(overall);
      clearTimeout(idle);
      signal.removeEventListener('abort', cancel);
      this.answering.delete(accountId);
    };
    const turn: Turn = { accountId, started, abort, arm, settle, timers };
    const usage: Run['usage'] = { source: 'model', language: detectLanguage(questionOf(messages)) };

    const monthKey = this.monthKey(accountId);
    let spent = false;
    let live: Live;
    let prepared: Prepared | undefined;
    let caller: Caller | undefined;
    try {
      await this.take('aiMinute', accountId, 'AI_RATE_LIMITED');
      live = await this.live(studio);
      if (studio) {
        usage.release = live.release;
        if (live.release) {
          timers.overallMs = live.config.model.timeoutSeconds * 1000;
          timers.idleMs = live.config.model.idleTimeoutSeconds * 1000;
        }
      }
      overall = setTimeout(() => abort.abort('timeout'), timers.overallMs);

      // An exact approved answer needs no model, so it costs no allowance.
      const exact = studio ? await studio.answers.exact(questionOf(messages)).catch(() => []) : [];
      if (studio) {
        caller = {
          accountId,
          intent: options.intent ?? null,
          role: await studio.role(accountId).catch(() => null),
        };
      }
      if (!exact.length) {
        if (studio) {
          if (!this.provider) throw new AiError('AI_NOT_CONFIGURED');
          this.quotaCheck();
        }
        await this.spend(monthKey);
        spent = true;
      }
      if (studio) {
        prepared = await this.prepared(studio, live, messages, caller, exact, abort.signal);
        if (prepared.approved) {
          // A semantic match also needed no model.
          if (spent) {
            await this.refund(monthKey);
            await this.limits.reward('aiDay', 'all').catch(() => undefined);
          }
          return this.approvedAnswer(turn, prepared, prepared.approved, caller!, usage);
        }
        usage.retrieved = prepared.trace.retrieval?.passages.filter((p) => p.selected).length ?? 0;
      }
    } catch (error) {
      settle();
      if (spent) await this.refund(monthKey);
      if (error instanceof AiError) {
        const limited = ['AI_RATE_LIMITED', 'AI_ALLOWANCE_USED', 'AI_DAILY_LIMIT'];
        this.record(turn, usage, limited.includes(error.code) ? 'limited' : 'error', error.code);
      }
      throw error;
    }

    const request: AiRequest = prepared?.request
      ? { ...prepared.request, signal: abort.signal }
      : { system: systemInstruction, messages: buildContext(messages), signal: abort.signal };
    usage.model = request.model ?? this.config.model;
    try {
      const { iterator, first } = await this.open(request, turn, live);
      return this.relay({
        ...turn,
        iterator,
        first,
        monthKey,
        streaming: !studio || live.config.model.streaming,
        prepared,
        caller,
        usage: { ...usage, firstTokenMs: Date.now() - started },
      });
    } catch (error) {
      settle();
      // The person stopped waiting: nobody is left to tell.
      if (abort.signal.reason === 'cancelled') {
        this.record(turn, usage, 'cancelled');
        throw new AiError('AI_UNAVAILABLE');
      }
      await this.refund(monthKey);
      const failure = this.failure(error, abort.signal);
      this.record(turn, usage, 'error', failure.code);
      throw failure;
    }
  }

  private async prepared(
    studio: AssistantStudio,
    live: Live,
    messages: readonly ChatMessage[],
    caller: Caller | undefined,
    exact: Match[],
    signal: AbortSignal,
  ): Promise<Prepared> {
    const { config, release } = live;
    const input: PipelineInput = {
      config,
      release,
      messages,
      visibility: ['members'],
      caller,
      useAnswers: true,
      exact,
      useRetrieval: true,
      model: release ? config.model.model : this.config.model,
      maxOutputTokens: release
        ? Math.min(config.model.maxOutputTokens, this.config.maxOutputTokens)
        : this.config.maxOutputTokens,
      signal,
    };
    try {
      return await prepare(studio, input);
    } catch (error) {
      // Knowledge, answers or tools failing leave the plain configured assistant.
      if (error instanceof AiError || exact.length) throw error;
      this.log.warn('Studio pipeline unavailable; answering from the configuration only');
      return prepare(undefined, { ...input, caller: undefined });
    }
  }

  /** The request and its first part; one more try for an outage, when configured. */
  private async open(request: AiRequest, turn: Turn, live: Live) {
    const provider = this.provider!;
    const attempts = 1 + (this.studio && live.release ? live.config.model.retries : 0);
    for (let attempt = 1; ; attempt += 1) {
      try {
        turn.arm();
        const stream = await provider.stream(request);
        const iterator = stream[Symbol.asyncIterator]();
        const first = await iterator.next();
        return { iterator, first };
      } catch (error) {
        const outage = error instanceof AiError && error.code === 'AI_UNAVAILABLE';
        if (attempt >= attempts || !outage || turn.abort.signal.aborted) throw error;
        await this.take('aiDay', 'all', 'AI_DAILY_LIMIT');
      }
    }
  }

  /** An approved answer, with its action checked like any other. */
  private async *approvedAnswer(
    turn: Turn,
    prepared: Prepared,
    approved: Approved,
    caller: Caller,
    usage: Run['usage'],
  ): AsyncGenerator<AiEvent> {
    const entry: Run['usage'] = {
      ...usage,
      source: 'approved',
      language: approved.language,
      answerId: approved.match.answerId,
    };
    try {
      let action: Action | undefined;
      let text = approved.text;
      if (approved.action) {
        const proposal = await this.studio!.tools.propose(
          caller,
          { name: approved.action.tool, args: approved.action.args },
          'approved',
          true,
        );
        if (proposal.ok) action = proposal.action;
        else text = refusals[proposal.reason][approved.language];
        entry.tool = approved.action.tool;
      }
      yield { type: 'delta', text };
      if (action) yield { type: 'action', action };
      yield { type: 'done', finish: 'stop', ...(await this.remaining(turn.accountId)) };
      this.record(turn, entry, 'ok');
    } catch (error) {
      this.log.warn('Approved answer failed');
      this.record(turn, entry, 'error', 'AI_UNAVAILABLE');
      yield {
        type: 'error',
        code: error instanceof AiError ? error.code : 'AI_UNAVAILABLE',
        ...(await this.remaining(turn.accountId)),
      };
    } finally {
      turn.settle();
    }
  }

  /** What the model's function call becomes: an action, or why it may not run. */
  private async act(
    call: ToolCall,
    caller: Caller,
    language: Language,
  ): Promise<{ action?: Action; refusal?: string; tool: string }> {
    const proposal = await this.studio!.tools.propose(caller, call, 'model', true);
    return proposal.ok
      ? { action: proposal.action, tool: proposal.action.tool }
      : { refusal: refusals[proposal.reason][language], tool: proposal.tool };
  }

  private async *relay(run: Run): AsyncGenerator<AiEvent> {
    const { iterator, abort, arm, settle, accountId, monthKey, streaming, prepared } = run;
    const usage: Run['usage'] = { ...run.usage };
    let step = run.first;
    // Held back so that no part of the marker can have been sent before it is seen.
    let held = '';
    let delivered = false;
    let leaked = false;
    let finish: AiFinish | undefined;
    let tokens: AiChunk['usage'];
    const calls: ToolCall[] = [];
    let outcome: UsageOutcome = 'cancelled';
    let errorCode: string | undefined;
    const flush = (keep: number): AiEvent | undefined => {
      if (held.length <= keep) return undefined;
      const text = held.slice(0, held.length - keep);
      held = held.slice(held.length - keep);
      delivered = true;
      return { type: 'delta', text };
    };
    try {
      while (!step.done) {
        arm();
        const chunk = step.value;
        finish = chunk.finish ?? finish;
        tokens = chunk.usage ?? tokens;
        if (chunk.calls) calls.push(...chunk.calls);
        if (chunk.text) {
          held += chunk.text;
          if (held.includes(canary)) {
            leaked = true;
            break;
          }
          const part = streaming ? flush(canary.length - 1) : undefined;
          if (part) yield part;
        }
        step = await iterator.next();
      }
      if (leaked) {
        outcome = 'blocked';
        errorCode = 'AI_BLOCKED';
        if (!delivered) await this.refund(monthKey);
        this.log.warn(`Gemini answer stopped: ${leakedReason}`);
        yield { type: 'error', code: 'AI_BLOCKED', ...(await this.remaining(accountId)) };
        return;
      }
      const rest = flush(0);
      if (rest) yield rest;

      let result: Awaited<ReturnType<AiService['act']>> | undefined;
      if (calls[0] && finish !== 'blocked' && finish !== undefined && run.caller && this.studio) {
        result = await this.act(calls[0], run.caller, prepared!.language);
        usage.tool = result.tool;
        if (result.refusal && !delivered) {
          delivered = true;
          yield { type: 'delta', text: result.refusal };
        }
      }

      if (finish === 'blocked' || finish === undefined || (!delivered && !result?.action)) {
        if (!delivered) await this.refund(monthKey);
        const code = finish === 'blocked' ? 'AI_BLOCKED' : 'AI_UNAVAILABLE';
        outcome = finish === 'blocked' ? 'blocked' : 'error';
        errorCode = code;
        this.log.warn(`Gemini answer incomplete: ${code} (finish=${finish ?? 'none'})`);
        yield { type: 'error', code, ...(await this.remaining(accountId)) };
        return;
      }
      if (result?.action) yield { type: 'action', action: result.action };
      else if (prepared?.sources.length) yield { type: 'sources', items: prepared.sources };
      outcome = 'ok';
      this.log.log(
        `Answered (finish=${finish}, input=${tokens?.input ?? '?'}, output=${tokens?.output ?? '?'}, thoughts=${tokens?.thoughts ?? 0})`,
      );
      yield { type: 'done', finish, ...(await this.remaining(accountId)) };
    } catch (error) {
      if (abort.signal.reason === 'cancelled') return;
      const failure = this.failure(error, abort.signal);
      outcome = 'error';
      errorCode = failure.code;
      const rest = flush(0);
      if (rest) yield rest;
      if (!delivered) await this.refund(monthKey);
      yield {
        type: 'error',
        code: failure.code,
        ...(failure.retryAfter ? { retryAfter: failure.retryAfter } : {}),
        ...(await this.remaining(accountId)),
      };
    } finally {
      // A reader that leaves early stops the request to Google too.
      if (!step.done) abort.abort('cancelled');
      settle();
      this.record(
        run,
        { ...usage, inputTokens: tokens?.input, outputTokens: tokens?.output },
        outcome,
        errorCode,
      );
    }
  }
}
