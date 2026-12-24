import type { Metadata } from 'next';
import { Discover } from '../discover';

export const metadata: Metadata = { title: 'Find people · Meduzellar' };

export default function Page() {
  return <Discover />;
}
