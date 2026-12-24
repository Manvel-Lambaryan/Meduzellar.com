import type { Metadata } from 'next';
import { JobsPage } from './jobs';

export const metadata: Metadata = { title: 'Jobs · Meduzellar' };

export default function Page() {
  return <JobsPage />;
}
