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

@Injectable()
export class DenyByDefaultGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];
    return (
      this.reflector.getAllAndOverride<boolean>(PUBLIC_INFRASTRUCTURE, targets) === true ||
      this.reflector.getAllAndOverride<boolean>(IDENTITY_ROUTE, targets) === true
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
export function guardUnsafeMethods(publicOrigin: string) {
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
      req.headers.origin === publicOrigin &&
      (hasBody
        ? type === 'application/json'
        : req.method === 'DELETE' || type === 'application/json')
    ) {
      return next();
    }
    res.status(403).json(errorBody(403, res.getHeader('X-Request-Id')));
  };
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
