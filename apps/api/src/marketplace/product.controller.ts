import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Req,
  Res,
  StreamableFile,
  UseFilters,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { IDENTITY_ACTORS, type IdentityActors } from '../identity/actor.js';
import { IdentityError } from '../identity/errors.js';
import {
  CookieJar,
  IDENTITY_CONFIG,
  IdentityExceptionFilter,
  parse,
} from '../identity/identity.controller.js';
import type { IdentityConfig } from '../identity/identity.config.js';
import { RateLimits } from '../identity/protection.js';
import { technologies } from '../professional-network/public.js';
import { MarketplaceRoute } from '../security.js';
import { isCleanWebp, type FileStore } from './files.js';
import { scan } from './scan.js';
import type { ProductService } from './product.service.js';
import type { ShopService } from './shop.service.js';
import {
  currency,
  detailTerms,
  limits,
  productCreate,
  productFields,
  productPatch,
  productRating,
  productTypes,
  reviewDecision,
  shopCreate,
  bannerStyles,
  highlightIcons,
  shopLayouts,
  cardStyles,
  shopLimits,
  shopPatch,
  shopThemes,
  upload,
  packageUpload,
} from './rules.js';

export const PRODUCT_SERVICE = Symbol('PRODUCT_SERVICE');
export const SHOP_SERVICE = Symbol('SHOP_SERVICE');
export const MARKETPLACE_ACCESS = Symbol('MARKETPLACE_ACCESS');

export type MarketplaceAccess = {
  /** Account ids allowed to approve products. Empty means nobody. */
  reviewers: ReadonlySet<string>;
  sellers: ReadonlySet<string>;
  /** MARKETPLACE_SELLER_IDS=*: every active User account may sell (owner, 2026-12-10). */
  anySeller?: boolean;
  autoApprove: boolean;
  files: FileStore;
  /** The viewer's chosen fields, for ordering only. */
  fieldsOf: (accountId: string) => Promise<readonly string[]>;
};

function versionOf(ifMatch: string | undefined): number {
  const version = /^"?(\d{1,9})"?$/.exec(ifMatch ?? '')?.[1];
  if (version === undefined) throw new IdentityError('PRECONDITION_REQUIRED');
  return Number(version);
}

/** An id that is not a UUID names nothing. */
function productId(value: string): string {
  if (!z.uuid().safeParse(value).success) throw new IdentityError('NOT_FOUND');
  return value;
}

/** Marketplace API (`/api/v1/marketplace`). A seller's own data is `no-store`. */
@Controller('marketplace')
@MarketplaceRoute()
@UseFilters(IdentityExceptionFilter)
export class ProductController {
  private readonly cookies: CookieJar;

  constructor(
    @Inject(IDENTITY_CONFIG) config: IdentityConfig,
    @Inject(IDENTITY_ACTORS) private readonly actors: IdentityActors,
    @Inject(PRODUCT_SERVICE) private readonly products: ProductService,
    @Inject(SHOP_SERVICE) private readonly shops: ShopService,
    @Inject(MARKETPLACE_ACCESS) private readonly access: MarketplaceAccess,
    @Inject(RateLimits) private readonly limits: RateLimits,
  ) {
    this.cookies = new CookieJar(config);
  }

  /**
   * M1 sellers are individuals: an active account that chose User. Office selling waits for
   * the Organizations module.
   */
  private async seller(req: Request, res: Response): Promise<string> {
    res.setHeader('Cache-Control', 'no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    if (actor.kind === 'anonymous') throw new IdentityError('UNAUTHENTICATED');
    if (actor.kind !== 'active' || actor.intent !== 'USER') throw new IdentityError('FORBIDDEN');
    const { sellers, anySeller } = this.access;
    const listedOnly = !anySeller && (sellers.size > 0 || process.env.NODE_ENV === 'production');
    if (listedOnly && !sellers.has(actor.accountId)) throw new IdentityError('FORBIDDEN');
    if (req.method !== 'GET') await this.limits.consume('marketplaceWrite', actor.accountId);
    return actor.accountId;
  }

  @Get('options')
  options(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'public, max-age=300');
    return {
      types: productTypes,
      fields: productFields,
      technologies,
      details: detailTerms,
      currency,
      limits,
      // Shop options are offered wherever the shop service is open (production included).
      shop: this.shops.open
        ? {
            themes: shopThemes,
            bannerStyles,
            cardStyles,
            layouts: shopLayouts,
            highlightIcons,
            limits: shopLimits,
          }
        : null,
    };
  }

  @Get('seller/shop')
  async shop(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return { shop: await this.shops.own(await this.seller(req, res)) };
  }

  @Post('seller/shop')
  async openShop(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const ownerId = await this.seller(req, res);
    return this.shops.create(ownerId, parse(shopCreate, body));
  }

  @Patch('seller/shop')
  async saveShop(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    const ownerId = await this.seller(req, res);
    return this.shops.save(ownerId, versionOf(ifMatch), parse(shopPatch, body));
  }

  /** The banner picture is an upload of its own, so a failed upload never loses the text. */
  @Post('seller/shop/banner')
  async setBanner(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    const ownerId = await this.seller(req, res);
    const version = versionOf(ifMatch);
    // Ownership first: nothing is written to disk for someone without a shop.
    if (!(await this.shops.own(ownerId))) throw new IdentityError('NOT_FOUND');
    const content = Buffer.from(parse(upload, body).data, 'base64');
    if (content.length > limits.imageBytes || !isCleanWebp(content)) {
      throw new IdentityError('VALIDATION_FAILED');
    }
    const sha256 = await this.access.files.put(content, 'webp');
    return this.shops.setBanner(ownerId, version, sha256);
  }

  @Delete('seller/shop/banner')
  async removeBanner(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Headers('if-match') ifMatch: string | undefined,
  ) {
    const ownerId = await this.seller(req, res);
    return this.shops.setBanner(ownerId, versionOf(ifMatch), null);
  }

  /** Public once the shop is; before that only its owner. */
  @Get('shops/:slug/banner/:sha256')
  async banner(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('slug') slug: string,
    @Param('sha256') sha256: string,
  ) {
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > shopLimits.slug) {
      throw new IdentityError('NOT_FOUND');
    }
    const shop = await this.shops.bannerOf(slug);
    if (!shop.bannerImage || shop.bannerImage !== sha256) throw new IdentityError('NOT_FOUND');
    if (!shop.published) {
      const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
      if (actor.kind !== 'active' || actor.accountId !== shop.ownerId) {
        throw new IdentityError('NOT_FOUND');
      }
    }
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(await this.access.files.read(sha256, 'webp'), {
      type: 'image/webp',
    });
  }

  /** A published shop with its owner's published products; the owner's id is never returned. */
  @Get('shops/:slug')
  async publicShop(@Res({ passthrough: true }) res: Response, @Param('slug') slug: string) {
    res.setHeader('Cache-Control', 'private, no-store');
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > shopLimits.slug) {
      throw new IdentityError('NOT_FOUND');
    }
    const { shop, ownerId } = await this.shops.published(slug);
    return { shop, items: await this.products.catalogOf(ownerId) };
  }

  @Get('seller/products')
  async list(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return { items: await this.products.list(await this.seller(req, res)) };
  }

  @Post('seller/products')
  async create(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body: unknown,
  ) {
    const ownerId = await this.seller(req, res);
    return this.products.create(ownerId, parse(productCreate, body));
  }

  @Get('seller/products/:id')
  async read(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    const ownerId = await this.seller(req, res);
    return this.products.read(ownerId, productId(id));
  }

  @Patch('seller/products/:id')
  async save(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    const ownerId = await this.seller(req, res);
    const version = versionOf(ifMatch);
    return this.products.save(ownerId, productId(id), version, parse(productPatch, body));
  }

  @Post('seller/products/:id/submission')
  async submit(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
  ) {
    const ownerId = await this.seller(req, res);
    const pending = await this.products.submit(ownerId, productId(id), versionOf(ifMatch));
    if (!this.access.autoApprove) return pending;
    return this.products.decide(ownerId, id, pending.version, true, 'auto-approved (development)');
  }

  private async reviewer(req: Request, res: Response): Promise<string> {
    res.setHeader('Cache-Control', 'no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    if (actor.kind === 'anonymous') throw new IdentityError('UNAUTHENTICATED');
    if (actor.kind !== 'active' || !this.access.reviewers.has(actor.accountId)) {
      throw new IdentityError('FORBIDDEN');
    }
    return actor.accountId;
  }

  @Get('review/products')
  async queue(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.reviewer(req, res);
    return { items: await this.products.reviewQueue() };
  }

  @Post('review/products/:id')
  async decide(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    const reviewerId = await this.reviewer(req, res);
    const version = versionOf(ifMatch);
    const { decision, note } = parse(reviewDecision, body);
    return this.products.decide(reviewerId, productId(id), version, decision === 'approve', note);
  }

  @Post('seller/products/:id/images')
  async addImage(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    const ownerId = await this.seller(req, res);
    const version = versionOf(ifMatch);
    // Ownership first: nothing is written to disk for someone else's product.
    await this.products.read(ownerId, productId(id));
    const content = Buffer.from(parse(upload, body).data, 'base64');
    if (content.length > limits.imageBytes || !isCleanWebp(content)) {
      throw new IdentityError('VALIDATION_FAILED');
    }
    const sha256 = await this.access.files.put(content, 'webp');
    return this.products.addImage(ownerId, id, version, sha256);
  }

  @Delete('seller/products/:id/images/:sha256')
  async removeImage(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Param('sha256') sha256: string,
    @Headers('if-match') ifMatch: string | undefined,
  ) {
    const ownerId = await this.seller(req, res);
    return this.products.removeImage(ownerId, productId(id), versionOf(ifMatch), sha256);
  }

  @Post('seller/products/:id/uploads')
  async ticket(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    const ownerId = await this.seller(req, res);
    await this.products.read(ownerId, productId(id));
    return this.access.files.ticket(id);
  }

  /** A refused archive is reported and thrown away; only a passing one is stored. */
  @Post('seller/products/:id/package')
  async addPackage(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Headers('if-match') ifMatch: string | undefined,
    @Body() body: unknown,
  ) {
    const ownerId = await this.seller(req, res);
    const version = versionOf(ifMatch);
    await this.products.read(ownerId, productId(id));
    const input = parse(packageUpload, body);
    const content =
      'data' in input
        ? Buffer.from(input.data, 'base64')
        : await this.access.files.take(id, input.upload);
    if (!content) throw new IdentityError('VALIDATION_FAILED');
    const { accepted, passport } = scan(content);
    if (!accepted) return { accepted, passport };
    await this.access.files.put(content, 'zip');
    const product = await this.products.setPackage(ownerId, id, version, passport);
    return { accepted, passport, product };
  }

  /** Public once published; before that only its owner and reviewers. */
  @Get('images/:id/:sha256')
  async image(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Param('sha256') sha256: string,
  ) {
    const product = await this.products.find(productId(id));
    if (!product?.images.includes(sha256)) throw new IdentityError('NOT_FOUND');
    if (product.status !== 'PUBLISHED') {
      const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
      if (
        actor.kind !== 'active' ||
        (actor.accountId !== product.ownerId && !this.access.reviewers.has(actor.accountId))
      ) {
        throw new IdentityError('NOT_FOUND');
      }
    }
    res.setHeader('Cache-Control', 'private, no-store');
    return new StreamableFile(await this.access.files.read(sha256, 'webp'), {
      type: 'image/webp',
    });
  }

  /** The archive itself: reviewers only until buying exists. */
  @Get('review/products/:id/package')
  async download(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    await this.reviewer(req, res);
    const product = await this.products.find(productId(id));
    if (!product?.package) throw new IdentityError('NOT_FOUND');
    return new StreamableFile(await this.access.files.read(product.package.sha256, 'zip'), {
      type: 'application/zip',
      disposition: `attachment; filename="${product.id}.zip"`,
    });
  }

  @Get('catalog')
  async catalog(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'private, no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    const fields = actor.kind === 'active' ? await this.access.fieldsOf(actor.accountId) : [];
    return { items: await this.products.catalog(fields) };
  }

  @Get('catalog/:id')
  async listing(@Res({ passthrough: true }) res: Response, @Param('id') id: string) {
    res.setHeader('Cache-Control', 'no-store');
    return this.products.published(productId(id));
  }

  @Get('catalog/:id/reviews')
  async reviews(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
  ) {
    res.setHeader('Cache-Control', 'private, no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    const viewer = actor.kind === 'active' ? actor.accountId : null;
    return this.products.reviews(productId(id), viewer);
  }

  /** Any active account may rate; there is no purchase to require yet. */
  @Post('catalog/:id/reviews')
  async rate(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    res.setHeader('Cache-Control', 'no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    if (actor.kind === 'anonymous') throw new IdentityError('UNAUTHENTICATED');
    if (actor.kind !== 'active') throw new IdentityError('FORBIDDEN');
    await this.limits.consume('marketplaceWrite', actor.accountId);
    return this.products.rate(productId(id), actor.accountId, parse(productRating, body));
  }
}
