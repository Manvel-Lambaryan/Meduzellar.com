import { Module } from '@nestjs/common';
import { OwnerDatabaseService } from '../owner-database.service.js';
import { MessengerDirectory } from './directory.js';
import { MessengerStore } from './store.js';

/** Like `BlockingModule`, independent of Messenger being switched on. */
@Module({
  providers: [
    {
      provide: MessengerDirectory,
      inject: [OwnerDatabaseService],
      useFactory: (database: OwnerDatabaseService) =>
        new MessengerDirectory(new MessengerStore(database)),
    },
  ],
  exports: [MessengerDirectory],
})
export class DirectoryModule {}
