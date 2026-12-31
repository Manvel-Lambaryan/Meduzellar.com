import { createHash } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { isIP } from 'node:net';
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
  // Network follows and connections, and profile/name lookups; shared by all instances.
  networkMutation: { points: 60, duration: 60 },
  networkSearch: { points: 90, duration: 60 },
  networkShare: { points: 30, duration: 60 },
  networkLookup: { points: 300, duration: 60 },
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
  /** Changes by one marketplace seller. */
  marketplaceWrite: { points: 120, duration: 60 * 60 },
  /** A person's own settings and password changes (MA-DEC-039). */
  settingsWrite: { points: 60, duration: 15 * 60 },
  passwordChange: { points: 5, duration: 15 * 60 },
  /** Workspace changes by one account (MA-DEC-040). */
  workspaceWrite: { points: 120, duration: 60 * 60 },
  /** Support requests by one account. */
  supportWrite: { points: 10, duration: 60 * 60 },
  /** AI Assistant (MA-DEC-043): one account's questions per minute and per calendar month. */
  aiMinute: { points: 6, duration: 60 },
  aiMonth: { points: 20, duration: 32 * 24 * 60 * 60 },
  /** All questions to the model together per day, to stay within its free quota. */
  aiDay: { points: 100, duration: 24 * 60 * 60 },
  /** AI Studio (MA-DEC-044): texts embedded per day, all accounts together. */
  aiEmbedDay: { points: 1000, duration: 24 * 60 * 60 },
  /** Ratings and reports of answers by one account. */
  aiFeedback: { points: 30, duration: 60 * 60 },
  /** Test questions in the AI Studio by one account. */
  aiStudio: { points: 30, duration: 60 },
} as const;

export type LimitName = keyof typeof limits;

/** Node timers overflow past about 24.8 days; without Redis (tests only) windows stop here. */
const longestMemoryWindow = 24 * 24 * 60 * 60;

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
        duration: redis ? policy.duration : Math.min(policy.duration, longestMemoryWindow),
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

  /** Consumes points; throws RATE_LIMITED with the wait time, or DEPENDENCY_UNAVAILABLE. */
  async consume(name: LimitName, subject: string, points = 1): Promise<void> {
    try {
      await this.limiters.get(name)!.consume(this.key(subject), points);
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

  /** Points consumed in the current window. */
  async used(name: LimitName, subject: string): Promise<number> {
    try {
      const state = await this.limiters.get(name)!.get(this.key(subject));
      return state?.consumedPoints ?? 0;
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

/** The form a bot-check token was issued for (Turnstile `action`). */
export type BotAction = 'register' | 'recovery' | 'phone';

export interface BotCheck {
  /** Resolves when the token is valid; throws BOT_CHECK_FAILED or DEPENDENCY_UNAVAILABLE. */
  verify(token: string | undefined, ip: string, action: BotAction): Promise<void>;
}

const siteverify = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
/** Cloudflare errors that mean our side or theirs is broken, not the visitor. */
const serviceErrors = new Set(['missing-input-secret', 'invalid-input-secret', 'internal-error']);

type SiteverifyResult = {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
  'error-codes'?: unknown;
};

/**
 * Cloudflare Turnstile server-side validation. Without a secret (local development) every
 * request passes. With `strict` (production) the token must also have been issued on the
 * public hostname for this exact form, so a token from another site or another form is
 * refused. Cloudflare's test secrets answer `example.com` and no action, so development
 * with test keys runs without `strict`.
 */
export class TurnstileCheck implements BotCheck {
  constructor(
    private readonly options: { secret: string | undefined; hostname: string; strict: boolean },
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async verify(token: string | undefined, ip: string, action: BotAction): Promise<void> {
    if (!this.options.secret) return;
    // Tokens are at most 2048 characters (Cloudflare limit).
    if (!token || token.length > 2048) throw new IdentityError('BOT_CHECK_FAILED');
    const body = new URLSearchParams({ secret: this.options.secret, response: token });
    if (isIP(ip)) body.set('remoteip', ip);
    let result: SiteverifyResult;
    try {
      const response = await this.fetcher(siteverify, {
        method: 'POST',
        body,
        signal: AbortSignal.timeout(3000),
      });
      result = (await response.json()) as SiteverifyResult;
    } catch {
      throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    }
    const errors = Array.isArray(result['error-codes']) ? result['error-codes'] : [];
    if (errors.some((code) => serviceErrors.has(String(code)))) {
      throw new IdentityError('DEPENDENCY_UNAVAILABLE');
    }
    if (result.success !== true) throw new IdentityError('BOT_CHECK_FAILED');
    if (
      this.options.strict &&
      (result.hostname !== this.options.hostname || result.action !== action)
    ) {
      throw new IdentityError('BOT_CHECK_FAILED');
    }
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

const redisLog = new Logger('Redis');

/** Reconnects with a capped backoff (0.2 s, 0.4 s, … at most 5 s) for as long as it takes. */
export function redisRetryDelay(attempt: number): number {
  return Math.min(attempt * 200, 5_000);
}

/**
 * Every client gets an `error` listener: without one ioredis prints each failed connection
 * attempt, and Node treats an unhandled `error` event as fatal for emitters that have no
 * fallback. The log names the client and the error code only, never the URL (it may carry a
 * password), once per outage, and again when the connection is back.
 */
export function watchRedis(client: Redis, name: string): Redis {
  let down = false;
  client.on('error', (error: NodeJS.ErrnoException) => {
    if (down) return;
    down = true;
    redisLog.warn(`Redis (${name}) unavailable: ${error.code ?? error.name}; reconnecting`);
  });
  client.on('ready', () => {
    if (!down) return;
    down = false;
    redisLog.log(`Redis (${name}) connection restored`);
  });
  return client;
}

/**
 * Hosted on Vercel the API starts on the first request, and Nest's start-up keeps the CPU busy
 * while the TLS connection to Redis is still being made; a suspended instance can also wake with
 * a dropped socket. So a command waits briefly for the connection instead of failing at once.
 * It is still bounded: a command that cannot run fails, and the caller answers 503 (fail closed).
 */
export function connectRedis(url: string, name = 'commands'): Redis {
  return watchRedis(
    new Redis(url, {
      lazyConnect: false,
      enableOfflineQueue: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 10_000,
      commandTimeout: 5_000,
      keepAlive: 30_000,
      retryStrategy: redisRetryDelay,
    }),
    name,
  );
}

/**
 * The two connections of the Socket.IO Redis adapter. The adapter subscribes and publishes
 * without handling the returned promise, so a command that failed while Redis is down would be
 * an unhandled rejection and stop the process. Here those commands wait for the connection to
 * come back instead of failing (no retry limit, no command timeout). Only real-time fan-out
 * between API instances uses them: sessions, rate limits and socket tickets keep the bounded
 * clients of `connectRedis` and still fail closed.
 */
export function connectRedisPubSub(url: string): { pub: Redis; sub: Redis } {
  const open = (name: string) =>
    watchRedis(
      new Redis(url, {
        lazyConnect: false,
        enableOfflineQueue: true,
        maxRetriesPerRequest: null,
        connectTimeout: 10_000,
        keepAlive: 30_000,
        retryStrategy: redisRetryDelay,
      }),
      name,
    );
  return { pub: open('socket publish'), sub: open('socket subscribe') };
}
