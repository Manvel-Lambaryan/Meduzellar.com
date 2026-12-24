import type { Metadata } from 'next';
import { JobsPage } from '../jobs';

export const metadata: Metadata = { title: 'Saved jobs · Meduzellar' };

export default function Page() {
  return <JobsPage saved />;
}
