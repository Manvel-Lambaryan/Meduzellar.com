import type { Metadata } from 'next';
import '../barev/welcome-theme.css';
import { Catalog } from './catalog';

export const metadata: Metadata = { title: 'Marketplace · Meduzellar' };

export default function MarketplacePage() {
  return <Catalog />;
}
