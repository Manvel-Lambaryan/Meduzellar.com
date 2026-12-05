import { Global, Module } from '@nestjs/common';
import { OwnerDatabaseService } from './owner-database.service.js';

/** One owner-pool registry per process, shared by every domain module. */
@Global()
@Module({ providers: [OwnerDatabaseService], exports: [OwnerDatabaseService] })
export class DatabaseModule {}
