import type { ChallengePurpose } from '../generated/prisma/client.js';
import { type Bytes, keyedHash, newCode, sameHash, uuidv7 } from './crypto.js';
import { IdentityError } from './errors.js';
import type { Tx } from './store.js';

const minute = 60 * 1000;

/** How long each kind of 6-digit code stays valid. */
export const codeLifetime: Record<ChallengePurpose, number> = {
  EMAIL_VERIFY: 15 * minute,
  PHONE_VERIFY: 10 * minute,
  RECOVERY: 15 * minute,
  LINK_PROOF: 15 * minute,
};

/**
 * One-time 6-digit codes (email, phone, recovery, link proof). Codes are stored only as keyed
 * hashes bound to purpose and account; every method runs inside the caller's transaction,
 * under the account lock.
 */
export class VerificationCodes {
  constructor(private readonly pepper: Buffer) {}

  private hashDestination(value: string): Bytes {
    return keyedHash(this.pepper, 'destination', value);
  }

  private hashCode(purpose: ChallengePurpose, accountId: string, code: string): Bytes {
    return keyedHash(this.pepper, 'code', purpose, accountId, code);
  }

  /** Replaces any live challenge of this purpose and returns the new code (sent after commit). */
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

  /** The public error for a failed check: attempts left, or "request a new code". */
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
}
