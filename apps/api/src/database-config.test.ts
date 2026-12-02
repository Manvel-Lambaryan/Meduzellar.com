import { readDatabaseUrl } from './database-config';

const neonUrl =
  'postgresql://app:secret@ep-example-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require';

describe('database environment policy', () => {
  it('keeps the B-00 foundation usable without a database, but requires one for a linked branch', () => {
    expect(readDatabaseUrl({})).toBeUndefined();
    expect(() => readDatabaseUrl({ NEON_BRANCH_ID: 'br-example' })).toThrow(
      'DATABASE_URL is required',
    );
    expect(() => readDatabaseUrl({ NODE_ENV: 'production' })).toThrow('DATABASE_URL is required');
  });

  it('rejects malformed credentials without exposing their value', () => {
    const invalid = 'postgresql://app:private-password@';
    expect(() => readDatabaseUrl({ DATABASE_URL: invalid })).toThrow('Invalid DATABASE_URL');
    try {
      readDatabaseUrl({ DATABASE_URL: invalid });
    } catch (error) {
      expect(String(error)).not.toContain('private-password');
    }
  });

  it('requires verified TLS for Neon and makes it explicit for the pg driver', () => {
    expect(() =>
      readDatabaseUrl({ DATABASE_URL: neonUrl.replace('sslmode=require', 'sslmode=disable') }),
    ).toThrow('requires verified TLS');
    expect(new URL(readDatabaseUrl({ DATABASE_URL: neonUrl })!).searchParams.get('sslmode')).toBe(
      'verify-full',
    );
  });
});
