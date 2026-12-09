'use client';

import { useEffect, useState } from 'react';
import { api } from '../(auth)/api';
import {
  marketplace,
  shopBannerUrl,
  type Listing,
  type Options,
  type PublicShop,
} from '../seller/seller';
import { SellerShell } from '../seller/seller-shell';
import { ShopPage } from './shop-page';

type Data = { shop: PublicShop; items: Listing[]; options: Options };

function Shop({ slug }: { slug: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const load = async () => {
      const [shop, options] = await Promise.all([
        api<{ shop: PublicShop; items: Listing[] }>(
          marketplace(`shops/${encodeURIComponent(slug)}`),
        ),
        api<Options>(marketplace('options')),
      ]);
      if (!shop.ok || !options.ok) return setFailed(true);
      setData({ ...shop.data, options: options.data });
    };
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [slug]);

  if (!data) {
    return failed ? (
      <>
        <h1>Shop</h1>
        <p role="alert">This shop isn’t available.</p>
      </>
    ) : (
      <p role="status">Loading…</p>
    );
  }
  const { shop } = data;
  return (
    <ShopPage
      shop={shop}
      items={data.items}
      options={data.options}
      bannerSrc={shop.bannerImage ? shopBannerUrl(shop.slug, shop.bannerImage) : null}
    />
  );
}

export function ShopView({ slug }: { slug: string }) {
  return (
    <SellerShell>
      <Shop slug={slug} />
    </SellerShell>
  );
}
