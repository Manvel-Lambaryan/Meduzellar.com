import type { Metadata } from 'next';
import { Saved } from '../saved';

export const metadata: Metadata = { title: 'Saved · Meduzellar' };

export default function Page() {
  return <Saved />;
}
