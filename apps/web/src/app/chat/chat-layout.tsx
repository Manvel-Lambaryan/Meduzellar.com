'use client';

import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { SiteHeader } from '../../components/site-header/site-header';
import { ThemeProvider, useTheme } from '../../components/theme/theme';
import { ChatProvider } from './chat-state';
import { ConversationSidebar } from './conversation-sidebar';
import { MessengerProvider } from './live/messenger-state';
import { NavigationRail } from './navigation-rail';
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
  const selectedId = pathname.startsWith('/chat/')
    ? decodeURIComponent(pathname.slice('/chat/'.length))
    : null;
  return (
    <div
      className={styles.app}
      data-theme={theme ?? 'system'}
      data-view={selectedId ? 'conversation' : 'list'}
    >
      <a href="#chat-main" className={styles.skipLink}>
        Skip to conversation
      </a>
      <div className={styles.siteBar}>
        <SiteHeader
          signedIn
          badge={{ label: 'Preview', detail: 'groups, channels and AI are samples' }}
        />
      </div>
      <NavigationRail />
      <ConversationSidebar selectedId={selectedId} />
      <main id="chat-main" className={styles.main} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
