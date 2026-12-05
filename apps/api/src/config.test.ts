import { readApiConfig } from './config';
import { DenyByDefaultGuard, rejectUnsafeMethods } from './security';

describe('API foundation security', () => {
  it('accepts only loopback origins and bounded ports', () => {
    expect(readApiConfig({}).host).toBe('127.0.0.1');
    expect(() => readApiConfig({ PLATFORM_WEB_ORIGIN: 'https://example.com' })).toThrow();
    expect(() =>
      readApiConfig({ PLATFORM_WEB_ORIGIN: 'http://127.0.0.1:3000@evil.test' }),
    ).toThrow();
    expect(() => readApiConfig({ PLATFORM_API_PORT: '0' })).toThrow();
  });

  it('rejects mutating methods before routing', () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const next = jest.fn();
    rejectUnsafeMethods(
      { method: 'POST' } as never,
      { status, getHeader: () => 'id' } as never,
      next,
    );
    expect(status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();
  });

  it('denies routes without an explicit infrastructure marker', () => {
    const context = { getHandler: jest.fn(), getClass: jest.fn() };
    const denied = new DenyByDefaultGuard({
      getAllAndOverride: jest.fn().mockReturnValue(undefined),
    } as never);
    expect(denied.canActivate(context as never)).toBe(false);

    const allowed = new DenyByDefaultGuard({
      getAllAndOverride: jest.fn().mockReturnValue(true),
    } as never);
    expect(allowed.canActivate(context as never)).toBe(true);
  });
});
