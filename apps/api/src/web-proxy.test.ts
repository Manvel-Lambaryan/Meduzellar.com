import type { NextFunction, Request, Response } from 'express';
import { clientIp, readProxySecret, requireWebProxy } from './web-proxy';

const secret = 'ab'.repeat(32);

function call(path: string, headers: Record<string, string>) {
  const req = { path, headers, ip: '127.0.0.1' } as unknown as Request;
  const sent: { status?: number; body?: unknown } = {};
  const res = {
    locals: {},
    getHeader: () => 'req-1',
    status(code: number) {
      sent.status = code;
      return this;
    },
    json(body: unknown) {
      sent.body = body;
      return this;
    },
  } as unknown as Response;
  let passed = false;
  requireWebProxy(secret)(req, res, (() => (passed = true)) as NextFunction);
  return { passed, sent, ip: clientIp(req, res) };
}

describe('web proxy trust', () => {
  it('is optional locally and required, long and hex in production', () => {
    expect(readProxySecret({})).toBeUndefined();
    expect(() => readProxySecret({ NODE_ENV: 'production' })).toThrow('MDZ_PROXY_SECRET');
    expect(() => readProxySecret({ MDZ_PROXY_SECRET: 'short' })).toThrow('MDZ_PROXY_SECRET');
    expect(readProxySecret({ NODE_ENV: 'production', MDZ_PROXY_SECRET: secret })).toBe(secret);
  });

  it('answers 404 to callers without the secret, as if the route did not exist', () => {
    for (const headers of [{}, { 'x-mdz-proxy-secret': 'cd'.repeat(32) }]) {
      const result = call('/api/v1/auth/config', headers);
      expect(result.passed).toBe(false);
      expect(result.sent.status).toBe(404);
    }
  });

  it('takes the visitor address only from the proxy, and only a valid IP', () => {
    const ok = call('/api/v1/auth/register', {
      'x-mdz-proxy-secret': secret,
      'x-mdz-client-ip': '203.0.113.7',
    });
    expect(ok).toMatchObject({ passed: true, ip: '203.0.113.7' });
    const bad = call('/api/v1/auth/register', {
      'x-mdz-proxy-secret': secret,
      'x-mdz-client-ip': '203.0.113.7, 10.0.0.1',
    });
    expect(bad).toMatchObject({ passed: true, ip: '127.0.0.1' });
  });

  it('keeps the health check open for the platform', () => {
    expect(call('/health', {}).passed).toBe(true);
  });
});
