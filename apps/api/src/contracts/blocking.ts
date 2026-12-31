/**
 * The cross-module blocking question: "is there a block between this viewer and each of these
 * accounts, in either direction?" It answers blocking only. `not-blocked` is never an
 * authorization by itself: every other policy still runs.
 *
 * Server-side only. The answer carries no block direction and no block list.
 */
import { z } from 'zod';
import type { AccountId, SubjectRef, TrustedViewer } from './identity.js';

export const maxBlockCandidates = 100;

/** `unknown` must be handled exactly like `blocked`. */
export type BlockState = 'not-blocked' | 'blocked' | 'unknown';

export type BlockQuery = {
  readonly viewer: AccountId;
  /** Distinct accounts other than the viewer, at most `maxBlockCandidates`. */
  readonly candidates: readonly AccountId[];
};

const sourceAnswer = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('answer'),
    viewer: z.string(),
    /** When the blocks were read, in epoch milliseconds. */
    observedAt: z.number().finite(),
    /** Changes whenever a block changes; null if the source cannot tell. */
    revision: z.string().min(1).max(512).nullable(),
    results: z
      .array(
        z.strictObject({
          accountId: z.string(),
          state: z.enum(['not-blocked', 'blocked', 'unknown']),
        }),
      )
      .max(maxBlockCandidates),
  }),
  z.strictObject({ kind: z.literal('unavailable') }),
]);
export type BlockAnswer = z.infer<typeof sourceAnswer>;

/**
 * A source answers `not-blocked` only for an account that is ACTIVE, `unknown` for any other,
 * and `unavailable` when the viewer is not ACTIVE. Feed relies on this for account state.
 */
export interface BlockingSource {
  blockStates(query: BlockQuery, signal: AbortSignal): Promise<BlockAnswer>;
  /**
   * The revision a `blockStates` answer for this viewer would carry now. It changes whenever
   * a block to or from the viewer is added or removed, and differs between viewers.
   */
  currentRevision(viewer: AccountId, signal: AbortSignal): Promise<string>;
}

/** Nest token of the authoritative source. */
export const BLOCKING_SOURCE = Symbol('BLOCKING_SOURCE');

export type BlockingFailure =
  | 'invalid-viewer'
  | 'too-many-candidates'
  | 'no-source'
  | 'source-unavailable'
  | 'source-error'
  | 'timeout'
  | 'malformed'
  | 'incomplete'
  | 'stale';

export type BlockingCheck = {
  /** `partial`: at least one subject is unknown (an office, or an account the source cannot vouch for). */
  readonly outcome: 'complete' | 'partial' | 'unavailable';
  readonly failure: BlockingFailure | null;
  readonly revision: string | null;
  /** A subject that was not asked about is unknown. */
  stateOf(subject: SubjectRef): BlockState;
};

export type BlockingOptions = {
  timeoutMs?: number;
  /** Older answers are refused. */
  maxAgeMs?: number;
  /** Refuse an answer from another revision (or from a source without revisions). */
  expectedRevision?: string;
  now?: () => number;
};

const clockSkewMs = 1000;

function unavailable(failure: BlockingFailure): BlockingCheck {
  return { outcome: 'unavailable', failure, revision: null, stateOf: () => 'unknown' };
}

/** Asks a source and fails closed on everything it does not clearly answer. */
export async function checkBlocking(
  source: BlockingSource | undefined,
  viewer: TrustedViewer | null,
  subjects: readonly SubjectRef[],
  { timeoutMs = 2000, maxAgeMs = 5000, expectedRevision, now = Date.now }: BlockingOptions = {},
): Promise<BlockingCheck> {
  if (!viewer) return unavailable('invalid-viewer');
  if (subjects.length > maxBlockCandidates) return unavailable('too-many-candidates');

  const states = new Map<string, BlockState>();
  const asked = new Set<AccountId>();
  let unsupported = false;
  for (const subject of subjects) {
    if (subject.kind !== 'person') unsupported = true;
    // Nobody can block themselves.
    else if (subject.accountId === viewer.accountId) states.set(subject.accountId, 'not-blocked');
    else asked.add(subject.accountId);
  }

  const result = (revision: string | null): BlockingCheck => ({
    outcome:
      unsupported || [...asked].some((id) => (states.get(id) ?? 'unknown') === 'unknown')
        ? 'partial'
        : 'complete',
    failure: null,
    revision,
    stateOf: (subject) =>
      subject.kind === 'person' ? (states.get(subject.accountId) ?? 'unknown') : 'unknown',
  });
  if (!asked.size) return result(null);
  if (!source) return unavailable('no-source');

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = Symbol('timeout');
  let raw: unknown;
  try {
    raw = await Promise.race([
      source.blockStates({ viewer: viewer.accountId, candidates: [...asked] }, controller.signal),
      new Promise<typeof timedOut>((resolve) => {
        timer = setTimeout(() => resolve(timedOut), timeoutMs);
      }),
    ]);
  } catch {
    return unavailable('source-error');
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  if (raw === timedOut) return unavailable('timeout');

  const parsed = sourceAnswer.safeParse(raw);
  if (!parsed.success) return unavailable('malformed');
  const answer = parsed.data;
  if (answer.kind === 'unavailable') return unavailable('source-unavailable');
  // An answer about another viewer must never be used for this one.
  if (answer.viewer !== viewer.accountId) return unavailable('malformed');
  const age = now() - answer.observedAt;
  if (
    age > maxAgeMs ||
    age < -clockSkewMs ||
    (expectedRevision !== undefined && answer.revision !== expectedRevision)
  )
    return unavailable('stale');
  for (const { accountId, state } of answer.results) {
    if (!asked.has(accountId as AccountId) || states.has(accountId))
      return unavailable('malformed');
    states.set(accountId, state);
  }
  // A source answers every account it was asked about, if only with `unknown`.
  if ([...asked].some((id) => !states.has(id))) return unavailable('incomplete');
  return result(answer.revision);
}

/** The subjects that must be hidden: everything that is not clearly `not-blocked`. */
export function notCleared(check: BlockingCheck, subjects: readonly SubjectRef[]): SubjectRef[] {
  return subjects.filter((subject) => check.stateOf(subject) !== 'not-blocked');
}

/**
 * For callers with more accounts than one batch: which of them are clearly not blocked.
 * Null if any batch failed or blocks changed between batches; the caller must then refuse.
 */
export async function clearedAccounts(
  source: BlockingSource,
  viewer: TrustedViewer,
  accounts: readonly AccountId[],
  options: BlockingOptions = {},
): Promise<{ cleared: Set<AccountId>; revision: string | null } | null> {
  const distinct = [...new Set(accounts)];
  const cleared = new Set<AccountId>();
  let revision: string | null | undefined;
  for (let start = 0; start < distinct.length; start += maxBlockCandidates) {
    const batch = distinct
      .slice(start, start + maxBlockCandidates)
      .map((accountId): SubjectRef => ({ kind: 'person', accountId }));
    const check = await checkBlocking(source, viewer, batch, options);
    if (check.outcome === 'unavailable') return null;
    // Only the viewer was asked about: nothing was read, so there is no revision.
    const read = check.revision !== null;
    if (read && revision !== undefined && revision !== check.revision) return null;
    if (read) revision = check.revision;
    for (const subject of batch)
      if (subject.kind === 'person' && check.stateOf(subject) === 'not-blocked')
        cleared.add(subject.accountId);
  }
  return { cleared, revision: revision ?? null };
}
