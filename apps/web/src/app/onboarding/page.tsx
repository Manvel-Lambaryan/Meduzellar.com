import type { Metadata } from 'next';
import '../barev/welcome-theme.css';
import { Onboarding } from './onboarding';

export const metadata: Metadata = { title: 'Your professional identity · Meduzellar' };

export default function OnboardingPage() {
  return <Onboarding />;
}
