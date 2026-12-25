import type { LoggerService } from '@nestjs/common';
import pino from 'pino';

/** Fields that must never reach logs, at the top level and one or two levels deep (RA-09). */
const sensitive = [
  'password',
  'newPassword',
  'token',
  'code',
  'challenge',
  'email',
  'phone',
  'cookie',
  'authorization',
];
export const redactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  ...sensitive,
  ...sensitive.map((key) => `*.${key}`),
  ...sensitive.map((key) => `*.*.${key}`),
];

export function createLogger(destination?: pino.DestinationStream) {
  return pino(
    {
      level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
      redact: { paths: redactPaths, censor: '[REDACTED]' },
    },
    destination,
  );
}

const base = createLogger();

/**
 * What failed, safe to log: the error's class, its code and the model it was about. Never its
 * message, which can quote values from a query.
 */
export function failureName(error: unknown): string {
  const { code, meta } = (error ?? {}) as { code?: unknown; meta?: { modelName?: unknown } };
  const word = (value: unknown) =>
    typeof value === 'string' && /^\w{1,60}$/.test(value) ? value : '';
  const type = word(error instanceof Error ? error.constructor.name : undefined) || 'Error';
  return [type, word(code), word(meta?.modelName)].filter(Boolean).join(' ');
}

export class SafeLogger implements LoggerService {
  log(message: unknown, context?: string): void {
    base.info({ context }, String(message));
  }
  error(message: unknown, trace?: string, context?: string): void {
    base.error(
      { context, trace: process.env.NODE_ENV === 'production' ? undefined : trace },
      String(message),
    );
  }
  warn(message: unknown, context?: string): void {
    base.warn({ context }, String(message));
  }
  debug(message: unknown, context?: string): void {
    base.debug({ context }, String(message));
  }
}
