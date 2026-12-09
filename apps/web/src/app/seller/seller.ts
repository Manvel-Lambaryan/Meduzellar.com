/**
 * Same-origin client types for the seller API (`/api/v1/marketplace`, M1). The server decides
 * who may sell and which drafts are theirs.
 */
export const marketplace = (path: string) => `/api/v1/marketplace/${path}`;

export type Term = { code: string; labels: { en: string }; active: boolean };

export type Details = {
  delivery?: string | undefined;
  license?: string | undefined;
  platforms?: string[] | undefined;
  repository?: string | undefined;
  updates?: string | undefined;
  support?: string | undefined;
  demoUrl?: string | undefined;
  docsUrl?: string | undefined;
  release?: string | undefined;
  tags?: string[] | undefined;
  sellerName?: string | undefined;
};

export type Options = {
  details: Record<
    'delivery' | 'license' | 'platforms' | 'repository' | 'updates' | 'support',
    Term[]
  >;
  types: Term[];
  fields: Term[];
  technologies: Term[];
  currency: string;
  limits: {
    title: number;
    summary: number;
    description: number;
    fields: number;
    technologies: number;
    priceMinor: number;
  };
  /** Null where shops are not open (production). */
  shop: {
    themes: Term[];
    bannerStyles: Term[];
    cardStyles: Term[];
    layouts: Term[];
    highlightIcons: string[];
    limits: {
      name: number;
      tagline: number;
      about: number;
      slug: number;
      bannerTitle: number;
      bannerText: number;
      highlights: number;
      highlightTitle: number;
      highlightText: number;
      featuredTitle: number;
      promoTitle: number;
      promoText: number;
      promoButton: number;
    };
  } | null;
};

/** The storefront layout's own sections; every word is the seller's. */
export type Storefront = {
  categories: boolean;
  featured: boolean;
  featuredTitle: string;
  highlights: { icon: string; title: string; text: string }[];
  promo: { enabled: boolean; title: string; text: string; button: string };
};

/** A seller's own shop (M4 Shop Basic). */
export type Shop = {
  slug: string;
  name: string;
  tagline: string;
  about: string;
  theme: string;
  bannerStyle: string;
  cardStyle: string;
  bannerTitle: string;
  bannerText: string;
  layout: string;
  storefront: Storefront;
  /** SHA-256 of the stored banner picture, if there is one. */
  bannerImage: string | null;
  published: boolean;
  version: number;
};

/** A published shop as anyone sees it: no owner, no state. */
export type PublicShop = Pick<
  Shop,
  | 'slug'
  | 'name'
  | 'tagline'
  | 'about'
  | 'theme'
  | 'bannerStyle'
  | 'cardStyle'
  | 'bannerTitle'
  | 'bannerText'
  | 'layout'
  | 'storefront'
  | 'bannerImage'
>;

export const shopBannerUrl = (slug: string, sha256: string) =>
  marketplace(`shops/${slug}/banner/${sha256}`);

export type Passport = {
  sha256: string;
  files: number;
  checkedAt: string;
  scanner: string;
  checks: { id: string; result: 'passed' | 'notes' | 'failed'; findings: string[] }[];
  notCovered: string[];
};

export type Rating = { average: number; count: number };
export type Reviews = Rating & {
  items: { rating: number; name: string; body: string; date: string; mine: boolean }[];
};

export const imageUrl = (id: string, sha256: string) => marketplace(`images/${id}/${sha256}`);

export type Product = {
  images: string[];
  package: Passport | null;
  id: string;
  title: string;
  type: string;
  summary: string;
  description: string;
  fields: string[];
  technologies: string[];
  priceMinor: number | null;
  details: Details;
  status: 'DRAFT' | 'PENDING' | 'PUBLISHED' | 'REJECTED';
  reviewNote: string;
  currency: string;
  version: number;
};

export const label = (terms: Term[], code: string) =>
  terms.find((term) => term.code === code)?.labels.en ?? code;

export const price = (product: Pick<Product, 'priceMinor' | 'currency'>) =>
  product.priceMinor === null
    ? 'No price yet'
    : product.priceMinor === 0
      ? 'Free'
      : new Intl.NumberFormat('en-US', { style: 'currency', currency: product.currency }).format(
          product.priceMinor / 100,
        );

/** "49", "49.5", "49,50" → minor units; "" → no price; anything else → undefined. */
export function toMinor(value: string): number | null | undefined {
  const text = value.trim().replace(',', '.');
  if (!text) return null;
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(text);
  return match ? Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0')) : undefined;
}

/** A published product as anyone sees it. */
export type Listing = Pick<
  Product,
  | 'id'
  | 'title'
  | 'type'
  | 'summary'
  | 'description'
  | 'fields'
  | 'technologies'
  | 'priceMinor'
  | 'currency'
  | 'details'
  | 'images'
  | 'package'
> & { forYou: boolean; rating: Rating };

export const statusLabel: Record<Product['status'], string> = {
  DRAFT: 'Draft',
  PENDING: 'In review',
  PUBLISHED: 'Published',
  REJECTED: 'Not approved',
};
