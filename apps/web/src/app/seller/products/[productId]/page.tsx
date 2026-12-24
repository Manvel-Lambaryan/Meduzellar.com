import type { Metadata, Viewport } from 'next';
import '../../../barev/welcome-theme.css';
import { ProductEditor } from '../../product-editor';

export const metadata: Metadata = { title: 'Product draft · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

/** `new` starts a draft; any other value is a product id, which the API checks. */
export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ productId: string }>;
  searchParams: Promise<{ step?: string | string[] }>;
}) {
  const { productId } = await params;
  const { step } = await searchParams;
  const firstStep = Math.min(3, Math.max(0, (Number(step) || 1) - 1));
  return <ProductEditor key={productId} productId={productId} firstStep={firstStep} />;
}
