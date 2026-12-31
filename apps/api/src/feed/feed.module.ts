import { DiscoveryController } from './discovery.controller.js';
import { DiscoveryService } from './discovery.js';
import { PostTransfer } from './post-transfer.js';
import { PostTransferController } from './post-transfer.controller.js';
import { IDENTITY_ACCESS } from '../identity/identity.controller.js';
import type { IdentityAccess } from '../identity/access.js';
import { FeedPrivacy } from './privacy.js';
import { FeedDraftController } from './draft.controller.js';
import { DraftService } from './draft-service.js';
import { Module } from '@nestjs/common';
import { OwnerDatabaseService } from '../owner-database.service.js';
import { FeedController } from './controller.js';
import { FeedMediaController } from './media.controller.js';
import { FeedRepository } from './repository.js';
import { FeedNotifications } from './notifications.js';
import { BLOCKING_SOURCE, type BlockingSource } from '../contracts/blocking.js';
import { BlockingModule } from '../messenger/public.js';
import {
  RELATIONSHIP_SERVICE,
  RelationshipsModule,
  type RelationshipService,
} from '../professional-network/public.js';
import { NetworkAudience } from './audience.js';
import { NetworkCandidateAccess } from './candidate-provider.js';
import { FeedService } from './service.js';
import { SharedPostController } from './shared-posts.controller.js';

@Module({
  imports: [BlockingModule, RelationshipsModule],
  controllers: [
    FeedController,
    FeedMediaController,
    FeedDraftController,
    PostTransferController,
    DiscoveryController,
    SharedPostController,
  ],
  exports: [FeedNotifications, FeedService],
  providers: [
    {
      provide: FeedNotifications,
      inject: [FeedRepository, FeedService],
      useFactory: (repo: FeedRepository, feed: FeedService) => new FeedNotifications(repo, feed),
    },
    {
      provide: DiscoveryService,
      inject: [FeedRepository, FeedService],
      useFactory: (repo: FeedRepository, feed: FeedService) => new DiscoveryService(repo, feed),
    },
    {
      provide: PostTransfer,
      inject: [FeedRepository, FeedService],
      useFactory: (repo: FeedRepository, feed: FeedService) => new PostTransfer(repo, feed),
    },
    {
      provide: DraftService,
      inject: [FeedRepository, FeedService],
      useFactory: (repo: FeedRepository, feed: FeedService) => new DraftService(repo, feed),
    },
    {
      provide: FeedRepository,
      inject: [OwnerDatabaseService],
      useFactory: (db: OwnerDatabaseService) => new FeedRepository(db),
    },
    {
      provide: FeedService,
      inject: [FeedRepository, IDENTITY_ACCESS, BLOCKING_SOURCE, RELATIONSHIP_SERVICE],
      useFactory: (
        repo: FeedRepository,
        identity: IdentityAccess,
        blocking: BlockingSource,
        relationships: RelationshipService,
      ) => {
        const audience = new NetworkAudience(
          new NetworkCandidateAccess(identity, relationships, blocking, repo),
        );
        return new FeedService(
          repo,
          audience,
          {},
          undefined,
          new FeedPrivacy(audience, identity, blocking),
        );
      },
    },
  ],
})
export class FeedModule {}
