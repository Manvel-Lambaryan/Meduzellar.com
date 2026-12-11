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
  type MessageView,
  type PersonView,
  type ProfileView,
  type Result,
} from './api';
import {
  mergeMessages,
  newestStored,
  oldestStored,
  pendingEntry,
  pendingId,
  setStatus,
  sortConversations,
  upsertConversation,
  withMessage,
  withoutMessage,
  withReceipt,
  type Entry,
} from './thread';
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
  loadingOlder: boolean;
};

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
  send: (conversationId: string, text: string) => void;
  sendVoice: (conversationId: string, clip: VoiceClip) => Promise<VoiceOutcome>;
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

const emptyThread: Thread = { entries: [], status: 'loading', hasMore: false, loadingOlder: false };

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

  // Socket handlers and timers read the newest state through these refs.
  const conversationsRef = useRef(conversations);
  const threadsRef = useRef(threads);
  const activeRef = useRef<string | null>(null);
  const socketRef = useRef<Socket | null>(null);
  const typingTimers = useRef(new Map<string, number>());
  const receiptsSent = useRef(new Map<string, { delivered: number; read: number }>());
  const retryable = useRef(new Set<string>());
  const meRef = useRef('');
  conversationsRef.current = conversations;
  threadsRef.current = threads;
  meRef.current = profile?.accountId ?? '';

  const signedOut = useCallback(() => {
    // The session ended (sign-out elsewhere, expiry): the next sign-in plays the Home animation.
    forgetHomeAnimation();
    router.replace('/login');
  }, [router]);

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
      const read = looking ? conversation.lastSequence : 0;
      const body: { delivered?: number; read?: number } = {};
      if (delivered > Math.max(conversation.delivered, sent.delivered)) body.delivered = delivered;
      if (read > Math.max(conversation.read, sent.read)) body.read = read;
      if (body.delivered === undefined && body.read === undefined) return;
      receiptsSent.current.set(conversationId, {
        delivered: Math.max(sent.delivered, body.delivered ?? 0),
        read: Math.max(sent.read, body.read ?? 0),
      });
      void call<{ delivered: number; read: number }>(`conversations/${conversationId}/receipts`, {
        body,
      }).then((result) => {
        if (result.ok)
          updateConversation(conversationId, (current) =>
            withReceipt(current, meRef.current, { accountId: meRef.current, ...result.data }),
          );
        else receiptsSent.current.delete(conversationId);
      });
    },
    [updateConversation],
  );

  const refreshConversation = useCallback(async (conversationId: string) => {
    const result = await call<{ conversation: ConversationView }>(
      `conversations/${conversationId}`,
    );
    if (result.ok) {
      setConversations((list) => upsertConversation(list, result.data.conversation));
      return result.data.conversation;
    }
    return null;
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
    setConversations(sortConversations(all));
    return true;
  }, [signedOut]);

  /** Everything after the newest stored message: used on open and after every reconnect. */
  const catchUp = useCallback(
    async (conversationId: string) => {
      for (let page = 0; page < 20; page++) {
        const after = newestStored(threadsRef.current[conversationId]?.entries ?? []);
        const result = await call<{ items: MessageView[]; hasMore: boolean }>(
          `conversations/${conversationId}/messages?after=${after}&limit=100`,
        );
        if (!result.ok) return;
        const entries = mergeMessages(
          threadsRef.current[conversationId]?.entries ?? [],
          result.data.items,
        );
        threadsRef.current = {
          ...threadsRef.current,
          [conversationId]: { ...(threadsRef.current[conversationId] ?? emptyThread), entries },
        };
        updateThread(conversationId, (thread) => ({ ...thread, entries }));
        if (!result.data.hasMore) return;
      }
    },
    [updateThread],
  );

  const post = useCallback(
    async (conversationId: string, clientMessageId: string, text: string) => {
      const id = pendingId(clientMessageId);
      retryable.current.delete(id);
      updateThread(conversationId, (thread) => ({
        ...thread,
        entries: setStatus(thread.entries, id, 'sending'),
      }));
      const result = await call<{ message: MessageView }>(
        `conversations/${conversationId}/messages`,
        { body: { clientMessageId, text } },
      );
      if (result.ok) {
        const message = result.data.message;
        updateThread(conversationId, (thread) => ({
          ...thread,
          entries: mergeMessages(thread.entries, [message]),
        }));
        updateConversation(conversationId, (conversation) =>
          withMessage(conversation, message, message.sequence > conversation.lastSequence),
        );
        return;
      }
      updateThread(conversationId, (thread) => ({
        ...thread,
        entries: setStatus(thread.entries, id, 'failed'),
      }));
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
      } else announce('Your message wasn’t sent.');
    },
    [announce, refreshConversation, signedOut, updateConversation, updateThread],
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

    socket.on('ready', () => {
      setConnection('connected');
      void (async () => {
        await loadList();
        await Promise.all(
          Object.keys(threadsRef.current).map((id) =>
            threadsRef.current[id]?.status === 'ready' ? catchUp(id) : null,
          ),
        );
        for (const conversation of conversationsRef.current) acknowledge(conversation.id);
        // Sends that failed while offline go again with the same clientMessageId (no duplicates).
        for (const [conversationId, thread] of Object.entries(threadsRef.current))
          for (const entry of thread.entries)
            if (retryable.current.has(entry.id) && entry.clientMessageId)
              void post(conversationId, entry.clientMessageId, entry.text ?? '');
      })();
    });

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
      if (threadsRef.current[id])
        updateThread(id, (thread) => ({
          ...thread,
          entries: mergeMessages(thread.entries, [message]),
        }));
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
      if (threadsRef.current[id])
        updateThread(id, (thread) => ({
          ...thread,
          entries: mergeMessages(thread.entries, [message]),
        }));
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
        updateThread(conversationId, (thread) => ({
          ...thread,
          entries: withoutMessage(thread.entries, messageId),
        }));
        if (
          conversationsRef.current.find((item) => item.id === conversationId)?.lastMessage?.id ===
          messageId
        )
          void refreshConversation(conversationId);
      },
    );

    socket.on(
      'receipt.updated',
      (receipt: { conversationId: string; accountId: string; delivered: number; read: number }) =>
        updateConversation(receipt.conversationId, (conversation) =>
          withReceipt(conversation, meRef.current, receipt),
        ),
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
      if (!socket.connected) {
        setConnection('reconnecting');
        socket.connect();
      }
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
    catchUp,
    loadList,
    phase,
    post,
    realtimeOrigin,
    refreshConversation,
    signedOut,
    updateConversation,
    updateThread,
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

  const load = useCallback(
    (conversationId: string) => {
      if (threadsRef.current[conversationId]?.status === 'ready') {
        void catchUp(conversationId);
        return;
      }
      updateThread(conversationId, () => emptyThread);
      void (async () => {
        const known =
          conversationsRef.current.find((item) => item.id === conversationId) ??
          (await refreshConversation(conversationId));
        if (!known) {
          updateThread(conversationId, (thread) => ({ ...thread, status: 'missing' }));
          return;
        }
        const result = await call<{ items: MessageView[]; hasMore: boolean }>(
          `conversations/${conversationId}/messages?limit=50`,
        );
        if (!result.ok) {
          if (result.status === 401) return signedOut();
          updateThread(conversationId, (thread) => ({
            ...thread,
            status: result.status === 404 ? 'missing' : 'error',
          }));
          return;
        }
        const entries = mergeMessages(
          threadsRef.current[conversationId]?.entries ?? [],
          result.data.items,
        );
        threadsRef.current = {
          ...threadsRef.current,
          [conversationId]: {
            entries,
            status: 'ready',
            hasMore: result.data.hasMore,
            loadingOlder: false,
          },
        };
        updateThread(conversationId, () => threadsRef.current[conversationId]!);
        acknowledge(conversationId);
      })();
    },
    [acknowledge, catchUp, refreshConversation, signedOut, updateThread],
  );

  const loadOlder = useCallback(
    (conversationId: string) => {
      const thread = threadsRef.current[conversationId];
      const before = thread ? oldestStored(thread.entries) : null;
      if (!thread || thread.loadingOlder || !thread.hasMore || before === null) return;
      updateThread(conversationId, (current) => ({ ...current, loadingOlder: true }));
      void call<{ items: MessageView[]; hasMore: boolean }>(
        `conversations/${conversationId}/messages?before=${before}&limit=50`,
      ).then((result) =>
        updateThread(conversationId, (current) =>
          result.ok
            ? {
                ...current,
                entries: mergeMessages(current.entries, result.data.items),
                hasMore: result.data.hasMore,
                loadingOlder: false,
              }
            : { ...current, loadingOlder: false },
        ),
      );
    },
    [updateThread],
  );

  const setActive = useCallback(
    (conversationId: string | null) => {
      activeRef.current = conversationId;
      if (conversationId) acknowledge(conversationId);
    },
    [acknowledge],
  );

  // A conversation on screen is read as soon as its newest message arrives.
  useEffect(() => {
    if (activeRef.current) acknowledge(activeRef.current);
  }, [conversations, acknowledge]);

  const send = useCallback(
    (conversationId: string, text: string) => {
      if (!profile) return;
      const clientMessageId = crypto.randomUUID();
      updateThread(conversationId, (thread) => ({
        ...thread,
        entries: [
          ...thread.entries,
          pendingEntry(conversationId, profile.accountId, clientMessageId, text),
        ],
      }));
      void post(conversationId, clientMessageId, text);
    },
    [post, profile, updateThread],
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
        updateThread(conversationId, (thread) => ({
          ...thread,
          entries: mergeMessages(thread.entries, [message]),
        }));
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
    [announce, refreshConversation, signedOut, updateConversation, updateThread],
  );

  const retry = useCallback(
    (conversationId: string, entryId: string) => {
      const entry = threadsRef.current[conversationId]?.entries.find((item) => item.id === entryId);
      if (entry?.clientMessageId && entry.status === 'failed')
        void post(conversationId, entry.clientMessageId, entry.text ?? '');
    },
    [post],
  );

  const discard = useCallback(
    (conversationId: string, entryId: string) => {
      retryable.current.delete(entryId);
      updateThread(conversationId, (thread) => ({
        ...thread,
        entries: withoutMessage(thread.entries, entryId),
      }));
    },
    [updateThread],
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

  const remove = useCallback(
    async (entry: Entry, scope: 'me' | 'everyone') => {
      const result = await call(`messages/${entry.id}?scope=${scope}`, { method: 'DELETE' });
      if (!result.ok) {
        if (result.status === 401) signedOut();
        else announce('The message wasn’t deleted. Try again.');
        return false;
      }
      updateThread(entry.conversationId, (thread) => ({
        ...thread,
        entries:
          scope === 'me'
            ? withoutMessage(thread.entries, entry.id)
            : mergeMessages(thread.entries, [
                { ...entry, state: 'DELETED', text: null, deletedAt: new Date().toISOString() },
              ]),
      }));
      if (scope === 'me') void refreshConversation(entry.conversationId);
      return true;
    },
    [announce, refreshConversation, signedOut, updateThread],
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
      setActive,
      send,
      sendVoice,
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
      setActive,
      send,
      sendVoice,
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
