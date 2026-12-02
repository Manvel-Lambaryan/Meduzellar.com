import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';
import { readDatabaseUrl } from './database-config.js';

@Injectable()
export class DatabaseHealthService implements OnModuleDestroy {
  private readonly pool: Pool | undefined;

  constructor() {
    const connectionString = readDatabaseUrl(process.env);
    if (connectionString) {
      this.pool = new Pool({
        connectionString,
        max: 2,
        connectionTimeoutMillis: 5_000,
        idleTimeoutMillis: 10_000,
      });
    }
  }

  async check(): Promise<void> {
    if (!this.pool) return;
    try {
      await this.pool.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool?.end();
  }
}
