'use client';

/**
 * What the seller workspace shows. A running Marketplace service answers with the caller's own
 * products and shop. Where the service is not installed (404) the approved sample seller shows
 * instead. Refusals and outages are reported as they are.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../(auth)/api';
import { priceText } from '../../demo/products';
import {
  dayOf,
  sampleProducts,
  sampleShop,
  sellerStore,
  type ProductDraft,
} from '../../demo/seller';
import {
  imageUrl,
  label,
  marketplace,
  price,
  shopBannerUrl,
  type Options,
  type Product,
  type Shop,
} from './seller';
import { useRefusal } from './seller-shell';

export type ListingState = 'Published' | 'Draft' | 'In review' | 'Unlisted' | 'Not approved';

export type Listing = {
  id: string;
  title: string;
  category: string;
  version: string | null;
  updated: string;
  /** For sorting by date. */
  stamp: number;
  price: string;
  amount: number;
  cover: string | null;
  state: ListingState;
  sales: number;
  note: string;
  /** The public product page, for what buyers can see. */
  view: string | null;
};

export type ShopSummary = {
  name: string;
  slug: string;
  published: boolean;
  version: number;
  headline: string;
  cover: string | null;
};

type Stored = Product & { updatedAt?: string | undefined };

type Loaded =
  | { state: 'loading' }
  | { state: 'refused'; message: string }
  | { state: 'sample' }
  | { state: 'live'; items: Stored[]; options: Options; shop: Shop | null };

const draftRow = (draft: ProductDraft): Listing => ({
  id: draft.id,
  title: draft.name,
  category: draft.category,
  version: draft.version,
  updated: draft.updated,
  stamp: Date.parse(draft.updated) || 0,
  price: priceText({ price: Number(draft.price) || 0 }),
  amount: Number(draft.price) || 0,
  cover: null,
  state: draft.status,
  sales: 0,
  note: '',
  view: null,
});

const liveState: Record<Product['status'], ListingState> = {
  PUBLISHED: 'Published',
  DRAFT: 'Draft',
  PENDING: 'In review',
  REJECTED: 'Not approved',
};

export function useSellerData() {
  const refusal = useRefusal();
  const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
  const sample = sellerStore.use();

  const load = useCallback(async () => {
    setLoaded({ state: 'loading' });
    const [list, options] = await Promise.all([
      api<{ items: Stored[] }>(marketplace('seller/products')),
      api<Options>(marketplace('options')),
    ]);
    if (!list.ok && list.status === 404) return setLoaded({ state: 'sample' });
    if (!list.ok) return setLoaded({ state: 'refused', message: refusal(list.status, list.error) });
    if (!options.ok)
      return setLoaded({ state: 'refused', message: refusal(options.status, options.error) });
    const shop = options.data.shop
      ? await api<{ shop: Shop | null }>(marketplace('seller/shop'))
      : null;
    setLoaded({
      state: 'live',
      items: list.data.items,
      options: options.data,
      shop: shop?.ok ? shop.data.shop : null,
    });
  }, [refusal]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const rows = useMemo<Listing[]>(() => {
    if (loaded.state === 'live')
      return loaded.items.map((item) => ({
        id: item.id,
        title: item.title,
        category: label(loaded.options.types, item.type),
        version: item.details.release?.replace(/^v/i, '') || null,
        updated: item.updatedAt ? dayOf(item.updatedAt) : '',
        stamp: item.updatedAt ? Date.parse(item.updatedAt) : 0,
        price: price(item),
        amount: (item.priceMinor ?? 0) / 100,
        cover: item.images[0] ? imageUrl(item.id, item.images[0]) : null,
        state: liveState[item.status],
        sales: 0,
        note: item.reviewNote,
        view: item.status === 'PUBLISHED' ? `/marketplace/${item.id}` : null,
      }));
    if (loaded.state !== 'sample') return [];
    return [
      ...sample.drafts.map(draftRow),
      ...sampleProducts.map((product) => ({
        id: product.id,
        title: product.title,
        category: product.category,
        version: product.version,
        updated: product.updated,
        stamp: Date.parse(product.updated),
        price: priceText(product),
        amount: product.price,
        cover: product.cover,
        // A release waiting for review leaves the published version as it is.
        state: (sample.unlisted.includes(product.id) ? 'Unlisted' : 'Published') as ListingState,
        sales: 0,
        note: '',
        view: `/marketplace/${product.id}`,
      })),
    ];
  }, [loaded, sample]);

  const shop = useMemo<ShopSummary | null>(() => {
    if (loaded.state === 'sample') return { ...sampleShop, published: true };
    if (loaded.state !== 'live' || !loaded.shop) return null;
    const { name, slug, published, version, bannerTitle, bannerImage } = loaded.shop;
    return {
      name,
      slug,
      published,
      version,
      headline: bannerTitle || name,
      cover: bannerImage ? shopBannerUrl(slug, bannerImage) : null,
    };
  }, [loaded]);

  return {
    state: loaded.state,
    sample: loaded.state === 'sample',
    message: loaded.state === 'refused' ? loaded.message : '',
    retry: load,
    rows,
    shop,
  };
}

export type SellerData = ReturnType<typeof useSellerData>;
