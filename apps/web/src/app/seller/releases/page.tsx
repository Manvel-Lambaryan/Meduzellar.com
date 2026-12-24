import type { Metadata, Viewport } from 'next';
import '../../barev/welcome-theme.css';
import { ReleasesPage } from '../releases';

export const metadata: Metadata = { title: 'Releases · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

export default function Page() {
  return <ReleasesPage />;
}
