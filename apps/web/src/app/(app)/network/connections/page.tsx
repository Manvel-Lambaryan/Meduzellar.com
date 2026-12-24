import type { Metadata } from 'next';
import { Connections } from '../connections';

export const metadata: Metadata = { title: 'My network · Meduzellar' };

export default function Page() {
  return <Connections />;
}
