import { CanActivate, ExecutionContext, Injectable, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { errorBody } from './safe-exception.filter.js';

const PUBLIC_INFRASTRUCTURE = 'public_infrastructure';
export const PublicInfrastructure = () => SetMetadata(PUBLIC_INFRASTRUCTURE, true);

const IDENTITY_ROUTE = 'identity_route';
/**
 * Marks identity endpoints. Each handler authenticates through the session cookie itself
 * (anonymous registration, sign-in and recovery are allowed by the route catalog).
 */
export const IdentityRoute = () => SetMetadata(IDENTITY_ROUTE, true);

const MESSENGER_ROUTE = 'messenger_route';
/** Marks Messenger endpoints; each handler requires a FULL session itself (MA-DEC-022). */
export const MessengerRoute = () => SetMetadata(MESSENGER_ROUTE, true);
const FEED_ROUTE = 'feed_route';
export const FeedRoute = () => SetMetadata(FEED_ROUTE, true);

const PROFILE_ROUTE = 'profile_route';
/** Marks professional-profile endpoints; handlers resolve the actor through Identity. */
export const ProfileRoute = () => SetMetadata(PROFILE_ROUTE, true);

const MARKETPLACE_ROUTE = 'marketplace_route';
/** Marks marketplace endpoints; handlers resolve the actor through Identity. */
export const MarketplaceRoute = () => SetMetadata(MARKETPLACE_ROUTE, true);

const AI_ROUTE = 'ai_route';
/** Marks assistant endpoints; handlers resolve the actor through Identity (MA-DEC-043). */
export const AiRoute = () => SetMetadata(AI_ROUTE, true);

const ORGANIZATIONS_ROUTE = 'organizations_route';
/** Marks workspace and support endpoints; handlers resolve the actor through Identity. */
export const OrganizationsRoute = () => SetMetadata(ORGANIZATIONS_ROUTE, true);

@Injectable()
export class DenyByDefaultGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    return (
      this.reflector.getAllAndOverride<boolean>(PUBLIC_INFRASTRUCTURE, targets) === true ||
      this.reflector.getAllAndOverride<boolean>(IDENTITY_ROUTE, targets) === true ||
      this.reflector.getAllAndOverride<boolean>(MESSENGER_ROUTE, targets) === true ||
      this.reflector.getAllAndOverride<boolean>(PROFILE_ROUTE, targets) === true ||
      this.reflector.getAllAndOverride<boolean>(FEED_ROUTE, targets) === true ||
      this.reflector.getAllAndOverride<boolean>(MARKETPLACE_ROUTE, targets) === true ||
      this.reflector.getAllAndOverride<boolean>(ORGANIZATIONS_ROUTE, targets) === true ||
      this.reflector.getAllAndOverride<boolean>(AI_ROUTE, targets) === true
    );
  }
}

export function rejectUnsafeMethods(req: Request, res: Response, next: NextFunction): void {
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') {
    res.status(403).json(errorBody(403, res.getHeader('X-Request-Id')));
    return;
  }
  next();
}

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie sessions (G-3/G-4): an unsafe request is accepted only under
 * `/api/v1/`, from the exact public origin, and as JSON (or without a body). Cross-site forms
 * cannot send `application/json` without a CORS preflight, which this API never grants.
 */
export function guardUnsafeMethods(
  trustedOrigins: string | readonly string[],
  /**
   * Routes that take a binary body instead of JSON (MA-DEC-035 voice upload). Their types are
   * not CORS-safelisted either, so a cross-site page still cannot send them without a preflight.
   */
  binary: ReadonlyArray<{ path: RegExp; types: readonly string[] }> = [],
) {
  const trusted = new Set(typeof trustedOrigins === 'string' ? [trustedOrigins] : trustedOrigins);
  const bodyAllowed = (path: string, type: string) =>
    type === 'application/json' ||
    binary.some((route) => route.path.test(path) && route.types.includes(type));
  return (req: Request, res: Response, next: NextFunction): void => {
    if (safeMethods.has(req.method)) return next();
    const type = String(req.headers['content-type'] ?? '')
      .split(';')[0]!
      .trim()
      .toLowerCase();
    const hasBody =
      Number(req.headers['content-length'] ?? 0) > 0 ||
      req.headers['transfer-encoding'] !== undefined;
    if (
      req.path.startsWith('/api/v1/') &&
      typeof req.headers.origin === 'string' &&
      trusted.has(req.headers.origin) &&
      (hasBody
        ? bodyAllowed(req.path, type)
        : req.method === 'DELETE' || type === 'application/json')
    ) {
      return next();
    }
    res.status(403).json(errorBody(403, res.getHeader('X-Request-Id')));
  };
}

/**
 * Error handler for the JSON body parser: malformed JSON, a body over the size limit or a bad
 * encoding answers with the contract envelope (400), never Express's HTML error page.
 */
export function jsonBodyErrors(
  error: unknown,
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const type = (error as { type?: unknown } | null)?.type;
  if (
    typeof type !== 'string' ||
    (!type.startsWith('entity.') &&
      type !== 'charset.unsupported' &&
      type !== 'encoding.unsupported')
  ) {
    next(error);
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(400).json(errorBody(400, res.getHeader('X-Request-Id')));
}

export function setSecurityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Request-Id', randomUUID());
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  );
  next();
}
