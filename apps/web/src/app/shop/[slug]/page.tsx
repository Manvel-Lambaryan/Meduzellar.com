import type { Metadata } from 'next';
import '../../barev/welcome-theme.css';
import { ShopView } from '../shop-view';

export const metadata: Metadata = { title: 'Shop · Meduzellar' };

export default async function ShopPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ShopView key={slug} slug={slug} />;
}
