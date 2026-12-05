import { OwnerDatabaseError, classify, ownerPoolSize } from './owner-database.service';

describe('owner database pool size', () => {
  it('defaults to one connection and accepts a bounded positive integer', () => {
    expect(ownerPoolSize({})).toBe(1);
    expect(ownerPoolSize({ MDZ_DATABASE_OWNER_POOL_MAX: '' })).toBe(1);
    expect(ownerPoolSize({ MDZ_DATABASE_OWNER_POOL_MAX: '4' })).toBe(4);
  });

  it('rejects zero, fractions, signs and values over the hard cap', () => {
    for (const value of ['0', '1.5', '-2', '+3', '21', 'four', ' 4']) {
      expect(() => ownerPoolSize({ MDZ_DATABASE_OWNER_POOL_MAX: value })).toThrow(
        'Invalid database pool configuration',
      );
    }
  });
});

describe('database error classification', () => {
  it('maps a transaction that could not start or finish in time to UNAVAILABLE (503)', () => {
    expect(classify({ code: 'P2028' })).toEqual(new OwnerDatabaseError('UNAVAILABLE'));
    expect(classify({ code: 'P2028' }).kind).toBe('UNAVAILABLE');
  });

  it('keeps uniqueness conflicts, serialization retries and unknown failures distinct', () => {
    expect(classify({ code: 'P2002' }).kind).toBe('CONFLICT');
    expect(classify({ cause: { originalCode: '23505' } }).kind).toBe('CONFLICT');
    expect(classify({ cause: { code: '40001' } }).kind).toBe('RETRYABLE');
    expect(classify(new Error('boom')).kind).toBe('FAILED');
  });
});
