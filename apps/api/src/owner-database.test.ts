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

  it('maps an unreachable, timed-out or full database to UNAVAILABLE (503), not FAILED (500)', () => {
    for (const code of ['P1001', 'P1002', 'P1008', 'P1017', 'P2037']) {
      expect(classify({ code }).kind).toBe('UNAVAILABLE');
    }
    for (const state of ['08006', '08001', '57P01', '57P03', '53300']) {
      expect(classify({ cause: { originalCode: state } }).kind).toBe('UNAVAILABLE');
    }
    // node-postgres pool timeout, as observed with a server that accepts TCP and never answers.
    expect(classify(new Error('Connection terminated due to connection timeout')).kind).toBe(
      'UNAVAILABLE',
    );
    expect(classify(new Error('Connection terminated unexpectedly')).kind).toBe('UNAVAILABLE');
  });

  it('keeps uniqueness conflicts, serialization retries and unknown failures distinct', () => {
    expect(classify({ code: 'P2002' }).kind).toBe('CONFLICT');
    expect(classify({ cause: { originalCode: '23505' } }).kind).toBe('CONFLICT');
    expect(classify({ cause: { code: '40001' } }).kind).toBe('RETRYABLE');
    expect(classify(new Error('boom')).kind).toBe('FAILED');
  });
});
