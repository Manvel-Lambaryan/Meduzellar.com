'use client';

import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import { useChat } from '../chat-state';
import {
  call,
  isTransient,
  upload,
  type ConversationView,
  type GalleryItem,
  type GalleryType,
  type MessageView,
  type PersonView,
  type PinView,
  type Preferences,
  type PrivacySettings,
  type ProfileView,
  type Result,
} from './api';
import {
  mergeMessages,
  newestStored,
  oldestStored,
  pendingEntry,
  pendingId,
  quoteOf,
  reacted,
  setStatus,
  sortConversations,
  trimmed,
  updateKnown,
  upsertConversation,
  withMessage,
  withoutMessage,
  withoutPending,
  withReactions,
  withReceipt,
  type Entry,
} from './thread';
import { pendingAttachment, UploadManager } from './uploads';
import { forgetHomeAnimation } from '../../home/animation-session';

/**
 * Live private messaging (MA-DEC-022). HTTP writes are the only way a message is stored;
 * the socket only tells this screen what changed. After every (re)connection the screen asks
 * the server what it missed, so a dropped socket never loses a message.
 *
 * The socket authenticates with a single-use, 60-second ticket fetched over the same-origin
 * API with the HttpOnly session cookie. No token is stored anywhere.
 */

export type Phase = 'loading' | 'needs-profile' | 'ready' | 'unavailable' | 'error';
/** `unavailable`: this deployment has no realtime server; the screen updates on reload. */
export type Connection = 'connecting' | 'connected' | 'reconnecting' | 'offline' | 'unavailable';

export type Thread = {
  entries: Entry[];
  status: 'loading' | 'ready' | 'missing' | 'error';
  hasMore: boolean;
  /** The window was opened around an older message: newer ones exist but are not loaded. */
  hasNewer: boolean;
  loadingOlder: boolean;
  loadingNewer: boolean;
  /** Changes whenever the window is replaced: a page asked for by an older one is dropped. */
  window: number;
  /** Where asking for missed edits, deletions and reactions continues (MA-DEC-037). */
  changeCursor: string | null;
  /** What was read when the conversation was opened: "New messages" goes after it. */
  openedAt: number | null;
};

/** A message to scroll to and highlight for a moment. */
export type JumpTarget = { conversationId: string; messageId: string; nonce: number };

type HistoryPage = {
  items: MessageView[];
  hasMore: boolean;
  hasNewer?: boolean;
  changeCursor?: string;
};

export type SearchPage = { items: MessageView[]; nextCursor: string | null };

type ProfileInput = { username: string; displayName: string };

/** A finished recording on its way to the server (MA-DEC-035). */
export type VoiceClip = {
  /** Kept across retries, so a repeated upload is stored once. */
  clientMessageId: string;
  blob: Blob;
  /** The container without codec parameters: audio/webm, audio/ogg or audio/mp4. */
  type: string;
  durationMs: number;
  waveform: number[];
};

/** `retry`: worth sending again as is; `failed`: this recording cannot be sent. */
export type VoiceOutcome = 'sent' | 'retry' | 'failed';

function base64url(levels: number[]): string {
  return btoa(String.fromCharCode(...levels))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

type MessengerState = {
  phase: Phase;
  profile: ProfileView | null;
  connection: Connection;
  conversations: ConversationView[];
  threads: Record<string, Thread>;
  /** Conversations where the other person is typing right now. */
  typing: Record<string, boolean>;
  retryStart: () => void;
  saveProfile: (input: ProfileInput) => Promise<Result<{ profile: ProfileView }>>;
  searchPeople: (
    q: string,
    cursor?: string,
    signal?: AbortSignal,
  ) => Promise<Result<{ items: PersonView[]; nextCursor: string | null }>>;
  openWith: (peerAccountId: string) => Promise<Result<{ conversation: ConversationView }>>;
  load: (conversationId: string) => void;
  loadOlder: (conversationId: string) => void;
  setActive: (conversationId: string | null) => void;
  loadNewer: (conversationId: string) => void;
  /** Drops an older window and shows the newest messages again. */
  toLatest: (conversationId: string) => Promise<void>;
  /** The newest message on screen: only what was shown is reported as read. */
  seen: (conversationId: string, sequence: number) => void;
  jump: JumpTarget | null;
  jumpTo: (conversationId: string, messageId: string, sequence: number | null) => Promise<void>;
  jumpDone: () => void;
  pins: Record<string, PinView[]>;
  react: (entry: Entry, emoji: string | null) => Promise<void>;
  pin: (entry: Pick<Entry, 'id' | 'conversationId'>, pinned: boolean) => Promise<void>;
  forward: (entries: Entry[], conversationIds: string[]) => Promise<boolean>;
  removeMany: (entries: Entry[], scope: 'me' | 'everyone') => Promise<boolean>;
  setPreferences: (conversationId: string, change: Preferences) => Promise<boolean>;
  /** From the chat list, without opening the conversation. */
  markRead: (conversationId: string) => Promise<void>;
  clearHistory: (conversationId: string) => Promise<boolean>;
  saveDraft: (conversationId: string, text: string, replyToMessageId: string | null) => void;
  saveSettings: (change: Partial<PrivacySettings>) => Promise<boolean>;
  searchMessages: (
    input: { q: string; conversationId?: string; cursor?: string },
    signal?: AbortSignal,
  ) => Promise<Result<SearchPage>>;
  send: (conversationId: string, text: string, replyTo?: Entry | null) => void;
  sendVoice: (conversationId: string, clip: VoiceClip) => Promise<VoiceOutcome>;
  /** Files on their way (MA-DEC-038); see `useUploads`. */
  uploads: UploadManager;
  /** Sends the composer's files as one message once they are ready. */
  sendMedia: (
    conversationId: string,
    uploadIds: string[],
    caption: string,
    replyTo?: Entry | null,
  ) => void;
  gallery: (
    conversationId: string,
    input: { type: GalleryType; cursor?: string; q?: string },
    signal?: AbortSignal,
  ) => Promise<Result<{ items: GalleryItem[]; nextCursor: string | null }>>;
  /** Grows when a conversation's photos, files or recordings change, for an open gallery. */
  mediaVersions: Record<string, number>;
  retry: (conversationId: string, entryId: string) => void;
  discard: (conversationId: string, entryId: string) => void;
  edit: (entry: Entry, text: string) => Promise<boolean>;
  remove: (entry: Entry, scope: 'me' | 'everyone') => Promise<boolean>;
  setBlocked: (conversation: ConversationView, blocked: boolean) => Promise<boolean>;
  report: (
    conversationId: string,
    reason: 'spam' | 'harassment' | 'other',
    messageId?: string,
  ) => Promise<boolean>;
  typingChanged: (conversationId: string, typing: boolean) => void;
};

const MessengerContext = createContext<MessengerState | null>(null);

export function useMessenger(): MessengerState {
  const value = useContext(MessengerContext);
  if (!value) throw new Error('useMessenger outside MessengerProvider');
  return value;
}

export const socketPath = '/api/v1/messenger/socket';

const emptyThread: Thread = {
  entries: [],
  status: 'loading',
  hasMore: false,
  hasNewer: false,
  loadingOlder: false,
  loadingNewer: false,
  changeCursor: null,
  openedAt: null,
  window: 0,
};

const pageSize = 50;
/** Pauses before a send is tried again while the connection is fine. */
const retryDelays = [1500, 4000, 10_000];
/** One bulk request may carry this many messages (the server's limits). */
export const bulkLimits = { forward: 20, conversations: 5, remove: 100 };

const pause = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

export function MessengerProvider({
  realtimeOrigin,
  children,
}: {
  /** Where the Socket.IO server listens; null when this deployment has none. */
  realtimeOrigin: string | null;
  children: ReactNode;
}) {
  const router = useRouter();
  const { announce } = useChat();
  const [phase, setPhase] = useState<Phase>('loading');
  const [profile, setProfile] = useState<ProfileView | null>(null);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [conversations, setConversations] = useState<ConversationView[]>([]);
  const [threads, setThreads] = useState<Record<string, Thread>>({});
  const [typing, setTyping] = useState<Record<string, boolean>>({});
  const [attempt, setAttempt] = useState(0);
  const [pins, setPins] = useState<Record<string, PinView[]>>({});
  const [jump, setJump] = useState<JumpTarget | null>(null);
  const [mediaVersions, setMediaVersions] = useState<Record<string, number>>({});

  // Socket handlers and timers read the newest state through these refs.
  const conversationsRef = useRef(conversations);
  const threadsRef = useRef(threads);
  const activeRef = useRef<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const typingTimers = useRef(new Map<string, number>());
  const receiptsSent = useRef(new Map<string, { delivered: number; read: number }>());
  const retryable = useRef(new Set<string>());
  const meRef = useRef('');
  /** The newest sequence that was really on screen, per conversation. */
  const seenRef = useRef(new Map<string, number>());
  /** A jump that fills this conversation itself: opening it must not load the newest page. */
  const jumping = useRef<{ conversationId: string; until: number } | null>(null);
  const jumpNonce = useRef(0);
  const windows = useRef(0);
  /** One send at a time per conversation, so messages are stored in the order written. */
  const queues = useRef(new Map<string, Promise<void>>());
  /** Drafts the server does not have yet. */
  const draftTimers = useRef(new Map<string, number>());
  const dirtyDrafts = useRef(new Map<string, { text: string; replyToMessageId: string | null }>());
  conversationsRef.current = conversations;
  threadsRef.current = threads;
  meRef.current = profile?.accountId ?? '';

  const signedOut = useCallback(() => {
    // The session ended (sign-out elsewhere, expiry): the next sign-in plays the Home animation.
    forgetHomeAnimation();
    router.replace('/login');
  }, [router]);
  const [uploads] = useState(() => new UploadManager(signedOut));
  // Files already sent go on after leaving the chats; what was only chosen does not.
  useEffect(() => () => uploads.removeUnsent(), [uploads]);

  const mediaChanged = useCallback(
    (conversationId: string) =>
      setMediaVersions((all) => ({ ...all, [conversationId]: (all[conversationId] ?? 0) + 1 })),
    [],
  );

  const updateConversation = useCallback(
    (id: string, change: (conversation: ConversationView) => ConversationView) =>
      setConversations((list) =>
        list.map((conversation) => (conversation.id === id ? change(conversation) : conversation)),
      ),
    [],
  );

  const updateThread = useCallback(
    (id: string, change: (thread: Thread) => Thread) =>
      setThreads((all) => ({ ...all, [id]: change(all[id] ?? emptyThread) })),
    [],
  );

  /** A conversation from the server; a draft still being typed here is not overwritten. */
  const received = useCallback((conversation: ConversationView) => {
    setConversations((list) => {
      const current = list.find((item) => item.id === conversation.id);
      return upsertConversation(
        list,
        current && dirtyDrafts.current.has(conversation.id)
          ? { ...conversation, draft: current.draft }
          : conversation,
      );
    });
  }, []);

  /** Tells the server how far this viewer got: delivered always, read only when looking. */
  const acknowledge = useCallback(
    (conversationId: string) => {
      const conversation = conversationsRef.current.find((item) => item.id === conversationId);
      if (!conversation) return;
      const looking =
        activeRef.current === conversationId &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible';
      const sent = receiptsSent.current.get(conversationId) ?? { delivered: 0, read: 0 };
      const delivered = conversation.lastSequence;
      // Read is only what was on screen, not everything that arrived.
      const read = looking
        ? Math.min(conversation.lastSequence, seenRef.current.get(conversationId) ?? 0)
        : 0;
      const body: { delivered?: number; read?: number } = {};
      if (delivered > Math.max(conversation.delivered, sent.delivered)) body.delivered = delivered;
      if (read > Math.max(conversation.read, sent.read) || (read > 0 && conversation.markedUnread))
        body.read = read;
      if (body.delivered === undefined && body.read === undefined) return;
      receiptsSent.current.set(conversationId, {
        delivered: Math.max(sent.delivered, body.delivered ?? 0),
        read: Math.max(sent.read, body.read ?? 0),
      });
      // Not asked twice while the answer is on its way.
      if (conversation.markedUnread && body.read !== undefined)
        conversationsRef.current = conversationsRef.current.map((item) =>
          item.id === conversationId ? { ...item, markedUnread: false } : item,
        );
      void call<{ delivered: number; read: number; unread?: number }>(
        `conversations/${conversationId}/receipts`,
        {
          body,
        },
      ).then((result) => {
        if (result.ok)
          updateConversation(conversationId, (current) => ({
            ...withReceipt(current, meRef.current, { accountId: meRef.current, ...result.data }),
            ...(body.read !== undefined ? { markedUnread: false } : {}),
          }));
        else receiptsSent.current.delete(conversationId);
      });
    },
    [updateConversation],
  );

  const refreshConversation = useCallback(
    async (conversationId: string) => {
      const result = await call<{ conversation: ConversationView }>(
        `conversations/${conversationId}`,
      );
      if (result.ok) {
        received(result.data.conversation);
        return result.data.conversation;
      }
      return null;
    },
    [received],
  );

  const loadPins = useCallback(async (conversationId: string) => {
    const result = await call<{ items: PinView[] }>(`conversations/${conversationId}/pins`);
    if (result.ok) setPins((all) => ({ ...all, [conversationId]: result.data.items }));
  }, []);

  const loadList = useCallback(async (): Promise<boolean> => {
    const all: ConversationView[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 10; page++) {
      const result: Result<{ items: ConversationView[]; nextCursor: string | null }> = await call(
        `conversations${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
      );
      if (!result.ok) {
        if (result.status === 401) signedOut();
        return false;
      }
      all.push(...result.data.items);
      cursor = result.data.nextCursor;
      if (!cursor) break;
    }
    setConversations((current) =>
      sortConversations(
        all.map((item) =>
          dirtyDrafts.current.has(item.id)
            ? { ...item, draft: current.find((known) => known.id === item.id)?.draft ?? null }
            : item,
        ),
      ),
    );
    return true;
  }, [signedOut]);

  /**
   * Everything after the newest stored message, then every edit, deletion and reaction since
   * the last answer: used on open and after every reconnect.
   */
  const catchUp = useCallback(
    async (conversationId: string) => {
      const apply = (change: (thread: Thread) => Thread) => {
        const next = change(threadsRef.current[conversationId] ?? emptyThread);
        threadsRef.current = { ...threadsRef.current, [conversationId]: next };
        updateThread(conversationId, change);
      };
      // Fixed at the start: a message arriving meanwhile must not hide the ones before it.
      let after = newestStored(threadsRef.current[conversationId]?.entries ?? []);
      for (let page = 0; page < 20; page++) {
        const thread = threadsRef.current[conversationId];
        if (!thread || thread.hasNewer) break;
        const result = await call<HistoryPage>(
          `conversations/${conversationId}/messages?after=${after}&limit=100`,
        );
        if (!result.ok) return;
        apply((current) => {
          if (current.hasNewer || current.window !== thread.window) return current;
          const { entries, dropped } = trimmed(
            mergeMessages(current.entries, result.data.items),
            'oldest',
          );
          return { ...current, entries, hasMore: current.hasMore || dropped };
        });
        after = result.data.items.at(-1)?.sequence ?? after;
        if (!result.data.hasMore) break;
      }
      for (let page = 0; page < 20; page++) {
        const cursor = threadsRef.current[conversationId]?.changeCursor;
        if (!cursor) return;
        const result = await call<{
          items: MessageView[];
          hiddenIds: string[];
          cursor: string;
          hasMore: boolean;
        }>(`conversations/${conversationId}/changes?cursor=${cursor}`);
        if (!result.ok) return;
        const hidden = new Set(result.data.hiddenIds);
        apply((current) => ({
          ...current,
          changeCursor: result.data.cursor,
          entries: updateKnown(current.entries, result.data.items).filter(
            (entry) => !hidden.has(entry.id),
          ),
        }));
        if (!result.data.hasMore) return;
      }
    },
    [updateThread],
  );

  /**
   * New messages at the end of a conversation, the viewer's own or the other person's. They
   * join the window only where it reaches the end; what lies between is asked for first, so
   * the list never hides a hole.
   */
  const addNewest = useCallback(
    (conversationId: string, messages: MessageView[]) => {
      const open = threadsRef.current[conversationId];
      const first = messages[0];
      if (messages.some((message) => message.kind === 'media' || message.kind === 'voice'))
        mediaChanged(conversationId);
      if (!open || !first) return;
      if (open.status === 'ready' && !open.hasNewer) {
        const cleared = conversationsRef.current.find((item) => item.id === conversationId);
        const newest = newestStored(open.entries) || (cleared?.clearedSequence ?? 0);
        if (first.sequence > newest + 1) void catchUp(conversationId);
      }
      updateThread(conversationId, (thread) => ({
        ...thread,
        entries:
          thread.status === 'ready' && !thread.hasNewer
            ? mergeMessages(thread.entries, messages)
            : withoutPending(thread.entries, messages),
      }));
    },
    [catchUp, mediaChanged, updateThread],
  );

  const deliver = useCallback(
    async (
      conversationId: string,
      clientMessageId: string,
      content: { text: string } | { uploadIds: string[]; caption: string },
      replyToMessageId: string | null,
    ) => {
      const id = pendingId(clientMessageId);
      const media = 'uploadIds' in content;
      const mark = (status: Entry['status']) =>
        updateThread(conversationId, (thread) => ({
          ...thread,
          entries: setStatus(thread.entries, id, status),
        }));
      for (let attempt = 0; ; attempt++) {
        const result = await call<{ message: MessageView }>(
          `conversations/${conversationId}/${media ? 'media-messages' : 'messages'}`,
          {
            body: {
              clientMessageId,
              ...content,
              ...(replyToMessageId ? { replyToMessageId } : {}),
            },
          },
        );
        if (result.ok) {
          const message = result.data.message;
          addNewest(conversationId, [message]);
          updateConversation(conversationId, (conversation) =>
            withMessage(conversation, message, message.sequence > conversation.lastSequence),
          );
          if (media) uploads.finish(clientMessageId, true);
          return;
        }
        // The same clientMessageId goes again, so a lost answer never stores it twice.
        const delay = retryDelays[attempt];
        if (isTransient(result) && navigator.onLine && delay !== undefined) {
          mark('retrying');
          await pause(Math.max(delay, (result.error.retryAfter ?? 0) * 1000));
          continue;
        }
        mark('failed');
        if (result.status === 401) return signedOut();
        if (isTransient(result)) {
          retryable.current.add(id);
          announce(
            result.status === 429
              ? 'You’re sending messages too quickly. Wait a moment, then retry.'
              : 'Your message wasn’t sent. It will be retried when the connection is back.',
          );
          return;
        }
        if (result.error.reason === 'CANNOT_MESSAGE') {
          announce('You can’t message this person.');
          void refreshConversation(conversationId);
        } else if (result.error.reason === 'REPLY_UNAVAILABLE')
          announce('The message you’re answering is no longer available.');
        else if (result.error.reason?.startsWith('UPLOAD_'))
          announce('These files are no longer available. Discard the message and add them again.');
        else announce('Your message wasn’t sent.');
        return;
      }
    },
    [
      addNewest,
      announce,
      refreshConversation,
      signedOut,
      updateConversation,
      updateThread,
      uploads,
    ],
  );

  /** Queues a send behind the ones before it in the same conversation. */
  const post = useCallback(
    (
      conversationId: string,
      clientMessageId: string,
      content: { text: string } | { uploadIds: string[]; caption: string },
      replyToMessageId: string | null = null,
      again = false,
    ) => {
      const id = pendingId(clientMessageId);
      retryable.current.delete(id);
      updateThread(conversationId, (thread) => ({
        ...thread,
        entries: setStatus(thread.entries, id, again ? 'retrying' : 'sending'),
      }));
      const before = queues.current.get(conversationId) ?? Promise.resolve();
      const next = before.then(() =>
        deliver(conversationId, clientMessageId, content, replyToMessageId),
      );
      queues.current.set(conversationId, next);
      return next;
    },
    [deliver, updateThread],
  );

  /** Waits for a message's files outside the queue, so text written meanwhile isn't held up. */
  const postMedia = useCallback(
    async (
      conversationId: string,
      clientMessageId: string,
      caption: string,
      replyToMessageId: string | null,
      again = false,
    ) => {
      const id = pendingId(clientMessageId);
      retryable.current.delete(id);
      const mark = (status: Entry['status']) =>
        updateThread(conversationId, (thread) => ({
          ...thread,
          entries: setStatus(thread.entries, id, status),
        }));
      mark(again ? 'retrying' : 'sending');
      const uploadIds = await uploads.settled(clientMessageId);
      if (uploadIds)
        return post(
          conversationId,
          clientMessageId,
          { uploadIds, caption },
          replyToMessageId,
          again,
        );
      const items = uploads.of(clientMessageId);
      // Discarded meanwhile.
      if (!items.length) return;
      mark('failed');
      const failed = items.filter((item) => item.state === 'failed');
      if (failed.every((item) => item.canRetry)) retryable.current.add(id);
      announce(
        failed.length === 1
          ? `${failed[0]!.name} wasn’t sent. ${failed[0]!.error ?? ''}`
          : `${failed.length} files weren’t sent.`,
      );
    },
    [announce, post, updateThread, uploads],
  );

  /** Sends a failed message again with the same clientMessageId, so it is never stored twice. */
  const resend = useCallback(
    (entry: Entry) => {
      const { conversationId, clientMessageId } = entry;
      const reply = entry.reply?.messageId ?? null;
      if (!clientMessageId) return;
      if (entry.kind !== 'media')
        return void post(conversationId, clientMessageId, { text: entry.text ?? '' }, reply, true);
      for (const item of uploads.of(clientMessageId))
        if (item.state === 'failed') uploads.retry(item.id);
      void postMedia(conversationId, clientMessageId, entry.text ?? '', reply, true);
    },
    [post, postMedia, uploads],
  );

  const flushDraft = useCallback(
    async (conversationId: string) => {
      window.clearTimeout(draftTimers.current.get(conversationId));
      draftTimers.current.delete(conversationId);
      const draft = dirtyDrafts.current.get(conversationId);
      if (!draft) return;
      const result = await call<{ draft: ConversationView['draft'] }>(
        `conversations/${conversationId}/draft`,
        {
          method: 'PUT',
          body: {
            text: draft.text,
            ...(draft.replyToMessageId ? { replyToMessageId: draft.replyToMessageId } : {}),
          },
        },
      );
      // Typed on meanwhile: the newer text is already waiting for its own turn.
      if (dirtyDrafts.current.get(conversationId) !== draft) return;
      // Kept after a lost connection (sent on reconnect); given up when the server refuses it.
      if (!result.ok && isTransient(result)) return;
      dirtyDrafts.current.delete(conversationId);
      if (result.ok)
        updateConversation(conversationId, (conversation) => ({
          ...conversation,
          draft: result.data.draft,
        }));
    },
    [updateConversation],
  );

  // Start: profile, then the conversation list.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await call<{ profile: ProfileView | null }>('messenger/profile');
      if (cancelled) return;
      if (!result.ok) {
        if (result.status === 401) return signedOut();
        setPhase(result.status === 404 || result.status === 503 ? 'unavailable' : 'error');
        return;
      }
      setProfile(result.data.profile);
      if (!result.data.profile) return setPhase('needs-profile');
      const listed = await loadList();
      if (!cancelled) setPhase(listed ? 'ready' : 'error');
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt, loadList, signedOut]);

  // The socket: only once the person can message, and only where a realtime server exists.
  useEffect(() => {
    if (phase !== 'ready' || !realtimeOrigin) return;
    let stopped = false;
    const socket = io(realtimeOrigin, {
      path: socketPath,
      transports: ['websocket'],
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10_000,
      timeout: 10_000,
      auth: (send) => {
        void call<{ ticket: string }>('messenger/socket-tickets', { body: {} }).then((result) => {
          if (!result.ok && result.status === 401) signedOut();
          send(result.ok ? { ticket: result.data.ticket } : {});
        });
      },
    });
    socketRef.current = socket;
    setConnection('connecting');

    /** Asks for everything this screen may have missed and sends what is waiting. */
    const resume = async () => {
      setConnection('connected');
      await loadList();
      await Promise.all(
        Object.keys(threadsRef.current).map((id) =>
          threadsRef.current[id]?.status === 'ready' ? catchUp(id) : null,
        ),
      );
      for (const conversation of conversationsRef.current) acknowledge(conversation.id);
      if (activeRef.current) void loadPins(activeRef.current);
      for (const conversationId of dirtyDrafts.current.keys()) void flushDraft(conversationId);
      // Sends that failed while offline go again with the same clientMessageId (no duplicates).
      for (const thread of Object.values(threadsRef.current))
        for (const entry of thread.entries) if (retryable.current.has(entry.id)) resend(entry);
      uploads.resume();
    };
    socket.on('ready', () => void resume());

    socket.on('disconnect', (reason) => {
      if (stopped) return;
      setConnection(navigator.onLine ? 'reconnecting' : 'offline');
      // The server closed it (ticket refused or session ended): check before trying again.
      if (reason === 'io server disconnect')
        void call('messenger/profile').then((result) => {
          if (stopped) return;
          if (!result.ok && result.status === 401) return signedOut();
          window.setTimeout(() => !stopped && socket.connect(), 2000);
        });
    });
    socket.on('connect_error', () => {
      if (!stopped) setConnection(navigator.onLine ? 'reconnecting' : 'offline');
    });
    socket.on('session.ended', () => {
      void call('messenger/profile').then((result) => {
        if (!result.ok && result.status === 401) signedOut();
      });
    });

    socket.on('conversation.created', ({ conversation }: { conversation: ConversationView }) =>
      setConversations((list) =>
        list.some((item) => item.id === conversation.id)
          ? list
          : upsertConversation(list, conversation),
      ),
    );

    socket.on('message.created', ({ message }: { message: MessageView }) => {
      const id = message.conversationId;
      addNewest(id, [message]);
      const known = conversationsRef.current.find((item) => item.id === id);
      if (!known) {
        void refreshConversation(id).then(() => acknowledge(id));
        return;
      }
      const next = withMessage(known, message, message.sequence > known.lastSequence);
      conversationsRef.current = upsertConversation(conversationsRef.current, next);
      setConversations(conversationsRef.current);
      if (!message.mine) {
        setTyping((all) => ({ ...all, [id]: false }));
        acknowledge(id);
      }
    });

    const changed = ({ message }: { message: MessageView }) => {
      const id = message.conversationId;
      // A deleted message no longer says what it held.
      if (message.state === 'DELETED' || message.kind === 'media') mediaChanged(id);
      if (threadsRef.current[id])
        updateThread(id, (thread) => ({
          ...thread,
          entries: updateKnown(thread.entries, [message]),
        }));
      setPins((all) =>
        all[id]?.some((item) => item.message.id === message.id)
          ? {
              ...all,
              [id]: all[id]
                .filter((item) => item.message.id !== message.id || message.state === 'VISIBLE')
                .map((item) => (item.message.id === message.id ? { ...item, message } : item)),
            }
          : all,
      );
      // A deleted message is no longer unread; only the server knows the exact count.
      const conversation = conversationsRef.current.find((item) => item.id === id);
      if (
        message.state === 'DELETED' &&
        !message.mine &&
        conversation?.unread &&
        message.sequence > conversation.read
      )
        void refreshConversation(id);
      updateConversation(id, (conversation) =>
        conversation.lastMessage?.id === message.id
          ? { ...conversation, lastMessage: message }
          : conversation,
      );
    };
    socket.on('message.updated', changed);
    socket.on('message.deleted', changed);

    socket.on(
      'message.hidden',
      ({ conversationId, messageId }: { conversationId: string; messageId: string }) => {
        mediaChanged(conversationId);
        updateThread(conversationId, (thread) => ({
          ...thread,
          entries: withoutMessage(thread.entries, messageId),
        }));
        setPins((all) =>
          all[conversationId]
            ? {
                ...all,
                [conversationId]: all[conversationId].filter(
                  (item) => item.message.id !== messageId,
                ),
              }
            : all,
        );
        const conversation = conversationsRef.current.find((item) => item.id === conversationId);
        if (conversation?.lastMessage?.id === messageId || conversation?.unread)
          void refreshConversation(conversationId);
      },
    );

    socket.on(
      'reaction.changed',
      (change: {
        conversationId: string;
        messageId: string;
        reactions: MessageView['reactions'];
        reactionVersion: number;
      }) =>
        updateThread(change.conversationId, (thread) => ({
          ...thread,
          entries: withReactions(
            thread.entries,
            change.messageId,
            change.reactions,
            change.reactionVersion,
          ),
        })),
    );

    // How checking a file went; from any of this person's tabs.
    socket.on('upload.updated', ({ upload }: { upload: Parameters<UploadManager['updated']>[0] }) =>
      uploads.updated(upload),
    );

    socket.on('pins.changed', ({ conversationId }: { conversationId: string }) => {
      if (threadsRef.current[conversationId]) void loadPins(conversationId);
    });

    // Preferences, drafts and "clear history" from another tab or device.
    socket.on('conversation.updated', ({ conversation }: { conversation: ConversationView }) => {
      received(conversation);
      const before = conversationsRef.current.find((item) => item.id === conversation.id);
      if (conversation.clearedSequence !== before?.clearedSequence) mediaChanged(conversation.id);
      if (conversation.clearedSequence && threadsRef.current[conversation.id])
        updateThread(conversation.id, (thread) => clearedThread(thread, conversation));
    });

    socket.on('profile.updated', ({ profile: changed }: { profile: ProfileView }) =>
      setProfile(changed),
    );

    socket.on(
      'receipt.updated',
      (receipt: {
        conversationId: string;
        accountId: string;
        delivered: number;
        read: number;
        unread?: number;
      }) =>
        updateConversation(receipt.conversationId, (conversation) => ({
          ...withReceipt(conversation, meRef.current, receipt),
          // Reading anywhere takes the manual mark away everywhere.
          ...(receipt.accountId === meRef.current && receipt.read > conversation.read
            ? { markedUnread: false }
            : {}),
        })),
    );

    socket.on(
      'presence.changed',
      (state: { accountId: string; online: boolean; lastSeenAt: string | null }) =>
        setConversations((list) =>
          list.map((conversation) =>
            conversation.peer.accountId === state.accountId
              ? {
                  ...conversation,
                  peer: {
                    ...conversation.peer,
                    online: state.online,
                    lastSeenAt: state.lastSeenAt ?? conversation.peer.lastSeenAt,
                  },
                }
              : conversation,
          ),
        ),
    );

    socket.on(
      'typing.changed',
      (state: { conversationId: string; accountId: string; typing: boolean }) => {
        const timers = typingTimers.current;
        window.clearTimeout(timers.get(state.conversationId));
        setTyping((all) => ({ ...all, [state.conversationId]: state.typing }));
        // A lost "stop" never leaves the indicator on: it expires by itself.
        if (state.typing)
          timers.set(
            state.conversationId,
            window.setTimeout(
              () => setTyping((all) => ({ ...all, [state.conversationId]: false })),
              6000,
            ),
          );
      },
    );

    socket.on('block.changed', ({ accountId }: { accountId: string }) => {
      for (const conversation of conversationsRef.current)
        if (conversation.peer.accountId === accountId) void refreshConversation(conversation.id);
    });

    const offline = () => setConnection('offline');
    const online = () => {
      // The socket can outlive a short interruption, but requests made meanwhile failed.
      if (socket.connected) return void resume();
      setConnection('reconnecting');
      socket.connect();
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    const timers = typingTimers.current;

    return () => {
      stopped = true;
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      for (const timer of timers.values()) window.clearTimeout(timer);
      socket.removeAllListeners();
      socket.disconnect();
      socketRef.current = null;
    };
  }, [
    acknowledge,
    addNewest,
    catchUp,
    flushDraft,
    loadList,
    loadPins,
    mediaChanged,
    phase,
    realtimeOrigin,
    received,
    refreshConversation,
    resend,
    signedOut,
    updateConversation,
    updateThread,
    uploads,
  ]);

  // Coming back to the tab marks what is on screen as seen.
  useEffect(() => {
    const visible = () => {
      if (document.visibilityState === 'visible' && activeRef.current)
        acknowledge(activeRef.current);
    };
    document.addEventListener('visibilitychange', visible);
    return () => document.removeEventListener('visibilitychange', visible);
  }, [acknowledge]);

  /** Replaces the window with one page from the server; unsent messages stay. */
  const showPage = useCallback(
    (conversationId: string, page: HistoryPage, openedAt: number | null) => {
      const shown = (windows.current += 1);
      const change = (thread: Thread): Thread => ({
        ...thread,
        entries: mergeMessages(
          thread.entries.filter((entry) => entry.status !== 'stored'),
          page.items,
        ),
        status: 'ready',
        hasMore: page.hasMore,
        hasNewer: page.hasNewer ?? false,
        loadingOlder: false,
        loadingNewer: false,
        window: shown,
        changeCursor: page.changeCursor ?? null,
        openedAt,
      });
      threadsRef.current = {
        ...threadsRef.current,
        [conversationId]: change(threadsRef.current[conversationId] ?? emptyThread),
      };
      updateThread(conversationId, change);
    },
    [updateThread],
  );

  const load = useCallback(
    (conversationId: string) => {
      void loadPins(conversationId);
      const known = conversationsRef.current.find((item) => item.id === conversationId);
      const openedAt = (conversation: ConversationView | undefined) =>
        conversation?.unread ? Math.max(conversation.read, conversation.clearedSequence) : null;
      const jumpHere = jumping.current;
      if (jumpHere?.conversationId === conversationId && jumpHere.until > Date.now()) return;
      const thread = threadsRef.current[conversationId];
      if (thread?.status === 'ready' && !thread.hasNewer) {
        updateThread(conversationId, (current) => ({ ...current, openedAt: openedAt(known) }));
        void catchUp(conversationId);
        return;
      }
      updateThread(conversationId, (current) => ({
        ...emptyThread,
        entries: current.entries.filter((entry) => entry.status !== 'stored'),
      }));
      void (async () => {
        const conversation = known ?? (await refreshConversation(conversationId));
        if (!conversation) {
          updateThread(conversationId, (current) => ({ ...current, status: 'missing' }));
          return;
        }
        // More unread than one page holds: open at the first of them, not at the end.
        const from = openedAt(conversation);
        const result = await call<HistoryPage>(
          `conversations/${conversationId}/messages?limit=${pageSize}${
            from !== null && conversation.unread > pageSize - 10 ? `&around=${from + 1}` : ''
          }`,
        );
        if (!result.ok) {
          if (result.status === 401) return signedOut();
          updateThread(conversationId, (current) => ({
            ...current,
            status: result.status === 404 ? 'missing' : 'error',
          }));
          return;
        }
        showPage(conversationId, result.data, from);
        acknowledge(conversationId);
        // A message that arrived while this page was loading.
        const latest = conversationsRef.current.find((item) => item.id === conversationId);
        if (
          !result.data.hasNewer &&
          (latest?.lastSequence ?? 0) > newestStored(threadsRef.current[conversationId]!.entries)
        )
          void catchUp(conversationId);
      })();
    },
    [acknowledge, catchUp, loadPins, refreshConversation, showPage, signedOut, updateThread],
  );

  const loadOlder = useCallback(
    (conversationId: string) => {
      const thread = threadsRef.current[conversationId];
      const before = thread ? oldestStored(thread.entries) : null;
      if (!thread || thread.loadingOlder || !thread.hasMore || before === null) return;
      const loading = (current: Thread) => ({ ...current, loadingOlder: true });
      // At once, so a fast scroll does not ask for the same page twice.
      threadsRef.current = { ...threadsRef.current, [conversationId]: loading(thread) };
      updateThread(conversationId, loading);
      void call<HistoryPage>(
        `conversations/${conversationId}/messages?before=${before}&limit=${pageSize}`,
      ).then((result) =>
        updateThread(conversationId, (current) => {
          if (current.window !== thread.window) return current;
          if (!result.ok) return { ...current, loadingOlder: false };
          const { entries, dropped } = trimmed(
            mergeMessages(current.entries, result.data.items),
            'newest',
          );
          return {
            ...current,
            entries,
            hasMore: result.data.hasMore,
            hasNewer: current.hasNewer || dropped,
            loadingOlder: false,
          };
        }),
      );
    },
    [updateThread],
  );

  const loadNewer = useCallback(
    (conversationId: string) => {
      const thread = threadsRef.current[conversationId];
      if (!thread || thread.loadingNewer || !thread.hasNewer) return;
      const loading = (current: Thread) => ({ ...current, loadingNewer: true });
      threadsRef.current = { ...threadsRef.current, [conversationId]: loading(thread) };
      updateThread(conversationId, loading);
      void call<HistoryPage>(
        `conversations/${conversationId}/messages?after=${newestStored(thread.entries)}&limit=${pageSize}`,
      ).then((result) =>
        updateThread(conversationId, (current) => {
          if (current.window !== thread.window) return current;
          if (!result.ok) return { ...current, loadingNewer: false };
          const { entries, dropped } = trimmed(
            mergeMessages(current.entries, result.data.items),
            'oldest',
          );
          return {
            ...current,
            entries,
            hasNewer: result.data.hasMore,
            hasMore: current.hasMore || dropped,
            loadingNewer: false,
          };
        }),
      );
    },
    [updateThread],
  );

  const toLatest = useCallback(
    async (conversationId: string) => {
      const result = await call<HistoryPage>(
        `conversations/${conversationId}/messages?limit=${pageSize}`,
      );
      if (result.ok) showPage(conversationId, result.data, null);
      else if (result.status === 401) signedOut();
      else announce('The newest messages didn’t load. Try again.');
    },
    [announce, showPage, signedOut],
  );

  const jumpTo = useCallback(
    async (conversationId: string, messageId: string, sequence: number | null) => {
      const go = () => setJump({ conversationId, messageId, nonce: (jumpNonce.current += 1) });
      const thread = threadsRef.current[conversationId];
      if (thread?.status === 'ready' && thread.entries.some((entry) => entry.id === messageId))
        return go();
      const missing = () => announce('That message isn’t available anymore.');
      if (sequence === null) return missing();
      jumping.current = { conversationId, until: Date.now() + 5000 };
      const result = await call<HistoryPage>(
        `conversations/${conversationId}/messages?around=${sequence}&limit=${pageSize}`,
      );
      jumping.current = null;
      if (!result.ok) {
        if (result.status === 401) return signedOut();
        announce('That message didn’t load. Try again.');
        if (threadsRef.current[conversationId]?.status !== 'ready') load(conversationId);
        return;
      }
      showPage(conversationId, result.data, null);
      if (result.data.items.some((item) => item.id === messageId)) go();
      else missing();
    },
    [announce, load, showPage, signedOut],
  );

  const jumpDone = useCallback(() => setJump(null), []);

  const seen = useCallback(
    (conversationId: string, sequence: number) => {
      if (sequence <= (seenRef.current.get(conversationId) ?? 0)) return;
      seenRef.current.set(conversationId, sequence);
      acknowledge(conversationId);
    },
    [acknowledge],
  );

  const setActive = useCallback(
    (conversationId: string | null) => {
      const left = activeRef.current;
      activeRef.current = conversationId;
      // What was seen on an earlier visit says nothing about this one.
      if (conversationId) {
        seenRef.current.delete(conversationId);
        acknowledge(conversationId);
      }
      // A conversation left behind keeps its last page only.
      if (left && left !== conversationId)
        updateThread(left, (thread) => {
          if (thread.status !== 'ready' || thread.hasNewer) return thread;
          const { entries, dropped } = trimmed(thread.entries, 'oldest', pageSize);
          return { ...thread, entries, hasMore: thread.hasMore || dropped };
        });
    },
    [acknowledge, updateThread],
  );

  // A conversation on screen is read as soon as its newest message arrives.
  useEffect(() => {
    if (activeRef.current) acknowledge(activeRef.current);
  }, [conversations, acknowledge]);

  const send = useCallback(
    (conversationId: string, text: string, replyTo: Entry | null = null) => {
      if (!profile) return;
      const clientMessageId = crypto.randomUUID();
      const add = () => {
        updateThread(conversationId, (thread) => ({
          ...thread,
          openedAt: null,
          entries: [
            ...thread.entries,
            pendingEntry(
              conversationId,
              profile.accountId,
              clientMessageId,
              text,
              new Date(),
              replyTo ? quoteOf(replyTo) : null,
            ),
          ],
        }));
        void post(conversationId, clientMessageId, { text }, replyTo?.id ?? null);
      };
      // Written while reading older messages: go to the end first, where it will appear.
      if (threadsRef.current[conversationId]?.hasNewer) void toLatest(conversationId).then(add);
      else add();
    },
    [post, profile, toLatest, updateThread],
  );

  const sendMedia = useCallback(
    (
      conversationId: string,
      uploadIds: string[],
      caption: string,
      replyTo: Entry | null = null,
    ) => {
      if (!profile || !uploadIds.length) return;
      const clientMessageId = crypto.randomUUID();
      uploads.assign(uploadIds, clientMessageId);
      const add = () => {
        updateThread(conversationId, (thread) => ({
          ...thread,
          openedAt: null,
          entries: [
            ...thread.entries,
            pendingEntry(
              conversationId,
              profile.accountId,
              clientMessageId,
              caption,
              new Date(),
              replyTo ? quoteOf(replyTo) : null,
              uploads.of(clientMessageId).map(pendingAttachment),
            ),
          ],
        }));
        void postMedia(conversationId, clientMessageId, caption, replyTo?.id ?? null);
      };
      if (threadsRef.current[conversationId]?.hasNewer) void toLatest(conversationId).then(add);
      else add();
    },
    [postMedia, profile, toLatest, updateThread, uploads],
  );

  const sendVoice = useCallback(
    async (conversationId: string, clip: VoiceClip): Promise<VoiceOutcome> => {
      const query = new URLSearchParams({
        clientMessageId: clip.clientMessageId,
        durationMs: String(Math.round(clip.durationMs)),
        waveform: base64url(clip.waveform),
      });
      const result = await upload<{ message: MessageView }>(
        `conversations/${conversationId}/voice-messages?${query}`,
        clip.blob,
        clip.type,
      );
      if (result.ok) {
        const message = result.data.message;
        addNewest(conversationId, [message]);
        updateConversation(conversationId, (conversation) =>
          withMessage(conversation, message, message.sequence > conversation.lastSequence),
        );
        return 'sent';
      }
      if (result.status === 401) {
        signedOut();
        return 'failed';
      }
      if (result.error.reason === 'CANNOT_MESSAGE') {
        announce('You can’t message this person.');
        void refreshConversation(conversationId);
        return 'failed';
      }
      if (result.error.reason === 'VOICE_UNAVAILABLE') {
        announce('Voice messages aren’t available here yet.');
        return 'failed';
      }
      if (result.error.reason === 'UNSUPPORTED_AUDIO' || result.status === 400) {
        announce('This recording can’t be sent. Its format isn’t supported or it’s too long.');
        return 'failed';
      }
      announce(
        result.status === 429
          ? 'You’re sending voice messages too quickly. Wait a moment, then send again.'
          : 'Your voice message wasn’t sent. Check your connection and send it again.',
      );
      return isTransient(result) ? 'retry' : 'failed';
    },
    [addNewest, announce, refreshConversation, signedOut, updateConversation, updateThread],
  );

  const retry = useCallback(
    (conversationId: string, entryId: string) => {
      const entry = threadsRef.current[conversationId]?.entries.find((item) => item.id === entryId);
      if (entry?.status === 'failed') resend(entry);
    },
    [resend],
  );

  const discard = useCallback(
    (conversationId: string, entryId: string) => {
      retryable.current.delete(entryId);
      const entry = threadsRef.current[conversationId]?.entries.find((item) => item.id === entryId);
      if (entry?.clientMessageId) uploads.finish(entry.clientMessageId, false);
      updateThread(conversationId, (thread) => ({
        ...thread,
        entries: withoutMessage(thread.entries, entryId),
      }));
    },
    [updateThread, uploads],
  );

  const edit = useCallback(
    async (entry: Entry, text: string) => {
      const result = await call<{ message: MessageView }>(`messages/${entry.id}`, {
        method: 'PATCH',
        body: { text, expectedRevision: entry.revision },
      });
      if (result.ok) {
        const message = result.data.message;
        updateThread(entry.conversationId, (thread) => ({
          ...thread,
          entries: mergeMessages(thread.entries, [message]),
        }));
        return true;
      }
      if (result.status === 401) signedOut();
      else if (result.error.reason === 'REVISION_MISMATCH') {
        announce('This message changed somewhere else. Check it and edit again.');
        void catchUp(entry.conversationId);
      } else if (result.error.reason === 'DELETED') announce('This message was deleted.');
      else announce('Your change wasn’t saved. Try again.');
      return false;
    },
    [announce, catchUp, signedOut, updateThread],
  );

  /** Deletes messages here after the server did; `removeMany` takes up to 100 at once. */
  const removeMany = useCallback(
    async (entries: Entry[], scope: 'me' | 'everyone') => {
      const conversationId = entries[0]?.conversationId;
      if (!conversationId) return true;
      const single = entries.length === 1;
      const result = single
        ? await call(`messages/${entries[0]!.id}?scope=${scope}`, { method: 'DELETE' })
        : await call('messages/delete', {
            body: { messageIds: entries.map((entry) => entry.id), scope },
          });
      if (!result.ok) {
        if (result.status === 401) signedOut();
        else
          announce(
            result.status === 429
              ? 'Too many changes at once. Wait a moment and try again.'
              : single
                ? 'The message wasn’t deleted. Try again.'
                : 'The messages weren’t deleted. Try again.',
          );
        return false;
      }
      const ids = new Set(entries.map((entry) => entry.id));
      const deletedAt = new Date().toISOString();
      updateThread(conversationId, (thread) => ({
        ...thread,
        entries:
          scope === 'me'
            ? thread.entries.filter((entry) => !ids.has(entry.id))
            : mergeMessages(
                thread.entries,
                thread.entries
                  .filter((entry) => ids.has(entry.id))
                  .map((entry) => ({
                    ...entry,
                    state: 'DELETED' as const,
                    text: null,
                    voice: null,
                    attachments: [],
                    reply: null,
                    reactions: [],
                    deletedAt,
                  })),
              ),
      }));
      setPins((all) =>
        all[conversationId]
          ? {
              ...all,
              [conversationId]: all[conversationId].filter((item) => !ids.has(item.message.id)),
            }
          : all,
      );
      mediaChanged(conversationId);
      void refreshConversation(conversationId);
      return true;
    },
    [announce, mediaChanged, refreshConversation, signedOut, updateThread],
  );

  const remove = useCallback(
    (entry: Entry, scope: 'me' | 'everyone') => removeMany([entry], scope),
    [removeMany],
  );

  /** Shown at once; taken back if the server refuses. */
  const react = useCallback(
    async (entry: Entry, emoji: string | null) => {
      const { id, conversationId, reactions, reactionVersion } = entry;
      const show = (change: MessageView['reactions']) =>
        updateThread(conversationId, (thread) => ({
          ...thread,
          entries: withReactions(thread.entries, id, change, reactionVersion),
        }));
      show(reacted(reactions, meRef.current, emoji));
      const result = emoji
        ? await call<{ message: MessageView }>(`messages/${id}/reaction`, {
            method: 'PUT',
            body: { emoji },
          })
        : await call<{ message: MessageView }>(`messages/${id}/reaction`, { method: 'DELETE' });
      if (result.ok)
        return updateThread(conversationId, (thread) => ({
          ...thread,
          entries: updateKnown(thread.entries, [result.data.message]),
        }));
      // A newer version that arrived meanwhile stays (withReactions compares versions).
      show(reactions);
      if (result.status === 401) return signedOut();
      announce(
        result.error.reason === 'DELETED'
          ? 'This message was deleted.'
          : result.status === 429
            ? 'You’re reacting too quickly. Wait a moment.'
            : 'Your reaction wasn’t saved. Try again.',
      );
    },
    [announce, signedOut, updateThread],
  );

  const pin = useCallback(
    async (entry: Pick<Entry, 'id' | 'conversationId'>, pinned: boolean) => {
      const result = await call(`messages/${entry.id}/pin`, {
        method: pinned ? 'PUT' : 'DELETE',
        ...(pinned ? { body: {} } : {}),
      });
      if (result.ok) {
        await loadPins(entry.conversationId);
        announce(pinned ? 'Message pinned for both of you.' : 'Message unpinned.');
      } else if (result.status === 401) signedOut();
      else
        announce(
          result.error.reason === 'PIN_LIMIT'
            ? 'This chat already has 50 pinned messages. Unpin one first.'
            : 'That didn’t work. Try again.',
        );
    },
    [announce, loadPins, signedOut],
  );

  const forward = useCallback(
    async (entries: Entry[], conversationIds: string[]) => {
      const body = {
        messages: entries.map((entry) => ({
          messageId: entry.id,
          clientMessageId: crypto.randomUUID(),
        })),
        conversationIds,
      };
      let result;
      // A lost answer is asked for again with the same ids: nothing is sent twice.
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await pause(retryDelays[attempt - 1]!);
        result = await call<{
          results: Array<
            | { conversationId: string; ok: true; messages: MessageView[] }
            | { conversationId: string; ok: false; reason: string }
          >;
        }>('messages/forward', { body });
        if (result.ok || !isTransient(result) || result.status === 429) break;
      }
      if (!result?.ok) {
        if (result?.status === 401) signedOut();
        else
          announce(
            result?.status === 429
              ? 'You’re forwarding too quickly. Wait a moment and try again.'
              : result?.error.reason === 'DELETED' || result?.status === 404
                ? 'One of these messages is no longer available.'
                : 'Nothing was forwarded. Try again.',
          );
        return false;
      }
      let refused = 0;
      for (const item of result.data.results) {
        if (!item.ok) {
          refused += 1;
          continue;
        }
        addNewest(item.conversationId, item.messages);
        void refreshConversation(item.conversationId);
      }
      const sent = result.data.results.length - refused;
      announce(
        refused
          ? `Forwarded to ${sent} of ${result.data.results.length} chats. The others can’t be messaged.`
          : sent === 1
            ? 'Forwarded.'
            : `Forwarded to ${sent} chats.`,
      );
      return sent > 0;
    },
    [addNewest, announce, refreshConversation, signedOut],
  );

  const setPreferences = useCallback(
    async (conversationId: string, change: Preferences) => {
      const before = conversationsRef.current.find((item) => item.id === conversationId);
      if (!before) return false;
      if (change.markedUnread && activeRef.current === conversationId) {
        // Marked while it is open: stop reporting it as read, or the mark is gone at once.
        activeRef.current = null;
        seenRef.current.delete(conversationId);
      }
      const now = new Date().toISOString();
      // Shown at once; the server's answer (or the old state) replaces it.
      setConversations((list) =>
        upsertConversation(list, {
          ...before,
          ...(change.mute !== undefined ? { muted: change.mute !== 'off', mutedUntil: null } : {}),
          ...(change.archived !== undefined
            ? { archived: change.archived, pinnedAt: change.archived ? null : before.pinnedAt }
            : {}),
          ...(change.pinned !== undefined
            ? {
                pinnedAt: change.pinned ? now : null,
                archived: change.pinned ? false : before.archived,
              }
            : {}),
          ...(change.markedUnread !== undefined ? { markedUnread: change.markedUnread } : {}),
        }),
      );
      const result = await call<{ conversation: ConversationView }>(
        `conversations/${conversationId}/preferences`,
        { method: 'PATCH', body: change },
      );
      if (result.ok) {
        received(result.data.conversation);
        return true;
      }
      received(before);
      if (result.status === 401) signedOut();
      else
        announce(
          result.error.reason === 'PIN_LIMIT'
            ? 'You can pin up to 20 chats. Unpin one first.'
            : 'That wasn’t saved. Try again.',
        );
      return false;
    },
    [announce, received, signedOut],
  );

  const markRead = useCallback(
    async (conversationId: string) => {
      const conversation = conversationsRef.current.find((item) => item.id === conversationId);
      if (!conversation) return;
      const result = await call<{ delivered: number; read: number; unread: number }>(
        `conversations/${conversationId}/receipts`,
        { body: { read: conversation.lastSequence } },
      );
      if (result.ok)
        updateConversation(conversationId, (current) => ({
          ...withReceipt(current, meRef.current, { accountId: meRef.current, ...result.data }),
          markedUnread: false,
        }));
      else if (result.status === 401) signedOut();
      else announce('That wasn’t saved. Try again.');
    },
    [announce, signedOut, updateConversation],
  );

  const clearHistory = useCallback(
    async (conversationId: string) => {
      const result = await call<{ conversation: ConversationView }>(
        `conversations/${conversationId}/clear`,
        { body: {} },
      );
      if (!result.ok) {
        if (result.status === 401) signedOut();
        else announce('The history wasn’t cleared. Try again.');
        return false;
      }
      const conversation = result.data.conversation;
      received(conversation);
      updateThread(conversationId, (thread) => clearedThread(thread, conversation));
      setPins((all) => ({ ...all, [conversationId]: [] }));
      mediaChanged(conversationId);
      announce('History cleared for you.');
      return true;
    },
    [announce, mediaChanged, received, signedOut, updateThread],
  );

  /** Kept on this screen at once and sealed on the server after a short pause. */
  const saveDraft = useCallback(
    (conversationId: string, text: string, replyToMessageId: string | null) => {
      const current = conversationsRef.current.find((item) => item.id === conversationId);
      if (!current) return;
      const empty = !text.trim() && !replyToMessageId;
      if (empty && !current.draft && !dirtyDrafts.current.has(conversationId)) return;
      dirtyDrafts.current.set(conversationId, { text: empty ? '' : text, replyToMessageId });
      updateConversation(conversationId, (conversation) => ({
        ...conversation,
        draft: empty
          ? null
          : {
              text,
              replyToMessageId,
              revision: conversation.draft?.revision ?? 0,
              updatedAt: new Date().toISOString(),
            },
      }));
      window.clearTimeout(draftTimers.current.get(conversationId));
      draftTimers.current.set(
        conversationId,
        // A sent or emptied draft goes at once, so another device never offers it again.
        window.setTimeout(() => void flushDraft(conversationId), empty ? 0 : 900),
      );
    },
    [flushDraft, updateConversation],
  );

  // Closing the tab or switching away sends what is still waiting.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden')
        for (const conversationId of dirtyDrafts.current.keys()) void flushDraft(conversationId);
    };
    document.addEventListener('visibilitychange', flush);
    return () => document.removeEventListener('visibilitychange', flush);
  }, [flushDraft]);

  const saveSettings = useCallback(
    async (change: Partial<PrivacySettings>) => {
      const result = await call<{ profile: ProfileView }>('messenger/settings', {
        method: 'PATCH',
        body: change,
      });
      if (result.ok) {
        setProfile(result.data.profile);
        return true;
      }
      if (result.status === 401) signedOut();
      else announce('Your setting wasn’t saved. Try again.');
      return false;
    },
    [announce, signedOut],
  );

  const searchMessages = useCallback(
    (input: { q: string; conversationId?: string; cursor?: string }, signal?: AbortSignal) =>
      call<SearchPage>('messenger/search', { body: input, ...(signal ? { signal } : {}) }),
    [],
  );

  const gallery = useCallback(
    (
      conversationId: string,
      input: { type: GalleryType; cursor?: string; q?: string },
      signal?: AbortSignal,
    ) =>
      call<{ items: GalleryItem[]; nextCursor: string | null }>(
        `conversations/${conversationId}/media`,
        { body: input, ...(signal ? { signal } : {}) },
      ),
    [],
  );

  const setBlocked = useCallback(
    async (conversation: ConversationView, blocked: boolean) => {
      const peer = conversation.peer.accountId;
      const result = blocked
        ? await call('messenger/blocks', { body: { accountId: peer } })
        : await call(`messenger/blocks/${peer}`, { method: 'DELETE' });
      if (!result.ok) {
        if (result.status === 401) signedOut();
        else announce('That didn’t work. Try again.');
        return false;
      }
      await refreshConversation(conversation.id);
      announce(
        blocked
          ? `${conversation.peer.displayName} is blocked. Neither of you can message the other.`
          : `${conversation.peer.displayName} is unblocked.`,
      );
      return true;
    },
    [announce, refreshConversation, signedOut],
  );

  const report = useCallback(
    async (conversationId: string, reason: 'spam' | 'harassment' | 'other', messageId?: string) => {
      const result = await call('messenger/reports', {
        body: { conversationId, reason, ...(messageId ? { messageId } : {}) },
      });
      if (!result.ok) {
        if (result.status === 401) signedOut();
        else announce('The report wasn’t sent. Try again.');
        return false;
      }
      announce('Thanks. Your report was received.');
      return true;
    },
    [announce, signedOut],
  );

  const typingChanged = useCallback((conversationId: string, value: boolean) => {
    const socket = socketRef.current;
    if (socket?.connected) socket.emit(value ? 'typing.start' : 'typing.stop', { conversationId });
  }, []);

  const saveProfile = useCallback(async (input: ProfileInput) => {
    const result = await call<{ profile: ProfileView }>('messenger/profile', {
      method: 'PUT',
      body: { ...input, discoverable: true, showLastSeen: true },
    });
    if (result.ok) {
      setProfile(result.data.profile);
      setPhase('loading');
      setAttempt((value) => value + 1);
    }
    return result;
  }, []);

  const searchPeople = useCallback(
    (q: string, cursor?: string, signal?: AbortSignal) =>
      call<{ items: PersonView[]; nextCursor: string | null }>(
        `messenger/people?q=${encodeURIComponent(q)}${
          cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''
        }`,
        signal ? { signal } : {},
      ),
    [],
  );

  const openWith = useCallback(async (peerAccountId: string) => {
    const result = await call<{ conversation: ConversationView }>('conversations', {
      body: { peerAccountId },
    });
    if (result.ok) setConversations((list) => upsertConversation(list, result.data.conversation));
    return result;
  }, []);

  const retryStart = useCallback(() => {
    setPhase('loading');
    setAttempt((value) => value + 1);
  }, []);

  const value = useMemo<MessengerState>(
    () => ({
      phase,
      profile,
      connection: realtimeOrigin ? connection : 'unavailable',
      conversations,
      threads,
      typing,
      retryStart,
      saveProfile,
      searchPeople,
      openWith,
      load,
      loadOlder,
      loadNewer,
      toLatest,
      seen,
      jump,
      jumpTo,
      jumpDone,
      pins,
      react,
      pin,
      forward,
      removeMany,
      setPreferences,
      markRead,
      clearHistory,
      saveDraft,
      saveSettings,
      searchMessages,
      setActive,
      send,
      sendVoice,
      uploads,
      sendMedia,
      gallery,
      mediaVersions,
      retry,
      discard,
      edit,
      remove,
      setBlocked,
      report,
      typingChanged,
    }),
    [
      phase,
      profile,
      realtimeOrigin,
      connection,
      conversations,
      threads,
      typing,
      retryStart,
      saveProfile,
      searchPeople,
      openWith,
      load,
      loadOlder,
      loadNewer,
      toLatest,
      seen,
      jump,
      jumpTo,
      jumpDone,
      pins,
      react,
      pin,
      forward,
      removeMany,
      setPreferences,
      markRead,
      clearHistory,
      saveDraft,
      saveSettings,
      searchMessages,
      setActive,
      send,
      sendVoice,
      uploads,
      sendMedia,
      gallery,
      mediaVersions,
      retry,
      discard,
      edit,
      remove,
      setBlocked,
      report,
      typingChanged,
    ],
  );

  return <MessengerContext.Provider value={value}>{children}</MessengerContext.Provider>;
}

/** A thread after "clear history": nothing up to the cleared sequence stays. */
function clearedThread(thread: Thread, conversation: ConversationView): Thread {
  return {
    ...thread,
    entries: thread.entries.filter(
      (entry) => entry.status !== 'stored' || entry.sequence > conversation.clearedSequence,
    ),
    hasMore: thread.hasMore && (oldestStored(thread.entries) ?? 0) > conversation.clearedSequence,
    openedAt: null,
  };
}
