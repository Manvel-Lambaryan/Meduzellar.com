import type { Metadata } from 'next';
import { RecruitingPage } from '../recruiting';

export const metadata: Metadata = { title: 'Recruiting · Meduzellar' };

export default function Page() {
  return <RecruitingPage />;
}
