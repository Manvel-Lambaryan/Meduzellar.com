import {
  prepareCandidateWindow,
  type Candidate,
  type CandidateAccess,
} from './candidate-access.js';
import { FeedPrivacy } from './privacy.js';

// Every relationship snapshot must say who is blocked; these fixtures block nobody.
const noBlocks = { blockedPeople: [] as string[], blockedOffices: [] as string[] };

const request = {
  viewer: { accountId: 'viewer', sessionRef: 'isolated-session' },
  actingAs: { kind: 'person', accountId: 'viewer' },
  action: 'read',
} as const;
const candidate = (index: number): Candidate => ({
  id: 'post-' + index,
  author: { kind: 'person', id: 'author-' + index },
  resourceRevision: 'post-version',
});
function complete(
  candidates: readonly Candidate[],
  options: { stamp?: string; blockFirst?: number; staleResource?: boolean } = {},
): Awaited<ReturnType<CandidateAccess['resolve']>> {
  return {
    kind: 'complete',
    revision: options.stamp ?? 'fixture-revision',
    viewer: 'eligible',
    actingIdentity: 'eligible',
    action: 'eligible',
    facts: candidates.map((entry) => ({
      id: entry.id,
      resourceRevision: options.staleResource ? 'previous-post-version' : entry.resourceRevision,
      author: 'eligible',
      resource: 'eligible',
      connected: false,
      viewerFollowsAuthor: false,
      authorFollowsViewer: false,
      viewerBlocksAuthor: false,
      authorBlocksViewer: Number(entry.id.slice(5)) < (options.blockFirst ?? 0),
      officeAccess: 'not-applicable',
    })),
  };
}
function scanner(size: number) {
  return async (cursor: string | null, limit: number) => {
    const offset = Number(cursor ?? 0);
    const count = Math.min(limit, size - offset);
    return {
      candidates: Array.from({ length: count }, (_, i) => candidate(offset + i)),
      next: offset + count < size ? String(offset + count) : null,
    };
  };
}
const completeProvider: CandidateAccess = {
  resolve: async ({ candidates }) => complete(candidates),
  current: async () => ({ revision: 'fixture-revision' }),
};

test('candidate preparation continues past a full denied batch and preserves stable scan order', async () => {
  const resolve = jest.fn(async ({ candidates }: Parameters<CandidateAccess['resolve']>[0]) =>
    complete(candidates, { blockFirst: 100 }),
  );
  const result = await prepareCandidateWindow(
    { ...completeProvider, resolve },
    request,
    { cursor: null },
    scanner(103),
    1000,
  );
  expect(result.kind).toBe('ready');
  if (result.kind !== 'ready') throw Error(result.kind);
  expect(result.next).toBeNull();
  expect(result.eligible.map(({ candidate: item }) => item.id)).toEqual([
    'post-100',
    'post-101',
    'post-102',
  ]);
  expect(resolve.mock.calls.map(([batch]) => batch.candidates.length)).toEqual([100, 3]);
  expect(resolve.mock.calls[1]?.[0].expectedRevision).toBe(result.revision);
});

test('a bounded exhausted budget returns a continuation even when all candidates were denied', async () => {
  const scan = scanner(1001);
  const access: CandidateAccess = {
    ...completeProvider,
    resolve: async ({ candidates }) => complete(candidates, { blockFirst: 1000 }),
  };
  const first = await prepareCandidateWindow(access, request, { cursor: null }, scan, 1000);
  expect(first).toEqual({
    kind: 'ready',
    eligible: [],
    next: '1000',
    revision: 'fixture-revision',
  });
  if (first.kind !== 'ready') throw Error(first.kind);
  expect(
    await prepareCandidateWindow(
      access,
      request,
      { cursor: first.next, revision: first.revision },
      scan,
      1000,
    ),
  ).toMatchObject({ kind: 'ready', eligible: [{ candidate: { id: 'post-1000' } }], next: null });
});

test.each([
  ['provider absent', undefined, 'unavailable'],
  [
    'provider exception',
    async () => {
      throw new Error('fixture failure');
    },
    'unavailable',
  ],
  ['provider unavailable', async () => ({ kind: 'unavailable' }), 'unavailable'],
  ['partial batch', async () => ({ kind: 'partial', unresolved: ['post-1'] }), 'unavailable'],
  [
    'missing revision',
    async () => ({ ...complete([candidate(0)]), revision: undefined }),
    'unavailable',
  ],
  [
    'missing block data',
    async () => {
      const batch = complete([candidate(0)]);
      if (batch.kind !== 'complete') throw Error('fixture');
      return {
        ...batch,
        facts: batch.facts.map((fact) => ({ ...fact, viewerBlocksAuthor: undefined })),
      };
    },
    'unavailable',
  ],
  ['omitted subject', async () => complete([]), 'unavailable'],
  ['duplicate subject', async () => complete([candidate(0), candidate(0)]), 'unavailable'],
  [
    'inactive viewer',
    async () => ({ ...complete([candidate(0)]), viewer: 'ineligible' }),
    'denied',
  ],
  [
    'action restricted',
    async () => ({ ...complete([candidate(0)]), action: 'ineligible' }),
    'denied',
  ],
  [
    'invalid acting identity',
    async () => ({ ...complete([candidate(0)]), actingIdentity: 'ineligible' }),
    'denied',
  ],
  [
    'stale resource revision',
    async () => complete([candidate(0)], { staleResource: true }),
    'stale',
  ],
] as const)('fails closed for %s', async (_name, fixture, kind) => {
  const access =
    fixture === undefined
      ? undefined
      : {
          ...completeProvider,
          // Simulates an untyped external response to the internal provider boundary.
          resolve: fixture as CandidateAccess['resolve'],
        };
  expect(await prepareCandidateWindow(access, request, { cursor: null }, scanner(1), 1000)).toEqual(
    { kind },
  );
});

test('a changed revision between batches, on resume, or after preparation is stale', async () => {
  const changed: CandidateAccess = {
    ...completeProvider,
    resolve: async ({ candidates, expectedRevision }) =>
      complete(candidates, expectedRevision ? { stamp: 'new-revision' } : {}),
  };
  expect(
    await prepareCandidateWindow(changed, request, { cursor: null }, scanner(101), 1000),
  ).toEqual({ kind: 'stale' });
  expect(
    await prepareCandidateWindow(
      changed,
      request,
      { cursor: '100', revision: 'old-revision' },
      scanner(101),
      1000,
    ),
  ).toEqual({ kind: 'stale' });
  expect(
    await prepareCandidateWindow(
      { ...completeProvider, current: async () => ({ revision: 'new-revision' }) },
      request,
      { cursor: null },
      scanner(101),
      1000,
    ),
  ).toEqual({ kind: 'stale' });
});

test('a timed-out provider receives cancellation and its delayed result is discarded', async () => {
  let signal: AbortSignal | undefined;
  let release: (() => void) | undefined;
  const access: CandidateAccess = {
    ...completeProvider,
    resolve: ({ candidates }, pending) =>
      new Promise((resolve) => {
        signal = pending;
        release = () => resolve(complete(candidates));
      }),
  };
  expect(await prepareCandidateWindow(access, request, { cursor: null }, scanner(1), 10)).toEqual({
    kind: 'unavailable',
  });
  expect(signal?.aborted).toBe(true);
  release?.();
});

test.each([10, 100, 500, 1000])(
  'measures synthetic authorization for %i candidates',
  async (size) => {
    const authors = Array.from({ length: size }, (_, index) => candidate(index).author.id);
    let legacyProviderCalls = 0;
    const login = new FeedPrivacy({
      eligible: async () => {
        legacyProviderCalls++;
        return {
          ...noBlocks,
          publicAuthors: authors,
          connections: [],
          following: [],
          offices: [],
          followedOffices: [],
          memberships: [],
          revision: 'fixture-revision',
        };
      },
    });
    let batches = 0;
    let revisionCalls = 0;
    const access: CandidateAccess = {
      resolve: async ({ candidates }) => {
        batches++;
        return complete(candidates);
      },
      current: async () => {
        revisionCalls++;
        return { revision: 'fixture-revision' };
      },
    };
    const scan = scanner(size);
    const legacy: number[] = [],
      candidateTimes: number[] = [];
    const heapBefore = process.memoryUsage().heapUsed;
    for (let i = 0; i < 25; i++) {
      const started = performance.now();
      const initial = await login.scope(request.viewer.accountId);
      await login.recheck(request.viewer.accountId, initial, 'read');
      const middle = performance.now();
      const result = await prepareCandidateWindow(access, request, { cursor: null }, scan, 1000);
      const elapsed = performance.now() - middle;
      expect(result).toMatchObject({ kind: 'ready', next: null });
      if (result.kind === 'ready') expect(result.eligible).toHaveLength(size);
      if (i >= 5) {
        legacy.push(middle - started);
        candidateTimes.push(elapsed);
      }
    }
    const stats = (values: number[]) => {
      values.sort((a, b) => a - b);
      return { median: (values[9]! + values[10]!) / 2, p95: values[18] };
    };
    expect(batches).toBe(25 * Math.ceil(size / 100));
    expect(revisionCalls).toBe(25);
    expect(legacyProviderCalls).toBe(50);
    process.stdout.write(
      'Stage 02 synthetic authorization ' +
        JSON.stringify({
          size,
          measured: 20,
          unit: 'ms',
          sql: 0,
          baseline: { ...stats(legacy), providerCalls: legacyProviderCalls / 25 },
          candidate: {
            ...stats(candidateTimes),
            batches: batches / 25,
            providerCalls: (batches + revisionCalls) / 25,
          },
          heapDelta: process.memoryUsage().heapUsed - heapBefore,
        }) +
        '\n',
    );
  },
);
