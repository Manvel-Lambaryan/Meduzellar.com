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

export type ProductRating = z.infer<typeof productRating>;
export type ProductCreate = z.infer<typeof productCreate>;
export type ProductPatch = z.infer<typeof productPatch>;
