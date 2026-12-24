import type { Metadata, Viewport } from 'next';
import '../../barev/welcome-theme.css';
import { OrdersPage } from '../orders';

export const metadata: Metadata = { title: 'Orders · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

export default function Page() {
  return <OrdersPage />;
}
