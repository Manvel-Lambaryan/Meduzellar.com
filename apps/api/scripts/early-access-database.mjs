/**
 * Provisions the early-access waitlist database objects on one Neon branch.
 *
 *   node scripts/early-access-database.mjs development|production
 *
 * Steps (idempotent): verify the Neon branch, ensure the migration role and
 * the 20 owner roles, ensure the least-privilege web role
 * `mdz_web_early_access`, apply Prisma migrations as `mdz_migrator`, then
 * verify the web role can INSERT but cannot read the list.
 *
 * The branch owner credential is read from the Neon CLI into memory only.
 * Generated passwords are written to the ignored `.local/database/<target>.env`
 * (and, for development, `apps/web/.env.local`). No secret is printed.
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
  development: {
    branch: 'br-spring-queen-bgwocfcj',
    endpoint: 'ep-round-flower-bg25eo0d',
  },
  production: {
    branch: 'br-rough-block-bg8crst9',
    endpoint: 'ep-cold-butterfly-bgonr70i',
  },
};
const domain = '.c-9.eu-central-1.aws.neon.tech';
const webRole = 'mdz_web_early_access';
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

function verifyBranch({ branch, endpoint }) {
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

function roleUrl(target, role, password, pooled) {
  const host = target.endpoint + (pooled ? '-pooler' : '') + domain;
  const url = new URL('postgresql://' + host + '/neondb');
  url.username = role;
  url.password = password;
  url.searchParams.set('sslmode', 'verify-full');
  return url;
}

function checkedUrl(raw, target, role, pooled) {
  const url = new URL(raw);
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== target.endpoint + (pooled ? '-pooler' : '') + domain ||
    url.pathname !== '/neondb' ||
    url.username !== role ||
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

async function connect(url, role) {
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
  if (rows[0]?.role !== role || rows[0].database !== 'neondb' || rows[0].replica) {
    throw new Error();
  }
  return client;
}

function ownerNamespaces() {
  const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
  const namespaces = JSON.parse(schema.match(/schemas\s*=\s*(\[[^\]]+\])/u)?.[1] ?? 'null');
  if (
    !Array.isArray(namespaces) ||
    namespaces.length !== 20 ||
    new Set(namespaces).size !== 20 ||
    namespaces.some((scope) => !/^[a-z_]{1,40}$/u.test(scope))
  ) {
    throw new Error();
  }
  return namespaces;
}

const newPassword = () => randomBytes(32).toString('hex');

async function roleExists(client, role) {
  const { rows } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [role]);
  return rows.length === 1;
}

/** Creates or re-keys a login role without the password entering SQL text. */
async function setLoginRole(client, role, password, create, options) {
  await client.query("SELECT set_config('meduzellar.provision_password', $1, true)", [password]);
  await client.query(`
    DO $provision$
    BEGIN
      EXECUTE format(
        '${create ? 'CREATE' : 'ALTER'} ROLE ${role} ${create ? options + ' ' : ''}PASSWORD %L',
        current_setting('meduzellar.provision_password')
      );
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION USING ERRCODE = SQLSTATE, MESSAGE = 'Login role provisioning failed';
    END
    $provision$;
  `);
}

async function provision(admin, target, secrets) {
  const { rows } = await admin.query(
    'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = current_database()',
  );
  if (rows[0]?.owner !== 'neondb_owner') throw new Error();

  await admin.query('BEGIN');
  try {
    if (!(await roleExists(admin, 'mdz_migrator'))) {
      secrets.migrator = newPassword();
      await setLoginRole(
        admin,
        'mdz_migrator',
        secrets.migrator,
        true,
        'LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS',
      );
    } else if (!secrets.migrator) {
      throw new Error('missing migrator secret');
    }

    for (const namespace of ownerNamespaces()) {
      const owner = 'mdz_owner_' + namespace;
      if (!(await roleExists(admin, owner))) {
        await admin.query('CREATE ROLE ' + owner + ' NOLOGIN NOCREATEDB NOCREATEROLE NOBYPASSRLS');
      }
      await admin.query('GRANT ' + owner + ' TO mdz_migrator WITH SET TRUE, INHERIT FALSE');
    }

    const webExists = await roleExists(admin, webRole);
    if (!webExists || !secrets.web) {
      secrets.web = newPassword();
      await setLoginRole(
        admin,
        webRole,
        secrets.web,
        !webExists,
        'LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS CONNECTION LIMIT 20',
      );
    }
    await admin.query(`ALTER ROLE ${webRole} SET statement_timeout = '5s'`);

    if (await roleExists(admin, 'mdz_api_runtime')) {
      await admin.query('GRANT CONNECT ON DATABASE neondb TO mdz_api_runtime');
    }
    await admin.query('REVOKE CONNECT, TEMPORARY ON DATABASE neondb FROM PUBLIC');
    await admin.query('GRANT CONNECT, CREATE ON DATABASE neondb TO mdz_migrator');
    await admin.query('GRANT USAGE, CREATE ON SCHEMA public TO mdz_migrator');
    await admin.query('GRANT CONNECT ON DATABASE neondb TO ' + webRole);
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

async function verifyWebRole(url) {
  const client = await connect(url, webRole);
  try {
    const { rows } = await client.query(`
      SELECT
        has_column_privilege('notifications.early_access_signup', 'email', 'INSERT')
          AND has_column_privilege('notifications.early_access_signup', 'consented_at', 'INSERT')
          AND NOT has_column_privilege('notifications.early_access_signup', 'id', 'INSERT')
          AS can_insert,
        has_table_privilege('notifications.early_access_signup', 'SELECT') AS can_select,
        has_table_privilege('notifications.early_access_signup', 'UPDATE') AS can_update,
        has_table_privilege('notifications.early_access_signup', 'DELETE') AS can_delete
    `);
    const privileges = rows[0];
    if (
      !privileges?.can_insert ||
      privileges.can_select ||
      privileges.can_update ||
      privileges.can_delete
    ) {
      throw new Error();
    }
    // Functional check: the exact statement the web route runs, rolled back.
    await client.query('BEGIN');
    try {
      const insert =
        'INSERT INTO notifications.early_access_signup (email, consented_at) VALUES ($1, now()) ON CONFLICT DO NOTHING';
      const first = await client.query(insert, ['provision-check@example.invalid']);
      const second = await client.query(insert, ['provision-check@example.invalid']);
      if (first.rowCount !== 1 || second.rowCount !== 0) throw new Error();
    } finally {
      await client.query('ROLLBACK');
    }
  } finally {
    await client.end();
  }
}

let stage = 'configuration';
try {
  const name = process.argv[2];
  const target = targets[name];
  if (!target || process.argv.length !== 3) {
    throw new Error('usage');
  }

  const secretsDir = new URL('.local/database/', root);
  const secretsFile = fileURLToPath(new URL(name + '.env', secretsDir));
  mkdirSync(secretsDir, { recursive: true });
  const stored = readEnvFile(secretsFile);
  const secrets = {};
  if (stored.MDZ_MIGRATOR_URL) {
    secrets.migrator = checkedUrl(stored.MDZ_MIGRATOR_URL, target, 'mdz_migrator', false).password;
  } else if (name === 'development') {
    const local = readEnvFile(fileURLToPath(new URL('.env.platform-migration.local', root)));
    if (local.DATABASE_URL_UNPOOLED) {
      secrets.migrator = checkedUrl(
        local.DATABASE_URL_UNPOOLED,
        target,
        'mdz_migrator',
        false,
      ).password;
    }
  }
  if (stored.EARLY_ACCESS_DATABASE_URL) {
    secrets.web = checkedUrl(stored.EARLY_ACCESS_DATABASE_URL, target, webRole, true).password;
  }

  stage = 'Neon branch verification';
  verifyBranch(target);

  stage = 'branch owner connection';
  const adminUrl = checkedUrl(
    neon([
      'connection-string',
      target.branch,
      '--project-id',
      project,
      '--role-name',
      'neondb_owner',
      '--database-name',
      'neondb',
    ]),
    target,
    'neondb_owner',
    false,
  );
  const admin = await connect(adminUrl, 'neondb_owner');
  try {
    stage = 'role provisioning';
    await provision(admin, target, secrets);
  } finally {
    await admin.end();
  }

  const migratorUrl = roleUrl(target, 'mdz_migrator', secrets.migrator, false);
  const webUrl = roleUrl(target, webRole, secrets.web, true);
  writeEnvKeys(secretsFile, {
    MDZ_MIGRATOR_URL: migratorUrl.href,
    EARLY_ACCESS_DATABASE_URL: webUrl.href,
  });

  stage = 'Prisma migration';
  await (await connect(migratorUrl, 'mdz_migrator')).end();
  migrate(migratorUrl);

  stage = 'web role verification';
  await verifyWebRole(webUrl);

  if (name === 'development') {
    writeEnvKeys(fileURLToPath(new URL('apps/web/.env.local', root)), {
      EARLY_ACCESS_DATABASE_URL: webUrl.href,
    });
  }
  console.log(
    `Early-access database ready on ${name}. Web credential saved to .local/database/${name}.env` +
      (name === 'development' ? ' and apps/web/.env.local.' : '.'),
  );
} catch (error) {
  if (typeof error?.code === 'string' && /^[0-9A-Z]{5}$/u.test(error.code)) {
    console.error('PostgreSQL SQLSTATE: ' + error.code);
  }
  if (error?.message === 'usage') {
    console.error('Usage: node scripts/early-access-database.mjs development|production');
  } else if (error?.message === 'missing migrator secret') {
    console.error('mdz_migrator exists but no stored credential was found for this branch.');
  }
  console.error('Early-access database command failed at ' + stage + '.');
  process.exitCode = 1;
}
