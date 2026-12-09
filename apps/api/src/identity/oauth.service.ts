import type { MessageSender } from '../notifications/messaging.js';
import { OwnerDatabaseError } from '../owner-database.service.js';
import { AccountActivation } from './activation.js';
import { IdentityAudit } from './audit.js';
import { VerificationCodes } from './challenges.js';
import { newToken, open, seal, sameHash, sha256, uuidv7 } from './crypto.js';
import { deliver } from './delivery.js';
import { identityEmails } from './emails.js';
import { IdentityError } from './errors.js';
import type { IdentityConfig } from './identity.config.js';
import type { Outcome, RequestContext } from './identity.service.js';
import type { OidcClaims, OidcProvider } from './oidc.js';
import type { RateLimits } from './protection.js';
import { canonicalEmail, returnPaths } from './rules.js';
import {
  blockedStates,
  type IssuedSession,
  type ResolvedSession,
  type Sessions,
} from './sessions.js';
import { lockAccount, type IdentityStore } from './store.js';

const transactionLifetime = 10 * 60 * 1000;
const pendingLinkLifetime = 10 * 60 * 1000;

export type OAuthOutcome =
  'signed_in' | 'completion_required' | 'link_required' | 'email_unavailable' | 'failed';

/** Result of the provider callback: where the browser goes next (303) and cookie changes. */
export type CallbackResult = Outcome<null> & { redirect: string };

/**
 * Google and GitHub sign-in and sign-up (MA-DEC-017, MA-DEC-020). The provider subject is the
 * identity key; an email match never links accounts and never creates a session: it creates a
 * pending link that needs proof of ownership of the existing account. A new account confirms
 * its email with a Meduzellar code (MA-DEC-019); the provider's own verification is kept only
 * in `emailVerifiedByProvider`.
 */
export class OAuthService {
  private readonly codes: VerificationCodes;
  private readonly audit: IdentityAudit;
  private readonly activation: AccountActivation;

  constructor(
    private readonly config: IdentityConfig,
    private readonly store: IdentityStore,
    private readonly sessions: Sessions,
    private readonly limits: RateLimits,
    private readonly email: MessageSender,
    private readonly providers: ReadonlyMap<string, OidcProvider>,
  ) {
    this.codes = new VerificationCodes(config.codePepper);
    this.audit = new IdentityAudit(config.codePepper);
    this.activation = new AccountActivation(config, sessions, this.audit);
  }

  enabledProviders(): string[] {
    return [...this.providers.keys()];
  }

  private provider(name: string): OidcProvider {
    const provider = this.providers.get(name);
    if (!provider) throw new IdentityError('NOT_FOUND');
    return provider;
  }

  /** The provider's display name for emails, from the configured providers. */
  private label(name: string): string {
    return this.providers.get(name)?.label ?? name;
  }

  private web(path: string, outcome: OAuthOutcome, extra: Record<string, string> = {}): string {
    const url = new URL(path, this.config.publicOrigin);
    url.searchParams.set('outcome', outcome);
    for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
    return url.href;
  }

  async start(
    providerName: string,
    input: { returnPath: string; intent?: 'USER' | 'OFFICE' | undefined },
    ctx: RequestContext,
  ): Promise<Outcome<{ authorizationUrl: string; expiresAt: Date }>> {
    const provider = this.provider(providerName);
    if (!returnPaths.has(input.returnPath)) {
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'returnPath', code: 'RETURN_PATH_NOT_ALLOWED' }],
      });
    }
    await this.limits.consume('anonymousIp', `oauth:${ctx.ip}`);
    const checks = await provider.randomChecks();
    let authorizationUrl: URL;
    try {
      authorizationUrl = await provider.authorizationUrl(checks);
    } catch {
      throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    }
    const binding = newToken();
    const expiresAt = new Date(Date.now() + transactionLifetime);
    await this.store.tx((tx) =>
      tx.oAuthTransaction.create({
        data: {
          id: uuidv7(),
          bindingHash: sha256(binding),
          provider: provider.name,
          state: checks.state,
          nonce: checks.nonce,
          pkceVerifierEnc: seal(this.config.dataKey, checks.verifier),
          returnPath: input.returnPath,
          intent: input.intent ?? null,
          expiresAt,
        },
      }),
    );
    return {
      body: { authorizationUrl: authorizationUrl.href, expiresAt },
      bindings: [{ name: 'oauth', token: binding }],
    };
  }

  /** GET callback: the one side-effecting GET, protected by one-use state bound to this browser. */
  async callback(
    providerName: string,
    query: URLSearchParams,
    bindingToken: string | undefined,
    current: ResolvedSession | null,
    ctx: RequestContext,
  ): Promise<CallbackResult> {
    const failed = (): CallbackResult => ({
      body: null,
      redirect: this.web('/login', 'failed'),
      bindings: [{ name: 'oauth', token: null }],
    });
    const provider = this.providers.get(providerName);
    const state = query.get('state');
    if (!provider || !state || state.length > 64 || !bindingToken || bindingToken.length !== 43)
      return failed();
    await this.limits.consume('anonymousIp', `oauth-callback:${ctx.ip}`);

    // Consume the transaction first, so a replayed callback can never run twice.
    const transaction = await this.store.tx(async (tx) => {
      const found = await tx.oAuthTransaction.findUnique({ where: { state } });
      if (
        !found ||
        found.provider !== provider.name ||
        found.consumedAt ||
        found.expiresAt <= new Date() ||
        !sameHash(found.bindingHash, sha256(bindingToken))
      ) {
        return null;
      }
      const consumed = await tx.oAuthTransaction.updateMany({
        where: { id: found.id, consumedAt: null },
        data: { consumedAt: new Date() },
      });
      return consumed.count === 1 ? found : null;
    });
    if (!transaction || query.get('error')) return failed();

    let claims: OidcClaims;
    try {
      claims = await provider.exchange(query, {
        state: transaction.state,
        nonce: transaction.nonce,
        verifier: open(this.config.dataKey, transaction.pkceVerifierEnc),
      });
    } catch {
      return failed();
    }

    const email = claims.email ? canonicalEmail(claims.email) : null;
    try {
      const result = await this.store.tx(async (tx) => {
        const linked = await tx.externalIdentity.findUnique({
          where: { provider_subject: { provider: provider.name, subject: claims.subject } },
          include: { account: true },
        });
        if (linked) {
          if (blockedStates.has(linked.account.state)) return { outcome: 'failed' as const };
          await tx.externalIdentity.update({
            where: { id: linked.id },
            data: { lastUsedAt: new Date() },
          });
          if (current && !current.decoy)
            await this.sessions.revoke(
              tx,
              { id: current.id, accountId: current.accountId },
              'rotated',
            );
          await this.audit.event(tx, linked.accountId, 'signed_in_oauth', ctx.ip);
          // Activates an account whose requirements are already met (see AccountActivation).
          const session = await this.activation.signInSession(tx, linked.accountId, ctx);
          const { state } = await tx.account.findUniqueOrThrow({
            where: { id: linked.accountId },
            select: { state: true },
          });
          return {
            outcome: state === 'ACTIVE' ? ('signed_in' as const) : ('completion_required' as const),
            session,
          };
        }
        // No usable address (GitHub without a verified, deliverable email): nothing is created.
        if (!email) return { outcome: 'email_unavailable' as const };

        const existing = await tx.account.findUnique({
          where: { emailCanonical: email },
          include: { identities: { where: { provider: provider.name }, select: { id: true } } },
        });
        // The account already has another identity from this provider (one per provider):
        // linking could never complete, so no pending link and no proof email.
        if (existing?.identities.length) return { outcome: 'failed' as const };
        if (existing) {
          // Same email, different identity: never link automatically and never sign in.
          const link = newToken();
          await tx.pendingLink.create({
            data: {
              id: uuidv7(),
              bindingHash: sha256(link),
              provider: provider.name,
              subject: claims.subject,
              targetAccountId: existing.id,
              emailVerifiedByProvider: claims.emailVerified,
              expiresAt: new Date(Date.now() + pendingLinkLifetime),
            },
          });
          await this.audit.event(tx, existing.id, 'link_pending', ctx.ip);
          return { outcome: 'link_required' as const, link };
        }

        // New identity and unknown email: a credential-less pending account (DSG-28 completes it).
        const accountId = uuidv7();
        await tx.account.create({
          data: {
            id: accountId,
            emailCanonical: email,
            emailDisplay: claims.email!.normalize('NFC').trim().slice(0, 254),
            // Confirmed by the Meduzellar code below, whatever the provider says (MA-DEC-019).
            emailVerifiedAt: null,
            givenName: claims.givenName ?? null,
            familyName: claims.familyName ?? null,
            onboardingIntent: transaction.intent,
          },
        });
        await tx.externalIdentity.create({
          data: {
            id: uuidv7(),
            accountId,
            provider: provider.name,
            subject: claims.subject,
            emailVerifiedByProvider: claims.emailVerified,
            lastUsedAt: new Date(),
          },
        });
        await this.audit.outbox(
          tx,
          'identity.user_registered',
          accountId,
          { accountId },
          ctx.correlationId,
        );
        await this.audit.outbox(
          tx,
          'identity.external_identity_linked',
          accountId,
          { accountId, provider: provider.name },
          ctx.correlationId,
        );
        await this.audit.event(tx, accountId, 'registered_oauth', ctx.ip);
        if (current && !current.decoy)
          await this.sessions.revoke(
            tx,
            { id: current.id, accountId: current.accountId },
            'rotated',
          );
        const challenge = await this.codes.newChallenge(tx, accountId, 'EMAIL_VERIFY', email);
        const session = await this.sessions.issue(tx, accountId, 'RESTRICTED', ctx.userAgent);
        return {
          outcome: 'completion_required' as const,
          session,
          verification: { to: email, code: challenge.code },
        };
      });

      // After commit, as on registration: a lost email is resent from the Email step.
      if (result.outcome === 'completion_required' && 'verification' in result) {
        await deliver(this.email, {
          channel: 'email',
          to: result.verification.to,
          purpose: 'EMAIL_VERIFY',
          ...identityEmails.verification(result.verification.code, true),
        });
      }

      const clearOAuth = { name: 'oauth' as const, token: null };
      switch (result.outcome) {
        case 'signed_in':
          return {
            body: null,
            redirect: this.web(transaction.returnPath, 'signed_in'),
            session: result.session,
            bindings: [clearOAuth],
          };
        case 'completion_required':
          return {
            body: null,
            redirect: this.web('/account/complete', 'completion_required'),
            session: result.session,
            bindings: [clearOAuth],
          };
        case 'link_required':
          return {
            body: null,
            redirect: this.web('/login', 'link_required', { provider: provider.name }),
            bindings: [clearOAuth, { name: 'link', token: result.link }],
          };
        case 'email_unavailable':
          return {
            body: null,
            redirect: this.web('/login', 'email_unavailable', { provider: provider.name }),
            bindings: [clearOAuth],
          };
        default:
          return failed();
      }
    } catch (error) {
      // Two callbacks creating the same account or identity at once: one wins, the other fails safely.
      if (error instanceof OwnerDatabaseError && error.kind === 'CONFLICT') return failed();
      throw error;
    }
  }

  private async pendingLink(linkToken: string | undefined) {
    if (!linkToken || linkToken.length !== 43) return null;
    const link = await this.store.read((client) =>
      client.pendingLink.findFirst({
        where: { bindingHash: sha256(linkToken), consumedAt: null, expiresAt: { gt: new Date() } },
        include: { account: true },
      }),
    );
    return link;
  }

  /** Sends a code to the existing account's verified email. Always 202. */
  async startPendingLinkProof(
    linkToken: string | undefined,
    ctx: RequestContext,
  ): Promise<Outcome<null>> {
    await this.limits.consume('anonymousIp', `link-proof:${ctx.ip}`);
    const link = await this.pendingLink(linkToken);
    // An unverified target email is not proof of anything (pre-hijack defence): nothing is sent.
    if (!link || !link.account.emailVerifiedAt) return { body: null };
    try {
      const wait = await this.limits.wait('cooldown', `link:${link.targetAccountId}`);
      if (wait > 0) return { body: null };
      await this.limits.consume('sendAccount', `account:${link.targetAccountId}`);
      await this.limits.consume('sendDestination', `link:${link.account.emailCanonical}`);
      await this.limits.consume('cooldown', `link:${link.targetAccountId}`);
    } catch (error) {
      if (error instanceof IdentityError && error.code === 'RATE_LIMITED') return { body: null };
      throw error;
    }
    const challenge = await this.store.tx(async (tx) => {
      await lockAccount(tx, link.targetAccountId);
      return this.codes.newChallenge(
        tx,
        link.targetAccountId,
        'LINK_PROOF',
        link.account.emailCanonical,
        link.bindingHash,
      );
    });
    // Always 202: a lost proof email answers like an ineligible link (the person can ask again).
    await deliver(this.email, {
      channel: 'email',
      to: link.account.emailCanonical,
      purpose: 'LINK_PROOF',
      ...identityEmails.linkProof(challenge.code, this.label(link.provider)),
    });
    return { body: null };
  }

  /**
   * Links the pending identity after proof of ownership: a session of the target account
   * authenticated after the pending link was created, or the emailed code.
   */
  async confirmPendingLink(
    linkToken: string | undefined,
    code: string | undefined,
    current: ResolvedSession | null,
    ctx: RequestContext,
  ): Promise<Outcome<{ linked: true; provider: string }>> {
    const link = await this.pendingLink(linkToken);
    if (!link) throw new IdentityError('STATE_CONFLICT');
    await this.limits.consume('codeChecks', `account:${link.targetAccountId}`);
    const sessionProof =
      !code &&
      current &&
      !current.decoy &&
      current.accountId === link.targetAccountId &&
      current.authenticatedAt > link.createdAt;
    if (!code && !sessionProof) throw new IdentityError('STATE_CONFLICT');

    const result = await this.store
      .tx(async (tx) => {
        await lockAccount(tx, link.targetAccountId);
        if (code) {
          const check = await this.codes.checkCode(
            tx,
            link.targetAccountId,
            'LINK_PROOF',
            code,
            link.bindingHash,
          );
          if (!check.ok) return { check };
        }
        const consumed = await tx.pendingLink.updateMany({
          where: { id: link.id, consumedAt: null, expiresAt: { gt: new Date() } },
          data: { consumedAt: new Date() },
        });
        if (consumed.count !== 1) return { conflict: true as const };
        await tx.externalIdentity.create({
          data: {
            id: uuidv7(),
            accountId: link.targetAccountId,
            provider: link.provider,
            subject: link.subject,
            emailVerifiedByProvider: link.emailVerifiedByProvider,
            lastUsedAt: new Date(),
          },
        });
        await this.audit.outbox(
          tx,
          'identity.external_identity_linked',
          link.targetAccountId,
          { accountId: link.targetAccountId, provider: link.provider },
          ctx.correlationId,
        );
        await this.audit.event(tx, link.targetAccountId, 'identity_linked', ctx.ip);
        if (current && !current.decoy)
          await this.sessions.revoke(
            tx,
            { id: current.id, accountId: current.accountId },
            'rotated',
          );
        const session: IssuedSession = await this.activation.signInSession(
          tx,
          link.targetAccountId,
          ctx,
        );
        const account = await tx.account.findUniqueOrThrow({ where: { id: link.targetAccountId } });
        return { session, email: account.emailCanonical };
      })
      .catch((error) => {
        // The provider identity or provider slot is already taken.
        if (error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')
          return { conflict: true as const };
        throw error;
      });
    if ('check' in result) throw this.codes.codeFailure(result.check.attemptsLeft);
    if ('conflict' in result) throw new IdentityError('STATE_CONFLICT');
    await deliver(this.email, {
      channel: 'email',
      to: result.email,
      purpose: 'SECURITY_NOTICE',
      ...identityEmails.providerLinked(this.config.publicOrigin, this.label(link.provider)),
    });
    return {
      body: { linked: true, provider: link.provider },
      session: result.session,
      bindings: [{ name: 'link', token: null }],
    };
  }
}
