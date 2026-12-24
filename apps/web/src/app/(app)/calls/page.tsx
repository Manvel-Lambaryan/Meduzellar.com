import type { Metadata } from 'next';
import { CallsPage } from './calls';
import { MeetingsPage } from './meetings';

export const metadata: Metadata = { title: 'Calls & Meetings · Meduzellar' };

export default async function Page({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  return (await searchParams).view === 'meetings' ? <MeetingsPage /> : <CallsPage />;
}
