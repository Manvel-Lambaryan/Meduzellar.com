import type { Metadata } from 'next';
import '../../barev/welcome-theme.css';
import { ProductView } from '../product-view';

export const metadata: Metadata = { title: 'Product · Meduzellar' };

export default async function ListingPage({ params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params;
  return <ProductView key={productId} productId={productId} />;
}
