import { z } from 'zod';
import { professionalFields, technologies, type Term } from '../professional-network/public.js';

/** Catalog categories (owner 2026-12-08). Codes are stored; never rename or reuse one. */
export const productTypes: readonly Term[] = [
  ['projects', 'Projects'],
  ['source-code', 'Source Code'],
  ['plugins', 'Plugins'],
  ['designs', 'Designs'],
  ['templates', 'Templates'],
  ['tools', 'Tools'],
  ['digital-assets', 'Digital Assets'],
].map(([id, en]) => ({ code: id!, labels: { en: en! }, active: true }));

/** `exploring` describes a person, not a product. */
export const productFields = professionalFields.filter((term) => term.code !== 'exploring');

export const limits = {
  title: 120,
  summary: 200,
  description: 4000,
  fields: 3,
  technologies: 15,
  /** Minor units. The launch currency and real price limits are still open decisions. */
  priceMinor: 10_000_000,
  products: 50,
  images: 5,
  imageBytes: 1024 * 1024,
} as const;

export const currency = 'USD';

const code = (terms: readonly Term[]) => {
  const known = new Set(terms.filter((term) => term.active).map((term) => term.code));
  return z
    .string()
    .max(64)
    .refine((value) => known.has(value));
};
const codes = (terms: readonly Term[], max: number) =>
  z
    .array(code(terms))
    .max(max)
    .refine((values) => new Set(values).size === values.length);

// PostgreSQL text cannot hold NUL; refuse it here instead of failing in the database.
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine((value) => !value.includes('\u0000'));

const choices = (...pairs: [string, string][]): readonly Term[] =>
  pairs.map(([id, en]) => ({ code: id, labels: { en }, active: true }));

/** Seller-declared facts about a draft. Nothing here is verified. */
export const detailTerms = {
  delivery: choices(['download', 'Digital Download'], ['repository', 'Repository Access']),
  license: choices(['commercial', 'Commercial'], ['open-source', 'Open Source']),
  platforms: choices(
    ['web', 'Web'],
    ['windows', 'Windows'],
    ['macos', 'macOS'],
    ['linux', 'Linux'],
    ['ios', 'iOS'],
    ['android', 'Android'],
  ),
  repository: choices(['github', 'Available on GitHub'], ['other', 'Available elsewhere']),
  updates: choices(['regular', 'Regular Updates'], ['fixes', 'Fixes Only'], ['none', 'No Updates']),
  support: choices(['standard', 'Standard'], ['priority', 'Priority'], ['community', 'Community']),
};

// Only https, and never with credentials in it.
const link = z.union([
  z.literal(''),
  z
    .url({ protocol: /^https$/ })
    .max(300)
    .refine((value) => !/^https:\/\/[^/?#]*@/i.test(value)),
]);

const details = z
  .object({
    delivery: code(detailTerms.delivery),
    license: code(detailTerms.license),
    platforms: codes(detailTerms.platforms, detailTerms.platforms.length),
    repository: code(detailTerms.repository),
    updates: code(detailTerms.updates),
    support: code(detailTerms.support),
    demoUrl: link,
    docsUrl: link,
    release: text(32),
    sellerName: text(60),
    tags: z.array(text(32).pipe(z.string().min(1))).max(10),
  })
  .partial()
  .strict();

const fields = {
  details,
  title: text(limits.title).pipe(z.string().min(3)),
  type: code(productTypes),
  summary: text(limits.summary),
  description: text(limits.description),
  fields: codes(productFields, limits.fields),
  technologies: codes(technologies, limits.technologies),
  priceMinor: z.number().int().min(0).max(limits.priceMinor).nullable(),
};

/** Strict: unknown fields (owner, status, currency) are refused, never ignored. */
export const productCreate = z
  .object(fields)
  .partial()
  .required({ title: true, type: true })
  .strict();
export const productPatch = z.object(fields).partial().strict();

export const reviewDecision = z
  .object({ decision: z.enum(['approve', 'reject']), note: text(500).default('') })
  .strict()
  .refine((value) => value.decision === 'approve' || value.note.length > 0);

/** Files arrive as base64 in JSON, so the JSON-only CSRF rule holds for uploads too. */
export const upload = z.object({ data: z.base64().min(4) }).strict();
/** An archive is either in the request (development) or already in Blob. */
export const packageUpload = z.union([upload, z.object({ upload: z.string().max(200) }).strict()]);

/** The author's name is what they typed; it is not verified. */
export const productRating = z
  .object({
    rating: z.number().int().min(1).max(5),
    name: text(60).default(''),
    body: text(1000).default(''),
  })
  .strict();

/** Shop Basic (M4): ready-made looks only. Codes are stored; never rename or reuse one. */
export const shopThemes: readonly Term[] = [
  ['ocean', 'Ocean'],
  ['sunset', 'Sunset'],
  ['forest', 'Forest'],
  ['violet', 'Violet'],
  ['graphite', 'Graphite'],
  ['rose', 'Rose'],
].map(([id, en]) => ({ code: id!, labels: { en: en! }, active: true }));

/** How the banner and the product cards are drawn. Codes are stored; never rename or reuse one. */
export const bannerStyles: readonly Term[] = [
  ['aurora', 'Aurora'],
  ['waves', 'Waves'],
  ['grid', 'Geometric'],
  ['minimal', 'Minimal'],
  ['nebula', 'Nebula'],
  ['sunburst', 'Sunburst'],
  ['bubbles', 'Bubbles'],
  ['ribbons', 'Ribbons'],
  ['topo', 'Contours'],
  ['mosaic', 'Mosaic'],
].map(([id, en]) => ({ code: id!, labels: { en: en! }, active: true }));

export const cardStyles: readonly Term[] = [
  ['classic', 'Classic'],
  ['overlay', 'Overlay'],
  ['list', 'List'],
  ['outline', 'Outline'],
].map(([id, en]) => ({ code: id!, labels: { en: en! }, active: true }));

export const shopLayouts: readonly Term[] = [
  ['classic', 'Classic'],
  ['storefront', 'Storefront'],
].map(([id, en]) => ({ code: id!, labels: { en: en! }, active: true }));

/** Icons a highlight may use; they are drawn by the web app, never supplied by the seller. */
export const highlightIcons = ['box', 'bag', 'heart', 'spark', 'rocket', 'chat', 'gear', 'book'];

export const shopLimits = {
  name: 60,
  tagline: 140,
  about: 1000,
  slug: 32,
  bannerTitle: 80,
  bannerText: 200,
  highlights: 4,
  highlightTitle: 32,
  highlightText: 70,
  featuredTitle: 40,
  promoTitle: 60,
  promoText: 120,
  promoButton: 24,
} as const;

/** Words a shop address must never take: they belong to the product's own routes. */
const reservedSlugs = new Set([
  'admin',
  'api',
  'app',
  'new',
  'shop',
  'shops',
  'seller',
  'sellers',
  'marketplace',
  'login',
  'signup',
  'settings',
  'meduzellar',
  'support',
  'help',
  'static',
  'assets',
  'www',
]);

const slug = z
  .string()
  .min(3)
  .max(shopLimits.slug)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .refine((value) => !reservedSlugs.has(value));

/** The storefront layout's own sections. Every word here is the seller's, shown as written. */
export const storefrontSchema = z
  .object({
    categories: z.boolean(),
    featured: z.boolean(),
    featuredTitle: text(shopLimits.featuredTitle),
    highlights: z
      .array(
        z
          .object({
            icon: z.enum(highlightIcons as [string, ...string[]]),
            title: text(shopLimits.highlightTitle).pipe(z.string().min(1)),
            text: text(shopLimits.highlightText),
          })
          .strict(),
      )
      .max(shopLimits.highlights),
    promo: z
      .object({
        enabled: z.boolean(),
        title: text(shopLimits.promoTitle),
        text: text(shopLimits.promoText),
        button: text(shopLimits.promoButton),
      })
      .strict(),
  })
  .strict();

export type Storefront = z.infer<typeof storefrontSchema>;

export const defaultStorefront: Storefront = {
  categories: true,
  featured: true,
  featuredTitle: 'Featured products',
  highlights: [],
  promo: { enabled: false, title: '', text: '', button: '' },
};

/** What is stored may predate a field: anything unreadable falls back to the defaults. */
export const readStorefront = (value: unknown): Storefront => {
  const parsed = storefrontSchema.safeParse({ ...defaultStorefront, ...(value as object) });
  return parsed.success ? parsed.data : defaultStorefront;
};

const shopFields = {
  slug,
  name: text(shopLimits.name).pipe(z.string().min(2)),
  tagline: text(shopLimits.tagline),
  about: text(shopLimits.about),
  theme: code(shopThemes),
  bannerStyle: code(bannerStyles),
  cardStyle: code(cardStyles),
  bannerTitle: text(shopLimits.bannerTitle),
  bannerText: text(shopLimits.bannerText),
  layout: code(shopLayouts),
  storefront: storefrontSchema,
  published: z.boolean(),
};

/** Strict: owner, version and timestamps can never arrive from the client. */
export const shopCreate = z
  .object(shopFields)
  .partial()
  .required({ slug: true, name: true })
  .strict();
export const shopPatch = z.object(shopFields).partial().strict();

export type ShopCreate = z.infer<typeof shopCreate>;
export type ShopPatch = z.infer<typeof shopPatch>;
export type ProductRating = z.infer<typeof productRating>;
export type ProductCreate = z.infer<typeof productCreate>;
export type ProductPatch = z.infer<typeof productPatch>;
