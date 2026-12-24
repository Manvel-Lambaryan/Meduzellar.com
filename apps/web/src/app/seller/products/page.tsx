import type { Metadata, Viewport } from 'next';
import '../../barev/welcome-theme.css';
import { ProductList } from '../product-list';

export const metadata: Metadata = { title: 'Your products · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

export default function ProductsPage() {
  return <ProductList />;
}
