import { Module } from '@nestjs/common';
import { OwnerDatabaseService } from '../owner-database.service.js';
import { ProfileService } from '../professional-network/public.js';
import { accountIds } from './enabled.js';
import { BlobFileStore, LocalFileStore } from './files.js';
import {
  MARKETPLACE_ACCESS,
  PRODUCT_SERVICE,
  ProductController,
  SHOP_SERVICE,
} from './product.controller.js';
import { ProductService } from './product.service.js';
import { ShopService } from './shop.service.js';

/** Marketplace. Needs the Identity module, which provides the actor and the rate limits. */
@Module({
  controllers: [ProductController],
  providers: [
    {
      provide: PRODUCT_SERVICE,
      inject: [OwnerDatabaseService],
      useFactory: (database: OwnerDatabaseService) =>
        new ProductService(database, process.env.NODE_ENV !== 'production'),
    },
    {
      // Shop Basic is authorized for development only.
      provide: SHOP_SERVICE,
      inject: [OwnerDatabaseService],
      useFactory: (database: OwnerDatabaseService) =>
        new ShopService(database, process.env.NODE_ENV !== 'production'),
    },
    {
      provide: MARKETPLACE_ACCESS,
      inject: [OwnerDatabaseService],
      useFactory: (database: OwnerDatabaseService) => {
        const env = process.env;
        const profiles = new ProfileService(database);
        return {
          reviewers: accountIds(env.MARKETPLACE_REVIEWER_IDS),
          // An empty list means any User in development; production requires a list.
          sellers: accountIds(env.MARKETPLACE_SELLER_IDS),
          anySeller: env.MARKETPLACE_SELLER_IDS?.trim() === '*',
          files: env.BLOB_READ_WRITE_TOKEN
            ? new BlobFileStore(env.BLOB_READ_WRITE_TOKEN)
            : new LocalFileStore(env.MARKETPLACE_STORAGE_DIR),
          // For trying things out: a submitted product is published at once. Never hosted.
          autoApprove: env.NODE_ENV !== 'production' && env.MARKETPLACE_AUTO_APPROVE === '1',
          // Ordering is a nicety: without the profile database the catalog still works.
          fieldsOf: (accountId: string) =>
            profiles.read(accountId).then(
              (profile) => profile.categories,
              () => [],
            ),
        };
      },
    },
  ],
})
export class MarketplaceModule {}
