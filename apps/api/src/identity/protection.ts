import { createHash } from 'node:crypto';
import { Redis } from 'ioredis';
import {
  RateLimiterMemory,
  RateLimiterRedis,
  RateLimiterRes,
  type RateLimiterAbstract,
} from 'rate-limiter-flexible';
import { b64, keyedHash } from './crypto.js';
import { IdentityError } from './errors.js';

/**
 * Rate policy (B-01 plan §10, revised 2026-12-05; see the implementation record).
 * Sign-in: 5 per account from one IP, so one attacker cannot lock a person out from every
 * network; 20 per account across all IPs against distributed guessing; 20 per IP, where
 * successful sign-ins are given back, so people sharing a NAT are not blocked by each other.
 */
export const limits = {
  signInAccountIp: { points: 5, duration: 15 * 60 },
  signInAccount: { points: 20, duration: 15 * 60 },
  signInIp: { points: 20, duration: 15 * 60 },
  anonymousIp: { points: 10, duration: 15 * 60 },
  sendAccount: { points: 5, duration: 15 * 60 },
  sendDestination: { points: 5, duration: 15 * 60 },
  sendIp: { points: 15, duration: 15 * 60 },
  phoneDaily: { points: 10, duration: 24 * 60 * 60 },
  smsGlobalDaily: { points: 100, duration: 24 * 60 * 60 },
  codeChecks: { points: 20, duration: 60 * 60 },
  cooldown: { points: 1, duration: 60 },
} as const;

export type LimitName = keyof typeof limits;

/**
 * Rate limits on Redis. Any Redis failure is a 503: limits are never skipped (fail closed).
 * Keys are keyed hashes, so Redis never holds an email, phone or IP in clear text.
 */
export class RateLimits {
  private readonly limiters = new Map<LimitName, RateLimiterAbstract>();

  constructor(
    private readonly pepper: Buffer,
    redis: Redis | undefined,
    overrides: Partial<Record<LimitName, number>> = {},
  ) {
    for (const [name, policy] of Object.entries(limits) as [
      LimitName,
      { points: number; duration: number },
    ][]) {
      const options = {
        keyPrefix: `mz:rl:${name}`,
        points: overrides[name] ?? policy.points,
        duration: policy.duration,
      };
      this.limiters.set(
        name,
        redis
          ? new RateLimiterRedis({ ...options, storeClient: redis, useRedisPackage: false })
          : new RateLimiterMemory(options),
      );
    }
  }

  private key(subject: string): string {
    return b64(keyedHash(this.pepper, 'rate', subject));
  }

  /** Consumes one point; throws RATE_LIMITED with the wait time, or DEPENDENCY_UNAVAILABLE. */
  async consume(name: LimitName, subject: string): Promise<void> {
    try {
      await this.limiters.get(name)!.consume(this.key(subject));
    } catch (error) {
      if (error instanceof RateLimiterRes) {
        throw new IdentityError('RATE_LIMITED', {
          retryAfter: Math.ceil(error.msBeforeNext / 1000),
        });
      }
      throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    }
  }

  /** Seconds until the limit allows another point (0 when free). */
  async wait(name: LimitName, subject: string): Promise<number> {
    try {
      const state = await this.limiters.get(name)!.get(this.key(subject));
      if (!state || state.remainingPoints > 0) return 0;
      return Math.ceil(state.msBeforeNext / 1000);
    } catch {
      throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    }
  }

  /** Gives back points consumed for an attempt that turned out legitimate. */
  async reward(name: LimitName, subject: string, points = 1): Promise<void> {
    try {
      await this.limiters.get(name)!.reward(this.key(subject), points);
    } catch {
      throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    }
  }

  async reset(name: LimitName, subject: string): Promise<void> {
    try {
      await this.limiters.get(name)!.delete(this.key(subject));
    } catch {
      throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    }
  }
}

export interface BotCheck {
  /** Resolves when the token is valid; throws FORBIDDEN otherwise. */
  verify(token: string | undefined, ip: string): Promise<void>;
}

/** Cloudflare Turnstile. Without a secret (development) every request passes. */
export class TurnstileCheck implements BotCheck {
  constructor(private readonly secret: string | undefined) {}

  async verify(token: string | undefined, ip: string): Promise<void> {
    if (!this.secret) return;
    if (!token || token.length > 2048) throw new IdentityError('BOT_CHECK_FAILED');
    try {
      const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
        method: 'POST',
        body: new URLSearchParams({ secret: this.secret, response: token, remoteip: ip }),
        signal: AbortSignal.timeout(3000),
      });
      const result = (await response.json()) as { success?: boolean };
      if (result.success === true) return;
    } catch {
      throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    }
    throw new IdentityError('BOT_CHECK_FAILED');
  }
}

export interface BreachedPasswords {
  isBreached(password: string): Promise<boolean>;
}

/**
 * Have I Been Pwned range API (owner-approved G-7): only the first 5 hex characters of the
 * SHA-1 leave the server, with response padding. Unreachable → false (the length policy still
 * applies), as approved.
 */
export class PwnedPasswordsRange implements BreachedPasswords {
  async isBreached(password: string): Promise<boolean> {
    const hash = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
    try {
      const response = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
        headers: { 'Add-Padding': 'true', 'User-Agent': 'meduzellar-identity' },
        signal: AbortSignal.timeout(2500),
      });
      if (!response.ok) return false;
      const suffix = hash.slice(5);
      return (await response.text())
        .split('\n')
        .some((line) => line.startsWith(suffix) && Number(line.split(':')[1]) > 0);
    } catch {
      return false;
    }
  }
}

export function connectRedis(url: string): Redis {
  return new Redis(url, {
    lazyConnect: false,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
  });
}
