import type { LoggerService } from '@nestjs/common';
import pino from 'pino';

const base = pino({
  level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'password', 'token', 'email'],
    censor: '[REDACTED]',
  },
});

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
