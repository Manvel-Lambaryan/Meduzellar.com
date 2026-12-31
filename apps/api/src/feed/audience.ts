import type { AudienceResolver } from './contracts.js';
import type { AudienceAccess } from './open-audience.js';
import { deny } from './privacy.js';

/**
 * The Feed audience from real Network relationships. Public content is open to every signed-in
 * person (owner rule), so nobody is listed in advance and nobody is left out: the authors and
 * actors a request reads are authorized through `access` as it reads them. Office audiences
 * have no approved mapping and stay empty.
 */
export class NetworkAudience implements AudienceResolver {
  constructor(readonly access: AudienceAccess) {}

  async eligible(viewer: string | null) {
    // Guest access is closed.
    if (!viewer) deny('DEPENDENCY_UNAVAILABLE');
    const { revision } = await this.access.current(
      {
        viewer: { accountId: viewer, serverVerified: true },
        actingAs: { kind: 'person', accountId: viewer },
        action: 'read',
      },
      new AbortController().signal,
    );
    return {
      publicAuthors: [],
      connections: [],
      following: [],
      offices: [],
      followedOffices: [],
      memberships: [],
      // Blocks are applied by `access`, person by person.
      blockedPeople: [],
      blockedOffices: [],
      revision,
      openAudience: true,
    };
  }
}
