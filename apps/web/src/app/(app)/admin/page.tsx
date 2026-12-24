import type { Metadata } from 'next';
import { AdministrationPage } from './admin';

export const metadata: Metadata = { title: 'Administration · Meduzellar' };

export default function Page() {
  return <AdministrationPage />;
}
