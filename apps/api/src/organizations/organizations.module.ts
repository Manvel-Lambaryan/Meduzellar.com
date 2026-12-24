import { Module } from '@nestjs/common';
import { IDENTITY_ACCESS } from '../identity/identity.controller.js';
import type { IdentityAccess } from '../identity/access.js';
import { OwnerDatabaseService } from '../owner-database.service.js';
import { SupportService } from '../support/support.service.js';
import {
  OrganizationsController,
  SUPPORT_SERVICE,
  WORKSPACE_SERVICE,
} from './organizations.controller.js';
import { WorkspaceService } from './workspaces.service.js';

/** Office workspaces (MA-DEC-040) and support requests. Needs the Identity module. */
@Module({
  controllers: [OrganizationsController],
  providers: [
    {
      provide: WORKSPACE_SERVICE,
      inject: [OwnerDatabaseService, IDENTITY_ACCESS],
      useFactory: (database: OwnerDatabaseService, access: IdentityAccess) =>
        new WorkspaceService(database, access),
    },
    {
      provide: SUPPORT_SERVICE,
      inject: [OwnerDatabaseService, WORKSPACE_SERVICE],
      useFactory: (database: OwnerDatabaseService, workspaces: WorkspaceService) =>
        new SupportService(database, workspaces),
    },
  ],
})
export class OrganizationsModule {}
