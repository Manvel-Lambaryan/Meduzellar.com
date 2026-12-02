import { spawnSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import { Client } from 'pg';

const project = 'wild-shadow-71256418';
const branch = 'br-spring-queen-bgwocfcj';
const endpoint = 'ep-round-flower-bg25eo0d';
const host = 'ep-round-flower-bg25eo0d.c-9.eu-central-1.aws.neon.tech';

function target(raw, role) {
  const url = new URL(raw ?? '');
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== host ||
    (url.port && url.port !== '5432') ||
    url.pathname !== '/neondb' ||
    url.username !== role ||
    !url.password ||
    url.hash ||
    url.searchParams.getAll('sslmode').join() !== 'verify-full' ||
    [...url.searchParams.keys()].some((key) => !['sslmode', 'channel_binding'].includes(key))
  ) {
    throw new Error();
  }
  return url;
}

function verifyBranch() {
  const args = ['api', '/projects/' + project + '/endpoints', '--output', 'json'];
  const command =
    process.platform === 'win32'
      ? spawnSync('cmd.exe', ['/d', '/s', '/c', 'neon.cmd ' + args.join(' ')], {
          encoding: 'utf8',
          timeout: 20000,
        })
      : spawnSync('neon', args, { encoding: 'utf8', timeout: 20000 });
  if (command.status !== 0) throw new Error();
  const response = JSON.parse(command.stdout);
  const endpoints = Array.isArray(response) ? response : response.endpoints;
  if (
    !endpoints?.some(
      (entry) =>
        entry.id === endpoint &&
        entry.branch_id === branch &&
        entry.project_id === project &&
        entry.host === host &&
        entry.type === 'read_write',
    )
  ) {
    throw new Error();
  }
}

async function verifiedClient(url, role, action) {
  const client = new Client({
    connectionString: url.href,
    connectionTimeoutMillis: 10000,
    query_timeout: 5000,
  });
  try {
    await client.connect();
    const stream = client.connection.stream;
    if (!stream.encrypted || !stream.authorized) throw new Error();
    const { rows } = await client.query(
      'SELECT current_user AS role, current_database() AS database, pg_is_in_recovery() AS replica',
    );
    const identity = rows[0];
    if (identity?.role !== role || identity.database !== 'neondb' || identity.replica) {
      throw new Error();
    }
    await action(client);
  } finally {
    await client.end();
  }
}

async function provision(admin, migrator) {
  const schema = readFileSync(new URL('../prisma/schema.prisma', import.meta.url), 'utf8');
  const list = schema.match(/schemas\s*=\s*(\[[^\]]+\])/u)?.[1];
  const namespaces = JSON.parse(list ?? 'null');
  if (
    !Array.isArray(namespaces) ||
    new Set(namespaces).size !== 20 ||
    namespaces.length !== 20 ||
    namespaces.some((scope) => !/^[a-z_]{1,40}$/u.test(scope))
  ) {
    throw new Error();
  }
  const password = decodeURIComponent(migrator.password);
  if (!/^[a-f0-9]{64}$/u.test(password)) throw new Error();
  await verifiedClient(admin, 'neondb_owner', async (client) => {
    const { rows } = await client.query(
      'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname = current_database()',
    );
    if (rows[0]?.owner !== 'neondb_owner') throw new Error();
    await client.query('BEGIN');
    try {
      await client.query("SELECT set_config('meduzellar.provision_password', $1, true)", [
        password,
      ]);
      await client.query(`
        DO $provision$
        BEGIN
          EXECUTE format(
            'CREATE ROLE mdz_migrator LOGIN NOINHERIT NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD %L',
            current_setting('meduzellar.provision_password')
          );
        EXCEPTION WHEN OTHERS THEN
          RAISE EXCEPTION USING ERRCODE = SQLSTATE, MESSAGE = 'Migration role creation failed';
        END
        $provision$;
      `);
      for (const namespace of namespaces) {
        const owner = 'mdz_owner_' + namespace;
        await client.query('CREATE ROLE ' + owner + ' NOLOGIN NOCREATEDB NOCREATEROLE NOBYPASSRLS');
        await client.query('GRANT ' + owner + ' TO mdz_migrator WITH SET TRUE, INHERIT FALSE');
      }
      await client.query('GRANT CONNECT ON DATABASE neondb TO mdz_api_runtime');
      await client.query('REVOKE CONNECT, TEMPORARY ON DATABASE neondb FROM PUBLIC');
      await client.query('GRANT CONNECT, CREATE ON DATABASE neondb TO mdz_migrator');
      await client.query('GRANT USAGE, CREATE ON SCHEMA public TO mdz_migrator');
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
  });
}

let stage = 'configuration';
try {
  const url = target(process.env.DATABASE_URL_UNPOOLED, 'mdz_migrator');
  stage = 'Neon development target';
  verifyBranch();
  if (process.argv[2] === 'provision' && process.argv.length === 3) {
    stage = 'development role provisioning';
    await provision(target(process.env.MDZ_DB_DEV_ADMIN_URL, 'neondb_owner'), url);
    console.log('Development database roles provisioned.');
    process.exit(0);
  }
  if (process.argv.length !== 2) throw new Error();
  await verifiedClient(url, 'mdz_migrator', async () => {});

  stage = 'Prisma migration';
  const prisma = fileURLToPath(new URL('../node_modules/prisma/build/index.js', import.meta.url));
  const env = { ...process.env, MDZ_PRISMA_VERIFIED_TARGET: url.href };
  delete env.MDZ_DB_DEV_ADMIN_URL;
  const result = spawnSync(process.execPath, [prisma, 'migrate', 'deploy'], {
    cwd: fileURLToPath(new URL('../', import.meta.url)),
    env,
    encoding: 'utf8',
    timeout: 180000,
  });
  if (result.status !== 0) {
    const code = result.stderr?.match(/\bP\d{4}\b/)?.[0];
    if (code) console.error('Prisma error: ' + code);
    throw new Error();
  }
  console.log('Development migration applied.');
} catch (error) {
  if (typeof error?.code === 'string' && /^[0-9A-Z]{5}$/u.test(error.code)) {
    console.error('PostgreSQL SQLSTATE: ' + error.code);
  }
  console.error('Database foundation command failed at ' + stage + '.');
  process.exitCode = 1;
}
