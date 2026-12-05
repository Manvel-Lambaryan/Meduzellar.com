import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { Response } from 'express';

/** Public error codes of the API contract (MA-CONTRACT-002). */
const publicErrors: Record<number, { code: string; message: string }> = {
  400: { code: 'VALIDATION_FAILED', message: 'Request is not valid' },
  401: { code: 'UNAUTHENTICATED', message: 'Sign in to continue' },
  403: { code: 'FORBIDDEN', message: 'Access denied' },
  404: { code: 'NOT_FOUND', message: 'Resource not found' },
  409: { code: 'STATE_CONFLICT', message: 'Request conflicts with the current state' },
  429: { code: 'RATE_LIMITED', message: 'Too many requests' },
  503: { code: 'DEPENDENCY_UNAVAILABLE', message: 'Service temporarily unavailable' },
};
const internalError = { code: 'INTERNAL_ERROR', message: 'Request failed' };

/** The contract's error envelope; never includes exception details. */
export function errorBody(status: number, correlationId: unknown) {
  const error = publicErrors[status] ?? internalError;
  return {
    error: { ...error, correlationId: typeof correlationId === 'string' ? correlationId : null },
  };
}

@Catch()
export class SafeExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const known = exception instanceof HttpException ? exception.getStatus() : 500;
    const status = known in publicErrors ? known : 500;
    response.status(status).json(errorBody(status, response.getHeader('X-Request-Id')));
  }
}
