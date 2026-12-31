import type {
  AttachmentView,
  CallRecord,
  ConversationView,
  MessageView,
  Preferences,
  ReactionView,
  ReplyView,
  Result,
} from './api';
import { attachmentsLabel } from './files';

/**
 * Pure rules for the live private chat state. The server is the source of truth: these
 * functions only merge what it reported (HTTP answers and socket events, which can arrive
 * twice or out of order) into a stable, ordered view.
 */

/** A message as the screen shows it: stored on the server, or still on its way there. */
export type Entry = MessageView & {
  /** `stored`: the server has it. The others exist only on this screen. */
  status: 'stored' | 'sending' | 'retrying' | 'failed';
};

export const pendingId = (clientMessageId: string) => `local:${clientMessageId}`;

type SendResult = Result<{ message: MessageView }>;

/** A lost HTTP body is retriable with the original id. A socket confirmation is final. */
export function textSendResult(
  result: SendResult,
  conversationId: string,
  clientMessageId: string,
  confirmed: boolean,
): SendResult | null {
  if (confirmed && result.status !== 401) return null;
  if (!result.ok) return result;
  const message = result.data?.message;
  if (
    message?.mine &&
    message.kind === 'text' &&
    message.conversationId === conversationId &&
    message.clientMessageId === clientMessageId &&
    message.id &&
    Number.isSafeInteger(message.sequence) &&
    message.sequence > 0
  )
    return result;
  return { ok: false, status: 0, error: { code: 'NETWORK' } };
}

export function pendingEntry(
  conversationId: string,
  senderAccountId: string,
  clientMessageId: string,
  text: string,
  now = new Date(),
  reply: ReplyView | null = null,
  /** Files still on their way (MA-DEC-038); `text` is then the caption. */
  attachments: AttachmentView[] = [],
): Entry {
  return {
    id: pendingId(clientMessageId),
    conversationId,
    sequence: Number.MAX_SAFE_INTEGER,
    senderAccountId,
    mine: true,
    clientMessageId,
    state: 'VISIBLE',
    kind: attachments.length ? 'media' : 'text',
    text: attachments.length ? text || null : text,
    voice: null,
    attachments,
    call: null,
    revision: 0,
    createdAt: now.toISOString(),
    editedAt: null,
    deletedAt: null,
    reply,
    forwardHops: 0,
    reactions: [],
    reactionVersion: 0,
    status: 'sending',
  };
}

/** Which of two copies of the same message is newer: deletion is final, then revisions. */
function newer(current: MessageView, incoming: MessageView): boolean {
  if (current.state === 'DELETED') return false;
  if (incoming.state === 'DELETED') return true;
  return incoming.revision >= current.revision;
}

/** Content and reactions change separately: each keeps its newest version. */
function combine(current: Entry, incoming: MessageView): Entry {
  const content = newer(current, incoming) ? incoming : current;
  const reacted = incoming.reactionVersion >= current.reactionVersion ? incoming : current;
  return {
    ...content,
    status: 'stored',
    reactions: content.state === 'DELETED' ? [] : reacted.reactions,
    reactionVersion: reacted.reactionVersion,
  };
}

const excerptLength = 160;

/** What a reply to this message quotes. */
export function quoteOf(message: MessageView): ReplyView {
  return {
    messageId: message.id,
    state: message.state,
    sequence: message.sequence,
    senderAccountId: message.senderAccountId,
    kind: message.kind,
    excerpt:
      message.state === 'VISIBLE' && message.text
        ? [...message.text].slice(0, excerptLength).join('')
        : null,
    attachment: (message.state === 'VISIBLE' && message.attachments[0]) || null,
  };
}

/** Shows an edit or a deletion in every loaded reply that quotes the message. */
function refreshQuotes(entries: Entry[], changed: ReadonlyMap<string, Entry>): Entry[] {
  return entries.map((entry) => {
    const original = entry.reply && changed.get(entry.reply.messageId);
    return original ? { ...entry, reply: quoteOf(original) } : entry;
  });
}

function order(entries: Entry[]): Entry[] {
  return [...entries].sort((a, b) =>
    a.status === 'stored' && b.status === 'stored'
      ? a.sequence - b.sequence
      : a.status === 'stored'
        ? -1
        : b.status === 'stored'
          ? 1
          : a.createdAt.localeCompare(b.createdAt),
  );
}

/**
 * Adds server messages: a stored copy replaces the pending one with the same
 * clientMessageId, a repeated delivery is ignored, an older revision never wins.
 */
export function mergeMessages(entries: Entry[], incoming: MessageView[]): Entry[] {
  if (!incoming.length) return entries;
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const touched = new Map<string, Entry>();
  for (const message of incoming) {
    if (message.clientMessageId) byId.delete(pendingId(message.clientMessageId));
    const current = byId.get(message.id);
    const next: Entry = current ? combine(current, message) : { ...message, status: 'stored' };
    byId.set(message.id, next);
    if (current) touched.set(message.id, next);
  }
  return refreshQuotes(order([...byId.values()]), touched);
}

/** Pending copies of messages that are stored now but lie outside the loaded window. */
export function withoutPending(entries: Entry[], stored: MessageView[]): Entry[] {
  const ids = new Set(
    stored.flatMap((message) =>
      message.clientMessageId ? [pendingId(message.clientMessageId)] : [],
    ),
  );
  const rest = entries.filter((entry) => !ids.has(entry.id));
  return rest.length === entries.length ? entries : rest;
}

/**
 * Changes to messages this screen may not hold: known ones are updated, unknown ones only
 * refresh their quotes. Adding them would leave a hole in the loaded window.
 */
export function updateKnown(entries: Entry[], changed: MessageView[]): Entry[] {
  const known = new Set(entries.map((entry) => entry.id));
  const merged = mergeMessages(
    entries,
    changed.filter((message) => known.has(message.id)),
  );
  return refreshQuotes(
    merged,
    new Map(
      changed
        .filter((message) => !known.has(message.id))
        .map((message) => [message.id, { ...message, status: 'stored' as const }]),
    ),
  );
}

export function withReactions(
  entries: Entry[],
  messageId: string,
  reactions: ReactionView[],
  reactionVersion: number,
): Entry[] {
  return entries.map((entry) =>
    entry.id === messageId && reactionVersion >= entry.reactionVersion && entry.state !== 'DELETED'
      ? { ...entry, reactions, reactionVersion }
      : entry,
  );
}

/** The viewer's reaction as it will be: one per person, so a new one replaces the old. */
export function reacted(
  reactions: ReactionView[],
  viewerId: string,
  emoji: string | null,
): ReactionView[] {
  const without = reactions
    .map((item) => ({
      ...item,
      mine: false,
      accountIds: item.accountIds.filter((id) => id !== viewerId),
    }))
    .filter((item) => item.accountIds.length || item.emoji === emoji);
  if (emoji === null) return without;
  if (!without.some((item) => item.emoji === emoji))
    without.push({ emoji, accountIds: [], mine: false });
  return without.map((item) =>
    item.emoji === emoji
      ? { ...item, mine: true, accountIds: [...item.accountIds, viewerId] }
      : item,
  );
}

/** At most this many stored messages of one conversation stay in memory. */
export const windowSize = 400;

/** Drops stored messages past the limit from one end; unsent ones always stay. */
export function trimmed(
  entries: Entry[],
  from: 'oldest' | 'newest',
  limit = windowSize,
): { entries: Entry[]; dropped: boolean } {
  const stored = entries.filter((entry) => entry.status === 'stored');
  if (stored.length <= limit) return { entries, dropped: false };
  const kept = from === 'oldest' ? stored.slice(-limit) : stored.slice(0, limit);
  return {
    entries: [...kept, ...entries.filter((entry) => entry.status !== 'stored')],
    dropped: true,
  };
}

/** The first message from the other person after `read`: where "New messages" goes. */
export function firstUnread(entries: Entry[], read: number): Entry | null {
  return (
    entries.find(
      (entry) =>
        entry.status === 'stored' &&
        !entry.mine &&
        entry.state === 'VISIBLE' &&
        entry.sequence > read,
    ) ?? null
  );
}

/** Splits text around every match, for highlighting. Case-insensitive, like the server. */
export function highlightParts(
  text: string,
  query: string,
): Array<{ text: string; match: boolean }> {
  const words = query.normalize('NFC').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [{ text, match: false }];
  const pattern = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
  return text
    .split(new RegExp(`(${pattern})`, 'giu'))
    .map((part, index) => ({ text: part, match: index % 2 === 1 }))
    .filter((part) => part.text);
}

/** A short piece of a found message with the first match near its start. */
export function snippetOf(text: string, query: string): string {
  const flat = text.replace(/\s+/g, ' ');
  const at = highlightParts(flat, query).findIndex((part) => part.match);
  if (at <= 0) return flat;
  const before = [...(highlightParts(flat, query)[0]?.text ?? '')];
  return before.length > 24
    ? `…${before.slice(-20).join('')}${flat.slice(before.join('').length)}`
    : flat;
}

/** Messages waiting in conversations that are not muted; a manual mark counts as one. */
export function unreadChats(list: ConversationView[]): number {
  return list.filter((row) => !row.archived && !row.muted && (row.unread > 0 || row.markedUnread))
    .length;
}

export function withPresence(
  row: ConversationView,
  state: { accountId: string; online: boolean; lastSeenAt: string | null },
): ConversationView {
  if (row.peer.accountId !== state.accountId || !row.canSend || row.blockedByMe) return row;
  if (
    !state.online &&
    state.lastSeenAt &&
    (!row.peer.lastSeenAt || state.lastSeenAt < row.peer.lastSeenAt)
  )
    return row;
  return {
    ...row,
    peer: { ...row.peer, online: state.online, lastSeenAt: state.online ? null : state.lastSeenAt },
  };
}

export function totalUnread(list: ConversationView[]): number {
  return list.reduce(
    (total, item) =>
      item.muted || item.archived
        ? total
        : total + (Math.max(0, item.unread) || (item.markedUnread ? 1 : 0)),
    0,
  );
}

export function setStatus(entries: Entry[], id: string, status: Entry['status']): Entry[] {
  return entries.map((entry) => (entry.id === id ? { ...entry, status } : entry));
}

export function withoutMessage(entries: Entry[], id: string): Entry[] {
  return entries.filter((entry) => entry.id !== id);
}

/** The newest sequence this screen holds from the server: where catch-up continues. */
export function newestStored(entries: Entry[]): number {
  let newest = 0;
  for (const entry of entries)
    if (entry.status === 'stored' && entry.sequence > newest) newest = entry.sequence;
  return newest;
}

export function oldestStored(entries: Entry[]): number | null {
  for (const entry of entries) if (entry.status === 'stored') return entry.sequence;
  return null;
}

/** A history page or socket event may have been sent before another device cleared the chat. */
export function afterClear(entries: Entry[], through: number): Entry[] {
  if (!through || (oldestStored(entries) ?? Infinity) > through) return entries;
  return entries.filter((entry) => entry.status !== 'stored' || entry.sequence > through);
}

/** Provider-local, content-free suppression of late copies, including embedded quotes. */
export class MessageVisibility {
  // Once an ID is evicted, socket content needs a fresh authorized read.
  generation = 0;
  async guard<T>(request: Promise<Result<T>>): Promise<Result<T>> {
    const start = this.generation;
    const result = await request;
    return start === this.generation
      ? result
      : { ok: false, status: 0, error: { code: 'ABORTED' } };
  }
  private readonly removed = new Map<string, 'hidden' | 'deleted'>();
  remember(id: string, kind: 'hidden' | 'deleted') {
    if (this.removed.get(id) === 'hidden') return;
    this.removed.set(id, kind);
    if (this.removed.size > 1024) {
      this.generation++;
      this.removed.delete(this.removed.keys().next().value!);
    }
  }
  hidden(id: string) {
    return this.removed.get(id) === 'hidden';
  }
  clean<T extends MessageView>(message: T, through = 0): T | null {
    if (this.hidden(message.id) || (message.sequence > 0 && message.sequence <= through))
      return null;
    if (this.removed.has(message.id) || message.state === 'DELETED')
      return {
        ...message,
        state: 'DELETED',
        text: null,
        voice: null,
        attachments: [],
        reply: null,
        reactions: [],
      };
    if (
      message.reply &&
      (this.removed.has(message.reply.messageId) ||
        (message.reply.sequence !== null && message.reply.sequence <= through))
    )
      return { ...message, reply: null };
    return message;
  }
  filter<T extends MessageView>(items: T[], through = 0): T[] {
    return items.flatMap((item) => this.clean(item, through) ?? []);
  }
}

// Local evidence only. A partial receipt also triggers a server count refresh.
const recent = Symbol('unread sequences');
type Tracked = ConversationView & { [recent]?: { id: string; sequence: number }[] };
function evidence(row: Tracked) {
  return (row[recent] ?? []).filter(
    ({ sequence }) => sequence > Math.max(row.read, row.clearedSequence),
  );
}

/** Only decrement messages this viewer actually counted. The server reconciles older ones. */
export function withoutUnread(row: ConversationView, ids: ReadonlySet<string>): ConversationView {
  const known = evidence(row);
  const remaining = known.filter((item) => !ids.has(item.id));
  const next: Tracked = {
    ...row,
    [recent]: remaining,
    unread: Math.max(0, row.unread - (known.length - remaining.length)),
  };
  return next;
}

export function withMessage(
  conversation: ConversationView,
  message: MessageView,
  isNew: boolean,
): ConversationView {
  if (message.sequence <= conversation.clearedSequence) return conversation;
  const previous = conversation.lastMessage;
  if (!previous && message.sequence <= conversation.lastSequence) return conversation;
  const latest =
    !previous ||
    message.sequence > previous.sequence ||
    (message.id === previous.id && newer(previous, message));
  const unseenFromPeer =
    isNew &&
    message.state === 'VISIBLE' &&
    message.sequence > conversation.lastSequence &&
    !message.mine &&
    message.sequence > conversation.read;
  const seen = evidence(conversation);
  const deleted = message.state === 'DELETED' && seen.some((item) => item.id === message.id);
  const tracked: Tracked = {
    ...conversation,
    [recent]: unseenFromPeer
      ? [...seen.slice(-255), { id: message.id, sequence: message.sequence }]
      : deleted
        ? seen.filter((item) => item.id !== message.id)
        : seen,
    lastSequence: Math.max(conversation.lastSequence, message.sequence),
    lastMessageAt: latest ? message.createdAt : conversation.lastMessageAt,
    lastMessage: latest ? message : conversation.lastMessage,
    unread: Math.max(0, conversation.unread + (unseenFromPeer ? 1 : deleted ? -1 : 0)),
    ...(message.mine && isNew
      ? {
          delivered: Math.max(conversation.delivered, message.sequence),
          // Like the server: sending reads nothing that was still unread before it.
          read:
            conversation.read >= message.sequence - 1
              ? Math.max(conversation.read, message.sequence)
              : conversation.read,
        }
      : {}),
  };
  return tracked;
}

/** Delivered and Seen only ever move forward; the viewer's own read cursor clears unread. */
export function withReceipt(
  conversation: ConversationView,
  viewerId: string,
  receipt: { accountId: string; delivered: number; read: number; unread?: number },
): ConversationView {
  if (receipt.accountId === viewerId) {
    const read = Math.max(conversation.read, receipt.read);
    return {
      ...conversation,
      delivered: Math.max(conversation.delivered, receipt.delivered),
      read,
      unread:
        read >= conversation.lastSequence
          ? 0
          : receipt.read > conversation.read
            ? Math.max(
                evidence(conversation).filter((item) => item.sequence > read).length,
                receipt.unread ?? conversation.unread,
              )
            : conversation.unread,
    };
  }
  if (receipt.accountId !== conversation.peer.accountId) return conversation;
  return {
    ...conversation,
    peerDelivered: Math.max(conversation.peerDelivered, receipt.delivered),
    peerRead: Math.max(conversation.peerRead, receipt.read),
  };
}

/** Pinned first, then newest activity; a new, still empty conversation sits at the top. */
export function sortConversations(list: ConversationView[]): ConversationView[] {
  const key = (conversation: ConversationView) =>
    `${conversation.pinnedAt ? `1${conversation.pinnedAt}` : '0'}|${conversation.lastMessageAt ?? '~'}`;
  return [...list].sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0));
}

// Kept only on local rows. An A → B → A write must still invalidate an older GET.
const preferenceVersion = Symbol('preference version');
type Versioned = ConversationView & { [preferenceVersion]?: symbol };
export function changedPreferences(row: ConversationView): Versioned {
  return { ...row, [preferenceVersion]: Symbol() };
}

export function preferenceFields(row: ConversationView) {
  const { muted, mutedUntil, archived, pinnedAt, markedUnread } = row;
  return { muted, mutedUntil, archived, pinnedAt, markedUnread };
}

function optimistic(row: ConversationView, change: Preferences, now: string): ConversationView {
  return {
    ...row,
    ...(change.mute !== undefined ? { muted: change.mute !== 'off', mutedUntil: null } : {}),
    ...(change.archived !== undefined
      ? { archived: change.archived, ...(change.archived ? { pinnedAt: null } : {}) }
      : {}),
    ...(change.pinned !== undefined
      ? { pinnedAt: change.pinned ? now : null, ...(change.pinned ? { archived: false } : {}) }
      : {}),
    ...(change.markedUnread !== undefined ? { markedUnread: change.markedUnread } : {}),
  };
}

/** The rendered projection is separate from committed rows. Removing a failed
 * request drops only its own intent. Pin/archive and read/mark share a row. */
export class ConversationWrites {
  private readonly tails = new Map<string, Promise<void>>();
  private readonly pending = new Map<string, { change: Preferences; now: string }[]>();
  project(row: ConversationView) {
    return (
      this.pending
        .get(row.id)
        ?.reduce((value, item) => optimistic(value, item.change, item.now), row) ?? row
    );
  }
  busy(id: string) {
    return this.tails.has(id);
  }
  marking(id: string) {
    return this.pending.get(id)?.some((item) => item.change.markedUnread === true);
  }
  enqueue<T>(id: string, change: Preferences, write: () => Promise<T>, render: () => void) {
    const intent = { change, now: new Date().toISOString() };
    const list = this.pending.get(id) ?? [];
    list.push(intent);
    this.pending.set(id, list);
    const result = (this.tails.get(id) ?? Promise.resolve()).then(write).finally(() => {
      list.shift();
      if (!list.length) {
        this.pending.delete(id);
        this.tails.delete(id);
      }
      render();
    });
    this.tails.set(
      id,
      result.then(
        () => {},
        () => {},
      ),
    );
    render();
    return result;
  }
}

// Keep server permissions and visibility while reconciling late HTTP snapshots.
export function reconcileRow(
  row: ConversationView,
  server: ConversationView,
  dirty: boolean,
  before?: ConversationView,
  authoritative = true,
): ConversationView {
  const newerClear =
    row.clearedSequence > server.clearedSequence && row.lastSequence >= server.lastSequence;
  const newerActivity = row.lastSequence > server.lastSequence;
  const keepPreview =
    newerClear ||
    newerActivity ||
    (row.lastMessage &&
      server.lastMessage &&
      row.lastMessage.id === server.lastMessage.id &&
      !newer(row.lastMessage, server.lastMessage));
  const preview = keepPreview ? row : server;
  const clearedSequence = Math.max(row.clearedSequence, server.clearedSequence);
  const lastSequence = Math.max(row.lastSequence, server.lastSequence);
  const read = Math.max(row.read, server.read);
  const visible = preview.lastMessage && preview.lastMessage.sequence > clearedSequence;
  const changedPeer = !authoritative || !before || before.peer !== row.peer;
  // A closure learned while this read was in flight outranks its answer. One that was already
  // there when the read began does not: the read is newer, even if the peer object was replaced
  // meanwhile (a socket copy of the same closure does that), or a lifted restriction would stick.
  const restricted =
    (!row.canSend || row.blockedByMe) &&
    (!authoritative ||
      !before ||
      before.canSend !== row.canSend ||
      before.blockedByMe !== row.blockedByMe);
  const keepPresence = changedPeer && row.canSend && server.canSend;
  const keepPreferences =
    !authoritative ||
    !before ||
    (before as Versioned)[preferenceVersion] !== (row as Versioned)[preferenceVersion] ||
    before.markedUnread !== row.markedUnread ||
    before.muted !== row.muted ||
    before.mutedUntil !== row.mutedUntil ||
    before.archived !== row.archived ||
    before.pinnedAt !== row.pinnedAt;
  return {
    ...server,
    ...((newerActivity ||
      (row.lastSequence === server.lastSequence && row.unread === server.unread)) &&
    evidence(row).length
      ? { [recent]: evidence(row) }
      : {}),
    canSend: restricted ? false : server.canSend,
    blockedByMe: restricted ? row.blockedByMe : server.blockedByMe,
    peer:
      restricted || !server.canSend
        ? { ...server.peer, online: false, lastSeenAt: null }
        : keepPresence
          ? { ...server.peer, online: row.peer.online, lastSeenAt: row.peer.lastSeenAt }
          : server.peer,
    ...(keepPreferences ? preferenceFields(row) : {}),
    ...{ [preferenceVersion]: (row as Versioned)[preferenceVersion] },
    clearedSequence,
    lastSequence,
    read,
    delivered: Math.max(row.delivered, server.delivered),
    peerRead: Math.max(row.peerRead, server.peerRead),
    peerDelivered: Math.max(row.peerDelivered, server.peerDelivered),
    lastMessage: visible ? preview.lastMessage : null,
    lastMessageAt: visible ? preview.lastMessageAt : server.lastMessageAt,
    unread:
      read >= lastSequence
        ? 0
        : Math.max(
            0,
            newerClear || newerActivity || row.read > server.read ? row.unread : server.unread,
          ),
    draft: dirty ? row.draft : server.draft,
  };
}

// List pages can overlap as new messages move conversations to the top. Keep rows
// opened during the request and never roll a more recent message or clear backwards.
export function reconcileList(
  initial: ConversationView[],
  current: ConversationView[],
  incoming: ConversationView[],
  dirty: ReadonlySet<string>,
  complete = true,
  visited?: ReadonlySet<string>,
): ConversationView[] {
  const existing = new Map(initial.map((row) => [row.id, row]));
  const rows = new Map<string, ConversationView>();
  for (const row of incoming) {
    const previous = rows.get(row.id);
    rows.set(row.id, previous ? reconcileRow(previous, row, dirty.has(row.id)) : row);
  }
  for (const row of current) {
    const server = rows.get(row.id);
    if (!server) {
      if (!complete || visited?.has(row.id) || existing.get(row.id) !== row) rows.set(row.id, row);
      continue;
    }
    rows.set(row.id, reconcileRow(row, server, dirty.has(row.id), existing.get(row.id)));
  }
  return sortConversations([...rows.values()]);
}

export function upsertConversation(
  list: ConversationView[],
  conversation: ConversationView,
): ConversationView[] {
  return sortConversations([...list.filter((item) => item.id !== conversation.id), conversation]);
}

/** What a sent message shows: on its way, failed, sent (stored), delivered or seen. */
export type Receipt = 'sending' | 'retrying' | 'failed' | 'sent' | 'delivered' | 'seen';

export function receiptOf(entry: Entry, conversation: ConversationView): Receipt {
  if (entry.status !== 'stored') return entry.status;
  if (conversation.peerRead >= entry.sequence) return 'seen';
  if (conversation.peerDelivered >= entry.sequence) return 'delivered';
  return 'sent';
}

export const receiptLabel: Record<Receipt, string> = {
  sending: 'Sending',
  retrying: 'Trying again',
  failed: 'Not sent',
  sent: 'Sent',
  delivered: 'Delivered',
  seen: 'Seen',
};

/**
 * How a finished voice call reads in the timeline and the list (MA-DEC-036), from the
 * viewer's side: `mine` means the viewer called.
 */
export function callLabel(call: CallRecord, mine: boolean): string {
  const length = call.durationMs > 0 ? ` · ${durationText(call.durationMs)}` : '';
  switch (call.status) {
    case 'ENDED':
      return `${mine ? 'Outgoing' : 'Incoming'} voice call${length}`;
    case 'MISSED':
      return mine ? 'Outgoing voice call · No answer' : 'Missed voice call';
    case 'DECLINED':
      return mine ? 'Outgoing voice call · Declined' : 'Declined voice call';
    case 'CANCELLED':
      return mine ? 'Cancelled voice call' : 'Missed voice call';
    case 'BUSY':
      return mine ? 'Outgoing voice call · Busy' : 'Missed voice call';
    case 'FAILED':
      return 'Voice call failed';
  }
}

/** True for the calls the viewer did not take: shown as missed. */
export function isMissedCall(call: CallRecord, mine: boolean): boolean {
  return (
    !mine && (call.status === 'MISSED' || call.status === 'CANCELLED' || call.status === 'BUSY')
  );
}

/** "0:07", "1:42": the length of a recording or a playback position. */
export function durationText(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

/** The list line for a conversation; deleted text is never shown. */
export function previewOf(conversation: ConversationView): string {
  const message = conversation.lastMessage;
  if (!message) return 'No messages yet';
  const text =
    message.state === 'DELETED'
      ? 'Message deleted'
      : message.kind === 'voice'
        ? `Voice message${message.voice ? ` (${durationText(message.voice.durationMs)})` : ''}`
        : message.kind === 'call' && message.call
          ? callLabel(message.call, message.mine)
          : message.kind === 'post'
            ? ['Shared a post', message.text].filter(Boolean).join(': ')
            : message.kind === 'media'
              ? [attachmentsLabel(message.attachments), message.text].filter(Boolean).join(': ')
              : (message.text ?? '');
  return message.mine ? `You: ${text}` : text;
}

/** "Online", or when the person was last seen if they share it, or nothing at all. */
export function presenceText(peer: ConversationView['peer'], now = new Date()): string {
  if (peer.online) return 'Online';
  if (!peer.lastSeenAt) return 'Offline';
  const seen = new Date(peer.lastSeenAt);
  const minutes = Math.floor((now.getTime() - seen.getTime()) / 60_000);
  if (minutes < 1) return 'Last seen just now';
  if (minutes < 60) return `Last seen ${minutes} min ago`;
  if (seen.toDateString() === now.toDateString()) return `Last seen at ${timeOf(peer.lastSeenAt)}`;
  return `Last seen ${seen.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

type ListPage = { items: ConversationView[]; nextCursor: string | null };

/** One walk of the existing keyset API. Retain IDs across batches, not every
 * page body. A failed page leaves its input cursor available for resumption. */
export class ConversationScan {
  cursor: string | null = null;
  readonly seen = new Set<string>();
  private readonly cursors = new Set<string>();
  async batch(read: (cursor: string | null) => Promise<Result<ListPage>>, current: () => boolean) {
    const items: ConversationView[] = [];
    for (let n = 0; n < 10; n++) {
      const result = await read(this.cursor);
      if (!current()) return { items: [], status: 'cancelled' as const };
      if (!result.ok) return { items, status: 'failed' as const, code: result.status };
      const { items: page, nextCursor } = result.data;
      const before = this.seen.size;
      for (const row of page) this.seen.add(row.id);
      items.push(...page);
      if (nextCursor === null) return { items, status: 'complete' as const };
      if (!nextCursor || this.cursors.has(nextCursor) || before === this.seen.size)
        return { items, status: 'invalid' as const };
      this.cursors.add(nextCursor);
      this.cursor = nextCursor;
    }
    return { items, status: 'more' as const };
  }
}

/** One run per key at a time. A request made while it runs is answered by one more run,
 * never by the earlier one alone: that one may have read before the gap now being recovered. */
export class Coalesced {
  private readonly running = new Map<string, { again: boolean; done: Promise<void> }>();
  run(key: string, work: () => Promise<void>): Promise<void> {
    const current = this.running.get(key);
    if (current) {
      current.again = true;
      return current.done;
    }
    const entry = { again: false, done: Promise.resolve() };
    this.running.set(key, entry);
    entry.done = (async () => {
      try {
        do {
          entry.again = false;
          await work();
        } while (entry.again);
      } finally {
        this.running.delete(key);
      }
    })();
    return entry.done;
  }
}

/** A socket can jump ahead of a missing page. Only successful ordered history
 * pages advance this checkpoint, even when the rendered window has moved. */
export class HistoryRecovery {
  constructor(public after: number) {}
  async batch(
    read: (after: number) => Promise<Result<{ items: MessageView[]; hasMore: boolean }>>,
    apply: (items: MessageView[]) => void,
    current: () => boolean,
  ) {
    for (let page = 0; page < 20; page++) {
      const result = await read(this.after);
      if (!current() || !result.ok) return 'interrupted';
      const { items, hasMore } = result.data;
      const last = items.at(-1)?.sequence;
      if ((last === undefined && hasMore) || (last !== undefined && last <= this.after))
        return 'interrupted';
      apply(items);
      this.after = last ?? this.after;
      if (!hasMore) return 'complete';
    }
    return 'more';
  }
}

/** Reconnect and continuation pages can yield hundreds of undelivered rows.
 * Coalesce by conversation and re-read the live row before acknowledging. */
export class DeliveryBacklog {
  private readonly ids = new Set<string>();
  include(rows: ConversationView[]) {
    for (const row of rows) {
      if (row.delivered < row.lastSequence) this.ids.add(row.id);
      else this.ids.delete(row.id);
    }
  }
  take() {
    const id = this.ids.values().next().value;
    if (id !== undefined) this.ids.delete(id);
    return id;
  }
  clear() {
    this.ids.clear();
  }
}

/** A completed walk drops its temporary (millisecond, UUID) boundary. */
export function advancesChanges(current: string, next: string, more: boolean): boolean {
  const [seq, at, time, id] = current.split('.');
  const [nextSeq, nextAt, nextTime, nextId] = next.split('.');
  if (Number(nextSeq) < Number(seq) || !Number.isFinite(Number(nextAt))) return false;
  if (!nextId) return !more || (!id && Number(nextSeq) > Number(seq));
  if (!more || !Number.isFinite(Number(nextTime))) return false;
  if (!id) return true;
  if (at !== nextAt) return false;
  return (
    Number(nextTime) > Number(time) ||
    (time === nextTime && (nextId > id || (nextId === id && Number(nextSeq) > Number(seq))))
  );
}

/** An unfinished hidden-ID walk cannot vouch for cached content yet. */
export function pendingVisibility(cursor: string | null | undefined) {
  return cursor?.split('.').length === 4;
}
