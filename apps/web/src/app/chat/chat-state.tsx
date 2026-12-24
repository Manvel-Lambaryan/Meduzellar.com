'use client';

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
import { fixtureConversations, personSamples, savedMessages } from './fixtures';
import type { Conversation, Message, Publication } from './model';
import styles from './chat.module.css';

/** Local presentation state only. Account conversations come from Messenger. */
export type SourceStatus = 'loading' | 'ready' | 'error';

type ChatState = {
  status: SourceStatus;
  conversations: Conversation[];
  /** Adds a message that stays on this screen: nothing is sent (preview). */
  addLocalMessage: (conversationId: string, text: string) => void;
  addLocalPublication: (conversationId: string, text: string) => void;
  markRead: (conversationId: string) => void;
  toggleSubscription: (conversationId: string) => void;
  /** Short announcement, shown as a toast and read by screen readers. */
  announce: (text: string) => void;
};

const ChatContext = createContext<ChatState | null>(null);

export function useChat(): ChatState {
  const value = useContext(ChatContext);
  if (!value) throw new Error('useChat outside ChatProvider');
  return value;
}

function now(): string {
  return new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

let localCounter = 0;
const localId = (prefix: string) => `${prefix}-local-${++localCounter}`;

// Only the explicitly opened folder provides a local conversation collection.
// Its updates never enter the Messenger provider or the account's folder manager.
export const PreviewContext = createContext<{
  active: boolean;
  select: (id: string | null) => void;
  query: string;
  search: (query: string) => void;
} | null>(null);

export function usePreview() {
  return useContext(PreviewContext);
}

export function ChatProvider({
  children,
  preview = false,
}: {
  children: ReactNode;
  preview?: boolean;
}) {
  const [conversations, setConversations] = useState<Conversation[]>(() =>
    preview ? [savedMessages, ...fixtureConversations, ...personSamples] : [],
  );
  const [notice, setNotice] = useState<{ id: number; text: string } | null>(null);
  const noticeTimer = useRef<number | undefined>(undefined);
  // A nested provider (the preview folder) speaks through the app's one live region.
  const parent = useContext(ChatContext);
  const parentAnnounce = parent?.announce;

  const update = useCallback(
    (id: string, change: (conversation: Conversation) => Conversation) =>
      setConversations((current) =>
        current.map((conversation) =>
          conversation.id === id ? change(conversation) : conversation,
        ),
      ),
    [],
  );

  const announce = useCallback(
    (text: string) => {
      if (parentAnnounce) return parentAnnounce(text);
      window.clearTimeout(noticeTimer.current);
      setNotice({ id: Date.now(), text });
      noticeTimer.current = window.setTimeout(() => setNotice(null), 5000);
    },
    [parentAnnounce],
  );

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  const addLocalMessage = useCallback(
    (conversationId: string, text: string) =>
      update(conversationId, (conversation) => {
        if (conversation.kind === 'channel') return conversation;
        const message: Message = {
          id: localId('m'),
          from: 'me',
          time: now(),
          local: true,
          blocks: [{ type: 'paragraph', text }],
        };
        return { ...conversation, messages: [...conversation.messages, message] };
      }),
    [update],
  );

  const addLocalPublication = useCallback(
    (conversationId: string, text: string) =>
      update(conversationId, (conversation) => {
        if (conversation.kind !== 'channel') return conversation;
        const publication: Publication = {
          id: localId('p'),
          time: now(),
          title: '',
          blocks: [{ type: 'paragraph', text }],
          reactions: [],
          views: 0,
          local: true,
        };
        return { ...conversation, publications: [...conversation.publications, publication] };
      }),
    [update],
  );

  const markRead = useCallback(
    (conversationId: string) =>
      update(conversationId, (conversation) =>
        conversation.unread ? { ...conversation, unread: 0 } : conversation,
      ),
    [update],
  );

  const toggleSubscription = useCallback(
    (conversationId: string) =>
      update(conversationId, (conversation) =>
        conversation.kind === 'channel'
          ? { ...conversation, subscribed: !conversation.subscribed }
          : conversation,
      ),
    [update],
  );

  const value = useMemo<ChatState>(
    () => ({
      status: 'ready',
      conversations,
      announce,
      addLocalMessage,
      addLocalPublication,
      markRead,
      toggleSubscription,
    }),
    [announce, addLocalMessage, addLocalPublication, conversations, markRead, toggleSubscription],
  );

  return (
    <ChatContext.Provider value={value}>
      {children}
      {/* One polite live region for every announcement in the app. */}
      {parentAnnounce ? null : (
        <div role="status" aria-live="polite" className={styles.toasts}>
          {notice ? (
            <p key={notice.id} className={styles.toast}>
              {notice.text}
            </p>
          ) : null}
        </div>
      )}
    </ChatContext.Provider>
  );
}

/** Copy for controls whose feature does not exist yet. */
export const unavailable = {
  call: 'Calls aren’t available yet.',
  video: 'Video calls aren’t available yet.',
  attach: 'Attachments aren’t available yet.',
  voice: 'Voice messages aren’t available yet.',
  translate: 'Translation isn’t available yet.',
  participants: 'Adding participants isn’t available yet.',
  groupSettings: 'Group settings aren’t available yet.',
  channelSearch: 'Searching a channel isn’t available yet.',
  channelNotifications: 'Channel notification settings aren’t available yet.',
  more: 'More options are coming soon.',
  aiNew: 'New AI conversations aren’t available yet.',
  aiHistory: 'AI conversation history isn’t available yet.',
  aiSettings: 'AI settings aren’t available yet.',
  aiRegenerate: 'Regenerating answers isn’t available yet.',
  aiAnswer:
    'Preview only: Meduzellar AI isn’t connected yet, so your message stays here and no answer will come.',
  sent: 'Preview only: your message stays on this screen and isn’t sent to anyone.',
  published: 'Preview only: your publication stays on this screen and isn’t published.',
  comment: 'Comments aren’t available yet.',
  search: 'Search across Meduzellar is coming soon.',
  notifications: 'Notifications aren’t available yet.',
  reactions: 'Reactions aren’t available yet.',
  subscription: 'Preview only: subscriptions aren’t saved yet.',
} as const;
