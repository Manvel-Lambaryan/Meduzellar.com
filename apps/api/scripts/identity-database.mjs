/**
 * Provisions the B-01 Identity database on a Neon branch.
 *
 *   node scripts/identity-database.mjs              # development branch
 *   node scripts/identity-database.mjs production   # production branch (G-11, owner 2026-12-05)
 *
 *
 * Steps (idempotent): verify the Neon branch, ensure the least-privilege runtime role
 * `mdz_api_identity` (it must exist before the Identity migration grants to it), apply
 * Prisma migrations as `mdz_migrator`, then verify the role can SELECT/INSERT/UPDATE the
 * `identity` schema, cannot DELETE (G-8) and cannot reach any other schema.
 *
 * The branch owner credential is read from the Neon CLI into memory only. The generated
 * password is written to the ignored `.local/database/<target>.env`; for development also to
 * the API's local settings in the ignored `.env.local`. No secret is printed.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import console from 'node:console';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import pg from 'pg';

const project = 'wild-shadow-71256418';
const targets = {
  development: { branch: 'br-spring-queen-bgwocfcj', endpoint: 'ep-round-flower-bg25eo0d' },
  production: { branch: 'br-rough-block-bg8crst9', endpoint: 'ep-cold-butterfly-bgonr70i' },
};
const target = process.argv[2] ?? 'development';
const { branch, endpoint } = Object.hasOwn(targets, target) ? targets[target] : {};
const domain = '.c-9.eu-central-1.aws.neon.tech';
const role = 'mdz_api_identity';
const root = new URL('../../../', import.meta.url);

function neon(args) {
  const result =
    process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'neon.cmd ' + args.join(' ')], {
          encoding: 'utf8',
          timeout: 30000,
        })
      : spawnSync('neon', args, { encoding: 'utf8', timeout: 30000 });
  if (result.status !== 0) throw new Error();
  return result.stdout.trim();
}

function verifyBranch() {
  const response = JSON.parse(
    neon(['api', '/projects/' + project + '/endpoints', '--output', 'json']),
  );
  const endpoints = Array.isArray(response) ? response : response.endpoints;
  if (
    !endpoints?.some(
      (entry) =>
        entry.id === endpoint &&
        entry.branch_id === branch &&
        entry.host === endpoint + domain &&
        entry.type === 'read_write',
    )
  ) {
    throw new Error();
  }
}

function roleUrl(name, password, pooled) {
  const url = new URL('postgresql://' + endpoint + (pooled ? '-pooler' : '') + domain + '/neondb');
  url.username = name;
  url.password = password;
  url.searchParams.set('sslmode', 'verify-full');
  return url;
}

function checkedUrl(raw, name, pooled) {
  const url = new URL(raw);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== endpoint + (pooled ? '-pooler' : '') + domain ||
    url.pathname !== '/neondb' ||
    url.username !== name ||
    !url.password
  ) {
    throw new Error();
  }
  url.search = '';
  url.searchParams.set('sslmode', 'verify-full');
  return url;
}

function readEnvFile(file) {
  if (!existsSync(file)) return {};
  const values = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/u)) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/u);
    if (match) values[match[1]] = match[2].replace(/^(["'])(.*)\1$/u, '$2');
  }
  return values;
}

function writeEnvKeys(file, entries) {
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split(/\r?\n/u) : [];
  for (const [key, value] of Object.entries(entries)) {
    const index = lines.findIndex((line) => line.startsWith(key + '='));
    if (index >= 0) lines[index] = key + '=' + value;
    else lines.splice(lines.at(-1) === '' ? lines.length - 1 : lines.length, 0, key + '=' + value);
  }
  if (lines.at(-1) !== '') lines.push('');
  writeFileSync(file, lines.join('\n'), { mode: 0o600 });
}

async function connect(url, name) {
  const client = new pg.Client({
    connectionString: url.href,
    connectionTimeoutMillis: 10000,
    query_timeout: 15000,
  });
  client.on('error', () => {});
  await client.connect();
  const stream = client.connection.stream;
  if (!stream.encrypted || !stream.authorized) throw new Error();
  const { rows } = await client.query(
    'SELECT current_user AS role, current_database() AS database, pg_is_in_recovery() AS replica',
  );
  if (rows[0]?.role !== name || rows[0].database !== 'neondb' || rows[0].replica) {
    throw new Error();
  }
  return client;
}

async function provision(admin, secrets) {
  const { rows } = await admin.query(
    'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = current_database()',
  );
  if (rows[0]?.owner !== 'neondb_owner') throw new Error();
  const owner = await admin.query("SELECT 1 FROM pg_roles WHERE rolname = 'mdz_owner_identity'");
  if (owner.rows.length !== 1) throw new Error('missing owner role');
  await admin.query('BEGIN');
  try {
    const existing = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
    const exists = existing.rows.length === 1;
    if (!exists || !secrets.identity) {
      secrets.identity = randomBytes(32).toString('hex');
      await admin.query("SELECT set_config('meduzellar.provision_password', $1, true)", [
        secrets.identity,
      ]);
      // The password never enters SQL text; the role name and options are constants.
      await admin.query(`
        DO $provision$
        BEGIN
          EXECUTE format(
            '${exists ? 'ALTER' : 'CREATE'} ROLE ${role} ${exists ? '' : 'LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 20 '}PASSWORD %L',
            current_setting('meduzellar.provision_password')
          );
        EXCEPTION WHEN OTHERS THEN
          RAISE EXCEPTION USING ERRCODE = SQLSTATE, MESSAGE = 'Login role provisioning failed';
        END
        $provision$;
      `);
    }
    await admin.query(`ALTER ROLE ${role} SET statement_timeout = '15s'`);
    await admin.query('GRANT CONNECT ON DATABASE neondb TO ' + role);
    await admin.query('COMMIT');
  } catch (error) {
    await admin.query('ROLLBACK');
    throw error;
  }
}

function migrate(migratorUrl) {
  const prisma = fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url));
  const env = { ...process.env, MDZ_PRISMA_VERIFIED_TARGET: migratorUrl.href };
  const result = spawnSync(process.execPath, [prisma, 'migrate', 'deploy'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env,
    encoding: 'utf8',
    timeout: 180000,
  });
  if (result.status !== 0) {
    const code = result.stderr?.match(/\bP\d{4}\b/u)?.[0];
    if (code) console.error('Prisma error: ' + code);
    throw new Error();
  }
}

/** Development-only domain runtime roles (B-03a, Marketplace M1), before their migrations. */
async function provisionDomainRole(admin, secrets, name, key) {
  const existing = await admin.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [name]);
  const exists = existing.rows.length === 1;
  await admin.query('BEGIN');
  try {
    if (!exists || !secrets[key]) {
      secrets[key] = randomBytes(32).toString('hex');
      await admin.query("SELECT set_config('meduzellar.provision_password', $1, true)", [
        secrets[key],
      ]);
      await admin.query(`
        DO $provision$
        BEGIN
          EXECUTE format(
            '${exists ? 'ALTER' : 'CREATE'} ROLE ${name} ${exists ? '' : 'LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 10 '}PASSWORD %L',
            current_setting('meduzellar.provision_password')
          );
        EXCEPTION WHEN OTHERS THEN
          RAISE EXCEPTION USING ERRCODE = SQLSTATE, MESSAGE = 'Login role provisioning failed';
        END
        $provision$;
      `);
    }
    await admin.query(`ALTER ROLE ${name} SET statement_timeout = '15s'`);
    await admin.query('GRANT CONNECT ON DATABASE neondb TO ' + name);
    await admin.query('COMMIT');
  } catch (error) {
    await admin.query('ROLLBACK');
    throw error;
  }
}

async function verifyRole(url) {
  const client = await connect(url, role);
  try {
    const { rows } = await client.query(`
      SELECT
        bool_and(has_table_privilege(c.oid, 'SELECT')
          AND has_table_privilege(c.oid, 'INSERT')
          AND has_table_privilege(c.oid, 'UPDATE')) AS can_write,
        bool_or(has_table_privilege(c.oid, 'DELETE')
          OR has_table_privilege(c.oid, 'TRUNCATE')) AS can_delete,
        count(*)::int AS tables
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'identity' AND c.relkind = 'r'
    `);
    const other = await client.query(`
      SELECT bool_or(has_schema_privilege(nspname, 'USAGE')) AS reaches
      FROM pg_namespace
      WHERE nspname NOT IN ('identity', 'public', 'pg_catalog', 'information_schema')
        AND nspname NOT LIKE 'pg\\_%'
    `);
    const result = rows[0];
    if (result?.tables !== 11 || !result.can_write || result.can_delete || other.rows[0]?.reaches) {
      throw new Error();
    }
  } finally {
    await client.end();
  }
}

let stage = 'configuration';
try {
  if (process.argv.length > 3 || !branch) throw new Error('usage');
  // `migrate deploy` applies every pending migration. The owner opened production for all of
  // them on 2026-12-10 (MA-DEC-024 follow-up); the API still refuses what is not authorized.
  const secretsDir = new URL('.local/database/', root);
  const secretsFile = fileURLToPath(new URL(target + '.env', secretsDir));
  mkdirSync(secretsDir, { recursive: true });
  const stored = readEnvFile(secretsFile);
  if (!stored.MDZ_MIGRATOR_URL) throw new Error('missing migrator secret');
  const migratorUrl = checkedUrl(stored.MDZ_MIGRATOR_URL, 'mdz_migrator', false);
  const secrets = {};
  if (stored.MDZ_DATABASE_IDENTITY_URL) {
    secrets.identity = checkedUrl(stored.MDZ_DATABASE_IDENTITY_URL, role, true).password;
  }

  const networkName = 'mdz_api_professional_network';
  if (stored.MDZ_DATABASE_PROFESSIONAL_NETWORK_URL) {
    secrets.network = checkedUrl(
      stored.MDZ_DATABASE_PROFESSIONAL_NETWORK_URL,
      networkName,
      true,
    ).password;
  }
  const messengerName = 'mdz_api_messenger';
  if (stored.MDZ_DATABASE_MESSENGER_URL) {
    secrets.messenger = checkedUrl(stored.MDZ_DATABASE_MESSENGER_URL, messengerName, true).password;
  }
  const marketplaceName = 'mdz_api_marketplace';
  if (stored.MDZ_DATABASE_MARKETPLACE_URL) {
    secrets.marketplace = checkedUrl(
      stored.MDZ_DATABASE_MARKETPLACE_URL,
      marketplaceName,
      true,
    ).password;
  }

  stage = 'Neon branch verification';
  verifyBranch();
  stage = 'branch owner connection';
  const adminUrl = checkedUrl(
    neon([
      'connection-string',
      branch,
      '--project-id',
      project,
      '--role-name',
      'neondb_owner',
      '--database-name',
      'neondb',
    ]),
    'neondb_owner',
    false,
  );
  const admin = await connect(adminUrl, 'neondb_owner');
  try {
    stage = 'role provisioning';
    await provision(admin, secrets);
    await provisionDomainRole(admin, secrets, networkName, 'network');
    await provisionDomainRole(admin, secrets, marketplaceName, 'marketplace');
    // The messenger migration grants to this role, so it must exist before migrating.
    await provisionDomainRole(admin, secrets, messengerName, 'messenger');
  } finally {
    await admin.end();
  }
  const identityUrl = roleUrl(role, secrets.identity, true);
  const urls = {
    MDZ_DATABASE_IDENTITY_URL: identityUrl.href,
    MDZ_DATABASE_PROFESSIONAL_NETWORK_URL: roleUrl(networkName, secrets.network, true).href,
    MDZ_DATABASE_MARKETPLACE_URL: roleUrl(marketplaceName, secrets.marketplace, true).href,
    MDZ_DATABASE_MESSENGER_URL: roleUrl(messengerName, secrets.messenger, true).href,
  };
  writeEnvKeys(secretsFile, urls);
  if (target === 'development') {
    writeEnvKeys(fileURLToPath(new URL('.env.local', root)), urls);
  }

  stage = 'Prisma migration';
  await (await connect(migratorUrl, 'mdz_migrator')).end();
  migrate(migratorUrl);
  stage = 'runtime role verification';
  await verifyRole(identityUrl);
  console.log(
    `Identity database ready on ${target}. Credential saved to .local/database/${target}.env` +
      (target === 'development' ? ' and .env.local.' : '.'),
  );
} catch (error) {
  if (typeof error?.code === 'string' && /^[0-9A-Z]{5}$/u.test(error.code)) {
    console.error('PostgreSQL SQLSTATE: ' + error.code);
  }
  if (error?.message === 'usage') {
    console.error('Usage: node scripts/identity-database.mjs [development|production]');
  } else if (error?.message === 'missing migrator secret') {
    console.error(`Run db:early-access ${target} first; no mdz_migrator credential is stored.`);
  } else if (error?.message === 'missing owner role') {
    console.error(`mdz_owner_identity is missing; run db:early-access ${target} first.`);
  }
  console.error('Identity database command failed at ' + stage + '.');
  process.exitCode = 1;
}
