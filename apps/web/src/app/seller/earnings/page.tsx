import type { Metadata, Viewport } from 'next';
import '../../barev/welcome-theme.css';
import { EarningsPage } from '../earnings';

export const metadata: Metadata = { title: 'Earnings · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

export default function Page() {
  return <EarningsPage />;
}
