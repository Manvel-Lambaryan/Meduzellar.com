import type { Metadata, Viewport } from 'next';
import '../barev/welcome-theme.css';
import { OverviewPage } from './overview';

export const metadata: Metadata = { title: 'Seller workspace · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

export default function SellerPage() {
  return <OverviewPage />;
}
