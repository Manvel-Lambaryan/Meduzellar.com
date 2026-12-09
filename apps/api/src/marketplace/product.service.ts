import type { Prisma, PrismaClient, Product as Row } from '../generated/prisma/client.js';
import { IdentityError } from '../identity/errors.js';
import type { OwnerDatabaseService } from '../owner-database.service.js';
import type { Passport } from './scan.js';
import {
  currency,
  limits,
  type ProductCreate,
  type ProductPatch,
  type ProductRating,
} from './rules.js';

export type Status = 'DRAFT' | 'PENDING' | 'PUBLISHED' | 'REJECTED';

/** What anyone may see: no owner, no review state. */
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

export type Rating = { average: number; count: number };
const unrated: Rating = { average: 0, count: 0 };

/** Never the author's account id: only whether it is the viewer's own. */
export type Reviews = Rating & {
  items: { rating: number; name: string; body: string; date: string; mine: boolean }[];
};

const listing = (row: Row, mine: ReadonlySet<string>, rating = unrated): Listing => {
  const { id, title, type, summary, description, fields, technologies } = row;
  const { priceMinor, currency: money, details, images, package: passport } = present(row);
  return {
    id,
    title,
    type,
    summary,
    description,
    fields,
    technologies,
    priceMinor,
    currency: money,
    details,
    images,
    // Results only: file names inside the archive stay with the seller and the reviewer.
    package: passport && {
      ...passport,
      checks: passport.checks.map((item) => ({ ...item, findings: [] })),
    },
    forYou: fields.some((field) => mine.has(field)),
    rating,
  };
};

export type Product = {
  id: string;
  status: Status;
  reviewNote: string;
  images: string[];
  package: Passport | null;
  title: string;
  type: string;
  summary: string;
  description: string;
  fields: string[];
  technologies: string[];
  priceMinor: number | null;
  details: ProductPatch['details'];
  currency: string;
  version: number;
  updatedAt: string;
};

const present = (row: Row): Product => ({
  id: row.id,
  status: row.status as Status,
  reviewNote: row.reviewNote,
  images: row.images,
  package: row.package as Passport | null,
  title: row.title,
  type: row.type,
  summary: row.summary,
  description: row.description,
  fields: row.fields,
  technologies: row.technologies,
  priceMinor: row.priceMinor,
  details: row.details as ProductPatch['details'],
  currency: row.currency,
  version: row.version,
  updatedAt: row.updatedAt.toISOString(),
});

/** Named one by one: nothing from the request reaches a column it was not meant for. */
const columns = (input: ProductPatch) => ({
  ...(input.title !== undefined ? { title: input.title } : {}),
  ...(input.type !== undefined ? { type: input.type } : {}),
  ...(input.summary !== undefined ? { summary: input.summary } : {}),
  ...(input.description !== undefined ? { description: input.description } : {}),
  ...(input.fields !== undefined ? { fields: input.fields } : {}),
  ...(input.technologies !== undefined ? { technologies: input.technologies } : {}),
  ...(input.priceMinor !== undefined ? { priceMinor: input.priceMinor } : {}),
  // Replaced as a whole; the schema has already refused unknown keys.
  ...(input.details !== undefined ? { details: input.details as Prisma.InputJsonObject } : {}),
});

/**
 * A seller's own product drafts. Every query is scoped by the signed-in actor's account id, so
 * another person's product is indistinguishable from one that does not exist.
 */
export class ProductService {
  constructor(
    private readonly database: Pick<OwnerDatabaseService, 'withOwner'>,
    /** Ratings (owner, 2026-12-10: open in production too). */
    readonly ratingsOpen = false,
  ) {}

  private run<T>(operation: (client: PrismaClient) => Promise<T>): Promise<T> {
    return this.database.withOwner('marketplace', operation);
  }

  private tx<T>(operation: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.run((client) => client.$transaction(operation, { maxWait: 2500, timeout: 5000 }));
  }

  async list(ownerId: string): Promise<Product[]> {
    return this.run(async (client) =>
      (
        await client.product.findMany({
          where: { ownerId },
          orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
          take: limits.products,
        })
      ).map(present),
    );
  }

  async read(ownerId: string, id: string): Promise<Product> {
    return this.run(async (client) => {
      const row = await client.product.findFirst({ where: { id, ownerId } });
      if (!row) throw new IdentityError('NOT_FOUND');
      return present(row);
    });
  }

  async create(ownerId: string, input: ProductCreate): Promise<Product> {
    return this.tx(async (tx) => {
      // One create per owner at a time, so parallel requests cannot pass the limit together.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`;
      if ((await tx.product.count({ where: { ownerId } })) >= limits.products) {
        throw new IdentityError('STATE_CONFLICT');
      }
      return present(
        await tx.product.create({
          data: { ...columns(input), ownerId, title: input.title, type: input.type, currency },
        }),
      );
    });
  }

  /** Saves part of a draft if nobody changed it since `version`. */
  async save(ownerId: string, id: string, version: number, patch: ProductPatch): Promise<Product> {
    return this.tx(async (tx) => {
      const updated = await tx.product.updateMany({
        where: { id, ownerId, version },
        // Any change goes back to draft: nothing unreviewed is ever public.
        data: {
          ...columns(patch),
          status: 'DRAFT',
          reviewNote: '',
          publishedAt: null,
          version: { increment: 1 },
        },
      });
      const row = await tx.product.findFirst({ where: { id, ownerId } });
      if (!row) throw new IdentityError('NOT_FOUND');
      if (updated.count !== 1) throw new IdentityError('STATE_CONFLICT');
      return present(row);
    });
  }

  /** Changes a draft's files; like any edit it withdraws the product from review. */
  private async change(
    ownerId: string,
    id: string,
    version: number,
    next: (product: Product) => Prisma.ProductUpdateManyMutationInput,
  ): Promise<Product> {
    const product = await this.read(ownerId, id);
    const data = next(product);
    return this.tx(async (tx) => {
      const updated = await tx.product.updateMany({
        where: { id, ownerId, version },
        data: {
          ...data,
          status: 'DRAFT',
          reviewNote: '',
          publishedAt: null,
          version: { increment: 1 },
        },
      });
      if (updated.count !== 1) throw new IdentityError('STATE_CONFLICT');
      return present(await tx.product.findUniqueOrThrow({ where: { id } }));
    });
  }

  addImage(ownerId: string, id: string, version: number, sha256: string): Promise<Product> {
    return this.change(ownerId, id, version, ({ images }) => {
      if (images.includes(sha256) || images.length >= limits.images) {
        throw new IdentityError('STATE_CONFLICT');
      }
      return { images: [...images, sha256] };
    });
  }

  removeImage(ownerId: string, id: string, version: number, sha256: string): Promise<Product> {
    return this.change(ownerId, id, version, ({ images }) => ({
      images: images.filter((item) => item !== sha256),
    }));
  }

  setPackage(ownerId: string, id: string, version: number, passport: Passport): Promise<Product> {
    return this.change(ownerId, id, version, () => ({
      package: passport as unknown as Prisma.InputJsonObject,
    }));
  }

  /** The product as the API holds it, for server-side authorization of a file. */
  async find(id: string): Promise<(Product & { ownerId: string }) | null> {
    return this.run(async (client) => {
      const row = await client.product.findUnique({ where: { id } });
      return row && { ...present(row), ownerId: row.ownerId };
    });
  }

  /** Moves a state and records who did it, only if the row is still what the caller saw. */
  private async move(
    actorId: string,
    id: string,
    version: number,
    where: Prisma.ProductWhereInput,
    data: Prisma.ProductUpdateManyMutationInput,
    action: 'SUBMITTED' | 'APPROVED' | 'REJECTED',
    note = '',
  ): Promise<Product> {
    return this.tx(async (tx) => {
      const updated = await tx.product.updateMany({
        where: { ...where, id, version },
        data: { ...data, version: { increment: 1 } },
      });
      if (updated.count !== 1) throw new IdentityError('STATE_CONFLICT');
      await tx.reviewEvent.create({
        data: { productId: id, actorId, action, version, note },
      });
      return present(await tx.product.findUniqueOrThrow({ where: { id } }));
    });
  }

  async submit(ownerId: string, id: string, version: number): Promise<Product> {
    const product = await this.read(ownerId, id);
    if (
      !product.summary ||
      !product.description ||
      product.priceMinor === null ||
      !product.fields.length ||
      !product.package
    ) {
      throw new IdentityError('VALIDATION_FAILED');
    }
    return this.move(
      ownerId,
      id,
      version,
      { ownerId, status: { in: ['DRAFT', 'REJECTED'] } },
      { status: 'PENDING', reviewNote: '' },
      'SUBMITTED',
    );
  }

  /** For reviewers: what waits for a decision, then what is live. */
  async reviewQueue(): Promise<Product[]> {
    return this.run(async (client) =>
      (
        await client.product.findMany({
          where: { status: { in: ['PENDING', 'PUBLISHED'] } },
          orderBy: [{ status: 'asc' }, { updatedAt: 'asc' }],
          take: 100,
        })
      ).map(present),
    );
  }

  /** Approves what waits; rejects what waits or takes down what is live. */
  async decide(
    reviewerId: string,
    id: string,
    version: number,
    approve: boolean,
    note: string,
  ): Promise<Product> {
    return approve
      ? this.move(
          reviewerId,
          id,
          version,
          { status: 'PENDING' },
          { status: 'PUBLISHED', reviewNote: '', publishedAt: new Date() },
          'APPROVED',
          note,
        )
      : this.move(
          reviewerId,
          id,
          version,
          { status: { in: ['PENDING', 'PUBLISHED'] } },
          { status: 'REJECTED', reviewNote: note, publishedAt: null },
          'REJECTED',
          note,
        );
  }

  private async ratings(ids: string[]): Promise<Map<string, Rating>> {
    if (!this.ratingsOpen || !ids.length) return new Map();
    const groups = await this.run((client) =>
      client.productReview.groupBy({
        by: ['productId'],
        where: { productId: { in: ids } },
        _avg: { rating: true },
        _count: { _all: true },
      }),
    );
    return new Map(
      groups.map((group) => [
        group.productId,
        { average: Math.round((group._avg.rating ?? 0) * 10) / 10, count: group._count._all },
      ]),
    );
  }

  /** The newest comments on a published product, with the average of all ratings. */
  async reviews(productId: string, viewerId: string | null): Promise<Reviews> {
    if (!this.ratingsOpen) throw new IdentityError('NOT_FOUND');
    await this.published(productId);
    const rows = await this.run((client) =>
      client.productReview.findMany({
        where: { productId },
        orderBy: [{ updatedAt: 'desc' }, { authorId: 'asc' }],
        take: 50,
      }),
    );
    return {
      ...((await this.ratings([productId])).get(productId) ?? unrated),
      items: rows.map((row) => ({
        rating: row.rating,
        name: row.name,
        body: row.body,
        date: row.updatedAt.toISOString().slice(0, 10),
        mine: row.authorId === viewerId,
      })),
    };
  }

  /** Adds or replaces the author's one review. Sellers cannot rate their own product. */
  async rate(productId: string, authorId: string, input: ProductRating): Promise<Reviews> {
    if (!this.ratingsOpen) throw new IdentityError('NOT_FOUND');
    const product = await this.find(productId);
    if (product?.status !== 'PUBLISHED') throw new IdentityError('NOT_FOUND');
    if (product.ownerId === authorId) throw new IdentityError('FORBIDDEN');
    await this.run((client) =>
      client.productReview.upsert({
        where: { productId_authorId: { productId, authorId } },
        create: { productId, authorId, ...input },
        update: input,
      }),
    );
    return this.reviews(productId, authorId);
  }

  /** Published products, the viewer's own fields first. */
  async catalog(viewerFields: readonly string[]): Promise<Listing[]> {
    // ponytail: newest 100, filtered in the browser; paginate and search in SQL when it grows.
    const rows = await this.run((client) =>
      client.product.findMany({
        where: { status: 'PUBLISHED' },
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
        take: 100,
      }),
    );
    const mine = new Set(viewerFields);
    const ratings = await this.ratings(rows.map((row) => row.id));
    return rows
      .map((row) => listing(row, mine, ratings.get(row.id)))
      .sort((a, b) => Number(b.forYou) - Number(a.forYou));
  }

  /** One seller's published products, for their public shop. */
  async catalogOf(ownerId: string): Promise<Listing[]> {
    const rows = await this.run((client) =>
      client.product.findMany({
        where: { ownerId, status: 'PUBLISHED' },
        orderBy: [{ publishedAt: 'desc' }, { id: 'asc' }],
        take: 100,
      }),
    );
    const ratings = await this.ratings(rows.map((row) => row.id));
    return rows.map((row) => listing(row, new Set(), ratings.get(row.id)));
  }

  async published(id: string): Promise<Listing> {
    const row = await this.run((client) =>
      client.product.findFirst({ where: { id, status: 'PUBLISHED' } }),
    );
    if (!row) throw new IdentityError('NOT_FOUND');
    return listing(row, new Set(), (await this.ratings([id])).get(id));
  }
}
