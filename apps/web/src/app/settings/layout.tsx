import type { Metadata, Viewport } from 'next';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { chatPreviewEnabled } from '../../server/chat-preview';
import { checkSession } from '../../server/session';

export const metadata: Metadata = {
  title: 'Settings · Meduzellar',
  robots: { index: false, follow: false },
};

// Lets the phone bars reach the screen edges; they pad themselves with the safe-area insets.
export const viewport: Viewport = { viewportFit: 'cover' };

/**
 * `/settings`: the same guard as `/chat` and `/home`. Rendered only for an ACTIVE account with
 * nothing left to complete, as the Identity API reports it for this request's session.
 * The few live cards read and change only the caller's own data through the API.
 */
export default async function SettingsRouteLayout({ children }: { children: ReactNode }) {
  if (!chatPreviewEnabled()) notFound();
  const session = await checkSession();
  if (session.kind === 'signed-out') redirect('/login');
  if (session.kind === 'incomplete') redirect('/account/complete');
  if (session.kind === 'unavailable')
    return (
      <main style={{ padding: '2rem', fontFamily: 'inherit' }}>
        <h1>We couldn’t check your sign-in</h1>
        <p>Meduzellar can’t reach its sign-in service right now. Try again in a moment.</p>
        <a href="/settings">Try again</a>
      </main>
    );
  return children;
}
