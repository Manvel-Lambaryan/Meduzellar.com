import type { ConversationView, MessageView } from './api';
import { emojiGroups } from './emoji-data';
import {
  afterClear,
  ConversationScan,
  Coalesced,
  DeliveryBacklog,
  advancesChanges,
  pendingVisibility,
  HistoryRecovery,
  ConversationWrites,
  changedPreferences,
  firstUnread,
  highlightParts,
  mergeMessages,
  newestStored,
  pendingEntry,
  pendingId,
  previewOf,
  quoteOf,
  reacted,
  reconcileList,
  MessageVisibility,
  reconcileRow,
  receiptOf,
  snippetOf,
  sortConversations,
  textSendResult,
  totalUnread,
  unreadChats,
  withPresence,
  trimmed,
  updateKnown,
  withMessage,
  withoutUnread,
  withoutPending,
  withReactions,
  withReceipt,
} from './thread';

const me = 'aaaaaaaa-0000-4000-8000-000000000001';
const peer = 'bbbbbbbb-0000-4000-8000-000000000002';
const conversationId = 'cccccccc-0000-4000-8000-000000000003';

const message = (sequence: number, patch: Partial<MessageView> = {}): MessageView => ({
  id: `m-${sequence}`,
  conversationId,
  sequence,
  senderAccountId: me,
  mine: true,
  clientMessageId: `client-${sequence}`,
  state: 'VISIBLE',
  kind: 'text',
  text: `text ${sequence}`,
  voice: null,
  attachments: [],
  call: null,
  revision: 1,
  createdAt: new Date(Date.UTC(2026, 11, 8, 10, sequence)).toISOString(),
  editedAt: null,
  deletedAt: null,
  reply: null,
  forwardHops: 0,
  reactions: [],
  reactionVersion: 0,
  ...patch,
});

const conversation = (patch: Partial<ConversationView> = {}): ConversationView => ({
  id: conversationId,
  kind: 'private',
  peer: { accountId: peer, username: 'bob', displayName: 'Bob', online: false, lastSeenAt: null },
  lastSequence: 0,
  lastMessageAt: null,
  delivered: 0,
  read: 0,
  peerDelivered: 0,
  peerRead: 0,
  unread: 0,
  lastMessage: null,
  blockedByMe: false,
  canSend: true,
  muted: false,
  mutedUntil: null,
  archived: false,
  pinnedAt: null,
  markedUnread: false,
  clearedSequence: 0,
  draft: null,
  pinsVersion: 0,
  ...patch,
});

describe('messages stored outside the loaded window', () => {
  it('drops only their pending copies', () => {
    const entries = [
      ...mergeMessages([], [message(1)]),
      {
        ...mergeMessages([], [message(9)])[0]!,
        id: pendingId('client-9'),
        status: 'sending' as const,
      },
      {
        ...mergeMessages([], [message(8)])[0]!,
        id: pendingId('client-8'),
        status: 'failed' as const,
      },
    ];
    expect(withoutPending(entries, [message(9)]).map((entry) => entry.id)).toEqual([
      'm-1',
      pendingId('client-8'),
    ]);
    expect(withoutPending(entries, [message(5)])).toBe(entries);
  });
});

describe('merging server messages', () => {
  it('orders by sequence whatever the arrival order, and ignores a repeated delivery', () => {
    const entries = mergeMessages([], [message(3), message(1)]);
    const again = mergeMessages(entries, [message(2), message(3), message(1)]);
    expect(again.map((entry) => entry.sequence)).toEqual([1, 2, 3]);
  });

  it('replaces the pending copy with the stored one (same clientMessageId, no duplicate)', () => {
    const pending = pendingEntry(conversationId, me, 'client-7', 'hello');
    const entries = mergeMessages([pending], [message(7, { text: 'hello' })]);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ id: 'm-7', status: 'stored' });
    expect(entries.some((entry) => entry.id === pendingId('client-7'))).toBe(false);
  });

  it('keeps unsent messages after stored ones', () => {
    const pending = pendingEntry(conversationId, me, 'client-x', 'later');
    const entries = mergeMessages([pending], [message(1)]);
    expect(entries.map((entry) => entry.status)).toEqual(['stored', 'sending']);
    expect(newestStored(entries)).toBe(1);
  });

  it('never lets an older revision win, and a deletion is final', () => {
    const edited = mergeMessages([], [message(1, { revision: 2, text: 'new' })]);
    expect(mergeMessages(edited, [message(1, { revision: 1, text: 'old' })])[0]?.text).toBe('new');
    const deleted = mergeMessages(edited, [
      message(1, { state: 'DELETED', text: null, revision: 2 }),
    ]);
    const stale = mergeMessages(deleted, [message(1, { revision: 3, text: 'back?' })]);
    expect(stale[0]).toMatchObject({ state: 'DELETED', text: null });
  });
});

describe('conversation summaries', () => {
  it('counts unread only for new messages from the other person', () => {
    const theirs = message(1, { mine: false, senderAccountId: peer, clientMessageId: null });
    const once = withMessage(conversation(), theirs, true);
    expect(once.unread).toBe(1);
    expect(withMessage(once, theirs, false).unread).toBe(1);
    // Sending reads nothing that was still unread before it (MA-DEC-037, as on the server).
    const mine = withMessage(once, message(2), true);
    expect(mine).toMatchObject({ unread: 1, lastSequence: 2, read: 0 });
    const caughtUp = withMessage(conversation({ read: 1, lastSequence: 1 }), message(2), true);
    expect(caughtUp).toMatchObject({ unread: 0, read: 2 });
  });

  it('moves receipts forward only; the viewer reading everything clears unread', () => {
    const start = conversation({ lastSequence: 5, unread: 2, peerDelivered: 4 });
    expect(withReceipt(start, me, { accountId: peer, delivered: 3, read: 2 })).toMatchObject({
      peerDelivered: 4,
      peerRead: 2,
    });
    expect(withReceipt(start, me, { accountId: me, delivered: 5, read: 5 }).unread).toBe(0);
  });

  it('derives Sent, Delivered and Seen from the other person’s cursors only', () => {
    const [entry] = mergeMessages([], [message(4)]);
    expect(receiptOf(entry!, conversation())).toBe('sent');
    expect(receiptOf(entry!, conversation({ peerDelivered: 4 }))).toBe('delivered');
    expect(receiptOf(entry!, conversation({ peerDelivered: 4, peerRead: 4 }))).toBe('seen');
    expect(receiptOf(pendingEntry(conversationId, me, 'c', 'x'), conversation())).toBe('sending');
  });

  it('never previews deleted text', () => {
    const deleted = message(1, { state: 'DELETED', text: null });
    expect(previewOf(conversation({ lastMessage: deleted }))).toBe('You: Message deleted');
  });

  it('lists newest activity first, new empty conversations on top', () => {
    const list = sortConversations([
      conversation({ id: 'old', lastMessageAt: '2026-12-01T00:00:00.000Z' }),
      conversation({ id: 'new', lastMessageAt: '2026-12-08T00:00:00.000Z' }),
      conversation({ id: 'empty', lastMessageAt: null }),
    ]);
    expect(list.map((item) => item.id)).toEqual(['empty', 'new', 'old']);
  });
});

describe('private messaging completion (MA-DEC-037)', () => {
  it('shows an edit or a deletion in the replies that quote it', () => {
    const original = message(1, { text: 'before' });
    const entries = mergeMessages([], [original, message(2, { reply: quoteOf(original) })]);
    const edited = updateKnown(entries, [message(1, { text: 'after', revision: 2 })]);
    expect(edited[1]?.reply?.excerpt).toBe('after');
    const deleted = updateKnown(edited, [message(1, { state: 'DELETED', text: null })]);
    expect(deleted[1]?.reply).toMatchObject({ state: 'DELETED', excerpt: null });
  });

  it('never adds a changed message that is not loaded, but refreshes its quotes', () => {
    const old = message(1, { text: 'far away' });
    const entries = mergeMessages([], [message(50, { reply: quoteOf(old) })]);
    const next = updateKnown(entries, [message(1, { text: 'changed', revision: 2 })]);
    expect(next.map((entry) => entry.sequence)).toEqual([50]);
    expect(next[0]?.reply?.excerpt).toBe('changed');
  });

  it('keeps the newest reactions, whatever order they arrive in', () => {
    const one = [{ emoji: '👍', accountIds: [peer], mine: false }];
    const entries = withReactions(mergeMessages([], [message(1)]), 'm-1', one, 2);
    expect(withReactions(entries, 'm-1', [], 1)[0]?.reactions).toEqual(one);
    // An edit that was built before the reaction does not take it away.
    const merged = mergeMessages(entries, [message(1, { revision: 2, text: 'x' })]);
    expect(merged[0]).toMatchObject({ text: 'x', reactions: one, reactionVersion: 2 });
  });

  it('replaces, joins and removes the one reaction a person has', () => {
    const theirs = [{ emoji: '👍', accountIds: [peer], mine: false }];
    const joined = reacted(theirs, me, '👍');
    expect(joined).toEqual([{ emoji: '👍', accountIds: [peer, me], mine: true }]);
    expect(reacted(joined, me, '🎉')).toEqual([
      ...theirs,
      { emoji: '🎉', accountIds: [me], mine: true },
    ]);
    expect(reacted(joined, me, null)).toEqual(theirs);
  });

  it('bounds what stays in memory and never drops an unsent message', () => {
    const stored = Array.from({ length: 12 }, (_, index) => message(index + 1));
    const entries = mergeMessages([pendingEntry(conversationId, me, 'p', 'wait')], stored);
    const recent = trimmed(entries, 'oldest', 10);
    expect(recent.dropped).toBe(true);
    expect(recent.entries).toHaveLength(11);
    expect(recent.entries[0]?.sequence).toBe(3);
    expect(recent.entries.at(-1)?.status).toBe('sending');
    expect(trimmed(entries, 'newest', 10).entries[0]?.sequence).toBe(1);
    expect(trimmed(entries, 'oldest', 12).dropped).toBe(false);
  });

  it('puts "New messages" before the first unread one from the other person', () => {
    const theirs = (sequence: number, patch = {}) =>
      message(sequence, { mine: false, senderAccountId: peer, ...patch });
    const entries = mergeMessages(
      [],
      [theirs(1), message(2), theirs(3, { state: 'DELETED', text: null }), theirs(4)],
    );
    expect(firstUnread(entries, 1)?.sequence).toBe(4);
    expect(firstUnread(entries, 4)).toBeNull();
  });

  it('counts unread without muted and archived chats; a manual mark counts once', () => {
    expect(
      totalUnread([
        conversation({ unread: 3 }),
        conversation({ unread: 5, muted: true }),
        conversation({ unread: 7, archived: true }),
        conversation({ markedUnread: true }),
      ]),
    ).toBe(4);
  });

  it('lists pinned chats first', () => {
    const list = sortConversations([
      conversation({ id: 'new', lastMessageAt: '2026-12-08T00:00:00.000Z' }),
      conversation({
        id: 'pinned',
        lastMessageAt: '2026-12-01T00:00:00.000Z',
        pinnedAt: '2026-12-02T00:00:00.000Z',
      }),
    ]);
    expect(list.map((item) => item.id)).toEqual(['pinned', 'new']);
  });

  it('takes the unread count from the server after a partial read', () => {
    const start = conversation({ lastSequence: 9, unread: 5 });
    const next = withReceipt(start, me, { accountId: me, delivered: 9, read: 6, unread: 2 });
    expect(next.unread).toBe(2);
  });

  it('marks matches in any case and script, and treats the query as plain text', () => {
    const marked = (text: string, query: string) =>
      highlightParts(text, query)
        .filter((part) => part.match)
        .map((part) => part.text);
    expect(marked('Բարև, ԲԱՐԵՒ, բարև', 'բարև')).toContain('Բարև');
    expect(marked('a.c abc A.C', 'a.c')).toEqual(['a.c', 'A.C']);
    expect(marked('one\n two', 'one two')).toEqual(['one\n two']);
    expect(highlightParts('<b>x</b>', '(')).toEqual([{ text: '<b>x</b>', match: false }]);
  });

  it('keeps the match in sight in a long message', () => {
    const snippet = snippetOf(`${'word '.repeat(40)}needle here`, 'needle');
    expect(snippet.startsWith('…')).toBe(true);
    expect(snippet.indexOf('needle')).toBeLessThan(25);
  });

  it('offers only emoji the server accepts, each once', () => {
    const one = new RegExp('^\\p{RGI_Emoji}$', 'v');
    const all = emojiGroups.flatMap((group) => group.items);
    expect(all.filter((item) => !one.test(item.emoji))).toEqual([]);
    expect(new Set(all.map((item) => item.emoji)).size).toBe(all.length);
    expect(all.length).toBeGreaterThan(1800);
  });
});

describe('late private message confirmations', () => {
  it('keeps the sidebar edit or deletion when the original POST returns last', () => {
    for (const state of ['VISIBLE', 'DELETED'] as const) {
      const lastMessage = message(7, {
        revision: 2,
        state,
        text: state === 'DELETED' ? null : 'edited',
      });
      const row = conversation({ lastSequence: 7, lastMessage });
      expect(withMessage(row, message(7), false).lastMessage).toEqual(lastMessage);
    }
  });

  it('does not restore a cleared preview or count an old event as unread', () => {
    const row = conversation({ lastSequence: 7, clearedSequence: 7 });
    expect(withMessage(row, message(7, { mine: false }), false)).toEqual(row);
  });

  it('reconciles a failed retry exactly once in either arrival order', () => {
    const stored = message(7);
    const failed = { ...stored, id: pendingId('client-7'), status: 'failed' as const };
    const edited = { ...stored, revision: 2, text: 'edited' };
    for (const [first, second] of [
      [stored, edited],
      [edited, stored],
    ] as const) {
      const entries = mergeMessages(mergeMessages([failed], [first]), [second, stored]);
      expect(entries).toEqual([{ ...edited, status: 'stored' }]);
    }
  });
});

it('filters a late history page at the reconnected clear boundary without dropping retries', () => {
  const pending = { ...message(1), id: pendingId('other'), status: 'failed' as const };
  const page = mergeMessages([pending], [message(6), message(7), message(8)]);
  expect(afterClear(page, 7).map((entry) => entry.id)).toEqual(['m-8', pending.id]);
  expect(afterClear(page, 0)).toBe(page);
});

it('keeps a newly opened row and newer socket activity across overlapping list pages', () => {
  const old = conversation({ lastSequence: 4, lastMessage: message(4) });
  const current = withMessage(old, message(5), true);
  const opened = conversation({ id: 'new' });
  const rows = reconcileList([old], [current, opened], [old, old], new Set());
  expect(rows).toHaveLength(2);
  expect(rows).toContainEqual(opened);
  expect(rows.find((row) => row.id === conversationId)?.lastMessage).toEqual(message(5));
});

it('respects a newer clear and drops absent pre-existing conversations on refresh', () => {
  const old = conversation({ lastSequence: 4, lastMessage: message(4) });
  const cleared = conversation({ lastSequence: 4, clearedSequence: 4 });
  expect(reconcileList([old], [cleared], [old], new Set())).toEqual([cleared]);
  expect(reconcileList([old], [old], [cleared], new Set())).toEqual([cleared]);
  expect(reconcileList([old], [old], [], new Set())).toEqual([]);
});

describe('text send acknowledgement', () => {
  const ok = { ok: true as const, status: 201, data: { message: message(7) } };
  const failure = { ok: false as const, status: 0, error: { code: 'NETWORK' } };
  it('only accepts the matching stored message and retries a lost response body', () => {
    expect(textSendResult(ok, conversationId, 'client-7', false)).toBe(ok);
    expect(textSendResult(ok, conversationId, 'client-8', false)).toEqual(failure);
    expect(textSendResult(ok, 'other', 'client-7', false)).toEqual(failure);
    const truncated = { ...ok, data: JSON.parse('null') };
    expect(textSendResult(truncated, conversationId, 'client-7', false)).toEqual(failure);
  });
  it('ignores late HTTP failure only after server confirmation and preserves session expiry', () => {
    expect(textSendResult(failure, conversationId, 'client-7', false)).toBe(failure);
    expect(textSendResult(failure, conversationId, 'client-7', true)).toBeNull();
    const expired = { ...failure, status: 401 };
    expect(textSendResult(expired, conversationId, 'client-7', true)).toBe(expired);
  });
});

it('retains newer edits on refresh while honoring server visibility and contact restrictions', () => {
  const stale = conversation({ lastSequence: 4, lastMessage: message(4), canSend: false });
  const edited = conversation({
    lastSequence: 4,
    lastMessage: message(4, { revision: 2, text: 'edit' }),
  });
  const refresh = (row: ConversationView) =>
    reconcileList([edited], [edited], [row], new Set())[0]!;
  expect(refresh(stale)).toMatchObject({ canSend: false, lastMessage: { text: 'edit' } });
  expect(refresh({ ...stale, lastMessage: null }).lastMessage).toBeNull();
});

describe('realtime synchronization', () => {
  it('ignores late partial reads, duplicate counts and unrelated receipts', () => {
    const row = conversation({ lastSequence: 9, read: 6, delivered: 9, unread: 2 });
    for (const read of [4, 6])
      expect(withReceipt(row, me, { accountId: me, delivered: 8, read, unread: 4 })).toEqual(row);
    expect(withReceipt(row, me, { accountId: 'stranger', delivered: 9, read: 9 })).toEqual(row);
  });

  it('preserves confirmed cursors and unread totals across stale list refreshes', () => {
    const old = conversation({ lastSequence: 8, read: 2, delivered: 4, unread: 4 });
    const current = { ...old, read: 6, delivered: 8, unread: 1, peerRead: 4, peerDelivered: 7 };
    expect(reconcileList([old], [current], [old], new Set())).toEqual([current]);
  });

  it('never counts duplicate incoming or outgoing messages twice', () => {
    const incoming = message(1, { mine: false, senderAccountId: peer, clientMessageId: null });
    const once = withMessage(conversation(), incoming, true);
    expect(withMessage(once, incoming, true).unread).toBe(1);
    expect(withMessage(once, message(2), true).unread).toBe(1);
  });

  it('never interprets online presence or a private read as a shared read', () => {
    const row = conversation();
    row.peer.online = true;
    const entry = mergeMessages([], [message(4)])[0]!;
    expect(receiptOf(entry, row)).toBe('sent');
    const delivered = withReceipt(row, me, { accountId: peer, read: 0, delivered: 4 });
    expect(receiptOf(entry, delivered)).toBe('delivered');
    const seen = withReceipt(delivered, me, { accountId: peer, read: 4, delivered: 4 });
    expect(
      receiptOf(entry, withReceipt(seen, me, { accountId: peer, read: 0, delivered: 3 })),
    ).toBe('seen');
  });
});

describe('presence and private unread indicators', () => {
  const offline = { accountId: peer, online: false, lastSeenAt: '2026-12-28T12:00:00Z' };
  it('clears a previously visible timestamp on privacy change, and ignores older timestamps', () => {
    const row = withPresence(conversation(), offline);
    expect(withPresence(row, { ...offline, lastSeenAt: '2026-12-28T11:00:00Z' })).toBe(row);
    expect(withPresence(row, { ...offline, lastSeenAt: null }).peer.lastSeenAt).toBeNull();
    expect(withPresence(row, { ...offline, online: true }).peer).toMatchObject({
      online: true,
      lastSeenAt: null,
    });
  });

  it('rejects unrelated and blocked presence updates', () => {
    const row = conversation();
    expect(withPresence(row, { ...offline, accountId: 'unrelated' })).toBe(row);
    const blocked = conversation({ canSend: false, blockedByMe: true });
    expect(withPresence(blocked, { ...offline, online: true })).toBe(blocked);
  });

  it('keeps socket presence and manual marks received while list refresh was in flight', () => {
    const initial = conversation();
    const live = withPresence({ ...initial, markedUnread: true }, { ...offline, online: true });
    expect(reconcileList([initial], [live], [initial], new Set())).toEqual([live]);
    const blocked = { ...initial, canSend: false, blockedByMe: true };
    expect(reconcileList([initial], [live], [blocked], new Set())[0]?.peer.online).toBe(false);
  });

  it('counts live chats separately from messages, excludes muted and archived rows, and counts marks once', () => {
    const rows = [
      conversation({ unread: 3, markedUnread: true }),
      conversation({ markedUnread: true }),
      conversation({ unread: 2, archived: true }),
      conversation({ unread: 4, muted: true }),
    ];
    expect(unreadChats([])).toBe(0);
    expect(unreadChats(rows)).toBe(2);
    expect(totalUnread(rows)).toBe(4);
  });

  it('does not remove manual marks on delivery or a duplicate read cursor', () => {
    const row = conversation({ lastSequence: 5, read: 5, markedUnread: true });
    const receipt = { accountId: me, delivered: 5, read: 5, unread: 0 };
    expect(withReceipt(row, me, receipt)).toMatchObject({ markedUnread: true, unread: 0 });
    expect(
      reconcileList([row], [row], [{ ...row, markedUnread: false }], new Set())[0]?.markedUnread,
    ).toBe(false);
  });
});

it('does not undo a block with a stale online snapshot from before the block', () => {
  const initial = conversation();
  initial.peer.online = true;
  const blocked = conversation({ canSend: false, blockedByMe: true });
  const rows = reconcileList([initial], [blocked], [initial], new Set());
  expect(rows[0]).toMatchObject({
    canSend: false,
    blockedByMe: true,
    peer: { online: false, lastSeenAt: null },
  });
});

describe('P0 privacy and ordering', () => {
  const offline = { accountId: peer, online: false, lastSeenAt: '2026-12-28T10:00:00Z' };
  const incoming = (sequence: number) =>
    message(sequence, { mine: false, senderAccountId: peer, clientMessageId: null });
  it('F-02 a delayed timestamp cannot undo a privacy reset', () => {
    const visible = conversation();
    visible.peer.lastSeenAt = offline.lastSeenAt;
    const hidden = withPresence(visible, { ...offline, lastSeenAt: null });
    expect(withPresence(hidden, offline).peer.lastSeenAt).toBeNull();
    expect(reconcileRow(hidden, visible, false).peer.lastSeenAt).toBeNull();
  });
  it('F-05 preserves the incoming message after a delayed receipt in either order', () => {
    const row = conversation({ read: 6, lastSequence: 9, unread: 2 });
    const receive = (r: ConversationView) => withMessage(r, incoming(10), true);
    const read = (r: ConversationView) =>
      withReceipt(r, me, { accountId: me, read: 9, delivered: 9, unread: 0 });
    for (const result of [read(receive(row)), receive(read(row))])
      expect(read(result)).toMatchObject({ read: 9, lastSequence: 10, unread: 1 });
  });
  it('F-06 does not count a deleted creation or let a duplicate undo deletion', () => {
    const deleted = { ...incoming(1), state: 'DELETED' as const, text: null };
    const row = withMessage(conversation(), deleted, true);
    expect(row.unread).toBe(0);
    expect(withMessage(row, incoming(1), false).lastMessage?.text).toBeNull();
  });
  it('F-07 fails closed on unversioned socket snapshots and stale HTTP/list snapshots', () => {
    const open = conversation();
    const blocked = conversation({ canSend: false, blockedByMe: true });
    for (const row of [
      reconcileRow(blocked, open, false),
      reconcileRow(blocked, open, false, open),
      reconcileList([open], [blocked], [open], new Set())[0]!,
    ])
      expect(row).toMatchObject({ canSend: false, blockedByMe: true });
  });
  it('F-08 a late duplicate cannot repopulate a hidden last preview', () => {
    const row = conversation({ lastSequence: 9, lastMessage: null });
    expect(withMessage(row, incoming(9), false).lastMessage).toBeNull();
  });
});

it('F-08 suppresses delayed creates, updates, history and quoted text for this viewer only', async () => {
  const viewer = new MessageVisibility();
  const original = message(4);
  const history = Promise.resolve([original, message(5, { reply: quoteOf(original) })]);
  viewer.remember(original.id, 'hidden');
  expect(viewer.clean(original)).toBeNull();
  expect(viewer.clean({ ...original, revision: 2 })).toBeNull();
  expect(viewer.filter(await history)).toEqual([message(5, { reply: null })]);
  expect(new MessageVisibility().clean(original)).toBe(original);
  expect(new MessageVisibility().clean(original, 4)).toBeNull();
});

it('F-02/F-07 accepts fresh authorized visibility and unblock after a restriction', () => {
  const blocked = conversation({ canSend: false, blockedByMe: true });
  const open = conversation();
  open.peer.lastSeenAt = '2026-12-28T10:00:00Z';
  expect(reconcileRow(blocked, open, false, blocked)).toMatchObject(open);
  expect(reconcileList([blocked], [blocked], [open], new Set())[0]).toMatchObject(open);
});

it('F-05/F-06 retains multiple arrivals and subtracts a deleted unread only once', () => {
  const incoming = (n: number) => message(n, { mine: false, senderAccountId: peer });
  let row = conversation({ read: 6, lastSequence: 9, unread: 2 });
  for (const n of [10, 11]) row = withMessage(row, incoming(n), true);
  row = withReceipt(row, me, { accountId: me, delivered: 9, read: 9, unread: 0 });
  expect(row.unread).toBe(2);
  const deleted = { ...incoming(11), state: 'DELETED' as const, text: null };
  for (let i = 0; i < 2; i++) row = withMessage(row, deleted, false);
  expect(row.unread).toBe(1);
});

it('F-08 rejects in-flight history spanning eviction of a hidden id', async () => {
  const visibility = new MessageVisibility();
  const history = visibility.guard(Promise.resolve({ ok: true, status: 200, data: [message(1)] }));
  visibility.remember(message(1).id, 'hidden');
  for (let i = 0; i < 1024; i++) visibility.remember('hidden-' + i, 'hidden');
  expect(visibility.generation).toBeGreaterThan(0);
  expect((await history).ok).toBe(false);
});

it('reopens after a lifted restriction although a socket copy replaced the peer meanwhile', () => {
  const closed = conversation({ canSend: false });
  const replaced = { ...closed, peer: { ...closed.peer } };
  expect(reconcileRow(replaced, conversation(), false, closed).canSend).toBe(true);
  // The socket copy itself still grants nothing.
  expect(reconcileRow(replaced, conversation(), false, closed, false).canSend).toBe(false);
});

it('F-07 rejects grants from a preference response even with a matching baseline', () => {
  const blocked = conversation({ canSend: false, blockedByMe: true });
  expect(reconcileRow(blocked, conversation(), false, blocked, false).canSend).toBe(false);
});

it('F-05 hidden unread evidence cannot return on a partial receipt', () => {
  const incoming = message(10, { mine: false, senderAccountId: peer });
  const row = withMessage(conversation({ read: 6, lastSequence: 9, unread: 2 }), incoming, true);
  const hidden = withoutUnread(row, new Set([incoming.id]));
  expect(withReceipt(hidden, me, { accountId: me, read: 9, delivered: 9, unread: 0 }).unread).toBe(
    0,
  );
});

it('F-09 stale preference snapshots cannot undo newer mute, archive or pin decisions', () => {
  const old = conversation({ muted: true, pinnedAt: '2026-01-01' });
  const latest = conversation({ archived: true });
  for (const before of [old, undefined])
    expect(reconcileRow(latest, old, false, before)).toMatchObject({
      muted: false,
      pinnedAt: null,
      archived: true,
    });
});
it('F-10 stale manual marks stay cleared even when a snapshot advances a cursor', () => {
  const old = conversation({ markedUnread: true });
  const latest = conversation();
  expect(reconcileRow(latest, { ...old, read: 2 }, false, old)).toMatchObject({
    read: 2,
    markedUnread: false,
  });
  expect(reconcileRow(latest, old, false).markedUnread).toBe(false);
});

describe('F-09/F-10 serialized writes and independent projections', () => {
  it.each([
    [{ mute: 'always' }, { mute: 'off' }, { muted: false }],
    [{ pinned: true }, { pinned: false }, { pinnedAt: null }],
    [{ archived: true }, { archived: false }, { archived: false }],
    [{ markedUnread: true }, { markedUnread: false }, { markedUnread: false }],
    [{ markedUnread: false }, { markedUnread: true }, { markedUnread: true }],
  ] as const)('orders %j followed by %j', async (first, second, expected) => {
    const writes = new ConversationWrites();
    const row = conversation();
    let finish!: () => void;
    const delayed = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const later = jest.fn(async () => true);
    const a = writes.enqueue(
      row.id,
      first,
      async () => {
        await delayed;
        return true;
      },
      () => {},
    );
    const b = writes.enqueue(row.id, second, later, () => {});
    await Promise.resolve();
    expect(later).not.toHaveBeenCalled();
    expect(writes.project(row)).toMatchObject(expected);
    finish();
    await Promise.all([a, b]);
    expect(later).toHaveBeenCalledTimes(1);
    expect(writes.busy(row.id)).toBe(false);
  });
  it.each([true, false])(
    'drops only the failed field, first succeeds = %s',
    async (firstSucceeds) => {
      const writes = new ConversationWrites();
      let base = conversation({ unread: 2 });
      const first = writes.enqueue(
        base.id,
        { mute: 'always' },
        async () => {
          if (firstSucceeds) base = { ...base, muted: true };
          return firstSucceeds;
        },
        () => {},
      );
      const second = writes.enqueue(
        base.id,
        { archived: true },
        async () => {
          if (!firstSucceeds) base = { ...base, archived: true };
          return !firstSucceeds;
        },
        () => {},
      );
      expect(writes.project(base)).toMatchObject({ muted: true, archived: true });
      await Promise.all([first, second]);
      expect(writes.project(base)).toMatchObject({
        muted: firstSucceeds,
        archived: !firstSucceeds,
        unread: 2,
      });
    },
  );
  it('protects equal-valued newer decisions across stale reconnect, then accepts a fresh device change', () => {
    const before = conversation();
    const current = changedPreferences(before);
    const remote = conversation({ muted: true, markedUnread: true });
    expect(reconcileList([before], [current], [remote], new Set())[0]).toMatchObject({
      muted: false,
      markedUnread: false,
    });
    expect(reconcileList([current], [current], [remote], new Set())[0]).toMatchObject({
      muted: true,
      markedUnread: true,
    });
  });
  it('retains messages arriving while a manual read is pending and ignores duplicate receipts', () => {
    const row = conversation({ markedUnread: true, read: 6, lastSequence: 9, unread: 2 });
    const live = withMessage(row, message(10, { mine: false, senderAccountId: peer }), true);
    const receipt = { accountId: me, read: 9, delivered: 9, unread: 0 };
    const result = withReceipt({ ...live, markedUnread: false }, me, receipt);
    expect(withReceipt(result, me, receipt)).toMatchObject({
      read: 9,
      unread: 1,
      markedUnread: false,
    });
  });
});

it('F-11 an unfinished 500-row prefix cannot delete the 501st conversation', () => {
  const rows = Array.from({ length: 501 }, (_, n) => conversation({ id: String(n) }));
  expect(reconcileList(rows, rows, rows.slice(0, 500), new Set(), false)).toHaveLength(501);
});

describe('F-11 bounded list walks', () => {
  const rows = (start: number, count: number) =>
    Array.from({ length: count }, (_, n) => conversation({ id: String(start + n) }));
  const ok = (items: ConversationView[], nextCursor: string | null) => ({
    ok: true as const,
    status: 200,
    data: { items, nextCursor },
  });
  const live = () => true;
  // 01.R.5: a foreground refresh only has to reach what was already known.
  it.each([499, 500, 501, 1000])(
    'recovers %i conversations with at most ten pages per batch',
    async (size) => {
      const scan = new ConversationScan();
      const read = jest.fn(async (cursor: string | null) => {
        const at = Number(cursor);
        return ok(rows(at, Math.min(50, size - at)), at + 50 < size ? String(at + 50) : null);
      });
      let result: ConversationView[] = [];
      for (let i = 0; i < 2; i++) {
        const page = await scan.batch(read, live);
        expect(page.items.length).toBeLessThanOrEqual(500);
        result = reconcileList(
          [],
          result,
          page.items,
          new Set(),
          page.status === 'complete',
          scan.seen,
        );
        if (page.status === 'complete') break;
      }
      expect(new Set(result.map((row) => row.id)).size).toBe(size);
      expect(read).toHaveBeenCalledTimes(Math.ceil(size / 50));
    },
  );
  it('resumes after a failed intermediate page with overlap and concurrent activity', async () => {
    const scan = new ConversationScan();
    const initial = rows(0, 4);
    const partial = await scan.batch(
      async (cursor) =>
        cursor ? { ok: false, status: 503, error: { code: 'NETWORK' } } : ok(rows(0, 2), 'next'),
      live,
    );
    expect(partial.status).toBe('failed');
    const current = reconcileList(initial, initial, partial.items, new Set(), false);
    const opened = conversation({ id: 'opened' });
    const advanced = withMessage(current[2]!, message(7), true);
    current[2] = advanced;
    const rest = await scan.batch(async (cursor) => {
      expect(cursor).toBe('next');
      return ok(rows(1, 3), null);
    }, live);
    const result = reconcileList(
      initial,
      [...current, opened],
      rest.items,
      new Set(),
      true,
      scan.seen,
    );
    expect(result).toHaveLength(5);
    expect(result).toContainEqual(opened);
    expect(result.find((row) => row.id === advanced.id)?.lastSequence).toBe(7);
  });
  it('rejects an outstanding page from a superseded reconnect', async () => {
    let current = true;
    const result = await new ConversationScan().batch(
      async () => {
        current = false;
        return ok(rows(0, 10), null);
      },
      () => current,
    );
    expect(result).toEqual({ status: 'cancelled', items: [] });
  });
  it.each(['same', 'different'])('stops on a duplicate page with %s cursor', async (next) => {
    const read = jest
      .fn()
      .mockResolvedValueOnce(ok(rows(0, 2), 'same'))
      .mockResolvedValue(ok(rows(0, 2), next));
    expect((await new ConversationScan().batch(read, live)).status).toBe('invalid');
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('stops on a cyclic cursor even if new rows arrive', async () => {
    const read = jest
      .fn()
      .mockResolvedValueOnce(ok(rows(0, 1), 'a'))
      .mockResolvedValueOnce(ok(rows(1, 1), 'b'))
      .mockResolvedValueOnce(ok(rows(2, 1), 'a'));
    expect((await new ConversationScan().batch(read, live)).status).toBe('invalid');
  });
  it('preserves restriction and clear boundaries across duplicate snapshots', () => {
    const restricted = conversation({
      canSend: false,
      blockedByMe: true,
      clearedSequence: 5,
      lastSequence: 5,
    });
    const stale = conversation({ lastSequence: 5, lastMessage: message(5) });
    expect(reconcileList([], [], [restricted, stale], new Set(), false)[0]).toMatchObject({
      canSend: false,
      blockedByMe: true,
      lastMessage: null,
    });
  });
});

describe('F-12 recovery and replay', () => {
  it('resumes a gap larger than 2000 messages without skipping ahead to a socket copy', async () => {
    const recovery = new HistoryRecovery(0);
    let entries = mergeMessages([], [message(2101)]);
    let fail = true;
    const run = () =>
      recovery.batch(
        async (after) => {
          if (after === 300 && fail) {
            fail = false;
            return { ok: false, status: 503, error: { code: 'NETWORK' } };
          }
          const items = Array.from({ length: Math.min(100, 2101 - after) }, (_, i) =>
            message(after + i + 1),
          );
          return { ok: true, status: 200, data: { items, hasMore: after + items.length < 2101 } };
        },
        (items) => {
          entries = trimmed(mergeMessages(entries, items), 'oldest').entries;
        },
        () => true,
      );
    expect(await run()).toBe('interrupted');
    expect(recovery.after).toBe(300);
    expect(await run()).toBe('complete');
    expect(entries).toHaveLength(400);
    expect(entries[0]?.sequence).toBe(1702);
    expect(entries.at(-1)?.sequence).toBe(2101);
    expect(mergeMessages(entries, [message(2101)])).toHaveLength(400);
  });
  it('yields after the existing 20-page budget and resumes on the next pass', async () => {
    const recovery = new HistoryRecovery(0);
    const read = jest.fn(async (after: number) => ({
      ok: true as const,
      status: 200,
      data: { items: [message(after + 1)], hasMore: after < 20 },
    }));
    expect(
      await recovery.batch(
        read,
        () => {},
        () => true,
      ),
    ).toBe('more');
    expect(read).toHaveBeenCalledTimes(20);
    expect(
      await recovery.batch(
        read,
        () => {},
        () => true,
      ),
    ).toBe('complete');
    expect(recovery.after).toBe(21);
  });
  it('does not apply an obsolete window or spin on non-advancing history', async () => {
    const recovery = new HistoryRecovery(3);
    const apply = jest.fn();
    for (const current of [true, false]) {
      const read = jest.fn(async () => ({
        ok: true as const,
        status: 200,
        data: { items: [message(current ? 3 : 4)], hasMore: true },
      }));
      expect(await recovery.batch(read, apply, () => current)).toBe('interrupted');
      expect(read).toHaveBeenCalledTimes(1);
    }
    expect(apply).not.toHaveBeenCalled();
  });
  it('replays edits, hides and deletions without resurrecting stale content', () => {
    const visibility = new MessageVisibility();
    const originals = [message(1), message(2), message(3)];
    const edited = message(1, { revision: 2, text: 'updated' });
    visibility.remember(message(2).id, 'hidden');
    visibility.remember(message(3).id, 'deleted');
    const recovered = visibility.filter(mergeMessages(mergeMessages([], originals), [edited]));
    const replay = visibility.filter(mergeMessages(recovered, originals));
    expect(replay.map((item) => item.text)).toEqual(['updated', null]);
  });
});

it('F-12 coalesces repeated delivery work across batches and drops completed or disconnected work', () => {
  const backlog = new DeliveryBacklog();
  const rows = Array.from({ length: 501 }, (_, id) =>
    conversation({ id: String(id), lastSequence: 2 }),
  );
  backlog.include(rows.slice(0, 500));
  backlog.include(rows);
  backlog.include([{ ...rows[0]!, delivered: 2 }]);
  expect(backlog.take()).toBe('1');
  for (let index = 2; index <= 500; index++) expect(backlog.take()).toBe(String(index));
  expect(backlog.take()).toBeUndefined();
  backlog.include(rows);
  backlog.clear();
  expect(backlog.take()).toBeUndefined();
});

it('resumes tied hides after interruption and rejects duplicate or regressing boundaries', () => {
  const first = '2.200.190.aaaaaaaa-0000-4000-8000-000000000001';
  expect(pendingVisibility(first)).toBe(true);
  expect(pendingVisibility('2.200')).toBe(false);
  const second = first.slice(0, -1) + '2';
  expect(advancesChanges('2.100', first, true)).toBe(true);
  expect(advancesChanges(first, first, true)).toBe(false);
  expect(advancesChanges(first, second, true)).toBe(true);
  expect(advancesChanges(second, first, true)).toBe(false);
  expect(advancesChanges(second, '2.200', false)).toBe(true);
  expect(advancesChanges(second, '2.200', true)).toBe(false);
});

it('keeps search, quotes and old events hidden across repeated recovery and clear for the viewer', () => {
  const v = new MessageVisibility(),
    peerView = new MessageVisibility();
  const hidden = message(2105),
    fresh = message(2106, { reply: quoteOf(hidden) });
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1101; i <= 2105; i++) v.remember(message(i).id, 'hidden');
    expect(v.filter([hidden, fresh])).toEqual([{ ...fresh, reply: null }]);
    expect(v.clean(hidden)).toBeNull();
    expect(v.clean(fresh, 2106)).toBeNull();
    expect(peerView.clean(hidden)).toBe(hidden);
  }
});

// A recovery asked for during another one may be for a gap that one started before.
it('runs a recovery once more when asked again while it is running', async () => {
  const release: (() => void)[] = [];
  const run = jest.fn(() => new Promise<void>((done) => release.push(done)));
  const recovery = new Coalesced();
  const first = recovery.run('a', run);
  const second = recovery.run('a', run);
  const third = recovery.run('a', run);
  expect(run).toHaveBeenCalledTimes(1);
  release[0]!();
  await new Promise((done) => setImmediate(done));
  expect(run).toHaveBeenCalledTimes(2);
  let finished = false;
  void second.then(() => (finished = true));
  await new Promise((done) => setImmediate(done));
  expect(finished).toBe(false);
  release[1]!();
  await Promise.all([first, second, third]);
  expect(run).toHaveBeenCalledTimes(2);
  const later = recovery.run('a', run);
  release[2]!();
  await later;
  expect(run).toHaveBeenCalledTimes(3);
});
