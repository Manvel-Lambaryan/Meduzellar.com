import type { Account } from '../generated/prisma/client.js';
import type { IdentityAudit } from './audit.js';
import type { IdentityConfig } from './identity.config.js';
import type { RequestContext } from './identity.service.js';
import type { IssuedSession, ResolvedSession, Sessions } from './sessions.js';
import { lockAccount, type Tx } from './store.js';

export type Requirement = 'email_verification' | 'phone' | 'phone_verification' | 'consent';

/**
 * When an account becomes ACTIVE (MA-DEC-016, MA-DEC-019), shared by every path that can
 * finish the last requirement or sign a person in: code checks, completion, recovery,
 * password and provider sign-in.
 */
export class AccountActivation {
  constructor(
    private readonly config: IdentityConfig,
    private readonly sessions: Sessions,
    private readonly audit: IdentityAudit,
  ) {}

  /**
   * What still stands between the account and ACTIVE (owner decision 2026-12-05: the phone is
   * optional). A phone someone chose to give must be verified, but only after the email: before
   * that, every pending account, real or decoy, shows the same list (no enumeration).
   */
  requirements(account: Account): Requirement[] {
    const missing: Requirement[] = [];
    // A required phone that is missing (an account from Google sign-in): asked on completion.
    if (this.config.phoneRequired && !account.phoneE164) missing.push('phone');
    if (!account.emailVerifiedAt) missing.push('email_verification');
    else if (this.config.phoneVerification && account.phoneE164 && !account.phoneVerifiedAt)
      missing.push('phone_verification');
    if (account.consentVersion !== this.config.consentVersion) missing.push('consent');
    return missing;
  }

  /**
   * Activates the account when every requirement is met and rotates the current session to a
   * full one. Must run under the account lock.
   */
  async activateIfReady(
    tx: Tx,
    accountId: string,
    current: ResolvedSession | null,
    ctx: RequestContext,
  ): Promise<IssuedSession | null> {
    const account = await tx.account.findUniqueOrThrow({ where: { id: accountId } });
    if (account.state !== 'PENDING' || this.requirements(account).length) return null;
    await tx.account.update({
      where: { id: accountId },
      data: { state: 'ACTIVE', activatedAt: new Date(), version: { increment: 1 } },
    });
    await this.audit.outbox(
      tx,
      'identity.account_activated',
      accountId,
      { accountId, activationVersion: account.version + 1 },
      ctx.correlationId,
    );
    await this.audit.event(tx, accountId, 'account_activated', ctx.ip);
    if (current && !current.decoy)
      await this.sessions.revoke(tx, { id: current.id, accountId }, 'rotated');
    return this.sessions.issue(tx, accountId, 'FULL', ctx.userAgent);
  }

  /**
   * The session for a person who has just proven who they are (password, provider, link).
   * A PENDING account whose requirements are already met is activated first. This happens
   * when the rules changed after its last step: MA-DEC-019 dropped phone verification, so an
   * account that verified its email under the earlier rule had nothing left to do but no
   * event left to activate it, and every sign-in gave it a restricted session forever.
   * Takes the account lock itself; the caller has already refused blocked accounts.
   */
  async signInSession(tx: Tx, accountId: string, ctx: RequestContext): Promise<IssuedSession> {
    await lockAccount(tx, accountId);
    const activated = await this.activateIfReady(tx, accountId, null, ctx);
    if (activated) return activated;
    const { state } = await tx.account.findUniqueOrThrow({
      where: { id: accountId },
      select: { state: true },
    });
    return this.sessions.issue(
      tx,
      accountId,
      state === 'ACTIVE' ? 'FULL' : 'RESTRICTED',
      ctx.userAgent,
    );
  }
}
