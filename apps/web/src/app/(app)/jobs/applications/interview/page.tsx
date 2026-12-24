import type { Metadata } from 'next';
import { InterviewPage } from '../../interview';

export const metadata: Metadata = { title: 'Interview · Meduzellar' };

export default function Page() {
  return <InterviewPage />;
}
