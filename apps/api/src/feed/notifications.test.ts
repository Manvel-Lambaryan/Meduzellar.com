import {
  acknowledgeFeedNotices,
  groupNotices,
  projectFeedInbox,
  type Notice,
  type SharedFeedReadState,
} from './notifications.js';
import { randomUUID } from 'node:crypto';
import { noticeCohorts } from '../../test/feed/notice-cohorts.js';
import {
  projectFeedPage,
  acknowledgeFeedCohort,
  type NotificationSource,
} from './notifications.js';
import { groupsFor } from '../../test/feed/notice-grouping-reference.js';

const day = 86_400_000;
const now = 2 * day;
const notice = (i: number, extra: Partial<Notice> = {}): Notice => ({
  key: 'event:' + i,
  action: 'action:' + i,
  object: 'post',
  actor: 'person:' + i,
  actorKind: 'person',
  at: i,
  kind: 'comment',
  target: null,
  ...extra,
});
function reference(rows: Notice[], receipts = new Set<string>()) {
  return groupsFor(
    'recipient',
    rows.map((x) => ({
      action: x.action,
      object: x.object,
      actor: x.actor!,
      at: x.at,
      kind: x.kind,
      read: receipts.has(x.key),
    })),
    now,
  );
}
test('group cutoffs, self exclusion, precedence and repeated delivery match Feed projection', () => {
  const comments = Array.from({ length: 5 }, (_, i) => notice(i));
  const self = comments.map((row, i) => (i === 4 ? { ...row, actor: 'recipient' } : row));
  const mention = notice(8, { kind: 'mention', actor: 'another', action: self[4]!.action, at: 8 });
  const fallback = [self[0]!, ...self.slice(1, -1), self[4]!, mention];
  const cases = [
    { rows: comments.slice(0, 1), badge: '1' },
    { rows: comments.slice(0, 4), badge: '4' },
    { rows: comments, badge: '1' },
    { rows: self, badge: '4' },
    { rows: fallback, badge: '5' },
    { rows: [...comments, notice(6, { at: 600_000 })], badge: '2' },
    {
      rows: [notice(1, { kind: 'reaction', at: 0 }), notice(2, { kind: 'reaction', at: day })],
      badge: '2',
    },
    { rows: [...comments, notice(7, { object: 'other' })], badge: '2' },
  ];
  for (const { rows, badge } of cases) {
    const expected = reference(rows);
    const actual = groupNotices('recipient', [...rows].reverse(), new Set(), now);
    expect(actual.badge).toBe(badge);
    expect(actual.badge).toBe(expected.badge);
    expect(actual.units.map((n) => [n.total, n.actors])).toEqual(
      expected.units.map((n) => [n.total, n.actors]),
    );
    expect(groupNotices('recipient', [...rows, ...rows], new Set(), now)).toEqual(actual);
  }
});
test('read receipts apply only to snapshot members, and lost contributions recompute badge', () => {
  const comments = Array.from({ length: 5 }, (_, i) => notice(i));
  const original = groupNotices('recipient', comments, new Set(), now);
  const receipt = new Set(original.units[0]?.keys);
  const once = groupNotices('recipient', comments, receipt, now);
  expect(once.unread).toBe(0);
  const incoming = notice(6);
  const next = groupNotices('recipient', [...comments, incoming], receipt, now);
  expect(next.unread).toBe(1);
  expect(next.units.find((n) => !n.read)?.keys).toEqual([incoming.key]);
  expect(groupNotices('recipient', comments.slice(1), new Set(), now).unread).toBe(4);
  expect(
    groupNotices(
      'recipient',
      comments.slice(0, 4),
      new Set(),
      now,
      new Map([[comments[0]!.key, 'historic']]),
    ).unread,
  ).toBe(4);
  expect(
    groupNotices(
      'recipient',
      [notice(1, { actor: 'recipient' }), notice(2, { kind: 'mention', at: now + 1 })],
      new Set(),
      now,
    ).unread,
  ).toBe(0);
});
test('grouping benchmark uses dense and sparse synthetic rows without network or database access', () => {
  const results = [];
  for (const size of [100, 1000, 10_000, 50_000]) {
    const fixtures = Array.from({ length: size }, (_, i) =>
      notice(i, { kind: i % 2 ? 'reaction' : 'comment', object: 'post:' + (i % 100) }),
    );
    const elapsed: number[] = [];
    for (let repeat = 0; repeat < 9; repeat++) {
      const start = performance.now();
      const grouped = groupNotices('recipient', [...fixtures, fixtures[0]!], new Set(), now);
      elapsed.push(performance.now() - start);
      expect(grouped.units.reduce((total, item) => total + item.total, 0)).toBe(size);
    }
    elapsed.sort((a, b) => a - b);
    results.push({
      size,
      median: elapsed[4],
      max: elapsed.at(-1),
      rss: process.memoryUsage().rss,
      duplicates: 1,
      missing: 0,
      queries: 0,
    });
  }
  process.stdout.write('Feed notification grouping (in-process) ' + JSON.stringify(results) + '\n');
});

test('shared receipts use the eligible displayed cohort with recipient-scoped compare and set', async () => {
  const actor = { kind: 'active', intent: 'USER', accountId: 'recipient' } as const;
  const other = { ...actor, accountId: 'other' };
  const original = Array.from({ length: 5 }, (_, i) => notice(i));
  const refs: NotificationSource[] = Array.from({ length: 8 }, () => ({
    kind: 'post',
    id: randomUUID(),
  }));
  let visible = original;
  let revision = 'one';
  let read = new Set<string>();
  const feed = {
    accessStamp: async () => 'fixture-scope',
    prepare: async (
      viewer: Parameters<typeof projectFeedInbox>[1],
      selected: readonly NotificationSource[],
    ) =>
      viewer.kind === 'active' && viewer.accountId === actor.accountId
        ? visible.filter((entry) =>
            selected.some((ref) => ref.id === refs[Number(entry.key.split(':')[1])]?.id),
          )
        : [],
  };
  const shared: SharedFeedReadState = {
    time: () => now,
    enabled: async () => new Set(['comment']),
    version: async () => ({ read: revision, resources: String(visible.length) }),
    snapshot: async () => ({ revision, read }),
    acknowledge: async (_viewer, expected, keys) => {
      if (expected.read !== revision || expected.resources !== String(visible.length))
        return 'stale';
      read = new Set([...read, ...keys]);
      revision = 'two';
      return 'acknowledged';
    },
  };
  const view = await projectFeedInbox(feed, actor, refs, shared);
  if (view.status !== 'ready') throw Error(view.status);
  const displayed = view.units[0]!.keys;
  const selection = { anchor: displayed[0]!, group: true, displayed, revision: view.revision };
  expect(await acknowledgeFeedNotices(feed, other, refs, selection, shared)).toBe('unavailable');
  visible = [...visible, notice(7)];
  expect(await acknowledgeFeedNotices(feed, actor, refs, selection, shared)).toBe('acknowledged');
  expect(await acknowledgeFeedNotices(feed, actor, refs, selection, shared)).toBe('stale');
  expect([...read]).toEqual(displayed);
  const next = await projectFeedInbox(feed, actor, refs, shared);
  if (next.status !== 'ready') throw Error(next.status);
  expect(next.units.find((n) => !n.read)?.keys).toEqual(['event:7']);
  expect(
    await acknowledgeFeedNotices(
      feed,
      actor,
      refs,
      { group: false, anchor: 'event:7', displayed: ['event:7'], revision: next.revision },
      shared,
    ),
  ).toBe('acknowledged');
  expect(await projectFeedInbox(feed, actor, refs, shared)).toMatchObject({ unread: 0 });
});

test('shared continuation preserves grouping across preparation and display pages', async () => {
  const actor = { kind: 'active', intent: 'USER', accountId: 'recipient' } as const;
  const shared = noticeCohorts(now);
  const refs: NotificationSource[] = Array.from({ length: 105 }, () => ({
    kind: 'post',
    id: randomUUID(),
  }));
  const indexed = new Map(
    refs.map((ref, i) => [
      ref.id,
      notice(i, {
        key: 'feed:event:' + ref.id,
        at: i,
        object: i < 97 || i > 101 ? 'separate:' + i : 'one grouped post',
        kind: i < 97 || i > 101 ? 'mention' : 'comment',
      }),
    ]),
  );
  // Add enough independent units to require a second page while a five-comment
  // cohort spans the 100-reference SQL preparation boundary.
  const extras: NotificationSource[] = Array.from({ length: 4 }, () => ({
    kind: 'post',
    id: randomUUID(),
  }));
  extras.forEach((ref, i) =>
    indexed.set(ref.id, notice(105 + i, { kind: 'mention', key: 'feed:event:' + ref.id })),
  );
  refs.push(...extras);
  const feed = {
    accessStamp: async () => 'fixture-scope',
    prepare: async (_: unknown, batch: readonly NotificationSource[]) => {
      expect(batch.length).toBeLessThanOrEqual(100);
      return batch.flatMap((ref) => {
        const notice = indexed.get(ref.id);
        return notice ? [{ ...notice, source: ref }] : [];
      });
    },
  };
  const first = (await projectFeedPage(feed, actor, refs, shared))!;
  if (first.status !== 'ready') throw Error(first.status);
  expect(first.badge).toBe('99+');
  expect(first.units).toHaveLength(100);
  expect(first.units.find((unit) => unit.total === 5)?.kind).toBe('comment');
  const second = (await projectFeedPage(feed, actor, [], shared, {
    token: first.token!,
    offset: first.next!,
  }))!;
  if (second.status !== 'ready') throw Error(second.status);
  expect(second.units).toHaveLength(5);
  expect(
    second.units.every((n) => !first.units.some((previous) => previous.anchor === n.anchor)),
  ).toBe(true);
  const group = first.units.find((unit) => unit.total === 5)!;
  indexed.delete(refs[97]!.id);
  shared.invalidate(actor);
  expect(
    await projectFeedPage(feed, actor, [], shared, { token: first.token!, offset: 100 }),
  ).toEqual({ status: 'stale' });
  const recomputed = (await projectFeedPage(feed, actor, refs, shared))!;
  if (recomputed.status !== 'ready') throw Error(recomputed.status);
  expect(recomputed.unread).toBe(108);
  expect(recomputed.units.filter((unit) => unit.kind === 'comment')).toHaveLength(3); // the fourth is on page two
  expect(await acknowledgeFeedCohort(feed, actor, first.token!, group.anchor, shared)).toBe(
    'acknowledged',
  );
  expect((await shared.snapshot(actor)).read.size).toBe(4);
});

const recipient = { kind: 'active', intent: 'USER', accountId: 'recipient' } as const;

function inventory(size: number, kind: Notice['kind'] = 'reaction') {
  const refs: NotificationSource[] = Array.from({ length: size }, () => ({
    kind: 'post',
    id: randomUUID(),
  }));
  const entries = new Map(
    refs.map((ref, index) => [
      ref.id,
      notice(index, {
        key: 'feed:event:' + ref.id,
        source: ref,
        kind,
      }),
    ]),
  );
  let stamp: string | null = 'current';
  let batches = 0;
  const feed = {
    accessStamp: async () => stamp,
    async prepare(_: unknown, refs: readonly NotificationSource[]) {
      expect(refs.length).toBeLessThanOrEqual(100);
      batches++;
      return refs.flatMap((ref) => entries.get(ref.id) ?? []);
    },
  };
  async function* stream() {
    for (let i = 0; i < refs.length; i += 100) yield refs.slice(i, i + 100);
  }
  return {
    refs,
    entries,
    feed,
    stream,
    revoke: () => {
      stamp = null;
    },
    batches: () => batches,
  };
}

test('authoritative empty, unavailable, stale and continuation never share a zero badge', async () => {
  const data = inventory(101);
  const shared = noticeCohorts(now);
  expect(await projectFeedPage(data.feed, recipient, [], shared)).toMatchObject({
    status: 'empty',
    badge: '0',
    unread: 0,
  });
  expect(await projectFeedInbox(data.feed, recipient, data.refs)).toEqual({
    status: 'unavailable',
  });
  expect(
    await projectFeedPage(data.feed, recipient, data.refs, {
      ...shared,
      version: async () => {
        throw Error('service unavailable');
      },
    }),
  ).toEqual({ status: 'unavailable' });
  expect(await projectFeedInbox(data.feed, recipient, inventory(10001).refs, shared)).toEqual({
    status: 'continuation',
  });
  async function* invalid() {
    yield data.refs;
  }
  expect(await projectFeedPage(data.feed, recipient, invalid(), shared)).toEqual({
    status: 'continuation',
  });
  expect(shared.storage().roots).toBe(0); // authorized empty snapshot needs no token
  let called = 0;
  const interrupted = {
    ...data.feed,
    async prepare(...args: Parameters<typeof data.feed.prepare>) {
      if (++called === 2) throw Error('interrupted');
      return data.feed.prepare(...args);
    },
  };
  expect(await projectFeedPage(interrupted, recipient, data.refs, shared)).toEqual({
    status: 'unavailable',
  });
  expect(shared.storage().roots).toBe(0);
  const changed = {
    ...data.feed,
    async prepare(...args: Parameters<typeof data.feed.prepare>) {
      const batch = await data.feed.prepare(...args);
      data.revoke();
      return batch;
    },
  };
  expect(await projectFeedPage(changed, recipient, data.refs, shared)).toEqual({ status: 'stale' });
  expect(await projectFeedPage(data.feed, recipient, data.refs, shared)).toEqual({
    status: 'unavailable',
  });
});

test('equal timestamps group read boundaries independently of event keys and input order', () => {
  for (const tied of [false, true])
    for (const reverse of [false, true]) {
      const rows = Array.from({ length: 1025 }, (_, i) =>
        notice(i, {
          kind: 'reaction',
          at: tied ? 1 : i,
          key: tied
            ? String(i < 1000 ? (i < 25 ? 2 * i + 1 : 50 + i) : 2 * (i - 1000)).padStart(5, '0')
            : randomUUID(),
        }),
      );
      const receipts = new Set(rows.slice(0, 1000).map((n) => n.key));
      const history = new Map(rows.slice(0, 1000).map((n) => [n.key, 'displayed group']));
      const result = groupNotices(
        'recipient',
        reverse ? [...rows, ...rows].reverse() : rows,
        receipts,
        now,
        history,
      );
      expect(result.badge).toBe('1');
      expect(result.units.map((unit) => [unit.read, unit.total])).toEqual([
        [true, 1000],
        [false, 25],
      ]);
    }
  const boundary = [
    notice(1, { kind: 'reaction', at: 1 }),
    notice(2, { kind: 'reaction', at: 2 }),
    notice(3, { kind: 'reaction', at: 3 }),
    notice(4, { kind: 'reaction', at: 4 }),
    notice(5, { kind: 'reaction', at: 5 }),
  ];
  expect(
    groupNotices(
      'recipient',
      boundary.reverse(),
      new Set([boundary[1]!.key, boundary[3]!.key]),
      now,
    ).unread,
  ).toBe(3);
});

test.each([9999, 10001, 25000, 50000, 100000])(
  'shared streaming aggregates %i authorized events without a history cap',
  async (size) => {
    const data = inventory(size);
    const shared = noticeCohorts(now);
    // A contribution that disappears in each of two segments cannot be exposed.
    if (size > 10000) {
      data.entries.delete(data.refs[1]!.id);
      data.entries.delete(data.refs.at(-1)!.id);
    }
    const visible = size - (size > 10000 ? 2 : 0);
    const started = performance.now();
    const page = await projectFeedPage(data.feed, recipient, data.stream(), shared);
    expect(page).toMatchObject({
      status: 'ready',
      badge: '1',
      unread: 1,
      units: [{ total: visible }],
    });
    expect(data.batches()).toBe(Math.ceil(size / 100));
    expect(shared.storage().members).toBe(visible);
    if (page.status !== 'ready') throw Error('missing page');
    if (size === 50000) {
      expect(
        await acknowledgeFeedCohort(
          data.feed,
          recipient,
          page.token!,
          page.units[0]!.anchor,
          shared,
        ),
      ).toBe('acknowledged');
      const read = await projectFeedPage(data.feed, recipient, data.stream(), shared);
      expect(read).toMatchObject({
        status: 'ready',
        badge: '0',
        units: [{ read: true, total: visible }],
      });
    }
    process.stdout.write(
      'Phase 08.2 adapter inventory ' +
        JSON.stringify({
          size,
          visible,
          batches: data.batches(),
          ms: performance.now() - started,
          rss: process.memoryUsage().rss,
        }) +
        '\n',
    );
  },
  30_000,
);

test('100 display pages share one immutable inventory and expire together', async () => {
  let time = 0;
  const data = inventory(10000, 'mention');
  const shared = noticeCohorts(now, () => time);
  const began = performance.now();
  const first = await projectFeedPage(data.feed, recipient, data.refs, shared);
  const firstMs = performance.now() - began;
  if (first.status !== 'ready') throw Error('missing first page');
  const before = shared.storage();
  let token = first.token!;
  const nextTimes: number[] = [];
  for (let offset = 100; offset < 10000; offset += 100) {
    const started = performance.now();
    const page = await projectFeedPage(data.feed, recipient, [], shared, { token, offset });
    nextTimes.push(performance.now() - started);
    if (page.status !== 'ready') throw Error('missing continued page');
    expect(page.units).toHaveLength(100);
    token = page.token!;
  }
  const after = shared.storage();
  expect(after).toMatchObject({ roots: 1, tokens: 100, members: 10000 });
  expect(after.bytes - before.bytes).toBeLessThan(20_000);
  const repeat = await Promise.all(
    [0, 1].map(() => projectFeedPage(data.feed, recipient, [], shared, { token, offset: 100 })),
  );
  expect(repeat[0]).toEqual(repeat[1]);
  expect(data.batches()).toBe(100);
  expect(
    await projectFeedPage(data.feed, { ...recipient, accountId: 'foreign' }, [], shared, {
      token,
      offset: 100,
    }),
  ).toEqual({ status: 'stale' });
  expect(
    await projectFeedPage(data.feed, recipient, [], shared, { token: 'invalid', offset: 100 }),
  ).toEqual({ status: 'stale' });
  time = 120_001;
  expect(await projectFeedPage(data.feed, recipient, [], shared, { token, offset: 100 })).toEqual({
    status: 'stale',
  });
  expect(shared.storage()).toMatchObject({ roots: 0, tokens: 0, members: 0 });
  nextTimes.sort((a, b) => a - b);
  process.stdout.write(
    'Phase 08.2 snapshot storage ' +
      JSON.stringify({
        before,
        after,
        firstMs,
        nextMedian: nextTimes[49],
        nextP95: nextTimes[94],
        nextMax: nextTimes.at(-1),
      }) +
      '\n',
  );
});

test('acknowledging 10,000 displayed members preserves 250 later reactions and stages atomically', async () => {
  const data = inventory(10250);
  const shared = noticeCohorts(now);
  const page = await projectFeedPage(data.feed, recipient, data.refs.slice(0, 10000), shared);
  if (page.status !== 'ready') throw Error('missing large page');
  expect(await projectFeedPage(data.feed, recipient, data.refs, shared)).toMatchObject({
    status: 'ready',
    units: [{ total: 10250 }],
  });
  let calls = 0;
  const crashing = {
    ...data.feed,
    async prepare(...args: Parameters<typeof data.feed.prepare>) {
      if (++calls === 51) throw Error('interrupted');
      return data.feed.prepare(...args);
    },
  };
  const anchor = page.units[0]!.anchor;
  expect(await acknowledgeFeedCohort(crashing, recipient, page.token!, anchor, shared)).toBe(
    'unavailable',
  );
  expect((await shared.snapshot(recipient)).read.size).toBe(0);
  expect(await acknowledgeFeedCohort(data.feed, recipient, page.token!, anchor, shared)).toBe(
    'acknowledged',
  );
  expect((await shared.snapshot(recipient)).read.size).toBe(10000);
  expect(await projectFeedPage(data.feed, recipient, data.refs, shared)).toMatchObject({
    status: 'ready',
    badge: '1',
    units: [
      { read: true, total: 10000 },
      { read: false, total: 250 },
    ],
  });
});

test('legacy and paged projections preserve separate acknowledged cohorts at the same timestamp', async () => {
  const data = inventory(1030);
  const shared = noticeCohorts(now);
  for (const entry of data.entries.values()) entry.at = 1;
  for (const end of [1000, 1005]) {
    const page = await projectFeedPage(data.feed, recipient, data.refs.slice(0, end), shared);
    if (page.status !== 'ready') throw Error(page.status);
    const unread = page.units.find((unit) => !unit.read)!;
    expect(unread.total).toBe(end === 1000 ? 1000 : 5);
    expect(
      await acknowledgeFeedCohort(data.feed, recipient, page.token!, unread.anchor, shared),
    ).toBe('acknowledged');
  }
  const expected = [
    [true, 5],
    [true, 1000],
    [false, 25],
  ];
  function shape(units: { read: boolean; total: number }[]) {
    return units
      .map((unit) => [unit.read, unit.total])
      .sort((a, b) => Number(b[0]) - Number(a[0]) || Number(a[1]) - Number(b[1]));
  }
  for (const refs of [data.refs, [...data.refs].reverse()]) {
    const legacy = await projectFeedInbox(data.feed, recipient, refs, shared);
    const page = await projectFeedPage(data.feed, recipient, refs, shared);
    if (legacy.status !== 'ready' || page.status !== 'ready') throw Error('projection unavailable');
    expect(shape(legacy.units)).toEqual(expected);
    expect(shape(page.units)).toEqual(expected);
    expect(legacy.badge).toBe('1');
    expect(page.badge).toBe('1');
  }
  const withoutMetadata: SharedFeedReadState = {
    ...shared,
    async snapshot(actor) {
      const { revision, read } = await shared.snapshot(actor);
      return { revision, read };
    },
  };
  const legacy = await projectFeedInbox(data.feed, recipient, data.refs, withoutMetadata);
  if (legacy.status !== 'ready') throw Error(legacy.status);
  expect(legacy.units).toHaveLength(1006);
  expect(legacy.units.filter((unit) => unit.read).every((unit) => unit.total === 1)).toBe(true);
  expect(legacy.badge).toBe('1');
});

test.each(['before preparation', 'between batches', 'after preparation', 'before return'] as const)(
  'resource invalidation %s never exposes a legacy or paged projection',
  async (timing) => {
    const data = inventory(101);
    for (const project of [projectFeedInbox, projectFeedPage]) {
      const shared = noticeCohorts(now);
      let prepared = 0;
      let versions = 0;
      const feed = {
        ...data.feed,
        async prepare(...args: Parameters<typeof data.feed.prepare>) {
          const rows = await data.feed.prepare(...args);
          prepared++;
          if (
            (timing === 'between batches' && prepared === 1) ||
            (timing === 'after preparation' && prepared === 2)
          )
            shared.invalidate(recipient);
          return rows;
        },
      };
      const adapter = {
        ...shared,
        async enabled(actor: Parameters<typeof shared.enabled>[0]) {
          if (timing === 'before preparation') shared.invalidate(actor);
          return shared.enabled(actor);
        },
        async version(actor: Parameters<typeof shared.version>[0]) {
          if (timing === 'before return' && ++versions === (project === projectFeedInbox ? 3 : 2))
            shared.invalidate(actor);
          return shared.version(actor);
        },
      };
      const initial = await shared.version(recipient);
      expect(await project(feed, recipient, data.refs, adapter)).toEqual({ status: 'stale' });
      const current = await shared.version(recipient);
      expect(current.read).toBe(initial.read);
      expect(current.resources).not.toBe(initial.resources);
      expect(await feed.accessStamp()).toBe('current');
      expect(shared.storage().roots).toBe(0);
    }
  },
);

test('disabling a notification category invalidates both in-flight projections', async () => {
  const data = inventory(101);
  for (const project of [projectFeedInbox, projectFeedPage]) {
    const shared = noticeCohorts(now);
    let enabled = true;
    const adapter = {
      ...shared,
      enabled: async () => (enabled ? new Set(['reaction'] as const) : new Set<never>()),
    };
    const feed = {
      ...data.feed,
      async prepare(...args: Parameters<typeof data.feed.prepare>) {
        const entries = await data.feed.prepare(...args);
        if (enabled) {
          enabled = false;
          shared.invalidate(recipient);
        }
        return entries;
      },
    };
    expect(await project(feed, recipient, data.refs, adapter)).toEqual({ status: 'stale' });
    expect(await project(data.feed, recipient, data.refs, adapter)).toMatchObject({
      status: 'empty',
      badge: '0',
      units: [],
    });
  }
});

test('legacy requires a trusted resource revision and distinguishes valid empty and continuation', async () => {
  const data = inventory(5);
  const shared = noticeCohorts(now);
  expect(await projectFeedInbox(data.feed, recipient, [], shared)).toMatchObject({
    status: 'empty',
    badge: '0',
  });
  for (const adapter of [
    { ...shared, version: undefined },
    { ...shared, version: async () => ({ read: '0', resources: '' }) },
    {
      ...shared,
      version: async () => {
        throw Error('offline');
      },
    },
  ]) {
    expect(
      await projectFeedInbox(data.feed, recipient, data.refs, adapter as SharedFeedReadState),
    ).toEqual({ status: 'unavailable' });
    expect(
      await acknowledgeFeedNotices(
        data.feed,
        recipient,
        data.refs,
        { anchor: 'absent', group: false, displayed: ['absent'], revision: '0' },
        adapter as SharedFeedReadState,
      ),
    ).toBe('unavailable');
  }
  const disabled = { ...shared, enabled: async () => new Set<never>() };
  expect(await projectFeedInbox(data.feed, recipient, data.refs, disabled)).toMatchObject({
    status: 'empty',
    unread: 0,
  });
  const oversized = inventory(10001);
  expect(await projectFeedInbox(oversized.feed, recipient, oversized.refs, shared)).toEqual({
    status: 'continuation',
  });
});

test('legacy ACK atomically rejects a resource change at commit', async () => {
  const data = inventory(5, 'comment');
  const shared = noticeCohorts(now);
  const page = await projectFeedInbox(data.feed, recipient, data.refs, shared);
  if (page.status !== 'ready') throw Error(page.status);
  const keys = page.units[0]!.keys;
  const adapter = {
    ...shared,
    async acknowledge(...args: Parameters<typeof shared.acknowledge>) {
      shared.invalidate(recipient);
      return shared.acknowledge(...args);
    },
  };
  expect(
    await acknowledgeFeedNotices(
      data.feed,
      recipient,
      data.refs,
      { anchor: keys[0]!, group: true, displayed: keys, revision: page.revision },
      adapter,
    ),
  ).toBe('stale');
  expect((await shared.snapshot(recipient)).read.size).toBe(0);
});

test.each(['before', 'during', 'at commit', 'disabled', 'hidden', 'empty'] as const)(
  'cohort ACK rechecks eligibility and writes atomically when state changes %s',
  async (change) => {
    const data = inventory(101);
    const shared = noticeCohorts(now);
    const page = await projectFeedPage(data.feed, recipient, data.refs, shared);
    if (page.status !== 'ready') throw Error(page.status);
    const anchor = page.units[0]!.anchor;
    let disabled = false;
    const feed = {
      ...data.feed,
      async prepare(...args: Parameters<typeof data.feed.prepare>) {
        const rows = await data.feed.prepare(...args);
        if (change === 'during' || (change === 'disabled' && !disabled)) {
          disabled = change === 'disabled';
          shared.invalidate(recipient);
        }
        return rows;
      },
    };
    const adapter = {
      ...shared,
      async enabled(actor: Parameters<typeof shared.enabled>[0]) {
        return disabled ? new Set<never>() : shared.enabled(actor);
      },
      async acknowledgeCohort(...args: Parameters<typeof shared.acknowledgeCohort>) {
        if (change !== 'at commit') return shared.acknowledgeCohort(...args);
        const [actor, token, selected, version, batches] = args;
        async function* beforeCommit() {
          yield* batches;
          shared.invalidate(actor);
        }
        return shared.acknowledgeCohort(actor, token, selected, version, beforeCommit());
      },
    };
    const removed =
      change === 'hidden'
        ? data.refs.find((ref) => 'feed:event:' + ref.id === anchor)!
        : data.refs[100]!;
    if (change === 'before' || change === 'hidden') {
      data.entries.delete(removed.id);
      shared.invalidate(recipient);
    }
    if (change === 'empty') {
      data.entries.clear();
      shared.invalidate(recipient);
    }
    const result = await acknowledgeFeedCohort(feed, recipient, page.token!, anchor, adapter);
    if (change === 'before' || change === 'hidden') {
      expect(result).toBe('acknowledged');
      const snapshot = await shared.snapshot(recipient);
      expect(snapshot.read.size).toBe(100);
      expect(snapshot.read.has('feed:event:' + removed.id)).toBe(false);
    } else {
      expect(result).toBe(change === 'empty' ? 'unavailable' : 'stale');
      expect((await shared.snapshot(recipient)).read.size).toBe(0);
    }
  },
);

test('the reference rule: fixed windows, unread grouping, mention precedence, self exclusion', () => {
  const day = 86_400_000;
  const comments = Array.from({ length: 5 }, (_, i) => ({
    actor: String(i),
    action: String(i),
    object: 'p',
    kind: 'comment' as const,
    at: i,
    read: false,
  }));
  expect(groupsFor('me', comments, day).badge).toBe('1');
  expect(groupsFor('0', comments, day).badge).toBe('4');
  expect(groupsFor('me', [...comments, { ...comments[0]!, kind: 'mention' }], day).badge).toBe('5');
  expect(
    groupsFor('me', [...comments, { ...comments[0]!, action: 'next', at: 600000 }], day).badge,
  ).toBe('2');
  const reactions = comments.map((c) => ({ ...c, kind: 'reaction' as const }));
  expect(
    groupsFor('me', [...reactions, { ...reactions[0]!, action: 'next', at: day }], day).badge,
  ).toBe('2');
});
