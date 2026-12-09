import type { Metadata } from 'next';
import '../../barev/welcome-theme.css';
import { ShopEditor } from '../shop-editor';

export const metadata: Metadata = { title: 'Your shop · Meduzellar' };

export default function SellerShopPage() {
  return <ShopEditor />;
}
