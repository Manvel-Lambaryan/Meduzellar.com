/**
 * The sample seller of the approved screens (PDF section 9). Used only when the Marketplace
 * service is not running; nothing here is sent, charged or published.
 */
import { shopProducts, type ShopProduct } from './products';
import { createStore } from './store';

export type ProductDraft = {
  id: string;
  name: string;
  summary: string;
  category: string;
  version: string;
  technologies: string;
  notes: string;
  price: string;
  licence: string;
  cover: string;
  archive: string;
  status: 'Draft' | 'In review';
  updated: string;
};

export const licences = ['Commercial', 'Personal', 'Open source'] as const;

export const newProduct: ProductDraft = {
  id: 'harbor-scheduler-add-on',
  name: 'Harbor Scheduler Add-on',
  summary: 'Calendar and booking screens that plug into Harbor Admin Template.',
  category: 'Templates',
  version: '1.0.0',
  technologies: 'Next.js, TypeScript',
  notes: '',
  price: '19',
  licence: 'Commercial',
  cover: '',
  archive: '',
  status: 'Draft',
  updated: '',
};

const nextMinor = (version: string) => {
  const [major = '1', minor = '0'] = version.split('.');
  return `${major}.${Number(minor) + 1}.0`;
};

/** The next release of a published sample product, as its form opens. */
export const releaseOf = (product: ShopProduct): ProductDraft => ({
  id: product.id,
  name: product.title,
  summary: product.summary,
  category: product.category,
  version: nextMinor(product.version),
  technologies: (product.id === 'aurora-dashboard-kit'
    ? [...product.tags, 'Tailwind CSS']
    : product.tags
  ).join(', '),
  notes:
    product.id === 'aurora-dashboard-kit'
      ? 'Adds a filter bar example and fixes chart spacing on small screens.'
      : '',
  price: String(product.price),
  licence: 'Commercial',
  cover: '',
  archive: '',
  status: 'Draft',
  updated: '',
});

export const sellerStore = createStore('seller', {
  unlisted: [] as string[],
  /** New products saved in this preview. */
  drafts: [] as ProductDraft[],
  /** Releases saved in this preview, by product id. */
  releases: {} as Record<string, ProductDraft>,
  /** The sample sales chart is shown. */
  earnings: false,
});

export const sampleShop = {
  name: 'Manvel Studio',
  slug: 'manvel',
  version: 2,
  headline: 'Build something extraordinary.',
  cover: '/brand/app/shop/studio-crystal.webp',
};

export const sampleActivity = [
  { text: 'Featured products and new cover', at: '21 Dec 2026, 21:26' },
  { text: 'First storefront published', at: '18 Dec 2026, 21:26' },
];

export const checklist = [
  'Review shop information',
  'Configure three pages',
  'Manage products',
  'Validate and publish',
];

/** 8–21 December, the sample chart of the reference. */
export const sampleSales = [0, 49, 0, 29, 98, 49, 0, 59, 108, 49, 39, 0, 98, 147].map(
  (amount, index) => ({ day: `${8 + index} Dec`, amount }),
);

export const sampleUnits = 15;

export const sampleProducts = shopProducts;

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
export const today = () => day.format(new Date());
export const dayOf = (value: string) => day.format(new Date(value));

export function saveDraft(draft: ProductDraft, release: boolean) {
  const saved = { ...draft, status: draft.status, updated: today() };
  sellerStore.set((state) =>
    release
      ? { releases: { ...state.releases, [draft.id]: saved } }
      : { drafts: [saved, ...state.drafts.filter((item) => item.id !== draft.id)] },
  );
}

export const toggleListing = (id: string) =>
  sellerStore.set((state) => ({
    unlisted: state.unlisted.includes(id)
      ? state.unlisted.filter((item) => item !== id)
      : [...state.unlisted, id],
  }));
