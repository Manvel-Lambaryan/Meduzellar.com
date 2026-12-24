import type { Metadata, Viewport } from 'next';
import '../../barev/welcome-theme.css';
import { SupportPage } from '../support';

export const metadata: Metadata = { title: 'Support cases · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

export default function Page() {
  return <SupportPage />;
}
