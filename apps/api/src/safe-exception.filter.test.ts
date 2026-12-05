import { HttpException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { SafeExceptionFilter } from './safe-exception.filter';
import { rejectUnsafeMethods } from './security';

function respond(exception: unknown) {
  const json = jest.fn();
  const response = {
    status: jest.fn().mockReturnValue({ json }),
    getHeader: jest.fn().mockReturnValue('req-1'),
  };
  const host = { switchToHttp: () => ({ getResponse: () => response }) };
  new SafeExceptionFilter().catch(exception, host as never);
  return { status: response.status.mock.calls[0]?.[0], body: json.mock.calls[0]?.[0] };
}

describe('API error envelope (MA-CONTRACT-002)', () => {
  it('maps known statuses to public codes with the correlation id', () => {
    expect(respond(new NotFoundException('secret detail'))).toEqual({
      status: 404,
      body: { error: { code: 'NOT_FOUND', message: 'Resource not found', correlationId: 'req-1' } },
    });
    expect(respond(new ServiceUnavailableException()).body.error.code).toBe(
      'DEPENDENCY_UNAVAILABLE',
    );
  });

  it('never exposes exception details and hides unknown statuses as 500', () => {
    const teapot = respond(new HttpException('internal path /etc/x', 418));
    expect(teapot.status).toBe(500);
    expect(JSON.stringify(teapot.body)).not.toContain('/etc/x');
    expect(respond(new Error('db password')).body.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'Request failed',
      correlationId: 'req-1',
    });
  });

  it('rejects unsafe methods with the same envelope', () => {
    const json = jest.fn();
    rejectUnsafeMethods(
      { method: 'DELETE' } as never,
      { status: jest.fn().mockReturnValue({ json }), getHeader: () => 'req-2' } as never,
      jest.fn(),
    );
    expect(json).toHaveBeenCalledWith({
      error: { code: 'FORBIDDEN', message: 'Access denied', correlationId: 'req-2' },
    });
  });
});
