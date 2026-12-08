import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { chatPreviewEnabled } from '../../server/chat-preview';
import { realtimeOrigin } from '../../server/realtime-origin';
import { checkSession } from '../../server/session';
import { ChatLayout } from './chat-layout';
import styles from './chat.module.css';

export const metadata: Metadata = {
  title: 'Chat · Meduzellar',
  robots: { index: false, follow: false },
};

/**
 * `/chat`: the default destination after sign-in (owner directive 2026-12-07). Private chats
 * are real (MA-DEC-022, development only); groups, channels and AI stay samples.
 * Rendered only for an ACTIVE account with nothing left to complete, as the Identity API
 * reports it for this request's session. Anything else never reaches the Chat UI.
 */
export default async function ChatRouteLayout({ children }: { children: ReactNode }) {
  if (!chatPreviewEnabled()) notFound();
  const session = await checkSession();
  if (session.kind === 'signed-out') redirect('/login');
  // Verification, phone or consent still missing: the account flow decides what comes next.
  if (session.kind === 'incomplete') redirect('/account/complete');
  if (session.kind === 'unavailable')
    return (
      <main className={styles.unavailable}>
        <h1>We couldn’t check your sign-in</h1>
        <p>Meduzellar can’t reach its sign-in service right now. Try again in a moment.</p>
        <a href="/chat">Try again</a>
      </main>
    );
  return <ChatLayout realtimeOrigin={realtimeOrigin()}>{children}</ChatLayout>;
}
