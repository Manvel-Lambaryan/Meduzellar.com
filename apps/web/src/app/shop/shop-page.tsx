'use client';

/** The live editor's preview of a Shop Basic shop, drawn by the same storefront visitors get. */
import { useState } from 'react';
import type { PageId } from '../../demo/shop-studio';
import type { Listing, Options } from '../seller/seller';
import { docOf, lookOf, shelfOf, type LiveShop } from './live';
import { Storefront } from './storefront';

type Props = {
  shop: LiveShop;
  items: Listing[];
  options: Pick<Options, 'types' | 'currency'>;
  /** The banner picture, as a URL the browser can show (stored, or chosen but not saved yet). */
  bannerSrc: string | null;
};

export function ShopPage({ shop, items, options, bannerSrc }: Props) {
  const [page, setPage] = useState<PageId>('home');
  return (
    <Storefront
      doc={docOf(shop, items.length, bannerSrc)}
      page={page}
      products={shelfOf(items, options)}
      look={lookOf(shop)}
      mode="canvas"
      onPage={setPage}
    />
  );
}
