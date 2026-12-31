import {
  checkBlocking,
  clearedAccounts,
  notCleared,
  type BlockAnswer,
  type BlockingSource,
} from './blocking.js';
import {
  accountId,
  person,
  viewerFromActor,
  viewerFromPrincipal,
  type SubjectRef,
} from './identity.js';
import { restrictionSurfaces } from './restrictions.js';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const viewer = viewerFromPrincipal({ accountId: uuid(1), sessionId: uuid(900) })!;
const alice = person(uuid(2))!;
const bob = person(uuid(3))!;
const office: SubjectRef = { kind: 'office', officeId: uuid(50) as never };
const now = () => 10_000;

/** A source that clears everyone it is asked about, unless overridden. */
function source(
  override: (answer: Extract<BlockAnswer, { kind: 'answer' }>) => unknown = (a) => a,
) {
  const currentRevision = async () => 'r1';
  const blockStates = jest.fn<
    ReturnType<BlockingSource['blockStates']>,
    Parameters<BlockingSource['blockStates']>
  >(
    async (query) =>
      override({
        kind: 'answer',
        viewer: query.viewer,
        observedAt: 10_000,
        revision: 'r1',
        results: query.candidates.map((id) => ({ accountId: id, state: 'not-blocked' })),
      }) as BlockAnswer,
  );
  return { blockStates, currentRevision };
}

describe('identity contracts', () => {
  it('accepts only account ids, never demo ids or other text', () => {
    for (const bad of ['david-chen', '', 'mira', null, undefined, 42])
      expect(accountId(bad)).toBeNull();
    expect(accountId(uuid(7).toUpperCase())).toBe(uuid(7));
  });

  it('gives a viewer only to an active actor or a principal', () => {
    expect(viewerFromActor({ kind: 'anonymous' })).toBeNull();
    expect(viewerFromActor({ kind: 'inactive' })).toBeNull();
    expect(viewerFromActor({ kind: 'active', accountId: 'nope', intent: 'USER' })).toBeNull();
    expect(viewerFromActor({ kind: 'active', accountId: uuid(1), intent: 'OFFICE' })).toEqual({
      accountId: uuid(1),
    });
    expect(viewerFromPrincipal(null)).toBeNull();
  });
});

describe('checkBlocking', () => {
  it('refuses an invalid viewer without asking', async () => {
    const s = source();
    const check = await checkBlocking(s, null, [alice], { now });
    expect(check).toMatchObject({ outcome: 'unavailable', failure: 'invalid-viewer' });
    expect(check.stateOf(alice)).toBe('unknown');
    expect(s.blockStates).not.toHaveBeenCalled();
  });

  it('answers an empty collection without asking', async () => {
    const s = source();
    expect(await checkBlocking(s, viewer, [], { now })).toMatchObject({ outcome: 'complete' });
    expect(s.blockStates).not.toHaveBeenCalled();
  });

  it('clears a single candidate, and no one it was not asked about', async () => {
    const check = await checkBlocking(source(), viewer, [alice], { now });
    expect(check).toMatchObject({ outcome: 'complete', failure: null, revision: 'r1' });
    expect(check.stateOf(alice)).toBe('not-blocked');
    expect(check.stateOf(bob)).toBe('unknown');
  });

  it('takes exactly 100 candidates and refuses 101', async () => {
    const many = Array.from({ length: 101 }, (_, i) => person(uuid(100 + i))!);
    const s = source();
    const full = await checkBlocking(s, viewer, many.slice(0, 100), { now });
    expect(full.outcome).toBe('complete');
    expect(notCleared(full, many.slice(0, 100))).toEqual([]);
    const over = await checkBlocking(s, viewer, many, { now });
    expect(over.failure).toBe('too-many-candidates');
    expect(notCleared(over, many)).toHaveLength(101);
    expect(s.blockStates).toHaveBeenCalledTimes(1);
  });

  it('asks once per distinct account and never about the viewer', async () => {
    const s = source();
    const self = person(viewer.accountId)!;
    const check = await checkBlocking(s, viewer, [alice, alice, self], { now });
    expect(s.blockStates.mock.calls[0]![0].candidates).toEqual([uuid(2)]);
    expect(check.stateOf(self)).toBe('not-blocked');
    expect(check.outcome).toBe('complete');
  });

  it('never clears an office', async () => {
    const check = await checkBlocking(source(), viewer, [alice, office], { now });
    expect(check.outcome).toBe('partial');
    expect(check.stateOf(office)).toBe('unknown');
    expect(notCleared(check, [alice, office])).toEqual([office]);
  });

  it('refuses a partial response: a missing candidate or no block information', async () => {
    for (const keep of [1, 0]) {
      const partial = source((a) => ({ ...a, results: a.results.slice(0, keep) }));
      const check = await checkBlocking(partial, viewer, [alice, bob], { now });
      expect(check).toMatchObject({ outcome: 'unavailable', failure: 'incomplete' });
      expect(notCleared(check, [alice, bob])).toEqual([alice, bob]);
    }
  });

  it('keeps an account the source cannot vouch for unknown', async () => {
    const unsure = source((a) => ({
      ...a,
      results: a.results.map((r) => ({ ...r, state: 'unknown' as const })),
    }));
    const check = await checkBlocking(unsure, viewer, [alice], { now });
    expect(check.outcome).toBe('partial');
    expect(check.stateOf(alice)).toBe('unknown');
  });

  it.each([
    ['not an object', () => null],
    ['a missing state', (a: object) => ({ ...a, results: [{ accountId: uuid(2) }] })],
    ['a missing revision', (a: object) => ({ ...a, revision: undefined })],
    ['an extra field', (a: object) => ({ ...a, blockedBy: [uuid(2)] })],
    ['another viewer', (a: object) => ({ ...a, viewer: uuid(8) })],
    [
      'an account nobody asked about',
      (a: object) => ({ ...a, results: [{ accountId: uuid(9), state: 'not-blocked' }] }),
    ],
    [
      'one account twice',
      (a: object) => ({
        ...a,
        results: [
          { accountId: uuid(2), state: 'blocked' },
          { accountId: uuid(2), state: 'not-blocked' },
        ],
      }),
    ],
  ])('refuses a response with %s', async (_, change) => {
    const check = await checkBlocking(source(change), viewer, [alice], { now });
    expect(check).toMatchObject({ outcome: 'unavailable', failure: 'malformed' });
    expect(check.stateOf(alice)).toBe('unknown');
  });

  it('refuses old, future and other-revision answers', async () => {
    const at = (observedAt: number) => source((a) => ({ ...a, observedAt }));
    const run = (s: BlockingSource, options = {}) =>
      checkBlocking(s, viewer, [alice], { now, ...options });
    expect((await run(at(4_999))).failure).toBe('stale');
    expect((await run(at(12_000))).failure).toBe('stale');
    expect((await run(source(), { expectedRevision: 'r2' })).failure).toBe('stale');
    expect(
      (
        await run(
          source((a) => ({ ...a, revision: null })),
          { expectedRevision: 'r1' },
        )
      ).failure,
    ).toBe('stale');
    expect((await run(source(), { expectedRevision: 'r1' })).outcome).toBe('complete');
  });

  it('fails closed without a source, on an error and when the source says so', async () => {
    const run = (s?: BlockingSource) => checkBlocking(s, viewer, [alice], { now });
    expect((await run()).failure).toBe('no-source');
    expect(
      (await run({ ...source(), blockStates: () => Promise.reject(new Error('down')) })).failure,
    ).toBe('source-error');
    expect(
      (await run({ ...source(), blockStates: async () => ({ kind: 'unavailable' }) })).failure,
    ).toBe('source-unavailable');
  });

  it('times out and aborts the source', async () => {
    let signal: AbortSignal | undefined;
    const check = await checkBlocking(
      {
        ...source(),
        blockStates: (_, s) => {
          signal = s;
          return new Promise(() => {});
        },
      },
      viewer,
      [alice],
      { timeoutMs: 10, now },
    );
    expect(check.failure).toBe('timeout');
    expect(check.stateOf(alice)).toBe('unknown');
    expect(signal?.aborted).toBe(true);
  });
});

describe('restrictions (Option C)', () => {
  it('keeps the actions independent', () => {
    expect(restrictionSurfaces['user-block']).toEqual([
      'messaging',
      'network-visibility',
      'feed-listing',
      'notifications',
    ]);
    expect(restrictionSurfaces['message-restriction']).toEqual(['messaging']);
    expect(restrictionSurfaces['notification-mute']).toEqual(['notifications']);
    expect(restrictionSurfaces['feed-hide']).toEqual(['feed-listing']);
  });
});

describe('clearedAccounts', () => {
  const ids = Array.from({ length: 250 }, (_, i) => accountId(uuid(1000 + i))!);

  it('asks in batches of at most 100', async () => {
    const s = source();
    const result = await clearedAccounts(s, viewer, [...ids, ids[0]!], { now });
    expect(result?.cleared.size).toBe(250);
    expect(result?.revision).toBe('r1');
    expect(s.blockStates.mock.calls.map(([query]) => query.candidates.length)).toEqual([
      100, 100, 50,
    ]);
  });

  it('refuses everything when blocks change between batches or a batch fails', async () => {
    let call = 0;
    const changing = source((a) => ({ ...a, revision: `r${++call}` }));
    expect(await clearedAccounts(changing, viewer, ids, { now })).toBeNull();
    let batch = 0;
    const failing = source((a) => (++batch === 3 ? { kind: 'unavailable' } : a));
    expect(await clearedAccounts(failing, viewer, ids, { now })).toBeNull();
  });
});
