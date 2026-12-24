'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { SiteHeader } from '../../components/site-header/site-header';
import { ThemeProvider, useTheme } from '../../components/theme/theme';
import { findConversation } from './fixtures';
import { ChatIndex } from './live/chat-index';
import { ConversationView } from './conversation-view';
import { ChatProvider, PreviewContext } from './chat-state';
import { ConversationSidebar } from './conversation-sidebar';
import { MessengerProvider, useMessenger } from './live/messenger-state';
import { NavigationRail } from './navigation-rail';
import { useSidebarWidth } from './personalization/resize';
import styles from './chat.module.css';

/**
 * The authenticated Chat shell: header, navigation rail, conversation sidebar and the main
 * conversation area. On phones the list and the open conversation are separate screens.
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
  // A sample address opens that sample inside the preview folder (owner directive 2026-12-16):
  // it stays labeled as a preview and its composer never sends anything.
  const sample = !!routeId && !!findConversation(routeId);
  const router = useRouter();
  const { phase, profile } = useMessenger();
  const owner = phase === 'ready' ? profile?.accountId : undefined;
  const sidebar = useSidebarWidth(owner);
  // null closes the folder, an empty id opens its list without selecting a chat.
  const [preview, setPreview] = useState<{
    owner: string;
    path: string;
    id: string;
    query: string;
  } | null>(null);
  const key = owner ?? '';
  if (preview && (preview.owner !== key || preview.path !== pathname)) setPreview(null);
  const opened = !!preview && preview.owner === key && preview.path === pathname;
  const active = opened || sample;
  const selectedId = sample ? routeId : opened ? preview.id || null : routeId;
  function select(id: string | null) {
    if (id === null) {
      setPreview(null);
      // Closing the folder on a sample address goes back to the real chats.
      if (sample) router.push('/chat');
      return;
    }
    if (id && !findConversation(id)) return;
    // A sample gets its own address, so a refresh or a shared link opens it again.
    if (id) router.push(`/chat/${encodeURIComponent(id)}`);
    else if (sample) {
      // Back from a sample: the folder's list stays open at /chat.
      setPreview({ owner: key, path: '/chat', id: '', query: preview?.query ?? '' });
      router.push('/chat');
    } else setPreview({ owner: key, path: pathname, id, query: preview?.query ?? '' });
  }
  return (
    <div
      className={[styles.app, sidebar.className].join(' ')}
      style={sidebar.style}
      data-theme={theme ?? 'system'}
      data-view={selectedId ? 'conversation' : 'list'}
    >
      <a href="#chat-main" className={styles.skipLink}>
        Skip to conversation
      </a>
      <div className={styles.siteBar}>
        {/* Groups, channels and AI stay samples (MA-DEC-022); the label says so on every screen. */}
        <SiteHeader
          signedIn
          badge={{ label: 'Preview', detail: 'groups, channels and AI are samples' }}
        />
      </div>
      <NavigationRail />
      <PreviewContext.Provider
        value={{
          active,
          select,
          query: opened ? preview.query : '',
          search: (query) =>
            setPreview((current) =>
              current
                ? { ...current, query }
                : { owner: key, path: pathname, id: routeId ?? '', query },
            ),
        }}
      >
        <ConversationSidebar selectedId={selectedId} resetWidth={sidebar.reset} />
        {sidebar.handle}
        <main id="chat-main" className={styles.main} tabIndex={-1}>
          {active ? (
            <ChatProvider preview>
              {selectedId ? <ConversationView key={selectedId} id={selectedId} /> : <ChatIndex />}
            </ChatProvider>
          ) : (
            children
          )}
        </main>
      </PreviewContext.Provider>
    </div>
  );
}
