/** The contract's error envelope for the assistant and the studio; identity ones as usual. */
import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common';
import type { Response } from 'express';
import { IdentityExceptionFilter } from '../identity/identity.controller.js';
import { AiError, aiErrors } from './errors.js';
import { StudioError, studioErrors } from './studio/errors.js';

@Catch()
export class AiExceptionFilter implements ExceptionFilter {
  private readonly identity = new IdentityExceptionFilter();

  catch(exception: unknown, host: ArgumentsHost): void {
    if (!(exception instanceof AiError) && !(exception instanceof StudioError)) {
      return this.identity.catch(exception, host);
    }
    const response = host.switchToHttp().getResponse<Response>();
    const correlationId = response.getHeader('X-Request-Id');
    const { status, message } =
      exception instanceof AiError ? aiErrors[exception.code] : studioErrors[exception.code];
    const retryAfter = exception instanceof AiError ? exception.retryAfter : undefined;
    response.setHeader('Cache-Control', 'no-store');
    if (retryAfter) response.setHeader('Retry-After', String(retryAfter));
    response.status(status).json({
      error: {
        code: exception.code,
        message,
        correlationId: typeof correlationId === 'string' ? correlationId : null,
        ...(retryAfter ? { retryAfter } : {}),
        ...(exception instanceof StudioError && Object.keys(exception.detail).length
          ? { details: exception.detail }
          : {}),
      },
    });
  }
}
