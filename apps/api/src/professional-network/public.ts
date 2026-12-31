/** Professional Network's public contract: the vocabulary and a person's own profile read. */
export { categories as professionalFields, skills as technologies } from './taxonomy.js';
export type { Term } from './taxonomy.js';
export { ProfileService } from './profile.service.js';
export type { SharedProfessional, SharedTerm } from './profile.service.js';
export { RelationshipsModule } from './relationships.module.js';
export { RELATIONSHIP_SERVICE } from './relationships.controller.js';
export { RelationshipService } from './relationships.service.js';
export type { Notice, NoticeKind, RelationshipStatus } from './relationships.service.js';
