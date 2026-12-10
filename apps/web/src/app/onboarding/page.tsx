import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { checkSession } from '../../server/session';
import '../barev/welcome-theme.css';
import { Onboarding } from './onboarding';

export const metadata: Metadata = { title: 'Your professional identity · Meduzellar' };

/**
 * `/onboarding`: only for a signed-in account (MA-DEC-032). Signed out → `/login`; an
 * account with steps left → `/account/complete`. When the Identity API cannot answer, the
 * page still renders: its own API calls fail closed and offer to try again.
 */
export default async function OnboardingPage() {
  const session = await checkSession();
  if (session.kind === 'signed-out') redirect('/login');
  if (session.kind === 'incomplete') redirect('/account/complete');
  return <Onboarding />;
}
