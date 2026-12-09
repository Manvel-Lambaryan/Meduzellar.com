import type { Sessions } from './sessions.js';
import type { IdentityStore } from './store.js';

export const IDENTITY_ACTORS = Symbol('IDENTITY_ACTORS');

export type AccountIntent = 'USER' | 'OFFICE' | null;

/**
 * Identity's public contract for other domains: who is calling. `intent` is the person's own
 * account choice, a product fact and never an authorization role.
 */
export type Actor =
  | { kind: 'anonymous' }
  /** Signed in, but the account is not active yet (or the session is restricted). */
  | { kind: 'inactive' }
  | { kind: 'active'; accountId: string; intent: AccountIntent };

export class IdentityActors {
  constructor(
    private readonly sessions: Sessions,
    private readonly store: IdentityStore,
  ) {}

  async resolve(token: string | undefined): Promise<Actor> {
    const session = await this.sessions.resolve(token);
    if (!session) return { kind: 'anonymous' };
    if (session.decoy || session.kind !== 'FULL') return { kind: 'inactive' };
    const account = await this.store.read((client) =>
      client.account.findUnique({
        where: { id: session.accountId },
        select: { state: true, onboardingIntent: true },
      }),
    );
    if (account?.state !== 'ACTIVE') return { kind: 'inactive' };
    const intent = account.onboardingIntent;
    return {
      kind: 'active',
      accountId: session.accountId,
      intent: intent === 'USER' || intent === 'OFFICE' ? intent : null,
    };
  }
}
