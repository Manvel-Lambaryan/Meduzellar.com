import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { chatPreviewEnabled } from '../../server/chat-preview';
import { checkSession } from '../../server/session';
import { HomeStage } from './home-stage';
import styles from './home.module.css';

export const metadata: Metadata = {
  title: 'Home · Meduzellar',
  robots: { index: false, follow: false },
};

/**
 * `/home`: the authenticated Home Page and the destination after sign-up, sign-in and
 * verification. Same guard as `/chat`: rendered only for an ACTIVE account with nothing
 * left to complete, as the Identity API reports it for this request; closed wherever the
 * Chat is (Vercel production), because its Messages and Communication entries open `/chat`.
 */
export default async function HomePage() {
  if (!chatPreviewEnabled()) notFound();
  const session = await checkSession();
  if (session.kind === 'signed-out') redirect('/login');
  if (session.kind === 'incomplete') redirect('/account/complete');
  if (session.kind === 'unavailable')
    return (
      <main className={styles.unavailable}>
        <h1>We couldn’t check your sign-in</h1>
        <p>Meduzellar can’t reach its sign-in service right now. Try again in a moment.</p>
        <a href="/home">Try again</a>
      </main>
    );
  return <HomeStage />;
}
