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
