import { MessengerService } from './messenger.service.js';
import type { Socket } from 'socket.io';
import { MessengerGateway, Presence } from './realtime.js';

// In-memory socket, presence, identity and database doubles.
jest.mock('../owner-database.service.js', () => ({}));
jest.mock('./voice.js', () => ({}));
jest.mock('./media-objects.js', () => ({}));
jest.mock('../identity/crypto.js', () => ({ uuidv7: () => 'synthetic' }));
jest.mock('../security.js', () => ({ MessengerRoute: () => () => undefined }));
jest.mock('./errors.js', () => ({}));

const conversationId = 'cccccccc-0000-4000-8000-000000000003';

function setup(leases = new Map<string, number>()) {
  const emit = jest.fn();
  const to = jest.fn(() => ({ emit }));
  const active = new Set(['first', 'second']);
  const presence = {
    async coordinateTyping(
      account: string,
      conversation: string,
      socket: string,
      run: (change: (start: boolean) => Promise<boolean>, current: () => boolean) => Promise<void>,
    ) {
      await run(
        (start) => presence.typing(account, conversation, socket, start),
        () => true,
      );
    },
    typing: jest.fn(async (_account: string, _conversation: string, id: string, start: boolean) => {
      for (const [key, expiry] of leases) if (expiry <= Date.now()) leases.delete(key);
      if (start) leases.set(id, Date.now() + 6000);
      else leases.delete(id);
      return leases.size > 0;
    }),
    disconnect: jest.fn(async (_account: string, id: string) => {
      active.delete(id);
      return !active.size;
    }),
    online: async () => new Set(active.size ? ['a'] : []),
  };
  const profile = {
    showOnline: true,
    showLastSeen: true,
    lastSeenAt: new Date('2026-12-28T00:00:00Z') as Date | null,
  };
  const messenger = {
    async publishRealtime(
      _: string,
      ids: string[],
      id: string | null,
      send: (target: string, p: typeof profile) => void,
    ) {
      const allowed = id ? [await messenger.typingTarget()] : await messenger.contacts();
      for (const target of ids) if (allowed.includes(target)) await send(target, profile);
    },
    contacts: async () => ['b'],
    profileOf: async () => profile,
    recordLastSeen: jest.fn(async () => '2026-12-28T00:00:00Z'),
    typingTarget: jest.fn(async (): Promise<string | null> => 'b'),
  };
  const gateway = new MessengerGateway(
    null!,
    presence as never,
    {
      validSessions: async () => new Set(['valid']),
      activeAccounts: async (ids: string[]) => new Set(ids),
    } as never,
    messenger as never,
  );
  gateway.server = { to } as never;
  const socket = (id: string, purpose = 'messages') =>
    ({
      id,
      data: {
        accountId: 'a',
        sessionId: 'valid',
        purpose,
        targets: new Map(),
        typing: { count: 0, windowStart: Date.now() },
      },
    }) as unknown as Socket;
  return { gateway, active, profile, messenger, presence, socket, emit, to };
}

afterEach(() => {
  jest.useRealTimers();
});

it('keeps other tabs online, excludes calls and suppresses stale offline events on reconnect', async () => {
  jest.useFakeTimers();
  const { gateway, socket, active, presence, emit, messenger } = setup();
  await gateway.handleDisconnect(socket('call', 'calls'));
  expect(presence.disconnect).not.toHaveBeenCalled();
  await gateway.handleDisconnect(socket('first'));
  expect(messenger.recordLastSeen).not.toHaveBeenCalled();
  await gateway.handleDisconnect(socket('second'));
  active.add('reconnected');
  await jest.advanceTimersByTimeAsync(MessengerGateway.offlineGraceMs);
  expect(emit).not.toHaveBeenCalled();
  await gateway.handleDisconnect(socket('reconnected'));
  await jest.advanceTimersByTimeAsync(MessengerGateway.offlineGraceMs);
  expect(emit).toHaveBeenCalledWith('presence.changed', {
    accountId: 'a',
    online: false,
    lastSeenAt: '2026-12-28T00:00:00Z',
  });
});

it('rechecks last-seen privacy during the offline grace period', async () => {
  jest.useFakeTimers();
  const { gateway, socket, profile, emit } = setup();
  await gateway.handleDisconnect(socket('first'));
  await gateway.handleDisconnect(socket('second'));
  profile.showLastSeen = false;
  profile.showOnline = false;
  await jest.advanceTimersByTimeAsync(MessengerGateway.offlineGraceMs);
  expect(emit).not.toHaveBeenCalled();
});

it('delivers start and stop only to the permitted target and never from a call socket', async () => {
  const { gateway, socket, messenger, emit, to } = setup();
  const tab = socket('first');
  await gateway.typingStart(tab, { conversationId });
  await gateway.typingStop(tab, { conversationId });
  await gateway.typingStart(socket('call', 'calls'), { conversationId });
  messenger.typingTarget.mockResolvedValue(null);
  await gateway.typingStart(socket('blocked'), { conversationId });
  expect(to.mock.calls).toEqual([['account:b'], ['account:b']]);
  expect(emit.mock.calls).toEqual(
    [true, false].map((typing) => ['typing.changed', { accountId: 'a', conversationId, typing }]),
  );
});

it('does not re-cache a typing permission invalidated while the lookup was pending', async () => {
  const { gateway, socket, emit } = setup();
  const tab = socket('first');
  const start = gateway.typingStart(tab, { conversationId });
  tab.data.targets.clear();
  await start;
  expect(tab.data.targets.size).toBe(0);
  expect(emit).not.toHaveBeenCalled();
});

it('does not emit a delayed typing start after a stop', async () => {
  const { gateway, socket, emit } = setup();
  const tab = socket('first');
  await Promise.all([
    gateway.typingStart(tab, { conversationId }),
    gateway.typingStop(tab, { conversationId }),
  ]);
  expect(emit.mock.calls.map(([, payload]) => payload.typing)).toEqual([false]);
});

it('refreshes only live, valid messaging sockets after the session check', async () => {
  const refresh = jest.fn();
  const disconnected = jest.fn();
  const sockets = ['live', 'gone', 'call', 'revoked'].map((id) => ({
    id,
    data: { sessionId: id, accountId: 'a', purpose: id === 'call' ? 'calls' : 'messages' },
    disconnect: disconnected,
    emit: jest.fn(),
  }));
  const gateway = new MessengerGateway(
    null!,
    { refresh } as never,
    { validSessions: async () => new Set(['live', 'gone', 'call']) } as never,
    null!,
  );
  gateway.server = {
    local: { fetchSockets: async () => sockets },
    sockets: { sockets: new Map(sockets.filter((s) => s.id !== 'gone').map((s) => [s.id, s])) },
  } as never;
  await gateway['check']();
  expect(disconnected).toHaveBeenCalledTimes(1);
  expect(refresh).toHaveBeenCalledWith([{ accountId: 'a', socketId: 'live' }]);
});

it('F-01 drops a contact blocked after lookup while presence is being checked', async () => {
  const { gateway, messenger, presence, emit } = setup();
  let blocked = false;
  messenger.contacts = async () => (blocked ? [] : ['b']);
  presence.online = async () => {
    blocked = true;
    return new Set(['a']);
  };
  await gateway['announce']('a', { online: true, lastSeenAt: null });
  expect(emit).not.toHaveBeenCalled();
});

it('F-03 refuses cached permissions even if distributed invalidation is delayed', async () => {
  const { gateway, messenger, socket, emit } = setup();
  const tab = socket('first');
  await gateway.typingStart(tab, { conversationId });
  messenger.typingTarget.mockResolvedValue(null);
  await gateway.typingStart(tab, { conversationId });
  await gateway.typingStop(tab, { conversationId });
  expect(emit).toHaveBeenCalledTimes(1);
});

it('F-03 suppresses a stale lookup when the peer blocks before it resolves', async () => {
  const { gateway, messenger, socket, emit } = setup();
  let release!: (value: string) => void;
  const first = new Promise<string>((resolve) => {
    release = resolve;
  });
  messenger.typingTarget.mockReturnValueOnce(first).mockResolvedValue(null);
  const start = gateway.typingStart(socket('first'), { conversationId });
  release('b');
  await start;
  expect(emit).not.toHaveBeenCalled();
});

it('F-03 denies typing without a valid session', async () => {
  const { gateway, socket, emit } = setup();
  const tab = socket('first');
  tab.data.sessionId = 'revoked';
  await gateway.typingStart(tab, { conversationId });
  expect(emit).not.toHaveBeenCalled();
});

it('F-01 never republishes a forgotten timestamp after visibility is restored', async () => {
  const { gateway, active, profile, emit } = setup();
  active.clear();
  profile.lastSeenAt = null;
  await gateway['announce']('a', { online: false, lastSeenAt: '2026-12-28T00:00:00Z' });
  expect(emit).toHaveBeenCalledWith('presence.changed', {
    accountId: 'a',
    online: false,
    lastSeenAt: null,
  });
});

it('F-04 stopping one tab does not clear a second typing tab', async () => {
  const { gateway, socket, emit } = setup();
  const first = socket('first'),
    second = socket('second');
  await gateway.typingStart(first, { conversationId });
  await gateway.typingStart(second, { conversationId });
  await gateway.typingStop(first, { conversationId });
  expect(emit.mock.calls.at(-1)?.[1].typing).toBe(true);
  await gateway.typingStop(second, { conversationId });
  expect(emit.mock.calls.at(-1)?.[1].typing).toBe(false);
});

it('F-04 shared coordination tolerates concurrent gateways, duplicate starts and stops and disconnect', async () => {
  const leases = new Map<string, number>();
  const a = setup(leases),
    b = setup(leases);
  const first = a.socket('first'),
    second = b.socket('second');
  await Promise.all([
    a.gateway.typingStart(first, { conversationId }),
    b.gateway.typingStart(second, { conversationId }),
  ]);
  await a.gateway.typingStart(first, { conversationId });
  expect(leases.size).toBe(2);
  await a.gateway.handleDisconnect(first);
  expect(a.emit.mock.calls.every(([, event]) => event.typing)).toBe(true);
  await a.gateway.typingStop(a.socket('third'), { conversationId });
  expect(a.emit.mock.calls.at(-1)?.[1].typing).toBe(true);
  await b.gateway.typingStop(second, { conversationId });
  await b.gateway.typingStop(second, { conversationId });
  expect(b.emit.mock.calls.at(-1)?.[1]).toEqual({ typing: false, accountId: 'a', conversationId });
  expect(leases.size).toBe(0);
});

it('F-04 removes inactive sessions and keeps a refreshed tab alive', async () => {
  jest.useFakeTimers();
  const { gateway, socket, emit } = setup();
  const first = socket('first'),
    second = socket('second');
  await gateway.typingStart(first, { conversationId });
  await gateway.typingStart(second, { conversationId });
  jest.advanceTimersByTime(3100);
  await gateway.typingStart(second, { conversationId });
  jest.advanceTimersByTime(3000);
  await gateway.typingStop(second, { conversationId });
  expect(emit.mock.calls.at(-1)?.[1].typing).toBe(false);
});

it('F-04 fails closed on coordination failure and invalidation during an outstanding start', async () => {
  const { gateway, socket, presence, emit } = setup();
  const tab = socket('first');
  presence.typing.mockRejectedValueOnce(new Error('offline'));
  await gateway.typingStart(tab, { conversationId });
  presence.typing.mockImplementationOnce(async () => {
    tab.data.targets.clear();
    return true;
  });
  await gateway.typingStart(tab, { conversationId });
  expect(emit).not.toHaveBeenCalled();
  expect(presence.typing).toHaveBeenLastCalledWith('a', conversationId, 'first', false);
});

it('F-04 clears leases on privacy invalidation and requires fresh permission', async () => {
  const leases = new Map<string, number>();
  const { gateway, socket, messenger, emit } = setup(leases);
  const tab = socket('first');
  await gateway.typingStart(tab, { conversationId });
  await gateway['stopActivity'](tab, false);
  expect(leases.size).toBe(0);
  messenger.typingTarget.mockResolvedValue(null);
  await gateway.typingStart(tab, { conversationId });
  expect(emit).toHaveBeenCalledTimes(1);
});

it('F-04 a revoked session disconnect removes only its own activity', async () => {
  const leases = new Map<string, number>();
  const { gateway, socket, emit } = setup(leases);
  const tab = socket('first');
  await gateway.typingStart(tab, { conversationId });
  tab.data.sessionId = 'revoked';
  await gateway.handleDisconnect(tab);
  await gateway.typingStart(tab, { conversationId });
  expect(leases.size).toBe(0);
  expect(emit.mock.calls.map(([, event]) => event.typing)).toEqual([true, false]);
});

it('F-10 reads the locked mark even when the earlier membership check saw no mark', async () => {
  const create = jest.fn();
  const query = jest
    .fn()
    // The pair's profile rows are locked first, as every message write does.
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      { readSequence: 3n, deliveredSequence: 3n, lastSequence: 3n, markedUnread: true },
    ])
    .mockResolvedValueOnce([{ delivered_sequence: 3n, read_sequence: 3n, shared: 0n }]);
  const tx = {
    $queryRaw: query,
    messengerProfile: { findUnique: async () => ({ readReceipts: false }) },
    messengerOutboxEvent: { create },
    messengerBlock: { findMany: async () => [] },
  };
  const service = new MessengerService(
    { tx: async (run: (db: unknown) => Promise<void>) => run(tx) } as never,
    null!,
    null!,
    { consume: async () => {} } as never,
    null!,
  );
  jest.spyOn(service, 'requireMember').mockResolvedValue({
    member: { markedUnread: false },
    conversation: { lastSequence: 3n },
    peer: { accountId: 'peer' },
  } as never);
  jest.spyOn(service, 'ownReceipt').mockResolvedValue({ read: 3, delivered: 3, unread: 0 });
  await service.receipts({ accountId: 'viewer', sessionId: 'one' } as never, conversationId, {
    read: 3,
  });
  expect(query.mock.calls[1][0].join('')).toContain('FOR UPDATE OF m');
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({
    data: expect.objectContaining({
      type: 'conversation.updated',
      payload: { accountId: 'viewer', conversationId },
    }),
  });
});

it('F-04 a block with another peer leaves this conversation active', async () => {
  const leases = new Map<string, number>();
  const { gateway, socket } = setup(leases);
  const tab = socket('first');
  await gateway.typingStart(tab, { conversationId });
  Object.assign(gateway.server, { in: () => ({ local: { fetchSockets: async () => [tab] } }) });
  await gateway['forgetTyping'](['a', 'other']);
  expect(leases.size).toBe(1);
  await gateway['forgetTyping'](['a', 'b']);
  expect(leases.size).toBe(0);
});

it('F-04 a delayed authorization cannot start typing after inactivity', async () => {
  jest.useFakeTimers();
  const { gateway, socket, messenger, emit } = setup();
  messenger.typingTarget.mockImplementationOnce(async () => {
    jest.advanceTimersByTime(4100);
    return 'b';
  });
  await gateway.typingStart(socket('first'), { conversationId });
  expect(emit).not.toHaveBeenCalled();
});

/** What a claim adds to a row. */
const claim = { createdAt: new Date(0), claimedUntil: new Date(15_000) };

it('F-12 retries an observed transient enqueue failure without losing the claimed notification', async () => {
  const { OutboxRelay } = await import('./relay.js');
  const row = {
    id: 'event',
    type: 'message.hidden',
    payload: { accountId: 'viewer', conversationId, messageId: 'hidden' },
  };
  const query = jest
    .fn()
    .mockResolvedValueOnce([{ ...row, ...claim }])
    .mockResolvedValue([]);
  const complete = jest.fn(async () => 1);
  const store = {
    tx: async (run: (db: unknown) => Promise<unknown>) =>
      run({ $queryRaw: query, $executeRaw: complete }),
  };
  const toAccount = jest.fn().mockImplementationOnce(() => {
    throw new Error('interrupted');
  });
  const relay = new OutboxRelay(store as never, null!, { toAccount });
  await relay.kick();
  await relay.kick();
  expect(complete).toHaveBeenCalledTimes(1);
  expect(toAccount).toHaveBeenCalledTimes(2);
});

it('F-11 a generated cursor passes the existing validator and uses the original page boundary', async () => {
  const { schemas } = await import('./rules.js');
  const at = new Date('2026-01-01T00:00:00.123Z');
  const rows = Array.from({ length: 51 }, (_, i) => ({
    id: 'cccccccc-0000-4000-8000-' + String(i).padStart(12, '0'),
    at,
  }));
  const query = jest.fn().mockResolvedValueOnce(rows).mockResolvedValueOnce([]);
  const service = new MessengerService(
    { read: (run: (db: unknown) => unknown) => run({ $queryRaw: query }) } as never,
    null!,
    null!,
    null!,
    null!,
  );
  Object.assign(service, {
    views: async (_: string, ids: string[]) =>
      ids.map((id) => ({ id, lastMessageAt: new Date(at.getTime() + 1000).toISOString() })),
  });
  const principal = { accountId: 'viewer', sessionId: 'one' } as never;
  const first = await service.listConversations(principal, undefined);
  const parsed = schemas.list.safeParse({ cursor: first.nextCursor });
  expect(parsed.success).toBe(true);
  await service.listConversations(principal, first.nextCursor!);
  expect(query.mock.calls[1]).toContainEqual(at);
});

it('F-12 a partially enqueued event retries only the failed recipient with fresh visibility', async () => {
  const { OutboxRelay } = await import('./relay.js');
  const row = {
    id: 'event',
    type: 'message.created',
    payload: { conversationId, messageId: 'id' },
  };
  const message = {
    sequence: 1n,
    hiddenFor: [] as { accountId: string }[],
    conversation: { members: ['a', 'b'].map((accountId) => ({ accountId, clearedSequence: 0n })) },
  };
  const findUnique = jest.fn(async () => message);
  const store = {
    tx: async () => [{ ...row, ...claim }],
    read: (fn: (db: unknown) => unknown) => fn({ message: { findUnique } }),
  };
  const toAccount = jest.fn((id: string) => {
    if (id === 'b') {
      message.hiddenFor.push({ accountId: id });
      throw new Error('lost');
    }
  });
  const service = { oneView: async () => ({ id: 'id' }) };
  await new OutboxRelay(store as never, service as never, { toAccount }).flush();
  expect(findUnique).toHaveBeenCalledTimes(2);
  expect(toAccount.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
});

it('F-12 persistent failure is bounded and does not block later notifications', async () => {
  const { OutboxRelay } = await import('./relay.js');
  const rows = ['a', 'b'].map((accountId) => ({
    ...claim,
    id: accountId,
    type: 'message.hidden',
    payload: { accountId, conversationId, messageId: 'id' },
  }));
  const toAccount = jest.fn((id: string) => {
    if (id === 'a') throw new Error('offline');
  });
  await new OutboxRelay({ tx: async () => rows } as never, null!, { toAccount }).flush();
  expect(toAccount.mock.calls.map(([id]) => id)).toEqual(['a', 'a', 'b']);
});

it.each([
  { count: 1005, mode: 'distinct' },
  { count: 1005, mode: 'concurrent' },
  ...[999, 1000, 1001, 1005, 2005].flatMap((count) =>
    ['identical', 'mixed'].map((mode) => ({ count, mode })),
  ),
])(
  'F-12 recovers $count $mode hides without skipping IDs or requiring edits',
  async ({ count, mode }) => {
    const { schemas } = await import('./rules.js');
    const { MessageInteractions } = await import('./interactions.js');
    const time = mode === 'concurrent' ? Date.now() : Date.parse('2020-01-01T00:00:00Z');
    const hides = Array.from({ length: count }, (_, i) => ({
      messageId: 'aaaaaaaa-0000-4000-8000-' + String(i).padStart(12, '0'),
      hiddenAt: new Date(
        time + (mode === 'distinct' ? i : mode === 'mixed' ? Math.floor(i / 333) : 0),
      ),
    }));
    const db = {
      message: { findMany: async () => [] },
      messageHidden: {
        findMany: async ({
          where,
          take,
        }: {
          where: {
            hiddenAt?: { gte: Date };
            OR?: [{ hiddenAt: { gt: Date } }, { hiddenAt: Date; messageId: { gt: string } }];
          };
          take: number;
        }) => {
          expect(where).toMatchObject({ accountId: 'viewer', message: { conversationId } });
          expect(take).toBe(1001);
          return hides
            .filter(({ hiddenAt, messageId }) =>
              where.OR
                ? hiddenAt > where.OR[0].hiddenAt.gt ||
                  (+hiddenAt === +where.OR[1].hiddenAt && messageId > where.OR[1].messageId.gt)
                : hiddenAt >= where.hiddenAt!.gte,
            )
            .slice(0, take);
        },
      },
    };
    const service = {
      store: { read: (run: (client: unknown) => unknown) => run(db) },
      requireMember: async () => ({
        member: { clearedSequence: 0n },
        conversation: { changeSequence: 0n },
      }),
      messageViews: async () => [],
    };
    const api = new MessageInteractions(service as never);
    const read = (cursor: string) =>
      api.changes({ accountId: 'viewer', sessionId: 'one' } as never, conversationId, cursor);
    let cursor = '0.' + time;
    if (mode === 'concurrent') {
      const first = await read(cursor);
      // Another transaction commits on either side of the same timestamp boundary.
      const earlier = {
        messageId: '11111111-0000-4000-8000-000000000000',
        hiddenAt: new Date(time),
      };
      const later = { ...earlier, messageId: 'ffffffff-0000-4000-8000-000000000000' };
      hides.unshift(earlier);
      hides.push(later);
      const checkpoint = first.cursor;
      const lookup = jest
        .spyOn(db.messageHidden, 'findMany')
        .mockRejectedValueOnce(new Error('interrupted'));
      await expect(read(checkpoint)).rejects.toThrow('interrupted');
      lookup.mockRestore();
      const [resumed, other] = await Promise.all([read(checkpoint), read(checkpoint)]);
      expect(resumed.hiddenIds).toEqual(other.hiddenIds);
      expect(resumed.hiddenIds).toHaveLength(6);
      expect(resumed.hiddenIds).toContain(later.messageId);
      expect((await read(resumed.cursor)).hiddenIds).toContain(earlier.messageId);
      return;
    }
    const ids: string[] = [];
    for (let page = 1; page <= Math.ceil(count / 1000); page++) {
      const result = await read(schemas.changes.parse({ cursor }).cursor);
      expect(result.hasMore).toBe(page * 1000 < count);
      if (result.hasMore) {
        expect(result.cursor).not.toBe(cursor);
        expect((await read(cursor)).hiddenIds).toEqual(result.hiddenIds);
      }
      ids.push(...result.hiddenIds);
      cursor = result.cursor;
    }
    expect(ids).toEqual(hides.map((row) => row.messageId));
    expect(new Set(ids).size).toBe(hides.length);
    expect(schemas.changes.safeParse({ cursor: cursor + '.123.bad' }).success).toBe(false);
  },
);

describe('01.R.2 typing coordination', () => {
  it.each([0, 100, 650, 2000, 5500])(
    'waits %i ms outside publication and drops expired starts',
    async (delay) => {
      jest.useFakeTimers();
      const { gateway, socket, presence, messenger, emit } = setup();
      const publish = jest.spyOn(messenger, 'publishRealtime');
      presence.typing.mockImplementationOnce(async () => {
        expect(publish).not.toHaveBeenCalled();
        jest.advanceTimersByTime(delay);
        return true;
      });
      await gateway.typingStart(socket('one'), { conversationId });
      expect(publish).toHaveBeenCalledTimes(delay < 4000 ? 1 : 0);
      expect(emit).toHaveBeenCalledTimes(delay < 4000 ? 1 : 0);
    },
  );

  it.each(['block', 'revocation', 'disconnect', 'inactive peer'])(
    'rejects a pending start on %s and removes the provisional lease',
    async (reason) => {
      const { gateway, socket, presence, messenger, emit } = setup();
      const tab = socket('one');
      presence.typing.mockImplementationOnce(async () => {
        if (reason === 'block') messenger.typingTarget.mockResolvedValue(null);
        if (reason === 'revocation')
          jest.spyOn(gateway['access'], 'validSessions').mockResolvedValue(new Set<string>());
        if (reason === 'inactive peer')
          jest.spyOn(gateway['access'], 'activeAccounts').mockResolvedValue(new Set<string>());
        if (reason === 'disconnect') Object.assign(tab, { disconnected: true });
        return true;
      });
      await gateway.typingStart(tab, { conversationId });
      expect(emit).not.toHaveBeenCalled();
      expect(presence.typing).toHaveBeenLastCalledWith('a', conversationId, 'one', false);
    },
  );

  it('finishes disconnect coordination before acquiring publication locks', async () => {
    const { gateway, socket, presence, messenger, emit } = setup();
    const tab = socket('one');
    await gateway.typingStart(tab, { conversationId });
    const publish = jest.spyOn(messenger, 'publishRealtime');
    presence.typing.mockImplementationOnce(async () => {
      expect(publish).not.toHaveBeenCalled();
      return false;
    });
    await gateway['stopActivity'](tab, true);
    expect(emit.mock.calls.at(-1)?.[1].typing).toBe(false);
  });

  it('does not republish a stale disconnect after another socket starts typing', async () => {
    const { gateway, socket, presence, emit } = setup();
    const tab = socket('tab');
    await gateway.typingStart(tab, { conversationId });
    presence.coordinateTyping = async (_a, _c, _s, run) => {
      let owned = true;
      await run(
        async () => {
          owned = false;
          return false;
        },
        () => owned,
      );
    };
    await gateway['stopActivity'](tab, true);
    expect(emit.mock.calls.map(([, event]) => event.typing)).toEqual([true]);
  });

  it('bounds contention retries and recovers after the coordinator becomes available', async () => {
    jest.useFakeTimers();
    const redis = { set: jest.fn().mockResolvedValue(null), eval: jest.fn().mockResolvedValue(1) };
    const service = new Presence(redis as never);
    const work = jest.fn(async () => {});
    const first = service.coordinateTyping('a', conversationId, 'one', work);
    await jest.advanceTimersByTimeAsync(500);
    await first;
    expect(redis.set).toHaveBeenCalledTimes(5);
    expect(work).not.toHaveBeenCalled();
    redis.set.mockResolvedValue('OK');
    await service.coordinateTyping('a', conversationId, 'one', work);
    expect(work).toHaveBeenCalledTimes(1);
    expect(redis.eval).toHaveBeenCalledTimes(1);
  });

  it('rejects a late Redis acquisition and releases only the acquired owner', async () => {
    jest.useFakeTimers();
    const redis = {
      set: jest.fn(async (..._args: unknown[]) => {
        jest.advanceTimersByTime(5500);
        return 'OK';
      }),
      eval: jest.fn(),
    };
    const service = new Presence(redis as never);
    const run = jest.fn();
    await service.coordinateTyping('a', conversationId, 'one', run);
    expect(run).not.toHaveBeenCalled();
    const [key, owner] = redis.set.mock.calls[0]!;
    expect(redis.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('GET'"),
      1,
      key,
      owner,
    );
  });
});
