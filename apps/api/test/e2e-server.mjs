/**
 * One real API instance for the browser scenarios in apps/web/e2e-integration, configured
 * only from the values below: a disposable local database and Redis, a file mailbox.
 * Usage: node test/e2e-server.mjs <port>   (after `pnpm --filter @meduzellar/api build`)
 */
import { createRequire } from 'node:module';
import process from 'node:process';

const port = Number(process.argv[2]);
const dbPort = process.env.MDZ_TEST_DB_PORT ?? '5432';
const redis = new globalThis.URL(process.env.MDZ_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379');
redis.pathname = '/11';
const web = process.env.E2E_WEB_URL ?? 'http://localhost:3410';
const mailbox = process.env.E2E_MAILBOX_DIR;
if (!Number.isInteger(port) || !mailbox)
  throw new Error('Usage: E2E_MAILBOX_DIR=<dir> node test/e2e-server.mjs <port>');

const db = (role) => `postgresql://${role}@127.0.0.1:${dbPort}/meduzellar_test`;
const environment = {
  NODE_ENV: 'test',
  IDENTITY_ENABLED: '1',
  MESSENGER_ENABLED: '1',
  PROFESSIONAL_PROFILE_ENABLED: '1',
  MESSENGER_KEK: 'c3'.repeat(32),
  PLATFORM_PUBLIC_ORIGIN: web,
  MDZ_DATABASE_LOCAL: '1',
  MDZ_DATABASE_IDENTITY_URL: db('mdz_api_identity'),
  MDZ_DATABASE_MESSENGER_URL: db('mdz_api_messenger'),
  MDZ_DATABASE_PROFESSIONAL_NETWORK_URL: db('mdz_api_professional_network'),
  MDZ_DATABASE_API_OWNER_POOLS: '3',
  MDZ_DATABASE_OWNER_POOL_MAX: '4',
  MDZ_DATABASE_CONNECTION_LIMIT: '30',
  MDZ_DATABASE_API_REPLICAS: '2',
  MDZ_DATABASE_WORKER_CONNECTIONS: '0',
  MDZ_DATABASE_RESERVED_CONNECTIONS: '1',
  REDIS_URL: redis.href,
  IDENTITY_CODE_PEPPER: 'a1'.repeat(32),
  IDENTITY_DATA_KEY: 'b2'.repeat(32),
  EMAIL_ADAPTER: 'file',
  SMS_ADAPTER: 'none',
  IDENTITY_PHONE_REQUIRED: '0',
  IDENTITY_MAILBOX_DIR: mailbox,
  BREACHED_PASSWORD_CHECK: '0',
};
Object.assign(process.env, environment);

const require = createRequire(import.meta.url);
const { createApi } = require('../dist/server.js');
const { app } = await createApi({ ...environment });
await app.listen(port, '127.0.0.1');
process.stdout.write(`api on ${port}\n`);
process.on('SIGTERM', () => {
  void app.close().finally(() => process.exit(0));
});
