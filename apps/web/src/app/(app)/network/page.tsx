import type { Metadata } from 'next';
import { NetworkFeed } from './feed';

export const metadata: Metadata = { title: 'Network · Meduzellar' };

export default function NetworkPage() {
  return <NetworkFeed />;
}
