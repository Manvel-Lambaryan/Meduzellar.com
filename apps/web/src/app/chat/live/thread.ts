import type {
  AttachmentView,
  CallRecord,
  ConversationView,
  MessageView,
  ReactionView,
  ReplyView,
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
export function totalUnread(list: ConversationView[]): number {
  return list.reduce(
    (total, item) =>
      item.muted || item.archived ? total : total + (item.unread || (item.markedUnread ? 1 : 0)),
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

/** Updates the list row for a message the server reported. */
export function withMessage(
  conversation: ConversationView,
  message: MessageView,
  isNew: boolean,
): ConversationView {
  const latest = !conversation.lastMessage || message.sequence >= conversation.lastMessage.sequence;
  const unseenFromPeer = isNew && !message.mine && message.sequence > conversation.read;
  return {
    ...conversation,
    lastSequence: Math.max(conversation.lastSequence, message.sequence),
    lastMessageAt: latest ? message.createdAt : conversation.lastMessageAt,
    lastMessage: latest ? message : conversation.lastMessage,
    unread: conversation.unread + (unseenFromPeer ? 1 : 0),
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
      unread: read >= conversation.lastSequence ? 0 : (receipt.unread ?? conversation.unread),
    };
  }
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
