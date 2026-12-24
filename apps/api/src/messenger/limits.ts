import type { Redis } from 'ioredis';
import {
  RateLimiterMemory,
  RateLimiterRedis,
  RateLimiterRes,
  type RateLimiterAbstract,
} from 'rate-limiter-flexible';
import { MessengerError } from './errors.js';

/** Per-account limits (points per duration in seconds). Keys are account ids, never content. */
const policies = {
  // Autocomplete sends a request per pause in typing (MA-DEC-027); the hourly cap bounds
  // how much of the directory one account can walk.
  search: { points: 90, duration: 60 },
  searchHour: { points: 600, duration: 3600 },
  createConversation: { points: 20, duration: 60 },
  send: { points: 30, duration: 10 },
  // Voice uploads are larger: a tighter cap on top of `send` (MA-DEC-035).
  voice: { points: 40, duration: 600 },
  // Media (MA-DEC-038): starting, finishing or giving up an upload; one request per 4 MB
  // part; pictures in a long chat and the ranges a video player asks for.
  upload: { points: 240, duration: 600 },
  uploadPart: { points: 600, duration: 600 },
  mediaRead: { points: 1500, duration: 60 },
  gallery: { points: 120, duration: 60 },
  // Voice calls (MA-DEC-036): a call rings another person, so ringing is capped hard.
  call: { points: 6, duration: 60 },
  callHour: { points: 40, duration: 3600 },
  change: { points: 60, duration: 60 },
  // MA-DEC-037. Forwarding spends one point per copy made; search decrypts, so it is capped.
  forward: { points: 100, duration: 60 },
  reaction: { points: 60, duration: 60 },
  messageSearch: { points: 60, duration: 60 },
  draft: { points: 120, duration: 60 },
  preference: { points: 60, duration: 60 },
  receipts: { points: 240, duration: 60 },
  report: { points: 10, duration: 3600 },
  block: { points: 30, duration: 3600 },
  profile: { points: 10, duration: 60 },
  ticket: { points: 30, duration: 60 },
} as const;

export type MessengerLimitName = keyof typeof policies;

export class MessengerLimits {
  private readonly limiters = new Map<MessengerLimitName, RateLimiterAbstract>();

  constructor(redis: Redis | undefined) {
    for (const [name, policy] of Object.entries(policies) as [
      MessengerLimitName,
      { points: number; duration: number },
    ][]) {
      const options = { keyPrefix: `mz:msg:rl:${name}`, ...policy };
      this.limiters.set(
        name,
        redis
          ? new RateLimiterRedis({ ...options, storeClient: redis, useRedisPackage: false })
          : new RateLimiterMemory(options),
      );
    }
  }

  async consume(name: MessengerLimitName, accountId: string, points = 1): Promise<void> {
    try {
      await this.limiters.get(name)!.consume(accountId, points);
    } catch (error) {
      if (error instanceof RateLimiterRes) {
        throw new MessengerError(
          'RATE_LIMITED',
          undefined,
          Math.max(1, Math.ceil(error.msBeforeNext / 1000)),
        );
      }
      throw new MessengerError('DEPENDENCY_UNAVAILABLE');
    }
  }
}
