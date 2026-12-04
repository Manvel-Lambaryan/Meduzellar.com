import { isSameOrigin, normalizeEmail, parseSignup, validDatabaseUrl } from './early-access-input';

describe('normalizeEmail', () => {
  it('trims and lowercases a valid address', () => {
    expect(normalizeEmail('  Ana.Petrosyan+news@Example.AM ')).toBe(
      'ana.petrosyan+news@example.am',
    );
  });

  it.each([
    '',
    'plain',
    '@example.com',
    'a@',
    'a@b',
    'a@@example.com',
    'a b@example.com',
    'a..b@example.com',
    'a@-example.com',
    'a@example.c0m',
    `${'x'.repeat(65)}@example.com`,
    `a@${'x'.repeat(250)}.com`,
    42,
    null,
  ])('rejects %p', (value) => {
    expect(normalizeEmail(value)).toBeNull();
  });
});

describe('parseSignup', () => {
  it('accepts an email with consent', () => {
    expect(parseSignup({ email: 'a@example.com', consent: true, website: '' })).toEqual({
      kind: 'valid',
      email: 'a@example.com',
    });
  });

  it('requires explicit consent', () => {
    expect(parseSignup({ email: 'a@example.com' })).toEqual({ kind: 'invalid', reason: 'consent' });
    expect(parseSignup({ email: 'a@example.com', consent: 'yes' })).toEqual({
      kind: 'invalid',
      reason: 'consent',
    });
  });

  it('treats a filled honeypot as automation', () => {
    expect(parseSignup({ email: 'a@example.com', consent: true, website: 'x' })).toEqual({
      kind: 'bot',
    });
  });

  it('rejects unknown fields and non-object bodies', () => {
    expect(parseSignup({ email: 'a@example.com', consent: true, role: 'admin' })).toEqual({
      kind: 'invalid',
      reason: 'request',
    });
    expect(parseSignup(['a@example.com'])).toEqual({ kind: 'invalid', reason: 'request' });
    expect(parseSignup(null)).toEqual({ kind: 'invalid', reason: 'request' });
  });

  it('rejects an invalid email', () => {
    expect(parseSignup({ email: 'nope', consent: true })).toEqual({
      kind: 'invalid',
      reason: 'email',
    });
  });
});

describe('isSameOrigin', () => {
  it('matches the request host', () => {
    expect(isSameOrigin('https://meduzellar.com', 'meduzellar.com')).toBe(true);
    expect(isSameOrigin('http://localhost:3000', 'localhost:3000')).toBe(true);
  });

  it('rejects missing or foreign origins', () => {
    expect(isSameOrigin(null, 'meduzellar.com')).toBe(false);
    expect(isSameOrigin('https://evil.example', 'meduzellar.com')).toBe(false);
    expect(isSameOrigin('null', 'meduzellar.com')).toBe(false);
  });
});

describe('validDatabaseUrl', () => {
  const good =
    'postgresql://mdz_web_early_access:secret@ep-a-b-pooler.c-9.eu-central-1.aws.neon.tech/neondb?sslmode=verify-full';

  it('accepts the pooled insert-only role', () => {
    expect(validDatabaseUrl(good)).not.toBeNull();
  });

  it.each([
    undefined,
    'not a url',
    good.replace('mdz_web_early_access', 'neondb_owner'),
    good.replace('-pooler', ''),
    good.replace('verify-full', 'require'),
    good.replace('/neondb', '/other'),
  ])('rejects %p', (value) => {
    expect(validDatabaseUrl(value)).toBeNull();
  });
});
