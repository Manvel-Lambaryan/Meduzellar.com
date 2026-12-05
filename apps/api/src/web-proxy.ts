import { createHash, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';
import { errorBody } from './safe-exception.filter.js';

/**
 * The hosted API is reached only through the web app's same-origin `/api` proxy (G-4). The
 * proxy proves itself with a shared secret and passes the visitor's IP address, which the
 * rate limits key on. Without the secret anyone could call the API host directly, skip the
 * proxy, and choose their own IP address.
 */
export function readProxySecret(env: Record<string, string | undefined>): string | undefined {
  const raw = env.MDZ_PROXY_SECRET;
  if (!raw) {
    if (env.NODE_ENV === 'production') {
      throw new Error('MDZ_PROXY_SECRET is required in production');
    }
    return undefined;
  }
  if (!/^[0-9a-f]{64,128}$/i.test(raw)) {
    throw new Error('MDZ_PROXY_SECRET must be 32 to 64 random bytes in hex');
  }
  return raw;
}

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Express middleware: unknown callers get the API's ordinary 404; the health check stays open. */
export function requireWebProxy(secret: string) {
  const expected = digest(secret);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.path === '/health') return next();
    const presented = req.headers['x-mdz-proxy-secret'];
    if (typeof presented !== 'string' || !timingSafeEqual(digest(presented), expected)) {
      res.status(404).json(errorBody(404, res.getHeader('X-Request-Id')));
      return;
    }
    const ip = req.headers['x-mdz-client-ip'];
    if (typeof ip === 'string' && isIP(ip)) res.locals.clientIp = ip;
    next();
  };
}

/** The visitor's address: from the trusted proxy when hosted, else Express's own (loopback). */
export function clientIp(req: Request, res: Response): string {
  const fromProxy: unknown = res.locals.clientIp;
  return typeof fromProxy === 'string' ? fromProxy : (req.ip ?? 'unknown');
}
