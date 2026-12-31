import { canSeeIdentity, FeedPrivacy } from '../feed/privacy.js';
import type { AudienceResolver } from '../feed/contracts.js';
import type { BlockingSource } from './blocking.js';

const viewer = '00000000-0000-4000-8000-000000000001';
const author = '00000000-0000-4000-8000-000000000002';
const snapshot = {
  publicAuthors: [author],
  connections: [],
  following: [],
  offices: [],
  followedOffices: [],
  memberships: [],
};
const facts = { blockedPeople: [], blockedOffices: [] };
const resolver = (given: object): AudienceResolver => ({
  eligible: async () => ({ ...snapshot, ...given }) as never,
});
const blocks = (state: () => 'blocked' | 'not-blocked', revision = () => 'r1'): BlockingSource => ({
  currentRevision: async () => revision(),
  blockStates: async (query) => ({
    kind: 'answer',
    viewer: query.viewer,
    observedAt: Date.now(),
    revision: revision(),
    results: query.candidates.map((accountId) => ({ accountId, state: state() })),
  }),
});
const sees = async (relationships: AudienceResolver, blocking?: BlockingSource) => {
  const privacy = new FeedPrivacy(relationships, undefined, blocking);
  return canSeeIdentity(viewer, await privacy.scope(viewer), author, 'person');
};
const refused = { code: 'DEPENDENCY_UNAVAILABLE' };

describe('Feed privacy and the shared blocking contract', () => {
  it.each([{}, { blockedPeople: [] }, { blockedOffices: [] }])(
    'refuses a snapshot without block facts %j, with or without a blocking source',
    async (given) => {
      await expect(sees(resolver(given))).rejects.toMatchObject(refused);
      await expect(
        sees(
          resolver(given),
          blocks(() => 'not-blocked'),
        ),
      ).rejects.toMatchObject(refused);
    },
  );

  it('applies the blocking source on top of a snapshot that reports no block', async () => {
    expect(
      await sees(
        resolver(facts),
        blocks(() => 'not-blocked'),
      ),
    ).toBe(true);
    expect(
      await sees(
        resolver(facts),
        blocks(() => 'blocked'),
      ),
    ).toBe(false);
    expect(
      await sees(
        resolver({ ...facts, blockedPeople: [author] }),
        blocks(() => 'not-blocked'),
      ),
    ).toBe(false);
  });

  it('refuses when the blocking source fails', async () => {
    const down = {
      ...blocks(() => 'not-blocked'),
      blockStates: () => Promise.reject(new Error('down')),
    };
    await expect(sees(resolver(facts), down)).rejects.toMatchObject(refused);
  });

  it('turns a block change during a request into a conflict', async () => {
    let revision = 1;
    const privacy = new FeedPrivacy(
      resolver(facts),
      undefined,
      blocks(
        () => 'not-blocked',
        () => `r${revision}`,
      ),
    );
    const before = await privacy.scope(viewer);
    await privacy.recheck(viewer, before, 'read');
    revision += 1; // blocked and unblocked again: the visible authors are the same
    await expect(privacy.recheck(viewer, before, 'read')).rejects.toMatchObject({
      code: 'STATE_CONFLICT',
    });
  });

  it('not being blocked grants no visibility by itself', async () => {
    const strangers = resolver({ ...facts, publicAuthors: [] });
    expect(
      await sees(
        strangers,
        blocks(() => 'not-blocked'),
      ),
    ).toBe(false);
  });
});
