import { Logger } from '@nestjs/common';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import type { Account, ChallengePurpose, Prisma } from '../generated/prisma/client.js';
import { codeEmail } from '../notifications/code-email.js';
import type { MessageSender, OutgoingMessage } from '../notifications/messaging.js';
import { OwnerDatabaseError } from '../owner-database.service.js';
import { type Bytes, keyedHash, newCode, newToken, sameHash, sha256, uuidv7 } from './crypto.js';
import { IdentityError } from './errors.js';
import type { IdentityConfig } from './identity.config.js';
import type { BotCheck, BreachedPasswords, RateLimits } from './protection.js';
import { canonicalEmail, normalizePhone, passwordProblem } from './rules.js';
import type { ActiveSession, IssuedSession, ResolvedSession, Sessions } from './sessions.js';
import { lockAccount, type IdentityStore, type Tx } from './store.js';

/** Argon2id parameters (OWASP minimum m=19 MiB, t=2, p=1); retune on production hardware. */
const argon = { algorithm: 2, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

const minute = 60 * 1000;
const codeLifetime: Record<ChallengePurpose, number> = {
  EMAIL_VERIFY: 15 * minute,
  PHONE_VERIFY: 10 * minute,
  RECOVERY: 15 * minute,
  LINK_PROOF: 15 * minute,
};
const resendCooldownSeconds = 60;

export type Requirement = 'email_verification' | 'phone' | 'phone_verification' | 'consent';

const log = new Logger('Identity');

/** The 6-digit email verification message (registration, Google sign-up and resend). */
export function emailVerificationMessage(to: string, code: string): OutgoingMessage {
  return {
    channel: 'email',
    to,
    purpose: 'EMAIL_VERIFY',
    ...codeEmail({
      code,
      label: 'verification code',
      heading: 'Verify your email',
      minutes: codeLifetime.EMAIL_VERIFY / minute,
      notice: 'If you did not create a Meduzellar account, you can ignore this email.',
    }),
  };
}

export type RequestContext = {
  ip: string;
  userAgent: string;
  correlationId: string;
  botToken?: string | undefined;
};

/** What a handler returns: the response body plus cookie changes. */
export type Outcome<T> = {
  body: T;
  session?: IssuedSession | null;
  /** Browser-binding cookies (null clears). */
  bindings?: Array<{ name: BindingName; token: string | null }>;
};

export type BindingName = 'recovery' | 'oauth' | 'link';

export class IdentityService {
  /** A real Argon2id hash used when no account matches, so sign-in timing does not reveal accounts. */
  private readonly dummyHash: Promise<string>;

  constructor(
    private readonly config: IdentityConfig,
    private readonly store: IdentityStore,
    private readonly sessions: Sessions,
    private readonly limits: RateLimits,
    private readonly bots: BotCheck,
    private readonly breached: BreachedPasswords,
    private readonly email: MessageSender,
    private readonly sms: MessageSender,
  ) {
    this.dummyHash = argonHash(newToken(), argon);
  }

  // ─── helpers ───────────────────────────────────────────────────────────────

  private hashDestination(value: string): Bytes {
    return keyedHash(this.config.codePepper, 'destination', value);
  }

  private hashCode(purpose: ChallengePurpose, accountId: string, code: string): Bytes {
    return keyedHash(this.config.codePepper, 'code', purpose, accountId, code);
  }

  /**
   * What activation still needs (MA-DEC-019): a verified email, a phone number on file and
   * current consent. Phone verification is required only when the policy switch is on; it is
   * never satisfied by an email code.
   */
  requirements(account: Account): Requirement[] {
    const missing: Requirement[] = [];
    if (!account.emailVerifiedAt) missing.push('email_verification');
    if (!account.phoneE164) missing.push('phone');
    else if (!account.phoneVerifiedAt && this.config.phoneVerificationRequired)
      missing.push('phone_verification');
    if (account.consentVersion !== this.config.consentVersion) missing.push('consent');
    return missing;
  }

  /** What a decoy (duplicate registration) shows: the same as a new password account. */
  private decoyRequirements(): Requirement[] {
    return this.config.phoneVerificationRequired
      ? ['email_verification', 'phone_verification']
      : ['email_verification'];
  }

  /**
   * Sends an email. Delivery problems are logged without the address or code. `strict`
   * reports them to the caller (503); otherwise the request continues, so answers that must
   * not reveal whether an account exists stay identical, and the person can resend.
   */
  /** @internal shared with OAuthService */
  async deliverEmail(message: OutgoingMessage, strict = false): Promise<void> {
    try {
      await this.email.send(message);
    } catch {
      log.warn(`Email delivery failed (${message.purpose})`);
      if (strict) throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    }
  }

  /**
   * Gate for sensitive operations (MA-DEC-019): a full session on an active account with a
   * verified phone. An email code never satisfies it. Answers 403 PHONE_NOT_VERIFIED.
   */
  async requireVerifiedPhone(session: ResolvedSession | null): Promise<ActiveSession> {
    const resolved = this.requireReal(session);
    const account = await this.store.read((client) =>
      client.account.findUniqueOrThrow({ where: { id: resolved.accountId } }),
    );
    if (resolved.kind !== 'FULL' || account.state !== 'ACTIVE')
      throw new IdentityError('FORBIDDEN');
    if (!account.phoneVerifiedAt || !account.phoneE164)
      throw new IdentityError('FORBIDDEN', {
        fields: [{ field: 'phone', code: 'PHONE_NOT_VERIFIED' }],
      });
    return resolved;
  }

  /** @internal shared with OAuthService */
  async event(tx: Tx, accountId: string | null, type: string, ip?: string): Promise<void> {
    await tx.securityEvent.create({
      data: {
        id: uuidv7(),
        accountId,
        type,
        ipHash: ip ? keyedHash(this.config.codePepper, 'ip', ip) : null,
      },
    });
  }

  /** @internal shared with OAuthService */
  async outbox(
    tx: Tx,
    type: string,
    accountId: string,
    payload: Prisma.InputJsonValue,
    correlationId?: string,
  ) {
    await tx.outboxEvent.create({
      data: {
        id: uuidv7(),
        type,
        aggregateId: accountId,
        payload,
        correlationId: correlationId ?? null,
      },
    });
  }

  /** Replaces any live challenge of this purpose and returns the new code (sent after commit). */
  /** @internal shared with OAuthService */
  async newChallenge(
    tx: Tx,
    accountId: string,
    purpose: ChallengePurpose,
    destination: string,
    bindingHash?: Bytes,
  ): Promise<{ code: string; expiresAt: Date }> {
    await tx.verificationChallenge.updateMany({
      where: { accountId, purpose, consumedAt: null, invalidatedAt: null },
      data: { invalidatedAt: new Date() },
    });
    const code = newCode();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + codeLifetime[purpose]);
    await tx.verificationChallenge.create({
      data: {
        id: uuidv7(),
        accountId,
        purpose,
        destinationHash: this.hashDestination(destination),
        codeHash: this.hashCode(purpose, accountId, code),
        bindingHash: bindingHash ?? null,
        sentAt: now,
        expiresAt,
      },
    });
    return { code, expiresAt };
  }

  /**
   * Checks a code atomically under the account lock. Wrong attempts are committed even though
   * the request fails, so the attempt limit holds under concurrency and replays.
   */
  /** @internal shared with OAuthService */
  async checkCode(
    tx: Tx,
    accountId: string,
    purpose: ChallengePurpose,
    code: string,
    bindingHash?: Bytes,
  ): Promise<{ ok: true } | { ok: false; attemptsLeft: number }> {
    const challenge = await tx.verificationChallenge.findFirst({
      where: {
        accountId,
        purpose,
        consumedAt: null,
        invalidatedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { sentAt: 'desc' },
    });
    if (
      !challenge ||
      (bindingHash && (!challenge.bindingHash || !sameHash(challenge.bindingHash, bindingHash)))
    ) {
      return { ok: false, attemptsLeft: 0 };
    }
    if (sameHash(challenge.codeHash, this.hashCode(purpose, accountId, code))) {
      await tx.verificationChallenge.update({
        where: { id: challenge.id },
        data: { consumedAt: new Date() },
      });
      return { ok: true };
    }
    const attempts = challenge.attempts + 1;
    await tx.verificationChallenge.update({
      where: { id: challenge.id },
      data: { attempts, invalidatedAt: attempts >= challenge.maxAttempts ? new Date() : null },
    });
    return { ok: false, attemptsLeft: Math.max(0, challenge.maxAttempts - attempts) };
  }

  /** @internal shared with OAuthService */
  codeFailure(attemptsLeft: number): IdentityError {
    return attemptsLeft > 0
      ? new IdentityError('VALIDATION_FAILED', {
          fields: [{ field: 'code', code: 'CODE_INCORRECT' }],
          attemptsLeft,
        })
      : new IdentityError('STATE_CONFLICT', {
          fields: [{ field: 'code', code: 'CODE_EXPIRED' }],
          attemptsLeft: 0,
        });
  }

  /**
   * Activates the account when every requirement is met (MA-DEC-016) and rotates the
   * restricted session to a full one. Must run under the account lock.
   */
  /** @internal shared with OAuthService */
  async activateIfReady(
    tx: Tx,
    accountId: string,
    current: ResolvedSession | null,
    ctx: RequestContext,
  ) {
    const account = await tx.account.findUniqueOrThrow({ where: { id: accountId } });
    if (account.state !== 'PENDING' || this.requirements(account).length) return null;
    await tx.account.update({
      where: { id: accountId },
      data: { state: 'ACTIVE', activatedAt: new Date(), version: { increment: 1 } },
    });
    await this.outbox(
      tx,
      'identity.account_activated',
      accountId,
      { accountId, activationVersion: account.version + 1 },
      ctx.correlationId,
    );
    await this.event(tx, accountId, 'account_activated', ctx.ip);
    if (current && !current.decoy)
      await this.sessions.revoke(tx, { id: current.id, accountId }, 'rotated');
    return this.sessions.issue(tx, accountId, 'FULL', ctx.userAgent);
  }

  /** @internal shared with OAuthService */
  requireSession(session: ResolvedSession | null): ResolvedSession {
    if (!session) throw new IdentityError('UNAUTHENTICATED');
    return session;
  }

  /** @internal shared with OAuthService */
  requireReal(session: ResolvedSession | null): ActiveSession {
    const resolved = this.requireSession(session);
    if (resolved.decoy) throw new IdentityError('STATE_CONFLICT');
    return resolved;
  }

  private async checkPassword(password: string, field = 'password'): Promise<void> {
    const problem = passwordProblem(password);
    if (problem)
      throw new IdentityError('VALIDATION_FAILED', { fields: [{ field, code: problem }] });
    if (this.config.breachedPasswordCheck && (await this.breached.isBreached(password))) {
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field, code: 'PASSWORD_BREACHED' }],
      });
    }
  }

  // ─── registration and email verification ───────────────────────────────────

  async register(
    input: {
      email: string;
      phone: string;
      password: string;
      consentVersion: number;
      givenName?: string | undefined;
      familyName?: string | undefined;
      intent?: 'USER' | 'OFFICE' | undefined;
    },
    ctx: RequestContext,
  ): Promise<Outcome<{ accountId: string; verificationPending: true }>> {
    const fields: Array<{ field: string; code: string }> = [];
    const email = canonicalEmail(input.email);
    if (!email) fields.push({ field: 'email', code: 'EMAIL_INVALID' });
    const phone = normalizePhone(input.phone);
    if (!phone) fields.push({ field: 'phone', code: 'PHONE_INVALID' });
    if (input.consentVersion !== this.config.consentVersion)
      fields.push({ field: 'consentVersion', code: 'CONSENT_OUTDATED' });
    const problem = passwordProblem(input.password);
    if (problem) fields.push({ field: 'password', code: problem });
    if (fields.length || !email || !phone) throw new IdentityError('VALIDATION_FAILED', { fields });

    await this.limits.consume('anonymousIp', `register:${ctx.ip}`);
    await this.bots.verify(ctx.botToken, ctx.ip);
    await this.checkPassword(input.password);
    // Hash before the transaction, for new and duplicate addresses alike (equal timing).
    const passwordHash = await argonHash(input.password, argon);

    const accountId = uuidv7();
    let created: { session: IssuedSession; code: string } | null = null;
    try {
      created = await this.store.tx(async (tx) => {
        await tx.account.create({
          data: {
            id: accountId,
            emailCanonical: email,
            emailDisplay: input.email.normalize('NFC').trim(),
            phoneE164: phone.e164,
            consentVersion: input.consentVersion,
            consentAt: new Date(),
            givenName: input.givenName ?? null,
            familyName: input.familyName ?? null,
            onboardingIntent: input.intent ?? null,
          },
        });
        await tx.passwordCredential.create({ data: { accountId, hash: passwordHash } });
        await tx.consentRecord.create({
          data: { id: uuidv7(), accountId, version: input.consentVersion, source: 'register' },
        });
        const challenge = await this.newChallenge(tx, accountId, 'EMAIL_VERIFY', email);
        await this.outbox(
          tx,
          'identity.user_registered',
          accountId,
          { accountId },
          ctx.correlationId,
        );
        await this.event(tx, accountId, 'registered', ctx.ip);
        const session = await this.sessions.issue(tx, accountId, 'RESTRICTED', ctx.userAgent);
        return { session, code: challenge.code };
      });
    } catch (error) {
      if (!(error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')) throw error;
    }

    if (created) {
      await this.deliverEmail(emailVerificationMessage(email, created.code));
      return { body: { accountId, verificationPending: true }, session: created.session };
    }

    // The address already has an account. Answer exactly as for a new one and tell the owner.
    try {
      await this.limits.consume('sendDestination', `email:${email}`);
      await this.deliverEmail({
        channel: 'email',
        to: email,
        purpose: 'DUPLICATE_REGISTRATION',
        subject: 'Someone tried to create a Meduzellar account with your email',
        text: 'Someone tried to create a Meduzellar account with this email address. If it was you, sign in or reset your password. Otherwise you can ignore this email.',
      });
    } catch (error) {
      if (!(error instanceof IdentityError && error.code === 'RATE_LIMITED')) throw error;
    }
    const decoy = await this.sessions.issueDecoy();
    return { body: { accountId: uuidv7(), verificationPending: true }, session: decoy };
  }

  async status(session: ResolvedSession | null) {
    const resolved = this.requireSession(session);
    if (resolved.decoy) {
      return {
        accountId: resolved.accountId,
        state: 'PENDING' as const,
        requirements: this.decoyRequirements(),
        emailVerified: false,
        phoneVerified: false,
        providers: [] as string[],
        hasPassword: true,
      };
    }
    const account = await this.store.read((client) =>
      client.account.findUniqueOrThrow({
        where: { id: resolved.accountId },
        include: {
          password: { select: { accountId: true } },
          identities: { select: { provider: true } },
        },
      }),
    );
    return {
      accountId: account.id,
      state: account.state,
      requirements: this.requirements(account),
      // Separate security states: an email code never verifies a phone.
      emailVerified: Boolean(account.emailVerifiedAt),
      phoneVerified: Boolean(account.phoneVerifiedAt),
      providers: account.identities.map((identity) => identity.provider),
      hasPassword: Boolean(account.password),
    };
  }

  async verifyEmail(
    session: ResolvedSession | null,
    code: string,
    token: string | undefined,
    ctx: RequestContext,
  ): Promise<Outcome<null>> {
    const resolved = this.requireSession(session);
    await this.limits.consume('codeChecks', `account:${resolved.accountId}`);
    if (resolved.decoy) throw this.codeFailure(await this.sessions.decoyAttempt(token ?? ''));

    const result = await this.store.tx(async (tx) => {
      await lockAccount(tx, resolved.accountId);
      const account = await tx.account.findUniqueOrThrow({ where: { id: resolved.accountId } });
      if (account.emailVerifiedAt) return { conflict: true as const };
      const check = await this.checkCode(tx, account.id, 'EMAIL_VERIFY', code);
      if (!check.ok) return { check };
      await tx.account.update({
        where: { id: account.id },
        data: { emailVerifiedAt: new Date(), version: { increment: 1 } },
      });
      await this.outbox(
        tx,
        'identity.email_verified',
        account.id,
        { accountId: account.id, verificationVersion: account.version + 1 },
        ctx.correlationId,
      );
      await this.event(tx, account.id, 'email_verified', ctx.ip);
      return { session: await this.activateIfReady(tx, account.id, resolved, ctx) };
    });
    if ('conflict' in result) throw new IdentityError('STATE_CONFLICT');
    if ('check' in result) throw this.codeFailure(result.check.attemptsLeft);
    return { body: null, ...(result.session ? { session: result.session } : {}) };
  }

  /** Cooldown and send limits shared by every code that goes to a person. */
  private async sendAllowance(
    accountId: string,
    purpose: string,
    destination: string,
    ip: string,
  ): Promise<void> {
    const wait = await this.limits.wait('cooldown', `${purpose}:${accountId}`);
    if (wait > 0) throw new IdentityError('RATE_LIMITED', { retryAfter: wait });
    await this.limits.consume('sendAccount', `account:${accountId}`);
    await this.limits.consume('sendDestination', `${purpose}:${destination}`);
    await this.limits.consume('sendIp', `send:${ip}`);
    await this.limits.consume('cooldown', `${purpose}:${accountId}`);
  }

  async resendEmailVerification(session: ResolvedSession | null, ctx: RequestContext) {
    const resolved = this.requireSession(session);
    const nextAllowed = () => new Date(Date.now() + resendCooldownSeconds * 1000);
    if (resolved.decoy) {
      await this.sendAllowance(resolved.accountId, 'email', resolved.accountId, ctx.ip);
      return {
        expiresAt: new Date(Date.now() + codeLifetime.EMAIL_VERIFY),
        resendAvailableAt: nextAllowed(),
      };
    }
    const account = await this.store.read((client) =>
      client.account.findUniqueOrThrow({ where: { id: resolved.accountId } }),
    );
    if (account.emailVerifiedAt) throw new IdentityError('STATE_CONFLICT');
    await this.sendAllowance(account.id, 'email', account.emailCanonical, ctx.ip);
    const challenge = await this.store.tx(async (tx) => {
      await lockAccount(tx, account.id);
      return this.newChallenge(tx, account.id, 'EMAIL_VERIFY', account.emailCanonical);
    });
    await this.deliverEmail(emailVerificationMessage(account.emailCanonical, challenge.code), true);
    return { expiresAt: challenge.expiresAt, resendAvailableAt: nextAllowed() };
  }

  /**
   * Sends the email code when the person reaches the code step without a usable one (social
   * sign-up). Normal send limits apply; when throttled the person can still use "Resend code".
   */
  private async sendFirstEmailCode(accountId: string, ctx: RequestContext): Promise<void> {
    const live = () => ({
      accountId,
      purpose: 'EMAIL_VERIFY' as const,
      consumedAt: null,
      invalidatedAt: null,
      expiresAt: { gt: new Date() },
    });
    const existing = await this.store.read((client) =>
      client.verificationChallenge.findFirst({ where: live(), select: { id: true } }),
    );
    if (existing) return;
    const account = await this.store.read((client) =>
      client.account.findUniqueOrThrow({ where: { id: accountId } }),
    );
    if (account.emailVerifiedAt) return;
    try {
      await this.sendAllowance(account.id, 'email', account.emailCanonical, ctx.ip);
    } catch (error) {
      if (error instanceof IdentityError && error.code === 'RATE_LIMITED') return;
      throw error;
    }
    const challenge = await this.store.tx(async (tx) => {
      await lockAccount(tx, account.id);
      // A concurrent request may have sent one meanwhile.
      if (await tx.verificationChallenge.findFirst({ where: live(), select: { id: true } }))
        return null;
      return this.newChallenge(tx, account.id, 'EMAIL_VERIFY', account.emailCanonical);
    });
    if (challenge)
      await this.deliverEmail(emailVerificationMessage(account.emailCanonical, challenge.code));
  }

  // ─── account completion and phone verification ─────────────────────────────

  async completeAccount(
    session: ResolvedSession | null,
    input: {
      phone?: string | undefined;
      consentVersion: number;
      givenName?: string | undefined;
      familyName?: string | undefined;
      intent?: 'USER' | 'OFFICE' | undefined;
    },
    ctx: RequestContext,
  ): Promise<Outcome<{ requirements: Requirement[] }>> {
    const resolved = this.requireSession(session);
    if (input.consentVersion !== this.config.consentVersion) {
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'consentVersion', code: 'CONSENT_OUTDATED' }],
      });
    }
    const phone = input.phone === undefined ? undefined : normalizePhone(input.phone);
    if (phone === null)
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'phone', code: 'PHONE_INVALID' }],
      });
    if (resolved.decoy) return { body: { requirements: this.decoyRequirements() } };

    const result = await this.store.tx(async (tx) => {
      await lockAccount(tx, resolved.accountId);
      const account = await tx.account.findUniqueOrThrow({ where: { id: resolved.accountId } });
      if (account.state !== 'PENDING') return { conflict: true as const };
      if (!account.phoneE164 && !phone) return { missingPhone: true as const };
      const phoneChanged = phone && phone.e164 !== account.phoneE164;
      if (phoneChanged && account.phoneVerifiedAt) return { conflict: true as const };
      const updated = await tx.account.update({
        where: { id: account.id },
        data: {
          ...(phoneChanged ? { phoneE164: phone.e164, phoneVerifiedAt: null } : {}),
          consentVersion: input.consentVersion,
          consentAt: new Date(),
          ...(input.givenName !== undefined ? { givenName: input.givenName } : {}),
          ...(input.familyName !== undefined ? { familyName: input.familyName } : {}),
          ...(input.intent !== undefined ? { onboardingIntent: input.intent } : {}),
          version: { increment: 1 },
        },
      });
      if (phoneChanged) {
        await tx.verificationChallenge.updateMany({
          where: {
            accountId: account.id,
            purpose: 'PHONE_VERIFY',
            consumedAt: null,
            invalidatedAt: null,
          },
          data: { invalidatedAt: new Date() },
        });
      }
      if (account.consentVersion !== input.consentVersion) {
        await tx.consentRecord.create({
          data: {
            id: uuidv7(),
            accountId: account.id,
            version: input.consentVersion,
            source: 'completion',
          },
        });
      }
      const session = await this.activateIfReady(tx, account.id, resolved, ctx);
      return { requirements: this.requirements(updated), session };
    });
    if ('conflict' in result) throw new IdentityError('STATE_CONFLICT');
    if ('missingPhone' in result)
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'phone', code: 'PHONE_REQUIRED' }],
      });
    if (!result.session && result.requirements.includes('email_verification'))
      await this.sendFirstEmailCode(resolved.accountId, ctx);
    return {
      body: { requirements: result.session ? [] : result.requirements },
      ...(result.session ? { session: result.session } : {}),
    };
  }

  async startPhoneVerification(session: ResolvedSession | null, ctx: RequestContext) {
    const resolved = this.requireSession(session);
    const response = () => ({
      expiresAt: new Date(Date.now() + codeLifetime.PHONE_VERIFY),
      resendAvailableAt: new Date(Date.now() + resendCooldownSeconds * 1000),
    });
    if (resolved.decoy) {
      // Decoys never had an email code delivered, so they stop where a real pending account would.
      throw new IdentityError('STATE_CONFLICT', {
        fields: [{ field: 'email', code: 'EMAIL_NOT_VERIFIED' }],
      });
    }
    const account = await this.store.read((client) =>
      client.account.findUniqueOrThrow({ where: { id: resolved.accountId } }),
    );
    // Abuse control: an SMS is only ever sent for an account that has proven its email.
    if (!account.emailVerifiedAt)
      throw new IdentityError('STATE_CONFLICT', {
        fields: [{ field: 'email', code: 'EMAIL_NOT_VERIFIED' }],
      });
    if (!account.phoneE164)
      throw new IdentityError('STATE_CONFLICT', {
        fields: [{ field: 'phone', code: 'PHONE_REQUIRED' }],
      });
    if (account.phoneVerifiedAt) throw new IdentityError('STATE_CONFLICT');
    const phone = normalizePhone(account.phoneE164);
    if (!phone?.mobile || !this.config.smsCountryAllowlist.has(phone.country)) {
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'phone', code: 'PHONE_NOT_SUPPORTED' }],
      });
    }
    await this.bots.verify(ctx.botToken, ctx.ip);
    await this.sendAllowance(account.id, 'phone', phone.e164, ctx.ip);
    await this.limits.consume('phoneDaily', `phone:${phone.e164}`);
    await this.limits.consume('smsGlobalDaily', 'global');

    const { challenge, taken } = await this.store.tx(async (tx) => {
      await lockAccount(tx, account.id);
      const owner = await tx.verifiedPhone.findUnique({ where: { phoneE164: phone.e164 } });
      return {
        challenge: await this.newChallenge(tx, account.id, 'PHONE_VERIFY', phone.e164),
        taken: Boolean(owner && owner.accountId !== account.id),
      };
    });
    // A number verified by another identity gets no SMS, and the answer is identical (no enumeration, no cost).
    if (!taken) {
      await this.sms.send({
        channel: 'sms',
        to: phone.e164,
        purpose: 'PHONE_VERIFY',
        text: `Meduzellar code: ${challenge.code}. Expires in 10 minutes. Do not share it.`,
      });
    }
    return response();
  }

  async verifyPhone(
    session: ResolvedSession | null,
    code: string,
    ctx: RequestContext,
  ): Promise<Outcome<null>> {
    const resolved = this.requireReal(session);
    await this.limits.consume('codeChecks', `account:${resolved.accountId}`);
    const result = await this.store
      .tx(async (tx) => {
        await lockAccount(tx, resolved.accountId);
        const account = await tx.account.findUniqueOrThrow({ where: { id: resolved.accountId } });
        if (!account.phoneE164 || account.phoneVerifiedAt) return { conflict: true as const };
        const check = await this.checkCode(tx, account.id, 'PHONE_VERIFY', code);
        if (!check.ok) return { check };
        const owner = await tx.verifiedPhone.findUnique({
          where: { phoneE164: account.phoneE164 },
        });
        if (owner && owner.accountId !== account.id) return { unavailable: true as const };
        await tx.verifiedPhone.create({
          data: { phoneE164: account.phoneE164, accountId: account.id },
        });
        await tx.account.update({
          where: { id: account.id },
          data: { phoneVerifiedAt: new Date(), version: { increment: 1 } },
        });
        await this.outbox(
          tx,
          'identity.phone_verified',
          account.id,
          { accountId: account.id, verificationVersion: account.version + 1 },
          ctx.correlationId,
        );
        await this.event(tx, account.id, 'phone_verified', ctx.ip);
        return { session: await this.activateIfReady(tx, account.id, resolved, ctx) };
      })
      .catch((error) => {
        // Two accounts verifying the same number at once: the database keeps exactly one.
        if (error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')
          return { unavailable: true as const };
        throw error;
      });
    if ('conflict' in result) throw new IdentityError('STATE_CONFLICT');
    if ('unavailable' in result)
      throw new IdentityError('STATE_CONFLICT', {
        fields: [{ field: 'phone', code: 'PHONE_UNAVAILABLE' }],
      });
    if ('check' in result) throw this.codeFailure(result.check.attemptsLeft);
    return { body: null, ...(result.session ? { session: result.session } : {}) };
  }

  // ─── sign-in and sessions ──────────────────────────────────────────────────

  async signIn(
    input: { email: string; password: string },
    current: ResolvedSession | null,
    ctx: RequestContext,
  ): Promise<Outcome<{ sessionId: string; expiresAt: Date }>> {
    await this.limits.consume('signInIp', `signin:${ctx.ip}`);
    const email = canonicalEmail(input.email) ?? `invalid:${input.email.slice(0, 64)}`;
    await this.limits.consume('signInAccount', `signin:${email}`);

    const account = await this.store.read((client) =>
      client.account.findUnique({ where: { emailCanonical: email }, include: { password: true } }),
    );
    const stored = account?.password?.hash ?? (await this.dummyHash);
    const valid =
      (await argonVerify(stored, input.password.slice(0, 512))) && Boolean(account?.password);
    if (!account || !valid || account.state === 'LOCKED' || account.state === 'SUSPENDED') {
      if (account)
        await this.store.tx((tx) => this.event(tx, account.id, 'sign_in_failed', ctx.ip));
      throw new IdentityError('UNAUTHENTICATED', {
        fields: [{ field: 'credentials', code: 'INVALID_CREDENTIALS' }],
      });
    }
    await this.limits.reset('signInAccount', `signin:${email}`);
    const session = await this.store.tx(async (tx) => {
      // Rotation: whatever session the browser presented is replaced (fixation defence).
      if (current && !current.decoy)
        await this.sessions.revoke(tx, { id: current.id, accountId: current.accountId }, 'rotated');
      await this.event(tx, account.id, 'signed_in', ctx.ip);
      return this.sessions.issue(
        tx,
        account.id,
        account.state === 'ACTIVE' ? 'FULL' : 'RESTRICTED',
        ctx.userAgent,
      );
    });
    return { body: { sessionId: session.id, expiresAt: session.expiresAt }, session };
  }

  async listSessions(session: ResolvedSession | null) {
    const resolved = this.requireReal(session);
    const items = await this.store.read((client) =>
      client.session.findMany({
        where: {
          accountId: resolved.accountId,
          revokedAt: null,
          idleExpiresAt: { gt: new Date() },
          absoluteExpiresAt: { gt: new Date() },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 50,
        select: { id: true, createdAt: true, lastUsedAt: true, deviceLabel: true },
      }),
    );
    return {
      items: items.map((item) => ({
        sessionId: item.id,
        createdAt: item.createdAt,
        lastUsedAt: item.lastUsedAt,
        device: item.deviceLabel,
        current: item.id === resolved.id,
      })),
      nextCursor: null,
    };
  }

  /** Revokes one of the caller's own sessions; foreign or unknown IDs look identical (204). */
  async revokeSession(
    session: ResolvedSession | null,
    id: string,
    ctx: RequestContext,
  ): Promise<Outcome<null>> {
    const resolved = this.requireSession(session);
    if (resolved.decoy) return { body: null, session: null };
    await this.store.tx(async (tx) => {
      const count = await this.sessions.revoke(
        tx,
        { id, accountId: resolved.accountId },
        'signed_out',
      );
      if (count) {
        await this.outbox(
          tx,
          'identity.session_revoked',
          resolved.accountId,
          { accountId: resolved.accountId, sessionId: id },
          ctx.correlationId,
        );
      }
    });
    return { body: null, ...(id === resolved.id ? { session: null } : {}) };
  }

  // ─── recovery ──────────────────────────────────────────────────────────────

  /** Always 202 and always a fresh browser binding, whether or not the address has an account. */
  async startRecovery(input: { email: string }, ctx: RequestContext): Promise<Outcome<null>> {
    await this.limits.consume('anonymousIp', `recovery:${ctx.ip}`);
    await this.bots.verify(ctx.botToken, ctx.ip);
    const binding = newToken();
    const email = canonicalEmail(input.email);
    const account = email
      ? await this.store.read((client) =>
          client.account.findUnique({ where: { emailCanonical: email } }),
        )
      : null;
    if (account && account.state !== 'SUSPENDED') {
      try {
        await this.limits.consume('sendDestination', `recovery:${account.emailCanonical}`);
        const challenge = await this.store.tx(async (tx) => {
          await lockAccount(tx, account.id);
          await this.event(tx, account.id, 'recovery_requested', ctx.ip);
          return this.newChallenge(
            tx,
            account.id,
            'RECOVERY',
            account.emailCanonical,
            sha256(binding),
          );
        });
        await this.deliverEmail({
          channel: 'email',
          to: account.emailCanonical,
          purpose: 'RECOVERY',
          subject: 'Reset your Meduzellar password',
          text: `Your Meduzellar password reset code is ${challenge.code}. It expires in 15 minutes. If you did not ask to reset your password, ignore this email; your password has not changed.`,
        });
      } catch (error) {
        // Throttled destinations get the same public answer.
        if (!(error instanceof IdentityError && error.code === 'RATE_LIMITED')) throw error;
      }
    }
    return { body: null, bindings: [{ name: 'recovery', token: binding }] };
  }

  async completeRecovery(
    input: { challenge: string; newPassword: string },
    bindingToken: string | undefined,
    ctx: RequestContext,
  ): Promise<Outcome<null>> {
    if (!bindingToken || bindingToken.length !== 43)
      throw new IdentityError('STATE_CONFLICT', {
        fields: [{ field: 'challenge', code: 'CODE_EXPIRED' }],
      });
    await this.limits.consume('codeChecks', `recovery:${bindingToken}`);
    await this.checkPassword(input.newPassword, 'newPassword');
    const binding = sha256(bindingToken);
    const target = await this.store.read((client) =>
      client.verificationChallenge.findFirst({
        where: {
          bindingHash: binding,
          purpose: 'RECOVERY',
          consumedAt: null,
          invalidatedAt: null,
          expiresAt: { gt: new Date() },
        },
        select: { accountId: true },
      }),
    );
    if (!target) throw this.codeFailure(0);
    const passwordHash = await argonHash(input.newPassword, argon);
    const result = await this.store.tx(async (tx) => {
      await lockAccount(tx, target.accountId);
      const check = await this.checkCode(
        tx,
        target.accountId,
        'RECOVERY',
        input.challenge,
        binding,
      );
      if (!check.ok) return { check };
      const existed = await tx.passwordCredential.findUnique({
        where: { accountId: target.accountId },
      });
      await tx.passwordCredential.upsert({
        where: { accountId: target.accountId },
        create: { accountId: target.accountId, hash: passwordHash },
        update: { hash: passwordHash, changedAt: new Date() },
      });
      await this.sessions.revoke(tx, { accountId: target.accountId }, 'password_reset');
      await this.outbox(
        tx,
        'identity.credential_changed',
        target.accountId,
        { accountId: target.accountId, kind: existed ? 'password_reset' : 'password_set' },
        ctx.correlationId,
      );
      await this.outbox(
        tx,
        'identity.session_revoked',
        target.accountId,
        { accountId: target.accountId, sessionId: null },
        ctx.correlationId,
      );
      await this.event(tx, target.accountId, 'password_reset', ctx.ip);
      return {
        email: (await tx.account.findUniqueOrThrow({ where: { id: target.accountId } }))
          .emailCanonical,
      };
    });
    if ('check' in result) throw this.codeFailure(result.check.attemptsLeft);
    await this.deliverEmail({
      channel: 'email',
      to: result.email,
      purpose: 'SECURITY_NOTICE',
      subject: 'Your Meduzellar password was changed',
      text: 'Your Meduzellar password was just changed and all devices were signed out. If this was not you, reset your password now.',
    });
    return { body: null, session: null, bindings: [{ name: 'recovery', token: null }] };
  }
}
