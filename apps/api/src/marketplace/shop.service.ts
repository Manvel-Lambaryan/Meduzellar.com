import type { PrismaClient, Shop as Row } from '../generated/prisma/client.js';
import { IdentityError } from '../identity/errors.js';
import { OwnerDatabaseError, type OwnerDatabaseService } from '../owner-database.service.js';
import { readStorefront, type ShopCreate, type ShopPatch, type Storefront } from './rules.js';

/** A seller's own view of their shop. */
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

/** What anyone may see of a published shop: never the owner, version or state. */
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

const present = (row: Row): Shop => ({
  slug: row.slug,
  name: row.name,
  tagline: row.tagline,
  about: row.about,
  theme: row.theme,
  bannerStyle: row.bannerStyle,
  cardStyle: row.cardStyle,
  bannerTitle: row.bannerTitle,
  bannerText: row.bannerText,
  layout: row.layout,
  storefront: readStorefront(row.storefront),
  bannerImage: row.bannerImage,
  published: row.published,
  version: row.version,
});

/** Named one by one: nothing from the request reaches a column it was not meant for. */
const columns = (input: ShopPatch) => ({
  ...(input.slug !== undefined ? { slug: input.slug } : {}),
  ...(input.name !== undefined ? { name: input.name } : {}),
  ...(input.tagline !== undefined ? { tagline: input.tagline } : {}),
  ...(input.about !== undefined ? { about: input.about } : {}),
  ...(input.theme !== undefined ? { theme: input.theme } : {}),
  ...(input.bannerStyle !== undefined ? { bannerStyle: input.bannerStyle } : {}),
  ...(input.cardStyle !== undefined ? { cardStyle: input.cardStyle } : {}),
  ...(input.bannerTitle !== undefined ? { bannerTitle: input.bannerTitle } : {}),
  ...(input.bannerText !== undefined ? { bannerText: input.bannerText } : {}),
  ...(input.layout !== undefined ? { layout: input.layout } : {}),
  ...(input.storefront !== undefined ? { storefront: input.storefront } : {}),
  ...(input.published !== undefined ? { published: input.published } : {}),
});

/** The address is the only thing two shops can fight over. */
const taken = () =>
  new IdentityError('VALIDATION_FAILED', { fields: [{ field: 'slug', code: 'taken' }] });

/** The database layer reports a unique-index violation as a CONFLICT. */
const isUniqueViolation = (error: unknown) =>
  error instanceof OwnerDatabaseError && error.kind === 'CONFLICT';

/**
 * Shop Basic (M4). Every seller query is scoped by the signed-in account id, so another
 * seller's shop is indistinguishable from none. Authorized for development only.
 */
export class ShopService {
  constructor(
    private readonly database: Pick<OwnerDatabaseService, 'withOwner'>,
    readonly open = false,
  ) {}

  private run<T>(operation: (client: PrismaClient) => Promise<T>): Promise<T> {
    if (!this.open) throw new IdentityError('NOT_FOUND');
    return this.database.withOwner('marketplace', operation);
  }

  async own(ownerId: string): Promise<Shop | null> {
    const row = await this.run((client) => client.shop.findUnique({ where: { ownerId } }));
    return row && present(row);
  }

  async create(ownerId: string, input: ShopCreate): Promise<Shop> {
    try {
      return present(
        await this.run((client) =>
          client.shop.create({
            data: { ...columns(input), ownerId, slug: input.slug, name: input.name },
          }),
        ),
      );
    } catch (error) {
      // One shop per owner, and one owner per address.
      if (!isUniqueViolation(error)) throw error;
      if (await this.own(ownerId)) throw new IdentityError('STATE_CONFLICT');
      throw taken();
    }
  }

  /** Saves part of the shop if nobody changed it since `version`. */
  async save(ownerId: string, version: number, patch: ShopPatch): Promise<Shop> {
    try {
      const updated = await this.run((client) =>
        client.shop.updateMany({
          where: { ownerId, version },
          data: { ...columns(patch), version: { increment: 1 } },
        }),
      );
      const shop = await this.own(ownerId);
      if (!shop) throw new IdentityError('NOT_FOUND');
      if (updated.count !== 1) throw new IdentityError('STATE_CONFLICT');
      return shop;
    } catch (error) {
      if (isUniqueViolation(error)) throw taken();
      throw error;
    }
  }

  /** A published shop and its owner's id, which stays inside the server. */
  async published(slug: string): Promise<{ shop: PublicShop; ownerId: string }> {
    const row = await this.run((client) =>
      client.shop.findFirst({ where: { slug, published: true } }),
    );
    if (!row) throw new IdentityError('NOT_FOUND');
    const { slug: address, name, tagline, about, theme } = row;
    const { bannerStyle, cardStyle, bannerTitle, bannerText, bannerImage, layout } = row;
    return {
      shop: {
        slug: address,
        name,
        tagline,
        about,
        theme,
        bannerStyle,
        cardStyle,
        bannerTitle,
        bannerText,
        layout,
        storefront: readStorefront(row.storefront),
        bannerImage,
      },
      ownerId: row.ownerId,
    };
  }

  /** Sets or clears the banner picture if nobody changed the shop since `version`. */
  async setBanner(ownerId: string, version: number, sha256: string | null): Promise<Shop> {
    const updated = await this.run((client) =>
      client.shop.updateMany({
        where: { ownerId, version },
        data: { bannerImage: sha256, version: { increment: 1 } },
      }),
    );
    const shop = await this.own(ownerId);
    if (!shop) throw new IdentityError('NOT_FOUND');
    if (updated.count !== 1) throw new IdentityError('STATE_CONFLICT');
    return shop;
  }

  /** For serving the banner: who owns it, whether it is public, which picture it holds. */
  async bannerOf(
    slug: string,
  ): Promise<{ ownerId: string; published: boolean; bannerImage: string | null }> {
    const row = await this.run((client) => client.shop.findUnique({ where: { slug } }));
    if (!row) throw new IdentityError('NOT_FOUND');
    return { ownerId: row.ownerId, published: row.published, bannerImage: row.bannerImage };
  }
}
