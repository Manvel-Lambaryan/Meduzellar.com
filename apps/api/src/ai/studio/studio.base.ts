/**
 * Every AI Studio route: an ACTIVE account with a full session, then the minimum studio role,
 * checked on the server. Writes are rate limited per account.
 */
import type { Request, Response } from 'express';
import { IdentityError } from '../../identity/errors.js';
import type { IdentityActors } from '../../identity/actor.js';
import type { IdentityConfig } from '../../identity/identity.config.js';
import { CookieJar } from '../../identity/identity.controller.js';
import type { RateLimits } from '../../identity/protection.js';
import { atLeast, type StudioRole } from './access.js';
import type { Studio } from './container.js';
import { StudioError } from './errors.js';

export const STUDIO = Symbol('STUDIO');

export type StudioActor = {
  accountId: string;
  intent: 'USER' | 'OFFICE' | null;
  role: StudioRole;
};

export abstract class StudioBase {
  private readonly cookies: CookieJar;

  protected constructor(
    config: IdentityConfig,
    private readonly actors: IdentityActors,
    protected readonly studio: Studio,
    private readonly limits: RateLimits,
  ) {
    this.cookies = new CookieJar(config);
  }

  protected async account(req: Request, res: Response) {
    res.setHeader('Cache-Control', 'no-store');
    const actor = await this.actors.resolve(this.cookies.read(req, 'session'));
    if (actor.kind === 'anonymous') throw new IdentityError('UNAUTHENTICATED');
    if (actor.kind === 'inactive') throw new IdentityError('FORBIDDEN');
    return actor;
  }

  protected async require(req: Request, res: Response, needed: StudioRole): Promise<StudioActor> {
    const actor = await this.account(req, res);
    const role = await this.studio.access.role(actor.accountId);
    if (!atLeast(role, needed)) throw new StudioError('STUDIO_FORBIDDEN', { required: needed });
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      await this.limits.consume('aiStudio', actor.accountId);
    }
    return { accountId: actor.accountId, intent: actor.intent, role: role! };
  }
}
