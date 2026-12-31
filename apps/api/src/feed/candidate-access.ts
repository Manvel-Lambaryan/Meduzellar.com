import { z } from 'zod';
import type { FeedAction } from './privacy.js';

// Feed-local boundary. Only server-selected refs go to this provider. `NetworkCandidateAccess`
// implements it; open audiences (open-audience.ts) read through it.
/**
 * A request's viewer carries its session reference. `serverVerified` is for a caller that
 * established the account itself and enforces the session on its own (the Feed rechecks the
 * request session; a notification job has no session).
 */
type Viewer = { accountId: string; sessionRef?: string; serverVerified?: true };
type ActingIdentity =
  { kind: 'person'; accountId: string } | { kind: 'office'; officeId: string; employeeId: string };
type AccessRequest = { viewer: Viewer; actingAs: ActingIdentity; action: FeedAction };
export type Candidate = {
  id: string;
  author: { kind: 'person' | 'office'; id: string };
  resourceRevision: string;
};

const revision = z.string().min(1).max(512);
const authority = z.enum(['eligible', 'ineligible']);
const facts = z.strictObject({
  id: z.string().min(1),
  resourceRevision: revision,
  author: authority,
  resource: authority,
  connected: z.boolean(),
  viewerFollowsAuthor: z.boolean(),
  authorFollowsViewer: z.boolean(),
  viewerBlocksAuthor: z.boolean(),
  authorBlocksViewer: z.boolean(),
  officeAccess: z.enum(['not-applicable', 'granted', 'denied']),
});
const response = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('complete'),
    revision,
    viewer: authority,
    actingIdentity: authority,
    action: authority,
    facts: z.array(facts).max(100),
  }),
  z.strictObject({ kind: z.literal('unavailable') }),
  z.strictObject({ kind: z.literal('partial'), unresolved: z.array(z.string()).max(100) }),
  z.strictObject({ kind: z.literal('stale') }),
]);
const current = z.strictObject({ revision });
type Facts = z.infer<typeof facts>;

export type PeopleDecision =
  | {
      kind: 'complete';
      people: ReadonlyMap<string, { eligible: boolean; connected: boolean; following: boolean }>;
    }
  | { kind: 'unavailable' | 'stale' };

export interface CandidateAccess {
  // Both directional block facts and author eligibility must be known. A missing
  // source must produce unavailable/partial, never substitute negative block facts.
  resolve(
    request: AccessRequest & { candidates: readonly Candidate[]; expectedRevision?: string },
    signal: AbortSignal,
  ): Promise<z.infer<typeof response>>;
  current(request: AccessRequest, signal: AbortSignal): Promise<{ revision: string }>;
}

const batchSize = 100;
const maxBatches = 10;
type Unavailable = { kind: 'unavailable' | 'stale' | 'denied' };
type Window = {
  kind: 'ready';
  eligible: { candidate: Candidate; facts: Facts }[];
  revision: string;
  next: string | null;
};

// This prepares an inventory for the caller's visibility predicates and ranking.
// It does not expose posts. An unexhausted scan always returns its continuation,
// even if there are zero matches within the bounded work budget.
export async function prepareCandidateWindow(
  access: CandidateAccess | undefined,
  request: AccessRequest,
  start: { cursor: string | null; revision?: string },
  scan: (
    cursor: string | null,
    limit: number,
    signal: AbortSignal,
  ) => Promise<{ candidates: Candidate[]; next: string | null }>,
  timeoutMs: number,
): Promise<Window | Unavailable> {
  if (
    !access ||
    !request.viewer.accountId ||
    !(request.viewer.sessionRef || request.viewer.serverVerified) ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > 30_000 ||
    (start.cursor !== null && !revision.safeParse(start.revision).success)
  )
    return { kind: 'unavailable' };

  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<Unavailable>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ kind: 'unavailable' });
    }, timeoutMs);
  });
  const run = async (): Promise<Window | Unavailable> => {
    let next = start.cursor;
    let stamp = start.revision;
    const eligible: Window['eligible'] = [];
    const scanned = new Set<string>();
    const cursors = new Set([next]);
    for (let batch = 0; batch < maxBatches; batch++) {
      const page = await scan(next, batchSize, signal);
      if (
        signal.aborted ||
        page.candidates.length > batchSize ||
        (page.next !== null && (!page.candidates.length || cursors.has(page.next)))
      )
        return { kind: 'unavailable' };
      const requested = new Map(page.candidates.map((candidate) => [candidate.id, candidate]));
      if (
        requested.size !== page.candidates.length ||
        [...requested.keys()].some((id) => scanned.has(id))
      )
        return { kind: 'unavailable' };
      for (const id of requested.keys()) scanned.add(id);
      const parsed = response.safeParse(
        await access.resolve(
          {
            ...request,
            candidates: page.candidates,
            ...(stamp === undefined ? {} : { expectedRevision: stamp }),
          },
          signal,
        ),
      );
      if (!parsed.success || signal.aborted) return { kind: 'unavailable' };
      const result = parsed.data;
      if (result.kind === 'stale') return { kind: 'stale' };
      if (result.kind !== 'complete') return { kind: 'unavailable' };
      if (stamp !== undefined && stamp !== result.revision) return { kind: 'stale' };
      stamp = result.revision;
      if (
        result.viewer !== 'eligible' ||
        result.actingIdentity !== 'eligible' ||
        result.action !== 'eligible'
      )
        return { kind: 'denied' };
      if (result.facts.length !== requested.size) return { kind: 'unavailable' };
      const byId = new Map<string, Facts>();
      for (const fact of result.facts) {
        const candidate = requested.get(fact.id);
        if (!candidate || byId.has(fact.id)) return { kind: 'unavailable' };
        if (candidate.resourceRevision !== fact.resourceRevision) return { kind: 'stale' };
        byId.set(fact.id, fact);
      }
      for (const candidate of page.candidates) {
        const fact = byId.get(candidate.id)!;
        if (
          fact.author === 'eligible' &&
          fact.resource === 'eligible' &&
          (candidate.author.kind === 'office'
            ? fact.officeAccess === 'granted'
            : !fact.viewerBlocksAuthor && !fact.authorBlocksViewer)
        )
          eligible.push({ candidate, facts: fact });
      }
      next = page.next;
      cursors.add(next);
      if (next === null) break;
    }
    const latest = current.safeParse(await access.current(request, signal));
    if (!latest.success || signal.aborted || stamp === undefined) return { kind: 'unavailable' };
    if (latest.data.revision !== stamp) return { kind: 'stale' };
    return { kind: 'ready', eligible, revision: stamp, next };
  };
  try {
    return await Promise.race([run(), timeout]);
  } catch {
    return { kind: 'unavailable' };
  } finally {
    clearTimeout(timer!);
    controller.abort();
  }
}
