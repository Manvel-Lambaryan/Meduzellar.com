import type { Metadata, Viewport } from 'next';
import { Suspense } from 'react';
import '../../barev/welcome-theme.css';
import { ShopStudio } from './studio';

export const metadata: Metadata = { title: 'Shop Studio · Meduzellar' };
export const viewport: Viewport = { viewportFit: 'cover' };

export default function SellerShopPage() {
  return (
    <Suspense>
      <ShopStudio />
    </Suspense>
  );
}
