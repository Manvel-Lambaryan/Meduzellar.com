import type { ArgumentsHost } from '@nestjs/common';
import { createHash, createHmac } from 'node:crypto';
import type { Request, Response } from 'express';
import { guardUnsafeMethods, jsonBodyErrors } from '../security.js';
import { setCookie } from './cookies.js';
import {
  b64,
  keyedHash,
  newCode,
  newToken,
  open,
  sameHash,
  seal,
  sha256,
  uuidv7,
} from './crypto.js';
import { IdentityError } from './errors.js';
import { CookieJar, IdentityExceptionFilter } from './identity.controller.js';
import { readIdentityConfig } from './identity.config.js';
import { canonicalEmail, normalizePhone, passwordProblem, schemas } from './rules.js';

const secret = 'ab'.repeat(32);
const baseEnv = { IDENTITY_CODE_PEPPER: secret, IDENTITY_DATA_KEY: 'cd'.repeat(32) };

describe('identity crypto', () => {
  it('creates time-ordered UUIDv7 identifiers', () => {
    const first = uuidv7(1_700_000_000_000);
    const second = uuidv7(1_700_000_000_001);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(first < second).toBe(true);
  });

  it('creates 256-bit tokens and 6-digit codes', () => {
    expect(newToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    for (let i = 0; i < 200; i += 1) expect(newCode()).toMatch(/^\d{6}$/);
  });

  it('binds keyed hashes to every part, without concatenation ambiguity', () => {
    const pepper = Buffer.from(secret, 'hex');
    expect(sameHash(keyedHash(pepper, 'a', 'bc'), keyedHash(pepper, 'a', 'bc'))).toBe(true);
    expect(sameHash(keyedHash(pepper, 'a', 'bc'), keyedHash(pepper, 'ab', 'c'))).toBe(false);
    expect(sameHash(keyedHash(pepper, 'x'), keyedHash(Buffer.alloc(32, 1), 'x'))).toBe(false);
    expect(sha256('x')).toHaveLength(32);
    expect(b64(sha256('x'))).toHaveLength(43);
  });

  it('seals and opens with authentication', () => {
    const key = Buffer.alloc(32, 7);
    const sealed = seal(key, 'verifier');
    expect(open(key, sealed)).toBe('verifier');
    sealed[sealed.length - 1]! ^= 1;
    expect(() => open(key, sealed)).toThrow();
  });
});

describe('Prisma Bytes conversion (TS2322 regression)', () => {
  // Compile-time: these assignments fail to type-check if the helpers return Buffer again.
  const prismaBytes: Uint8Array<ArrayBuffer>[] = [];

  it('keeps the exact digest bytes in a standalone ArrayBuffer', () => {
    const pepper = Buffer.from(secret, 'hex');
    const sha = sha256('token');
    const mac = keyedHash(pepper, 'code', 'EMAIL_VERIFY', 'acct', '123456');
    prismaBytes.push(sha, mac);
    expect(Buffer.from(sha).equals(createHash('sha256').update('token', 'utf8').digest())).toBe(
      true,
    );
    const expected = createHmac('sha256', pepper);
    for (const part of ['code', 'EMAIL_VERIFY', 'acct', '123456'])
      expected.update(`${part.length}:${part}`, 'utf8');
    expect(Buffer.from(mac).equals(expected.digest())).toBe(true);
    for (const value of prismaBytes) {
      expect(value).not.toBeInstanceOf(Buffer);
      expect(value.buffer).toBeInstanceOf(ArrayBuffer);
      expect(value.byteOffset).toBe(0);
      expect(value.buffer.byteLength).toBe(32);
    }
  });

  it('still compares in constant time, across Buffer and Uint8Array', () => {
    const value = sha256('x');
    expect(sameHash(value, createHash('sha256').update('x').digest())).toBe(true);
    expect(sameHash(value, sha256('y'))).toBe(false);
    expect(sameHash(value, value.subarray(0, 31))).toBe(false);
  });
});

describe('identity rules', () => {
  it('canonicalizes email without provider-specific folding', () => {
    expect(canonicalEmail('  Ana.Lee+x@Example.COM ')).toBe('ana.lee+x@example.com');
    expect(canonicalEmail('not-an-email')).toBeNull();
    expect(canonicalEmail(`${'a'.repeat(250)}@x.am`)).toBeNull();
  });

  it('normalizes phones to E.164 and flags non-mobile numbers', () => {
    expect(normalizePhone('+374 91 234567')).toEqual({
      e164: '+37491234567',
      country: 'AM',
      mobile: true,
    });
    expect(normalizePhone('091 234567', 'AM')?.e164).toBe('+37491234567');
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('+1 (202) 555-01x')).toBeNull();
    expect(normalizePhone('+37410123456')?.mobile).toBe(false);
  });

  it('enforces the password length policy', () => {
    expect(passwordProblem('short')).toBe('PASSWORD_TOO_SHORT');
    expect(passwordProblem('a'.repeat(12))).toBeNull();
    expect(passwordProblem('é'.repeat(65))).toBe('PASSWORD_TOO_LONG');
  });

  it('rejects unknown request fields', () => {
    expect(schemas.code.safeParse({ code: '123456' }).success).toBe(true);
    expect(schemas.code.safeParse({ code: '12345' }).success).toBe(false);
    expect(schemas.code.safeParse({ code: '123456', admin: true }).success).toBe(false);
    expect(schemas.oauthStart.safeParse({ returnPath: 'https://evil.example' }).success).toBe(
      false,
    );
    // Sign-in takes exactly email and password (no unused MFA field).
    const signIn = { email: 'a@example.com', password: 'x' };
    expect(schemas.signIn.safeParse(signIn).success).toBe(true);
    expect(schemas.signIn.safeParse({ ...signIn, mfaCode: '123456' }).success).toBe(false);
  });
});

describe('identity configuration', () => {
  it('reads development defaults', () => {
    const config = readIdentityConfig(baseEnv);
    expect(config.publicOrigin).toBe('http://localhost:3000');
    expect(config.cookieSecure).toBe(false);
    expect(config.google).toBeUndefined();
    expect([...config.smsCountryAllowlist]).toEqual(['AM']);
  });

  it('trusts the loopback twin of the public origin only outside production', () => {
    expect(readIdentityConfig(baseEnv).trustedOrigins).toEqual([
      'http://localhost:3000',
      'http://127.0.0.1:3000',
    ]);
    expect(
      readIdentityConfig({ ...baseEnv, PLATFORM_PUBLIC_ORIGIN: 'http://127.0.0.1:3000' })
        .trustedOrigins,
    ).toEqual(['http://127.0.0.1:3000', 'http://localhost:3000']);
    expect(
      readIdentityConfig({ ...baseEnv, PLATFORM_PUBLIC_ORIGIN: 'https://app.example' })
        .trustedOrigins,
    ).toEqual(['https://app.example']);
  });

  it('requires strong secrets', () => {
    expect(() => readIdentityConfig({ ...baseEnv, IDENTITY_CODE_PEPPER: 'abcd' })).toThrow(
      'IDENTITY_CODE_PEPPER',
    );
    expect(() => readIdentityConfig({ IDENTITY_DATA_KEY: secret })).toThrow('IDENTITY_CODE_PEPPER');
  });

  it('refuses development messaging adapters in production', () => {
    expect(() =>
      readIdentityConfig({
        ...baseEnv,
        NODE_ENV: 'production',
        PLATFORM_PUBLIC_ORIGIN: 'https://meduzellar.com',
        REDIS_URL: 'rediss://cache.example:6380',
        TURNSTILE_SECRET_KEY: '0x' + 'A'.repeat(33),
        TURNSTILE_SITE_KEY: '0x' + 'B'.repeat(20),
      }),
    ).toThrow('file is a development adapter');
  });

  it('refuses insecure production settings before adapters', () => {
    expect(() => readIdentityConfig({ ...baseEnv, NODE_ENV: 'production' })).toThrow('HTTPS');
    expect(() =>
      readIdentityConfig({
        ...baseEnv,
        NODE_ENV: 'production',
        PLATFORM_PUBLIC_ORIGIN: 'https://meduzellar.com',
        REDIS_URL: 'redis://x',
      }),
    ).toThrow('REDIS_URL');
  });

  it('enables only known providers and pins the Google redirect URI to the public origin', () => {
    expect(() => readIdentityConfig({ ...baseEnv, AUTH_PROVIDERS_ENABLED: 'apple' })).toThrow(
      'Only google and github',
    );
    expect(() => readIdentityConfig({ ...baseEnv, AUTH_PROVIDERS_ENABLED: 'google' })).toThrow(
      'not configured',
    );
    const google = {
      ...baseEnv,
      AUTH_PROVIDERS_ENABLED: 'google',
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secret',
      GOOGLE_REDIRECT_URI: 'https://evil.example/callback',
    };
    expect(() => readIdentityConfig(google)).toThrow('GOOGLE_REDIRECT_URI');
    const config = readIdentityConfig({
      ...google,
      GOOGLE_REDIRECT_URI: 'http://localhost:3000/api/v1/auth/oauth/google/callback',
    });
    expect(config.google?.issuer).toBe('https://accounts.google.com');
  });

  it('enables GitHub on the public origin, with GitHub hosts, also in production', () => {
    const github = {
      ...baseEnv,
      AUTH_PROVIDERS_ENABLED: 'github',
      GITHUB_CLIENT_ID: 'Ov23liAbCdEfGhIjKlMn',
      GITHUB_CLIENT_SECRET: 'f'.repeat(40),
      GITHUB_REDIRECT_URI: 'http://localhost:3000/api/v1/auth/oauth/github/callback',
    };
    expect(() => readIdentityConfig({ ...github, GITHUB_CLIENT_SECRET: undefined })).toThrow(
      'not configured',
    );
    expect(() =>
      readIdentityConfig({ ...github, GITHUB_REDIRECT_URI: 'https://evil.example/callback' }),
    ).toThrow('GITHUB_REDIRECT_URI');
    expect(() => readIdentityConfig({ ...github, GITHUB_CLIENT_ID: 'bad id!' })).toThrow(
      'GITHUB_CLIENT_ID',
    );
    expect(() => readIdentityConfig({ ...github, GITHUB_API_BASE: 'http://evil.example' })).toThrow(
      'GITHUB_API_BASE',
    );
    const production = {
      ...github,
      NODE_ENV: 'production',
      PLATFORM_PUBLIC_ORIGIN: 'https://meduzellar.com',
      REDIS_URL: 'rediss://x',
      TURNSTILE_SITE_KEY: 'site-key-123',
      TURNSTILE_SECRET_KEY: 'secret-key-123',
      EMAIL_ADAPTER: 'smtp',
      SMTP_USER: 'a@b.co',
      SMTP_PASSWORD: 'abcdefghijkl',
      SMS_ADAPTER: 'none',
      GITHUB_REDIRECT_URI: 'https://meduzellar.com/api/v1/auth/oauth/github/callback',
    };
    // MA-DEC-033 (cited as MA-DEC-021 until 2026-12-10): production may enable GitHub, never with a test host.
    expect(readIdentityConfig(production).github).toMatchObject({
      apiBase: 'https://api.github.com',
    });
    expect(() =>
      readIdentityConfig({ ...production, GITHUB_API_BASE: 'http://127.0.0.1:4999' }),
    ).toThrow('GITHUB_API_BASE');
    const config = readIdentityConfig(github);
    expect(config.google).toBeUndefined();
    expect(config.github).toMatchObject({
      webBase: 'https://github.com',
      apiBase: 'https://api.github.com',
    });
    const both = readIdentityConfig({
      ...github,
      AUTH_PROVIDERS_ENABLED: 'google,github',
      GOOGLE_CLIENT_ID: 'id',
      GOOGLE_CLIENT_SECRET: 'secret',
      GOOGLE_REDIRECT_URI: 'http://localhost:3000/api/v1/auth/oauth/google/callback',
    });
    expect([Boolean(both.google), Boolean(both.github)]).toEqual([true, true]);
  });
});

function fakeResponse() {
  const state = {
    status: 0,
    body: undefined as unknown,
    headers: {} as Record<string, string | string[]>,
  };
  const res = {
    status(code: number) {
      state.status = code;
      return res;
    },
    json(body: unknown) {
      state.body = body;
      return res;
    },
    getHeader: (name: string) => (name === 'X-Request-Id' ? 'req-1' : state.headers[name]),
    setHeader(name: string, value: string) {
      state.headers[name] = value;
    },
    append(name: string, value: string) {
      state.headers[name] = [...((state.headers[name] as string[]) ?? []), value];
    },
  };
  return { res: res as unknown as Response, state };
}

describe('unsafe method guard (CSRF)', () => {
  const guard = guardUnsafeMethods('http://localhost:3000');
  const run = (req: Partial<Request> & { headers: Record<string, string> }) => {
    const { res, state } = fakeResponse();
    let passed = false;
    guard({ path: '/api/v1/auth/register', method: 'POST', ...req } as Request, res, () => {
      passed = true;
    });
    return { passed, state };
  };
  const json = {
    origin: 'http://localhost:3000',
    'content-type': 'application/json',
    'content-length': '2',
  };

  it('accepts same-origin JSON', () => {
    expect(run({ headers: json }).passed).toBe(true);
    expect(
      run({ headers: { ...json, 'content-type': 'application/json; charset=utf-8' } }).passed,
    ).toBe(true);
  });

  it('rejects other origins, missing origin, forms and non-API paths', () => {
    expect(run({ headers: { ...json, origin: 'https://evil.example' } }).passed).toBe(false);
    expect(
      run({ headers: { 'content-type': 'application/json', 'content-length': '2' } }).passed,
    ).toBe(false);
    expect(
      run({ headers: { ...json, 'content-type': 'application/x-www-form-urlencoded' } }).passed,
    ).toBe(false);
    expect(run({ headers: { ...json, 'content-type': 'text/plain' } }).passed).toBe(false);
    const rejected = run({ path: '/health', headers: json });
    expect(rejected.passed).toBe(false);
    expect(rejected.state.status).toBe(403);
    expect(rejected.state.body).toEqual({
      error: { code: 'FORBIDDEN', message: 'Access denied', correlationId: 'req-1' },
    });
  });

  it('accepts every trusted origin and nothing else', () => {
    const twin = guardUnsafeMethods(['http://localhost:3000', 'http://127.0.0.1:3000']);
    const call = (origin: string) => {
      let passed = false;
      twin(
        {
          path: '/api/v1/auth/sessions',
          method: 'POST',
          headers: { ...json, origin },
        } as unknown as Request,
        fakeResponse().res,
        () => {
          passed = true;
        },
      );
      return passed;
    };
    expect(call('http://127.0.0.1:3000')).toBe(true);
    expect(call('http://localhost:3000')).toBe(true);
    expect(call('http://localhost:3001')).toBe(false);
    expect(call('null')).toBe(false);
  });

  it('allows a body-less same-origin DELETE and passes safe methods', () => {
    expect(run({ method: 'DELETE', headers: { origin: 'http://localhost:3000' } }).passed).toBe(
      true,
    );
    expect(run({ method: 'POST', headers: { origin: 'http://localhost:3000' } }).passed).toBe(
      false,
    );
    expect(run({ method: 'GET', headers: {} }).passed).toBe(true);
  });
});

describe('identity cookies', () => {
  it('sets HttpOnly Lax cookies, with __Host- and Secure when secure', () => {
    const { res, state } = fakeResponse();
    const jar = new CookieJar(readIdentityConfig({ ...baseEnv, IDENTITY_COOKIE_SECURE: '1' }));
    jar.apply(res, {
      session: {
        token: 't'.repeat(43),
        id: 'x',
        expiresAt: new Date(),
        cookieExpiresAt: new Date(Date.now() + 1000),
      },
      bindings: [{ name: 'oauth', token: null }],
    });
    const [session, oauth] = state.headers['Set-Cookie'] as string[];
    expect(session).toMatch(
      /^__Host-mz_session=t{43}; Path=\/; Expires=.+; HttpOnly; Secure; SameSite=Lax$/,
    );
    expect(oauth).toMatch(/^__Host-mz_oauth=; Path=\/; Expires=Thu, 01 Jan 1970/);
  });

  it('reads only its own cookie names', () => {
    const jar = new CookieJar(readIdentityConfig(baseEnv));
    const req = {
      headers: { cookie: 'other=1; mz_session=abc; __Host-mz_session=evil' },
    } as Request;
    expect(jar.read(req, 'session')).toBe('abc');
    expect(jar.read({ headers: {} } as Request, 'session')).toBeUndefined();
    expect(
      jar.read({ headers: { cookie: 'mz_session=a"b;' } } as Request, 'session'),
    ).toBeUndefined();
  });

  it('refuses to write cookie values that could inject attributes', () => {
    expect(() =>
      setCookie('mz_session', 'x; Domain=evil.example', { expires: new Date(), secure: false }),
    ).toThrow();
    expect(() => setCookie('evil', 'x', { expires: new Date(), secure: false })).toThrow();
  });
});

describe('identity error envelope', () => {
  const host = (res: Response) =>
    ({ switchToHttp: () => ({ getResponse: () => res }) }) as unknown as ArgumentsHost;

  it('maps identity errors to the contract with safe details', () => {
    const { res, state } = fakeResponse();
    new IdentityExceptionFilter().catch(
      new IdentityError('RATE_LIMITED', { retryAfter: 42 }),
      host(res),
    );
    expect(state.status).toBe(429);
    expect(state.headers['Retry-After']).toBe('42');
    expect(state.headers['Cache-Control']).toBe('no-store');
    expect(state.body).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests',
        correlationId: 'req-1',
        retryAfter: 42,
      },
    });
  });

  it('reports field codes and remaining attempts', () => {
    const { res, state } = fakeResponse();
    const error = new IdentityError('VALIDATION_FAILED', {
      fields: [{ field: 'code', code: 'CODE_INCORRECT' }],
      attemptsLeft: 3,
    });
    new IdentityExceptionFilter().catch(error, host(res));
    expect(state.status).toBe(400);
    expect(state.body).toMatchObject({
      error: {
        code: 'VALIDATION_FAILED',
        fields: [{ field: 'code', code: 'CODE_INCORRECT' }],
        attemptsLeft: 3,
      },
    });
  });

  it('hides unexpected errors', () => {
    const { res, state } = fakeResponse();
    new IdentityExceptionFilter().catch(new Error('SELECT * FROM identity.account'), host(res));
    expect(state.status).toBe(500);
    expect(JSON.stringify(state.body)).not.toContain('SELECT');
  });
});

describe('JSON body errors', () => {
  it('answers malformed or oversized JSON with the 400 envelope, never an HTML page', () => {
    for (const type of ['entity.parse.failed', 'entity.too.large', 'charset.unsupported']) {
      const { res, state } = fakeResponse();
      let forwarded = false;
      jsonBodyErrors({ type }, {} as Request, res, () => {
        forwarded = true;
      });
      expect(forwarded).toBe(false);
      expect(state.status).toBe(400);
      expect(state.headers['Cache-Control']).toBe('no-store');
      expect(state.body).toEqual({
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Request is not valid',
          correlationId: 'req-1',
        },
      });
    }
  });

  it('passes other errors on unchanged', () => {
    const { res, state } = fakeResponse();
    const error = new Error('other');
    let forwarded: unknown;
    jsonBodyErrors(error, {} as Request, res, (value?: unknown) => {
      forwarded = value;
    });
    expect(forwarded).toBe(error);
    expect(state.status).toBe(0);
  });
});
