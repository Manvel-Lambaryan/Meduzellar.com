import { Logger } from '@nestjs/common';
import { hash as argonHash, verify as argonVerify } from '@node-rs/argon2';
import type { Account } from '../generated/prisma/client.js';
import { failureName } from '../logger.js';
import type { MessageSender } from '../notifications/messaging.js';
import { OwnerDatabaseError } from '../owner-database.service.js';
import { AccountActivation, type Requirement } from './activation.js';
import { IdentityAudit } from './audit.js';
import { codeLifetime, VerificationCodes } from './challenges.js';
import { newToken, sha256, uuidv7 } from './crypto.js';
import { deliver } from './delivery.js';
import { identityEmails } from './emails.js';
import { IdentityError } from './errors.js';
import type { IdentityConfig } from './identity.config.js';
import type { BotCheck, BreachedPasswords, RateLimits } from './protection.js';
import { canonicalEmail, normalizePhone, passwordProblem, type PhoneResult } from './rules.js';
import {
  blockedStates,
  type ActiveSession,
  type IssuedSession,
  type ResolvedSession,
  type Sessions,
} from './sessions.js';
import { lockAccount, type IdentityStore, type Tx } from './store.js';

/** Argon2id parameters (OWASP minimum m=19 MiB, t=2, p=1); retune on production hardware. */
const argon = { algorithm: 2, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

const resendCooldownSeconds = 60;

export type { Requirement };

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
  private readonly codes: VerificationCodes;
  private readonly audit: IdentityAudit;
  private readonly activation: AccountActivation;
  private readonly log = new Logger('Identity');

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
    this.codes = new VerificationCodes(config.codePepper);
    this.audit = new IdentityAudit(config.codePepper);
    this.activation = new AccountActivation(config, sessions, this.audit);
  }

  // ─── helpers ───────────────────────────────────────────────────────────────

  /** A number we can send a verification SMS to: mobile and in the country allowlist. */
  private smsCapable(phone: PhoneResult): boolean {
    return (
      this.config.phoneVerification &&
      phone.mobile &&
      this.config.smsCountryAllowlist.has(phone.country)
    );
  }

  /**
   * Normalizes a phone the person gave. With SMS on it must be a number we can text (refused
   * now, not after the email step). Without SMS (owner decision 2026-12-06) any valid number
   * is kept, unverified, for the profile; it never counts as verified.
   */
  private optionalPhone(raw: string | undefined): PhoneResult | undefined {
    if (raw === undefined || raw.trim() === '') return undefined;
    const phone = normalizePhone(raw);
    if (!phone)
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'phone', code: 'PHONE_INVALID' }],
      });
    if (this.config.phoneVerification && !this.smsCapable(phone))
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'phone', code: 'PHONE_NOT_SUPPORTED' }],
      });
    return phone;
  }

  requirements(account: Account): Requirement[] {
    return this.activation.requirements(account);
  }

  /** Activates when every requirement is met; must run under the account lock. */
  private activateIfReady(
    tx: Tx,
    accountId: string,
    current: ResolvedSession | null,
    ctx: RequestContext,
  ) {
    return this.activation.activateIfReady(tx, accountId, current, ctx);
  }

  private requireSession(session: ResolvedSession | null): ResolvedSession {
    if (!session) throw new IdentityError('UNAUTHENTICATED');
    return session;
  }

  private requireReal(session: ResolvedSession | null): ActiveSession {
    const resolved = this.requireSession(session);
    if (resolved.decoy) throw new IdentityError('STATE_CONFLICT');
    return resolved;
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
      phone?: string | undefined;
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
    let phone: PhoneResult | undefined;
    try {
      phone = this.optionalPhone(input.phone);
    } catch (error) {
      if (!(error instanceof IdentityError)) throw error;
      fields.push(...(error.detail.fields ?? []));
    }
    if (this.config.phoneRequired && !input.phone?.trim())
      fields.push({ field: 'phone', code: 'PHONE_REQUIRED' });
    if (input.consentVersion !== this.config.consentVersion)
      fields.push({ field: 'consentVersion', code: 'CONSENT_OUTDATED' });
    const problem = passwordProblem(input.password);
    if (problem) fields.push({ field: 'password', code: problem });
    if (fields.length || !email) throw new IdentityError('VALIDATION_FAILED', { fields });

    await this.limits.consume('anonymousIp', `register:${ctx.ip}`);
    await this.bots.verify(ctx.botToken, ctx.ip, 'register');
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
            phoneE164: phone?.e164 ?? null,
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
        const challenge = await this.codes.newChallenge(tx, accountId, 'EMAIL_VERIFY', email);
        await this.audit.outbox(
          tx,
          'identity.user_registered',
          accountId,
          { accountId },
          ctx.correlationId,
        );
        await this.audit.event(tx, accountId, 'registered', ctx.ip);
        const session = await this.sessions.issue(tx, accountId, 'RESTRICTED', ctx.userAgent);
        return { session, code: challenge.code };
      });
    } catch (error) {
      if (!(error instanceof OwnerDatabaseError && error.kind === 'CONFLICT')) throw error;
    }

    if (created) {
      // The account exists either way; if this send fails, the person resends from the next step.
      await deliver(this.email, {
        channel: 'email',
        to: email,
        purpose: 'EMAIL_VERIFY',
        ...identityEmails.verification(created.code, true),
      });
      return { body: { accountId, verificationPending: true }, session: created.session };
    }

    // The address already has an account. Answer exactly as for a new one and tell the owner.
    try {
      await this.limits.consume('sendDestination', `email:${email}`);
      await deliver(this.email, {
        channel: 'email',
        to: email,
        purpose: 'DUPLICATE_REGISTRATION',
        ...identityEmails.duplicateRegistration(this.config.publicOrigin),
      });
    } catch (error) {
      if (!(error instanceof IdentityError && error.code === 'RATE_LIMITED')) throw error;
    }
    const decoy = await this.sessions.issueDecoy();
    return { body: { accountId: decoy.accountId, verificationPending: true }, session: decoy };
  }

  async status(session: ResolvedSession | null) {
    const resolved = this.requireSession(session);
    if (resolved.decoy) {
      return {
        accountId: resolved.accountId,
        state: 'PENDING' as const,
        requirements: ['email_verification'] as Requirement[],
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

  /**
   * The caller's own name and account type, for their account menu (MA-DEC-028). Only a FULL
   * session of an ACTIVE account: a pending account and a decoy get the same 403, so the
   * answer never tells a decoy from a real registration. Never another account, never email
   * or phone. `accountType` comes from the onboarding choice and is a label, not a role.
   */
  async ownProfile(session: ResolvedSession | null): Promise<{
    givenName: string | null;
    familyName: string | null;
    displayName: string | null;
    accountType: 'PERSONAL' | 'ORGANIZATION' | null;
  }> {
    const resolved = this.requireSession(session);
    if (resolved.decoy || resolved.kind !== 'FULL') throw new IdentityError('FORBIDDEN');
    const account = await this.store.read((client) =>
      client.account.findUniqueOrThrow({
        where: { id: resolved.accountId },
        select: { state: true, givenName: true, familyName: true, onboardingIntent: true },
      }),
    );
    if (account.state !== 'ACTIVE') throw new IdentityError('FORBIDDEN');
    const displayName =
      [account.givenName, account.familyName]
        .map((part) => part?.trim())
        .filter(Boolean)
        .join(' ') || null;
    return {
      givenName: account.givenName,
      familyName: account.familyName,
      displayName,
      accountType:
        account.onboardingIntent === 'OFFICE'
          ? 'ORGANIZATION'
          : account.onboardingIntent === 'USER'
            ? 'PERSONAL'
            : null,
    };
  }

  async verifyEmail(
    session: ResolvedSession | null,
    code: string,
    ctx: RequestContext,
  ): Promise<Outcome<null>> {
    const resolved = this.requireSession(session);
    await this.limits.consume('codeChecks', `account:${resolved.accountId}`);
    if (resolved.decoy) throw this.codes.codeFailure(await this.sessions.decoyAttempt(resolved));

    const result = await this.store.tx(async (tx) => {
      await lockAccount(tx, resolved.accountId);
      const account = await tx.account.findUniqueOrThrow({ where: { id: resolved.accountId } });
      if (account.emailVerifiedAt) return { conflict: true as const };
      const check = await this.codes.checkCode(tx, account.id, 'EMAIL_VERIFY', code);
      if (!check.ok) return { check };
      await tx.account.update({
        where: { id: account.id },
        data: { emailVerifiedAt: new Date(), version: { increment: 1 } },
      });
      await this.audit.outbox(
        tx,
        'identity.email_verified',
        account.id,
        { accountId: account.id, verificationVersion: account.version + 1 },
        ctx.correlationId,
      );
      await this.audit.event(tx, account.id, 'email_verified', ctx.ip);
      return { session: await this.activateIfReady(tx, account.id, resolved, ctx) };
    });
    if ('conflict' in result) throw new IdentityError('STATE_CONFLICT');
    if ('check' in result) throw this.codes.codeFailure(result.check.attemptsLeft);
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
      await this.sessions.resetDecoyAttempts(resolved);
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
      return this.codes.newChallenge(tx, account.id, 'EMAIL_VERIFY', account.emailCanonical);
    });
    const sent = await deliver(this.email, {
      channel: 'email',
      to: account.emailCanonical,
      purpose: 'EMAIL_VERIFY',
      ...identityEmails.verification(challenge.code, false),
    });
    // An explicit resend that did not go out is a retryable outage, not a silent success.
    if (!sent) throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    return { expiresAt: challenge.expiresAt, resendAvailableAt: nextAllowed() };
  }

  // ─── account completion and phone verification ─────────────────────────────

  /** Records the User/Office choice of an active account that has none. Set once. */
  async chooseIntent(
    session: ResolvedSession | null,
    intent: 'USER' | 'OFFICE',
  ): Promise<Outcome<null>> {
    const resolved = this.requireSession(session);
    if (resolved.decoy || resolved.kind !== 'FULL') throw new IdentityError('FORBIDDEN');
    const accepted = await this.store.tx(async (tx) => {
      await lockAccount(tx, resolved.accountId);
      const account = await tx.account.findUniqueOrThrow({ where: { id: resolved.accountId } });
      if (account.state !== 'ACTIVE') return false;
      if (account.onboardingIntent !== null) return account.onboardingIntent === intent;
      await tx.account.update({
        where: { id: account.id },
        data: { onboardingIntent: intent, version: { increment: 1 } },
      });
      return true;
    });
    if (!accepted) throw new IdentityError('STATE_CONFLICT');
    return { body: null };
  }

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
    const phone = this.optionalPhone(input.phone);
    if (resolved.decoy) return { body: { requirements: ['email_verification'] } };

    const result = await this.store.tx(async (tx) => {
      await lockAccount(tx, resolved.accountId);
      const account = await tx.account.findUniqueOrThrow({ where: { id: resolved.accountId } });
      // ACTIVE accounts come here only to accept a new Terms version (or edit their names);
      // a verified phone cannot change below, so activation rules still hold.
      if (blockedStates.has(account.state)) return { conflict: true as const };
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
          // The User/Office choice is fixed once an account is active (owner 2026-12-08).
          ...(input.intent !== undefined &&
          !(account.state === 'ACTIVE' && account.onboardingIntent !== null)
            ? { onboardingIntent: input.intent }
            : {}),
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
    // Still checked here: the allowlist may have changed since registration.
    if (!phone || !this.smsCapable(phone)) {
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'phone', code: 'PHONE_NOT_SUPPORTED' }],
      });
    }
    await this.bots.verify(ctx.botToken, ctx.ip, 'phone');
    await this.sendAllowance(account.id, 'phone', phone.e164, ctx.ip);
    await this.limits.consume('phoneDaily', `phone:${phone.e164}`);
    await this.limits.consume('smsGlobalDaily', 'global');

    const { challenge, taken } = await this.store.tx(async (tx) => {
      await lockAccount(tx, account.id);
      const owner = await tx.verifiedPhone.findUnique({ where: { phoneE164: phone.e164 } });
      return {
        challenge: await this.codes.newChallenge(tx, account.id, 'PHONE_VERIFY', phone.e164),
        taken: Boolean(owner && owner.accountId !== account.id),
      };
    });
    // The API answer is identical either way (no enumeration). Whoever holds the phone learns
    // why no code came: a number verified by another account gets a notice instead of a code,
    // under the same per-number, daily and global SMS limits as a code.
    const sent = await deliver(
      this.sms,
      taken
        ? {
            channel: 'sms',
            to: phone.e164,
            purpose: 'PHONE_TAKEN_NOTICE',
            text: 'This number is already confirmed on another Meduzellar account, so it cannot be added again. Use a different number, or sign in to the account that has it.',
          }
        : {
            channel: 'sms',
            to: phone.e164,
            purpose: 'PHONE_VERIFY',
            text: `Meduzellar code: ${challenge.code}. Expires in 10 minutes. Do not share it.`,
          },
    );
    if (!sent) throw new IdentityError('DEPENDENCY_UNAVAILABLE');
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
        const check = await this.codes.checkCode(tx, account.id, 'PHONE_VERIFY', code);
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
        await this.audit.outbox(
          tx,
          'identity.phone_verified',
          account.id,
          { accountId: account.id, verificationVersion: account.version + 1 },
          ctx.correlationId,
        );
        await this.audit.event(tx, account.id, 'phone_verified', ctx.ip);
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
    if ('check' in result) throw this.codes.codeFailure(result.check.attemptsLeft);
    return { body: null, ...(result.session ? { session: result.session } : {}) };
  }

  // ─── sign-in and sessions ──────────────────────────────────────────────────

  async signIn(
    input: { email: string; password: string },
    current: ResolvedSession | null,
    ctx: RequestContext,
  ): Promise<Outcome<{ sessionId: string; expiresAt: Date }>> {
    const email = canonicalEmail(input.email) ?? `invalid:${input.email.slice(0, 64)}`;
    const ipKey = `signin:${ctx.ip}`;
    const pairKey = `signin:${email}:${ctx.ip}`;
    const accountKey = `signin:${email}`;
    // Points are taken before the (expensive) hash check, so parallel guesses are counted too.
    await this.limits.consume('signInIp', ipKey);
    await this.limits.consume('signInAccountIp', pairKey);
    await this.limits.consume('signInAccount', accountKey);

    const account = await this.store.read((client) =>
      client.account.findUnique({ where: { emailCanonical: email }, include: { password: true } }),
    );
    const stored = account?.password?.hash ?? (await this.dummyHash);
    const valid =
      (await argonVerify(stored, input.password.slice(0, 512))) && Boolean(account?.password);
    if (!account || !valid) {
      if (account)
        await this.store.tx((tx) => this.audit.event(tx, account.id, 'sign_in_failed', ctx.ip));
      throw new IdentityError('UNAUTHENTICATED', {
        fields: [{ field: 'credentials', code: 'INVALID_CREDENTIALS' }],
      });
    }
    // The password is proven, so saying why access is refused reveals nothing new.
    if (blockedStates.has(account.state)) {
      await this.store.tx((tx) => this.audit.event(tx, account.id, 'sign_in_blocked', ctx.ip));
      throw new IdentityError('FORBIDDEN', {
        fields: [{ field: 'account', code: 'ACCOUNT_UNAVAILABLE' }],
      });
    }
    await this.limits.reward('signInIp', ipKey);
    await this.limits.reset('signInAccountIp', pairKey);
    await this.limits.reset('signInAccount', accountKey);
    const session = await this.store.tx(async (tx) => {
      // Rotation: whatever session the browser presented is replaced (fixation defence).
      if (current && !current.decoy)
        await this.sessions.revoke(tx, { id: current.id, accountId: current.accountId }, 'rotated');
      await this.audit.event(tx, account.id, 'signed_in', ctx.ip);
      // Activates an account whose requirements are already met (see AccountActivation).
      return this.activation.signInSession(tx, account.id, ctx);
    });
    if (!account.emailVerifiedAt) await this.sendEmailCodeIfNoneLive(account.id, ctx);
    else await this.signInAlert(account.id, account.emailCanonical, ctx);
    return { body: { sessionId: session.id, expiresAt: session.expiresAt }, session };
  }

  /**
   * Signing in to an account whose email is not verified leads to the code step. The code sent
   * at registration lasts 15 minutes, so a later sign-in sends a fresh one unless a usable code
   * already exists. Send limits apply; when throttled or undelivered the sign-in still succeeds
   * and the person can use "Resend code".
   */
  private async sendEmailCodeIfNoneLive(accountId: string, ctx: RequestContext): Promise<void> {
    const live = {
      accountId,
      purpose: 'EMAIL_VERIFY' as const,
      consumedAt: null,
      invalidatedAt: null,
      expiresAt: { gt: new Date() },
    };
    const existing = await this.store.read((client) =>
      client.verificationChallenge.findFirst({ where: live, select: { id: true } }),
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
      if (await tx.verificationChallenge.findFirst({ where: live, select: { id: true } }))
        return null;
      return this.codes.newChallenge(tx, account.id, 'EMAIL_VERIFY', account.emailCanonical);
    });
    if (!challenge) return;
    await deliver(this.email, {
      channel: 'email',
      to: account.emailCanonical,
      purpose: 'EMAIL_VERIFY',
      ...identityEmails.verification(challenge.code, false),
    });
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

  /**
   * Revokes one of the caller's own sessions; foreign or unknown IDs look identical (204) and
   * report `revoked: false`.
   */
  async revokeSession(
    session: ResolvedSession | null,
    id: string,
    ctx: RequestContext,
  ): Promise<Outcome<null> & { revoked: boolean }> {
    const resolved = this.requireSession(session);
    if (resolved.decoy) return { body: null, session: null, revoked: false };
    const revoked = await this.store.tx(async (tx) => {
      const count = await this.sessions.revoke(
        tx,
        { id, accountId: resolved.accountId },
        'signed_out',
      );
      if (count) {
        await this.audit.outbox(
          tx,
          'identity.session_revoked',
          resolved.accountId,
          { accountId: resolved.accountId, sessionId: id },
          ctx.correlationId,
        );
      }
      return count > 0;
    });
    // `revoked` is true only when this caller's own live session was ended here: other modules
    // (Messenger's sockets) act on it, never on an id the caller does not own.
    return { body: null, revoked, ...(id === resolved.id ? { session: null } : {}) };
  }

  // ─── recovery ──────────────────────────────────────────────────────────────

  /** Always 202 and always a fresh browser binding, whether or not the address has an account. */
  async startRecovery(input: { email: string }, ctx: RequestContext): Promise<Outcome<null>> {
    await this.limits.consume('anonymousIp', `recovery:${ctx.ip}`);
    await this.bots.verify(ctx.botToken, ctx.ip, 'recovery');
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
          await this.audit.event(tx, account.id, 'recovery_requested', ctx.ip);
          return this.codes.newChallenge(
            tx,
            account.id,
            'RECOVERY',
            account.emailCanonical,
            sha256(binding),
          );
        });
        await deliver(this.email, {
          channel: 'email',
          to: account.emailCanonical,
          purpose: 'RECOVERY',
          ...identityEmails.recovery(challenge.code),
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
  ): Promise<Outcome<{ signedIn: boolean }>> {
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
    if (!target) throw this.codes.codeFailure(0);
    const passwordHash = await argonHash(input.newPassword, argon);
    const result = await this.store.tx(async (tx) => {
      await lockAccount(tx, target.accountId);
      const check = await this.codes.checkCode(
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
      await this.audit.outbox(
        tx,
        'identity.credential_changed',
        target.accountId,
        { accountId: target.accountId, kind: existed ? 'password_reset' : 'password_set' },
        ctx.correlationId,
      );
      await this.audit.outbox(
        tx,
        'identity.session_revoked',
        target.accountId,
        { accountId: target.accountId, sessionId: null },
        ctx.correlationId,
      );
      await this.audit.event(tx, target.accountId, 'password_reset', ctx.ip);
      const account = await tx.account.findUniqueOrThrow({ where: { id: target.accountId } });
      // The code reached this inbox, which proves the address: a pending account no longer
      // needs a separate email verification (this is also how an address's real owner takes
      // back an account someone else registered with it but never verified).
      if (!account.emailVerifiedAt) {
        await tx.account.update({
          where: { id: account.id },
          data: { emailVerifiedAt: new Date(), version: { increment: 1 } },
        });
        await this.audit.outbox(
          tx,
          'identity.email_verified',
          account.id,
          { accountId: account.id, verificationVersion: account.version + 1 },
          ctx.correlationId,
        );
        await this.audit.event(tx, account.id, 'email_verified', ctx.ip);
      }
      // Sign this browser in (it holds the binding and the code): every other device was
      // signed out above. A blocked account gets no session.
      const activated = await this.activateIfReady(tx, account.id, null, ctx);
      const session =
        activated ??
        (blockedStates.has(account.state)
          ? null
          : await this.sessions.issue(
              tx,
              account.id,
              account.state === 'ACTIVE' ? 'FULL' : 'RESTRICTED',
              ctx.userAgent,
            ));
      return { email: account.emailCanonical, session };
    });
    if ('check' in result) throw this.codes.codeFailure(result.check.attemptsLeft);
    await deliver(this.email, {
      channel: 'email',
      to: result.email,
      purpose: 'SECURITY_NOTICE',
      ...identityEmails.passwordChanged(this.config.publicOrigin),
    });
    return {
      body: { signedIn: Boolean(result.session) },
      session: result.session,
      bindings: [{ name: 'recovery', token: null }],
    };
  }

  // ─── account settings (MA-DEC-039) ─────────────────────────────────────────

  /** A FULL session on an ACTIVE account: settings are never changed half signed in. */
  private async requireFull(session: ResolvedSession | null): Promise<ActiveSession> {
    const resolved = this.requireReal(session);
    if (resolved.kind !== 'FULL') throw new IdentityError('FORBIDDEN');
    return resolved;
  }

  /** The caller's own preferences; defaults when never saved. Version 0 means "never saved". */
  async preferences(session: ResolvedSession | null) {
    const resolved = await this.requireFull(session);
    const row = await this.store.read((client) =>
      client.accountPreference.findUnique({ where: { accountId: resolved.accountId } }),
    );
    return preferenceView(row);
  }

  /** Partial update with an optimistic version (If-Match); a stale version answers 409. */
  async savePreferences(
    session: ResolvedSession | null,
    version: number,
    patch: {
      language?: 'en' | undefined;
      region?: string | null | undefined;
      timeZone?: string | null | undefined;
      dateFormat?: 'AUTO' | 'DMY' | 'MDY' | 'YMD' | undefined;
      timeFormat?: 'AUTO' | 'H24' | 'H12' | undefined;
      signInAlerts?: boolean | undefined;
    },
  ) {
    const resolved = await this.requireFull(session);
    await this.limits.consume('settingsWrite', `settings:${resolved.accountId}`);
    const data = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    );
    const row = await this.store.tx(async (tx) => {
      await lockAccount(tx, resolved.accountId);
      const current = await tx.accountPreference.findUnique({
        where: { accountId: resolved.accountId },
      });
      if ((current?.version ?? 0) !== version) throw new IdentityError('STATE_CONFLICT');
      if (!current)
        return tx.accountPreference.create({
          data: { ...preferenceDefaults, ...data, accountId: resolved.accountId },
        });
      return tx.accountPreference.update({
        where: { accountId: resolved.accountId },
        data: { ...data, version: { increment: 1 }, updatedAt: new Date() },
      });
    });
    return preferenceView(row);
  }

  /**
   * Changes the password of a signed-in person who proves the current one. Every other session
   * ends; this one stays. A notice goes to the account email.
   */
  async changePassword(
    session: ResolvedSession | null,
    input: { currentPassword: string; newPassword: string },
    ctx: RequestContext,
  ): Promise<{ revoked: string[] }> {
    const resolved = await this.requireFull(session);
    await this.limits.consume('passwordChange', `password:${resolved.accountId}`);
    const account = await this.store.read((client) =>
      client.account.findUniqueOrThrow({
        where: { id: resolved.accountId },
        include: { password: true },
      }),
    );
    // A provider-only account has no password to prove; it sets one through recovery.
    if (!account.password)
      throw new IdentityError('STATE_CONFLICT', {
        fields: [{ field: 'currentPassword', code: 'NO_PASSWORD' }],
      });
    if (!(await argonVerify(account.password.hash, input.currentPassword.slice(0, 512)))) {
      await this.store.tx((tx) =>
        this.audit.event(tx, account.id, 'password_change_failed', ctx.ip),
      );
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'currentPassword', code: 'INVALID_CREDENTIALS' }],
      });
    }
    if (input.currentPassword === input.newPassword)
      throw new IdentityError('VALIDATION_FAILED', {
        fields: [{ field: 'newPassword', code: 'PASSWORD_UNCHANGED' }],
      });
    await this.checkPassword(input.newPassword, 'newPassword');
    const passwordHash = await argonHash(input.newPassword, argon);
    const revoked = await this.store.tx(async (tx) => {
      await lockAccount(tx, account.id);
      await tx.passwordCredential.update({
        where: { accountId: account.id },
        data: { hash: passwordHash, changedAt: new Date() },
      });
      const others = await tx.session.findMany({
        where: { accountId: account.id, revokedAt: null, id: { not: resolved.id } },
        select: { id: true },
      });
      await tx.session.updateMany({
        where: { id: { in: others.map((item) => item.id) }, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: 'password_changed' },
      });
      await this.audit.outbox(
        tx,
        'identity.credential_changed',
        account.id,
        { accountId: account.id, kind: 'password_changed' },
        ctx.correlationId,
      );
      await this.audit.event(tx, account.id, 'password_changed', ctx.ip);
      return others.map((item) => item.id);
    });
    await deliver(this.email, {
      channel: 'email',
      to: account.emailCanonical,
      purpose: 'SECURITY_NOTICE',
      ...identityEmails.passwordChanged(this.config.publicOrigin),
    });
    return { revoked };
  }

  /**
   * After a password sign-in: an email when the person keeps sign-in alerts on. The session
   * already exists, so a failure here is logged and never fails the sign-in.
   */
  private async signInAlert(accountId: string, email: string, ctx: RequestContext) {
    try {
      const preference = await this.store.read((client) =>
        client.accountPreference.findUnique({
          where: { accountId },
          select: { signInAlerts: true },
        }),
      );
      if (!(preference?.signInAlerts ?? preferenceDefaults.signInAlerts)) return;
      await deliver(this.email, {
        channel: 'email',
        to: email,
        purpose: 'SECURITY_NOTICE',
        ...identityEmails.signInAlert(
          this.config.publicOrigin,
          deviceName(ctx.userAgent),
          new Date().toISOString().slice(0, 16).replace('T', ' '),
        ),
      });
    } catch (error) {
      this.log.warn(`Sign-in alert not sent: ${failureName(error)} (${ctx.correlationId})`);
    }
  }
}

/** Defaults for a person who never saved preferences. Sign-in alerts are opt-in. */
const preferenceDefaults = {
  language: 'en',
  region: null,
  timeZone: null,
  dateFormat: 'AUTO',
  timeFormat: 'AUTO',
  signInAlerts: false,
} as const;

function preferenceView(
  row: {
    language: string;
    region: string | null;
    timeZone: string | null;
    dateFormat: string;
    timeFormat: string;
    signInAlerts: boolean;
    version: number;
  } | null,
) {
  const value = row ?? { ...preferenceDefaults, version: 0 };
  return {
    language: value.language,
    region: value.region,
    timeZone: value.timeZone,
    dateFormat: value.dateFormat,
    timeFormat: value.timeFormat,
    signInAlerts: value.signInAlerts,
    version: value.version,
  };
}

/** A short device description from a User-Agent, for a sign-in alert. Never echoes it raw. */
export function deviceName(userAgent: string): string {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : 'a browser';
  const system = /Windows/.test(userAgent)
    ? 'Windows'
    : /iPhone|iPad/.test(userAgent)
      ? 'iOS'
      : /Android/.test(userAgent)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(userAgent)
          ? 'macOS'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : 'an unknown system';
  return `${browser} on ${system}`;
}
