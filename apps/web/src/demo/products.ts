/** The sample shop's products from the approved design. Plain data: server pages read it too. */
export type ShopProduct = {
  id: string;
  title: string;
  /** Whole US dollars; 0 is free. */
  price: number;
  category:
    | 'UI kits'
    | 'Templates'
    | 'Plugins'
    | 'Developer tools'
    | 'API starter kits'
    | 'Backend modules';
  /** "UI kit": how one product of the category is called. */
  kind: string;
  version: string;
  updated: string;
  cover: string;
  tags: string[];
  /** Missing for a product without reviews yet. */
  rating?: { average: number; count: number };
  summary: string;
};

const cover = (name: string) => `/brand/app/shop/${name}-cover.webp`;

export const shopProducts: ShopProduct[] = [
  {
    id: 'aurora-dashboard-kit',
    title: 'Aurora Dashboard Kit',
    price: 49,
    category: 'UI kits',
    kind: 'UI kit',
    version: '1.0.0',
    updated: '21 Dec 2026',
    cover: cover('aurora'),
    tags: ['React', 'TypeScript'],
    rating: { average: 4.5, count: 18 },
    summary: 'Track revenue, customer growth and product usage in one responsive workspace.',
  },
  {
    id: 'starter-ui-pack',
    title: 'Starter UI Pack',
    price: 0,
    category: 'UI kits',
    kind: 'UI kit',
    version: '1.1.0',
    updated: '20 Dec 2026',
    cover: cover('starter-pack'),
    tags: ['Figma', 'TypeScript'],
    summary: 'UI patterns for users, roles and permissions.',
  },
  {
    id: 'harbor-admin-template',
    title: 'Harbor Admin Template',
    price: 49,
    category: 'Templates',
    kind: 'Template',
    version: '1.2.0',
    updated: '19 Dec 2026',
    cover: cover('harbor'),
    tags: ['Next.js', 'TypeScript'],
    rating: { average: 4.8, count: 42 },
    summary: 'A solid foundation for your next admin project.',
  },
  {
    id: 'signal-charts-plugin',
    title: 'Signal Charts Plugin',
    price: 19,
    category: 'Plugins',
    kind: 'Plugin',
    version: '1.3.0',
    updated: '18 Dec 2026',
    cover: cover('signal-charts'),
    tags: ['Vue', 'JavaScript'],
    rating: { average: 4.1, count: 9 },
    summary: 'Charts for balances and trends.',
  },
  {
    id: 'meducli',
    title: 'MeduCLI',
    price: 29,
    category: 'Developer tools',
    kind: 'Developer tool',
    version: '1.2.0',
    updated: '18 Dec 2026',
    cover: cover('meducli'),
    tags: ['Node.js'],
    rating: { average: 4.7, count: 18 },
    summary: 'Create a project from the command line.',
  },
  {
    id: 'north-portfolio',
    title: 'North Portfolio',
    price: 39,
    category: 'Templates',
    kind: 'Template',
    version: '1.3.0',
    updated: '18 Dec 2026',
    cover: cover('north-portfolio'),
    tags: ['React'],
    rating: { average: 4.7, count: 19 },
    summary: 'A modern portfolio template for developers.',
  },
  {
    id: 'nimbus-api-starter',
    title: 'Nimbus API Starter',
    price: 59,
    category: 'API starter kits',
    kind: 'API starter kit',
    version: '1.0.0',
    updated: '17 Dec 2026',
    cover: cover('nimbus'),
    tags: ['TypeScript'],
    rating: { average: 4.7, count: 20 },
    summary: 'Typed endpoints with a ready API reference.',
  },
  {
    id: 'atlas-data-layer',
    title: 'Atlas Data Layer',
    price: 45,
    category: 'Backend modules',
    kind: 'Backend module',
    version: '1.2.0',
    updated: '16 Dec 2026',
    cover: cover('atlas'),
    tags: ['TypeScript'],
    rating: { average: 4.7, count: 22 },
    summary: 'Typed data models for product backends.',
  },
];

export const shopProductById = (id: string) => shopProducts.find((product) => product.id === id);

export const priceText = (product: { price: number }) =>
  product.price ? `$${product.price}` : 'Free';
