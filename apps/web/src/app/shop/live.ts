/** A live Shop Basic shop, described the way the approved storefront draws shops. */
import type { Block, ShopDoc } from '../../demo/shop-studio';
import {
  imageUrl,
  label,
  price,
  type Listing,
  type Options,
  type PublicShop,
} from '../seller/seller';
import type { Look, Shelf } from './storefront';

export type LiveShop = Omit<PublicShop, 'bannerImage'>;

export const shelfOf = (items: Listing[], options: Pick<Options, 'types'>): Shelf[] =>
  items.map((item) => ({
    id: item.id,
    title: item.title,
    href: `/marketplace/${item.id}`,
    cover: item.images[0] ? imageUrl(item.id, item.images[0]) : null,
    category: label(options.types, item.type),
    version: item.details.release?.replace(/^v/i, '') || null,
    price: price(item),
    amount: (item.priceMinor ?? 0) / 100,
    tags: item.technologies,
    rating: item.rating?.count ? item.rating : undefined,
    stamp: 0,
    fresh: 'No reviews yet',
  }));

export const lookOf = (shop: LiveShop): Look => ({
  theme: shop.theme,
  bannerStyle: shop.bannerStyle,
  cardStyle: shop.cardStyle,
  layout: shop.layout,
});

export function docOf(shop: LiveShop, products: number, bannerSrc: string | null): ShopDoc {
  const front = shop.storefront;
  const rich = shop.layout === 'storefront';
  const home: Block[] = [
    {
      id: 'hero',
      kind: 'hero',
      headline: shop.bannerTitle.trim() || shop.name,
      text: shop.bannerText.trim() || shop.tagline,
      button: products ? (rich ? 'Shop now' : 'Browse products') : '',
      showName: true,
      align: 'left',
      height: 320,
      font: 'display',
      size: 'medium',
      cover: bannerSrc ?? '',
    },
  ];
  if (rich) {
    if (front.highlights.length)
      home.push({ id: 'highlights', kind: 'highlights', items: front.highlights });
    if (front.categories && products)
      home.push({ id: 'categories', kind: 'categories', title: 'Shop by category' });
    if (front.featured && products)
      home.push({
        id: 'featured',
        kind: 'featured',
        title: front.featuredTitle || 'Featured products',
        ids: [],
      });
    if (front.promo.enabled && front.promo.title)
      home.push({ id: 'promo', kind: 'promo', ...front.promo });
  }
  home.push({ id: 'grid', kind: 'grid', title: rich ? 'All products' : 'Products', text: '' });

  return {
    name: shop.name,
    slug: shop.slug,
    tagline: shop.tagline,
    email: '',
    location: '',
    theme: 'ocean',
    followTheme: true,
    messages: false,
    followButton: true,
    pages: {
      home,
      shop: [{ id: 'all', kind: 'grid', title: 'Explore our products', text: shop.tagline }],
      about: [
        {
          id: 'about',
          kind: 'text',
          title: 'About',
          text: shop.about || shop.tagline || 'This shop hasn’t written about itself yet.',
          action: products ? 'View products' : '',
        },
      ],
    },
  };
}
