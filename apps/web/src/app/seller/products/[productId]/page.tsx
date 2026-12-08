import type { Metadata } from 'next';
import '../../../barev/welcome-theme.css';
import { ProductEditor } from '../../product-editor';

export const metadata: Metadata = { title: 'Product draft · Meduzellar' };

/** `new` starts a draft; any other value is a product id, which the API checks. */
export default async function ProductPage({ params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params;
  return <ProductEditor key={productId} productId={productId} />;
}
