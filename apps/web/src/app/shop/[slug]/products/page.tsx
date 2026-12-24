import type { Metadata, Viewport } from 'next';
import '../../../barev/welcome-theme.css';
import { ShopView } from '../../shop-view';

export const metadata: Metadata = { title: 'Shop products · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

export default async function ShopProductsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ShopView key={slug} slug={slug} page="shop" />;
}
