import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { databaseOwners, type DatabaseOwner } from './database-owners.js';
import { PrismaClient } from './generated/prisma/client.js';
import { failureName } from './logger.js';

function configuredInteger(key: string, minimum: number): number {
  const raw = process.env[key];
  const number = Number(raw);
  if (!raw || !/^\d+$/.test(raw) || !Number.isSafeInteger(number) || number < minimum) {
    throw new Error('Invalid database pool configuration');
  }
  return number;
}

/**
 * Connections per owner pool. Optional and 1 by default (the original budget); raise it so
 * concurrent requests of one owner do not queue behind a single connection.
 */
export function ownerPoolSize(env: Record<string, string | undefined> = process.env): number {
  const raw = env.MDZ_DATABASE_OWNER_POOL_MAX;
  if (raw === undefined || raw === '') return 1;
  const number = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(number) || number < 1 || number > 20) {
    throw new Error('Invalid database pool configuration');
  }
  return number;
}

function ownerCapacity(): { owners: number; poolSize: number } {
  const ownersPerApi = configuredInteger('MDZ_DATABASE_API_OWNER_POOLS', 1);
  const limit = configuredInteger('MDZ_DATABASE_CONNECTION_LIMIT', 1);
  const apiReplicas = configuredInteger('MDZ_DATABASE_API_REPLICAS', 1);
  const workerConnections = configuredInteger('MDZ_DATABASE_WORKER_CONNECTIONS', 0);
  const reserve = configuredInteger('MDZ_DATABASE_RESERVED_CONNECTIONS', 1);
  const poolSize = ownerPoolSize();
  const required = apiReplicas * (ownersPerApi * poolSize + 2) + workerConnections + reserve;
  if (ownersPerApi > databaseOwners.length || required > limit) {
    throw new Error('Database connection budget unavailable');
  }
  return { owners: ownersPerApi, poolSize };
}

/**
 * Development and tests may use a loopback PostgreSQL (MDZ_DATABASE_LOCAL=1). It is refused
 * when NODE_ENV is production, so production keeps the Neon pooler and verify-full rules.
 */
export function localDatabaseAllowed(env: Record<string, string | undefined>): boolean {
  if (env.MDZ_DATABASE_LOCAL !== '1') return false;
  if (env.NODE_ENV === 'production') {
    throw new Error('Local database mode is not available in production');
  }
  return true;
}

function localConnection(url: URL, owner: DatabaseOwner): string {
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['127.0.0.1', 'localhost'].includes(url.hostname) ||
    url.username !== `mdz_api_${owner}` ||
    url.pathname.length < 2 ||
    url.hash ||
    [...url.searchParams.keys()].length > 0
  ) {
    throw new Error();
  }
  return url.href;
}

/** Base class for decisions a domain raises inside `withOwner`; they are not database failures. */
export class DomainError extends Error {}

/** Database failures callers may act on; never carries SQL, values or connection details. */
export class OwnerDatabaseError extends Error {
  constructor(readonly kind: 'CONFLICT' | 'RETRYABLE' | 'UNAVAILABLE' | 'FAILED') {
    super('Owner database operation failed');
  }
}

/** @internal exported for tests */
export function classify(error: unknown): OwnerDatabaseError {
  if (error instanceof OwnerDatabaseError) return error;
  const code = (error as { code?: unknown })?.code;
  const cause = (error as { cause?: { code?: unknown; originalCode?: unknown } })?.cause;
  const sqlState = [cause?.originalCode, cause?.code, code].find(
    (value): value is string => typeof value === 'string' && /^[0-9A-Z]{5}$/.test(value),
  );
  if (code === 'P2002' || sqlState === '23505') return new OwnerDatabaseError('CONFLICT');
  // Interactive transaction could not start in time (maxWait) or ran past its timeout: the
  // database is busy, not broken. Callers answer 503 so clients may retry.
  if (code === 'P2028') return new OwnerDatabaseError('UNAVAILABLE');
  if (unreachable(error, code, sqlState)) return new OwnerDatabaseError('UNAVAILABLE');
  if (code === 'P2034' || sqlState === '40001' || sqlState === '40P01') {
    return new OwnerDatabaseError('RETRYABLE');
  }
  return new OwnerDatabaseError('FAILED');
}

// Prisma codes for a server that cannot be reached, timed out, closed the connection or has no
// free connection slot (P1001, P1002, P1008, P1017, P2037).
const unreachableCodes = new Set(['P1001', 'P1002', 'P1008', 'P1017', 'P2037']);
// PostgreSQL: connection exceptions (class 08), shutdown and start-up (57P01-57P03), and
// too many connections (53300).
const unreachableStates = /^(08...|57P0[123]|53300)$/;
// node-postgres raises these as plain errors, without a code, when the pool cannot connect in
// time or the server drops the socket. Prisma's adapter passes them through unchanged.
const unreachableMessages = [
  'Connection terminated due to connection timeout',
  'Connection terminated unexpectedly',
  'timeout exceeded when trying to connect',
];

// A database that is waking up (for example a Neon cold start) or briefly unreachable is
// a temporary condition: callers answer 503 so clients may retry, not 500.
function unreachable(error: unknown, code: unknown, sqlState: string | undefined): boolean {
  if (typeof code === 'string' && unreachableCodes.has(code)) return true;
  if (sqlState && unreachableStates.test(sqlState)) return true;
  const message = (error as { message?: unknown })?.message;
  return (
    typeof message === 'string' && unreachableMessages.some((known) => message.includes(known))
  );
}

function connectionFor(owner: DatabaseOwner): string {
  try {
    const raw = process.env[`MDZ_DATABASE_${owner.toUpperCase()}_URL`] ?? '';
    const url = new URL(raw);
    if (localDatabaseAllowed(process.env)) return localConnection(url, owner);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !/-pooler\..+\.neon\.tech$/.test(url.hostname) ||
      url.username !== `mdz_api_${owner}` ||
      !url.password ||
      url.pathname.length < 2 ||
      url.hash ||
      url.searchParams.getAll('sslmode').join() !== 'verify-full'
    ) {
      throw new Error();
    }
    for (const key of url.searchParams.keys()) {
      if (!['sslmode', 'channel_binding'].includes(key)) throw new Error();
    }
    return url.href;
  } catch {
    throw new Error('Invalid owner database configuration');
  }
}

interface OwnerResources {
  client: PrismaClient;
  pool: Pool;
}

@Injectable()
export class OwnerDatabaseService implements OnModuleDestroy {
  private readonly active = new Map<DatabaseOwner, Promise<OwnerResources>>();
  private stopping = false;
  private readonly log = new Logger('Database');

  async withOwner<T>(
    owner: DatabaseOwner,
    operation: (client: PrismaClient) => Promise<T>,
  ): Promise<T> {
    if (this.stopping || !databaseOwners.includes(owner)) {
      throw new OwnerDatabaseError('UNAVAILABLE');
    }
    let current = this.active.get(owner);
    if (!current) {
      const capacity = ownerCapacity();
      // One pool is kept for Identity: no other module may leave sign-in without one.
      const kept = owner === 'identity' || this.active.has('identity') ? 0 : 1;
      if (this.active.size + kept >= capacity.owners) {
        this.log.warn(`No database pool is left for ${owner} (MDZ_DATABASE_API_OWNER_POOLS)`);
        throw new OwnerDatabaseError('UNAVAILABLE');
      }
      const url = connectionFor(owner);
      current = this.start(url, capacity.poolSize).catch((error: unknown) => {
        this.active.delete(owner);
        this.log.error(`The ${owner} database did not connect: ${failureName(error)}`);
        throw new OwnerDatabaseError('UNAVAILABLE');
      });
      this.active.set(owner, current);
    }

    let client: PrismaClient;
    try {
      client = (await current).client;
    } catch {
      throw new OwnerDatabaseError('UNAVAILABLE');
    }
    try {
      return await operation(client);
    } catch (error) {
      // Domain decisions raised inside the operation pass through unchanged.
      if (error instanceof DomainError) throw error;
      const failure = classify(error);
      // Callers only learn the kind, so the cause is recorded here (a missing table, say).
      if (failure.kind === 'FAILED' || failure.kind === 'UNAVAILABLE') {
        this.log.error(`The ${owner} database failed: ${failureName(error)}`);
      }
      throw failure;
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    const resources = await Promise.allSettled(this.active.values());
    this.active.clear();
    await Promise.all(
      resources.map(async (entry) => {
        if (entry.status === 'fulfilled') {
          try {
            await entry.value.client.$disconnect();
          } finally {
            await entry.value.pool.end();
          }
        }
      }),
    );
  }

  private async start(connectionString: string, max: number): Promise<OwnerResources> {
    const pool = new Pool({
      connectionString,
      max,
      connectionTimeoutMillis: 2500,
      idleTimeoutMillis: 10000,
      query_timeout: 5000,
      statement_timeout: 5000,
      // The Prisma pg adapter sends and reads DateTime values without an offset; a non-UTC
      // server time zone would shift every stored timestamptz. Pin the session to UTC.
      options: '-c TimeZone=UTC',
    });
    pool.on('error', () => {
      // Idle pg errors may contain connection details. Callers receive a generic error.
    });
    try {
      const client = new PrismaClient({
        adapter: new PrismaPg(pool),
        transactionOptions: { maxWait: 2500, timeout: 5000 },
      });
      await client.$connect();
      return { client, pool };
    } catch {
      await pool.end();
      throw new Error('Owner database unavailable');
    }
  }
}
