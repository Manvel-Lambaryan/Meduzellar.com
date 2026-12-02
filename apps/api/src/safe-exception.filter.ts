import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import type { Response } from 'express';

@Catch()
export class SafeExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const status = exception instanceof HttpException ? exception.getStatus() : 500;
    const code = status === 404 ? 'NOT_FOUND' : status === 403 ? 'FORBIDDEN' : 'REQUEST_FAILED';
    response.status(status).json({
      code,
      message:
        status === 404 ? 'Resource not found' : status === 403 ? 'Access denied' : 'Request failed',
      requestId: response.getHeader('X-Request-Id'),
    });
  }
}
