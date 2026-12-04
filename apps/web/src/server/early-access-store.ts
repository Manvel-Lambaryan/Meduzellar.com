import { Pool } from 'pg';
import { validDatabaseUrl } from './early-access-input';

/**
 * Insert-only access to notifications.early_access_signup.
 *
 * The connecting role `mdz_web_early_access` holds INSERT on two columns and
 * nothing else, so this module cannot read, change or delete the list.
 */

const globalStore = globalThis as typeof globalThis & { earlyAccessPool?: Pool | null };

function pool(): Pool | null {
  if (globalStore.earlyAccessPool !== undefined) return globalStore.earlyAccessPool;
  const connectionString = validDatabaseUrl(process.env.EARLY_ACCESS_DATABASE_URL);
  const created = connectionString
    ? new Pool({
        connectionString,
        max: 3,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 10000,
        query_timeout: 5000,
      })
    : null;
  // Idle client errors can include connection details; callers get a generic failure.
  created?.on('error', () => {});
  globalStore.earlyAccessPool = created;
  return created;
}

export class EarlyAccessUnavailable extends Error {
  constructor() {
    super('Early-access storage unavailable');
  }
}

/** Stores a normalized email. A repeated address is accepted silently. */
export async function saveSignup(email: string): Promise<void> {
  const database = pool();
  if (!database) throw new EarlyAccessUnavailable();
  try {
    await database.query(
      'INSERT INTO notifications.early_access_signup (email, consented_at) VALUES ($1, now()) ON CONFLICT DO NOTHING',
      [email],
    );
  } catch {
    throw new EarlyAccessUnavailable();
  }
}
