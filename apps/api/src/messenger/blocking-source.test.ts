import { checkBlocking } from '../contracts/blocking.js';
import { person, viewerFromPrincipal } from '../contracts/identity.js';
import { MessengerBlockingSource } from './blocking-source.js';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [me, forward, reverse, both, clear, gone, other] = [1, 2, 3, 4, 5, 6, 7].map(uuid) as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
const viewerOf = (id: string) => viewerFromPrincipal({ accountId: id, sessionId: uuid(900) })!;
/** An in-memory `messenger.block`. */
function setup(inactive: string[] = [gone]) {
  const rows = [
    [me, forward],
    [reverse, me],
    [me, both],
    [both, me],
    [other, clear],
  ].map(([blockerAccountId, blockedAccountId]) => ({
    blockerAccountId: blockerAccountId!,
    blockedAccountId: blockedAccountId!,
  }));
  // The statement itself is exercised against PostgreSQL by the integration tests.
  const client = {
    $queryRaw: async (_: TemplateStringsArray, ...values: unknown[]) => {
      const viewer = values[0] as string;
      const ids = values.find(Array.isArray) as string[];
      return [
        {
          revision: BigInt(rows.filter((r) => Object.values(r).includes(viewer)).length),
          blocked: rows.flatMap((r) => {
            if (r.blockerAccountId === viewer && ids.includes(r.blockedAccountId))
              return [r.blockedAccountId];
            if (r.blockedAccountId === viewer && ids.includes(r.blockerAccountId))
              return [r.blockerAccountId];
            return [];
          }),
        },
      ];
    },
  };
  return new MessengerBlockingSource(
    { read: (operation) => operation(client as never) },
    { activeAccounts: async (ids) => new Set(ids.filter((id) => !inactive.includes(id))) },
  );
}

describe('MessengerBlockingSource', () => {
  const subjects = [forward, reverse, both, clear, gone].map((id) => person(id)!);
  const states = async (viewer: string, source = setup()) => {
    const check = await checkBlocking(source, viewerOf(viewer), subjects);
    return subjects.map((subject) => check.stateOf(subject));
  };

  it('blocks a forward, a reverse and a mutual block alike', async () => {
    expect(await states(me)).toEqual(['blocked', 'blocked', 'blocked', 'not-blocked', 'unknown']);
  });

  it('keeps viewers apart', async () => {
    expect(await states(other)).toEqual([
      'not-blocked',
      'not-blocked',
      'not-blocked',
      'blocked',
      'unknown',
    ]);
  });

  it('answers nothing to a viewer who is not active', async () => {
    const check = await checkBlocking(setup([me]), viewerOf(me), subjects);
    expect(check.failure).toBe('source-unavailable');
  });

  it('gives each viewer a revision of their own', async () => {
    const source = setup();
    const mine = await source.currentRevision(viewerOf(me).accountId);
    expect(mine).toBe(`${me}:4`);
    expect(await source.currentRevision(viewerOf(clear).accountId)).toBe(`${clear}:1`);
  });
});
