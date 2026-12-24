import type { ConversationView, MessageView } from './api';
import { emojiGroups } from './emoji-data';
import {
  firstUnread,
  highlightParts,
  mergeMessages,
  newestStored,
  pendingEntry,
  pendingId,
  previewOf,
  quoteOf,
  reacted,
  receiptOf,
  snippetOf,
  sortConversations,
  totalUnread,
  trimmed,
  updateKnown,
  withMessage,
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
