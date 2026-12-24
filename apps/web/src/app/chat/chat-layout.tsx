'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { AppShell } from '../../components/shell/app-shell';
import { ThemeProvider, useTheme } from '../../components/theme/theme';
import { findConversation, listedSamples } from './fixtures';
import { ConversationView } from './conversation-view';
import { ChatProvider, PreviewContext } from './chat-state';
import { ConversationSidebar } from './conversation-sidebar';
import { MessengerProvider, useMessenger } from './live/messenger-state';
import { NavigationRail } from './navigation-rail';
import { useSidebarWidth } from './personalization/resize';
import styles from './chat.module.css';

/**
 * Messaging: the product header, the section rail, the chat list and the open conversation
 * with its details. On phones the list and the open conversation are separate screens.
 */
export function ChatLayout({
  realtimeOrigin,
  children,
}: {
  realtimeOrigin: string | null;
  children: ReactNode;
}) {
  return (
    <ThemeProvider>
      <ChatProvider>
        <MessengerProvider realtimeOrigin={realtimeOrigin}>
          <ChatFrame>{children}</ChatFrame>
        </MessengerProvider>
      </ChatProvider>
    </ThemeProvider>
  );
}

function ChatFrame({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  const pathname = usePathname();
  const routeId = pathname.startsWith('/chat/')
    ? decodeURIComponent(pathname.slice('/chat/'.length))
    : null;
  // A sample address opens that sample. It stays labeled as a sample and its composer never
  // sends anything (owner directive 2026-12-16).
  const sample = !!routeId && !!findConversation(routeId);
  const router = useRouter();
  const { phase, profile, conversations } = useMessenger();
  const owner = phase === 'ready' ? profile?.accountId : undefined;
  const sidebar = useSidebarWidth(owner);
  // Sample chats read on this screen stay read while the page is open.
  const [readSamples, setReadSamples] = useState<ReadonlySet<string>>(new Set());
  if (sample && !readSamples.has(routeId!)) setReadSamples(new Set(readSamples).add(routeId!));
  // The Meduzellar Preview folder: the sample chats on their own.
  const [folder, setFolder] = useState<{ owner: string; open: boolean; query: string }>({
    owner: '',
    open: false,
    query: '',
  });
  const key = owner ?? '';
  if (folder.owner !== key) setFolder({ owner: key, open: false, query: '' });
  const opened = folder.open && folder.owner === key;
  const selectedId = routeId;
  function open(id: string) {
    if (findConversation(id)) router.push(`/chat/${encodeURIComponent(id)}`);
  }
  const search = (query: string) => setFolder((current) => ({ ...current, query }));
  // The list's chip and folder rows: they open, search and close the preview folder.
  const listFolder = {
    active: opened,
    query: folder.query,
    search,
    select(id: string | null) {
      if (id) return open(id);
      if (id === '') return setFolder({ owner: key, open: true, query: folder.query });
      setFolder({ owner: key, open: false, query: '' });
      // Closing the folder on a sample address goes back to the chats.
      if (opened && sample) router.push('/chat');
    },
  };
  // An open sample conversation: its "Back" returns to the chat list.
  const sampleView = {
    active: true,
    query: folder.query,
    search,
    select(id: string | null) {
      if (id) return open(id);
      if (id === null) setFolder({ owner: key, open: false, query: '' });
      router.push('/chat');
    },
  };
  const unreadChats =
    conversations.filter((item) => !item.archived && (item.unread > 0 || item.markedUnread))
      .length + listedSamples.filter((item) => item.unread > 0 && !readSamples.has(item.id)).length;
  return (
    <AppShell
      active="messages"
      title="Messages"
      fit
      frame
      quietPhone={!!selectedId}
      unreadChats={unreadChats}
    >
      <div
        className={[styles.app, sidebar.className].join(' ')}
        style={sidebar.style}
        data-theme={theme ?? 'system'}
        data-view={selectedId ? 'conversation' : 'list'}
      >
        <a href="#chat-main" className={styles.skipLink}>
          Skip to conversation
        </a>
        <NavigationRail />
        <PreviewContext.Provider value={listFolder}>
          <ConversationSidebar
            selectedId={selectedId}
            resetWidth={sidebar.reset}
            readSamples={readSamples}
          />
        </PreviewContext.Provider>
        {sidebar.handle}
        <main id="chat-main" className={styles.main} tabIndex={-1}>
          {sample ? (
            <PreviewContext.Provider value={sampleView}>
              <ChatProvider preview>
                <ConversationView key={routeId} id={routeId!} />
              </ChatProvider>
            </PreviewContext.Provider>
          ) : (
            children
          )}
        </main>
      </div>
    </AppShell>
  );
}
