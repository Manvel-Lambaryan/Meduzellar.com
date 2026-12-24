import type { Metadata } from 'next';
import { ApplicationsPage } from '../applications';

export const metadata: Metadata = { title: 'My applications · Meduzellar' };

export default function Page() {
  return <ApplicationsPage />;
}
