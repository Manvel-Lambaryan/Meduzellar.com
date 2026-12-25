import { Logger } from '@nestjs/common';
import type { DatabaseOwner } from './database-owners';
import {
  OwnerDatabaseError,
  OwnerDatabaseService,
  classify,
  ownerPoolSize,
} from './owner-database.service';

describe('owner database pool budget', () => {
  const settings = {
    MDZ_DATABASE_LOCAL: '1',
    MDZ_DATABASE_API_OWNER_POOLS: '2',
    MDZ_DATABASE_CONNECTION_LIMIT: '20',
    MDZ_DATABASE_API_REPLICAS: '1',
    MDZ_DATABASE_WORKER_CONNECTIONS: '0',
    MDZ_DATABASE_RESERVED_CONNECTIONS: '1',
    MDZ_DATABASE_IDENTITY_URL: 'postgresql://mdz_api_identity@127.0.0.1:1/test',
    MDZ_DATABASE_MARKETPLACE_URL: 'postgresql://mdz_api_marketplace@127.0.0.1:1/test',
    MDZ_DATABASE_MESSENGER_URL: 'postgresql://mdz_api_messenger@127.0.0.1:1/test',
  };
  const before = { ...process.env };
  beforeAll(() => Logger.overrideLogger(false));
  beforeEach(() => Object.assign(process.env, settings));
  afterEach(() => {
    process.env = { ...before };
  });

  it('keeps one pool for Identity, whichever module asks first', async () => {
    const database = new OwnerDatabaseService();
    // No server: only the budget is under test.
    jest
      .spyOn(database as unknown as { start: () => Promise<unknown> }, 'start')
      .mockResolvedValue({ client: {} });
    const use = (owner: DatabaseOwner) => database.withOwner(owner, () => Promise.resolve(owner));

    await expect(use('marketplace')).resolves.toBe('marketplace');
    await expect(use('messenger')).rejects.toMatchObject({ kind: 'UNAVAILABLE' });
    await expect(use('identity')).resolves.toBe('identity');
  });
});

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
