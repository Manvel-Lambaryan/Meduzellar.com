import type { Metadata } from 'next';
import { SearchPage } from './search';

export const metadata: Metadata = { title: 'Search · Meduzellar' };

export default function Page() {
  return <SearchPage />;
}
