import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import pg from 'pg';

/**
 * Local PostgreSQL for B-01 development and tests (owner decision 2026-12-05: Homebrew
 * PostgreSQL 17 on loopback). Creates the same role model as the Neon development branch
 * (ADR-013/014): a migrator, one NOLOGIN owner role per schema, and the runtime roles.
 *
 *   node scripts/local-database.mjs setup meduzellar_dev|meduzellar_test
 *   node scripts/local-database.mjs migrate meduzellar_dev|meduzellar_test
 *   node scripts/local-database.mjs reset meduzellar_test      (drop and recreate; test only)
 *
 * `setup` also creates the `vector` extension (pgvector, part of Postgres.app), which only a
 * superuser may do; `migrate` runs `setup` first, so one command keeps a database current.
 *
 * Refuses production, non-loopback hosts and any other database name. Local roles have no
 * password: Homebrew's cluster trusts loopback connections from this machine only.
 */
const [command, database] = process.argv.slice(2);
const admin = new URL(process.env.MDZ_LOCAL_ADMIN_URL ?? 'postgresql://127.0.0.1:5432/postgres');

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (process.env.NODE_ENV === 'production')
  fail('Local database commands are not available in production.');
if (!['127.0.0.1', 'localhost'].includes(admin.hostname))
  fail('MDZ_LOCAL_ADMIN_URL must be on loopback.');
if (
  !['setup', 'migrate', 'reset'].includes(command) ||
  !/^meduzellar_(dev|test)$/.test(database ?? '')
) {
  fail('Usage: local-database.mjs setup|migrate|reset meduzellar_dev|meduzellar_test');
}
if (command === 'reset' && database !== 'meduzellar_test')
  fail('Only the test database can be reset.');

const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
const namespaces = JSON.parse(schema.match(/schemas\s*=\s*(\[[^\]]+\])/u)?.[1] ?? 'null');
if (
  !Array.isArray(namespaces) ||
  namespaces.length !== 20 ||
  namespaces.some((n) => !/^[a-z_]{1,40}$/u.test(n))
) {
  fail('Unexpected schema list.');
}
// Every login role a migration grants to: the API's Identity, Messenger, Professional Network,
// Marketplace, Organizations and Support roles and the web app's early-access writer (20261204000100_early_access_signup
// fails without it).
const runtimeRoles = [
  'mdz_api_identity',
  'mdz_api_messenger',
  'mdz_api_professional_network',
  'mdz_api_marketplace',
  // MA-DEC-040 workspaces and MA-DEC-039/040 support requests.
  'mdz_api_organizations',
  'mdz_api_support',
  // MA-DEC-044 AI Studio.
  'mdz_api_custom_ai',
  'mdz_web_early_access',
];

async function withClient(url, action) {
  const client = new pg.Client({ connectionString: url.href, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    return await action(client);
  } finally {
    await client.end();
  }
}

async function roleExists(client, name) {
  return (await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [name])).rowCount === 1;
}

async function setup() {
  await withClient(admin, async (client) => {
    if (!(await roleExists(client, 'mdz_migrator'))) {
      await client.query(
        'CREATE ROLE mdz_migrator LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS',
      );
    }
    for (const namespace of namespaces) {
      const owner = `mdz_owner_${namespace}`;
      if (!(await roleExists(client, owner))) {
        await client.query(`CREATE ROLE ${owner} NOLOGIN NOCREATEDB NOCREATEROLE NOBYPASSRLS`);
        await client.query(`GRANT ${owner} TO mdz_migrator WITH SET TRUE, INHERIT FALSE`);
      }
    }
    for (const role of runtimeRoles) {
      if (!(await roleExists(client, role))) {
        await client.query(
          `CREATE ROLE ${role} LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 10`,
        );
      }
    }
    const exists =
      (await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [database])).rowCount ===
      1;
    if (!exists) await client.query(`CREATE DATABASE ${database}`);
    await client.query(`REVOKE CONNECT, TEMPORARY ON DATABASE ${database} FROM PUBLIC`);
    await client.query(`GRANT CONNECT, CREATE ON DATABASE ${database} TO mdz_migrator`);
    for (const role of runtimeRoles)
      await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${role}`);
  });
  const target = new URL(admin.href);
  target.pathname = `/${database}`;
  await withClient(target, async (client) => {
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await client.query('GRANT USAGE, CREATE ON SCHEMA public TO mdz_migrator');
    const vector = await client.query(
      "SELECT 1 FROM pg_available_extensions WHERE name = 'vector'",
    );
    if (vector.rowCount !== 1) {
      fail('PostgreSQL has no `vector` extension (pgvector). Postgres.app 17 includes it.');
    }
    await client.query('CREATE EXTENSION IF NOT EXISTS vector');
  });
  console.log(`Local database ${database} and roles are ready.`);
}

async function migrate() {
  await setup();
  const target = new URL(`postgresql://mdz_migrator@${admin.host}/${database}`);
  const prisma = fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url));
  const env = { ...process.env, MDZ_PRISMA_LOCAL_TARGET: target.href };
  delete env.MDZ_PRISMA_VERIFIED_TARGET;
  const result = spawnSync(process.execPath, [prisma, 'migrate', 'deploy'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env,
    encoding: 'utf8',
    timeout: 180000,
  });
  process.stdout.write(result.stdout ?? '');
  if (result.status !== 0) {
    process.stderr.write(result.stderr ?? '');
    fail('Local migration failed.');
  }
}

async function reset() {
  await withClient(admin, async (client) => {
    await client.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
  });
  await migrate();
}

if (command === 'setup') await setup();
else if (command === 'migrate') await migrate();
else await reset();
