/** Messenger's public contract for other modules. */
export { BlockingModule } from './blocking.module.js';
export { MessengerBlockingSource } from './blocking-source.js';
export { DirectoryModule } from './directory.module.js';
export { MessengerDirectory, maxDirectoryBatch } from './directory.js';
export type { DirectoryEntry } from './directory.js';
export { MessengerModule } from './messenger.module.js';
export { MessengerError } from './errors.js';
export { MessengerExceptionFilter, OUTBOX_RELAY } from './messenger.controller.js';
export { MESSENGER_SERVICE } from './realtime.js';
export type { MessengerService } from './messenger.service.js';
export { messageText } from './rules.js';
