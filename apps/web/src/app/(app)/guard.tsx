import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { ThemeProvider } from '../../components/theme/theme';
import { SystemState } from '../../components/shell/system-state';
import { chatPreviewEnabled } from '../../server/chat-preview';
import { checkSession } from '../../server/session';

/**
 * The signed-in screens share the rule of `/home` and `/chat`: rendered only for an ACTIVE
 * account with nothing left to complete, as the Identity API reports it for this request.
 */
export async function SignedIn({ children }: { children: ReactNode }) {
  if (!chatPreviewEnabled()) notFound();
  const session = await checkSession();
  if (session.kind === 'signed-out') redirect('/login');
  if (session.kind === 'incomplete') redirect('/account/complete');
  return (
    <ThemeProvider>
      {session.kind === 'unavailable' ? <SystemState kind="maintenance" /> : children}
    </ThemeProvider>
  );
}
