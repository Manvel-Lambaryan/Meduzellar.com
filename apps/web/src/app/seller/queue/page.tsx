import type { Metadata, Viewport } from 'next';
import '../../barev/welcome-theme.css';
import { QueuePage } from '../queue';

export const metadata: Metadata = { title: 'Review queue · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

export default function Page() {
  return <QueuePage />;
}
