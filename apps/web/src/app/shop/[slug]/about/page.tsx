import type { Metadata, Viewport } from 'next';
import '../../../barev/welcome-theme.css';
import { ShopView } from '../../shop-view';

export const metadata: Metadata = { title: 'About the shop · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

export default async function ShopAboutPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <ShopView key={slug} slug={slug} page="about" />;
}
