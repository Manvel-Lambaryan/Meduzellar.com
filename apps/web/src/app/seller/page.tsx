import type { Metadata } from 'next';
import '../barev/welcome-theme.css';
import { ProductList } from './product-list';

export const metadata: Metadata = { title: 'Your products · Meduzellar' };

export default function SellerPage() {
  return <ProductList />;
}
