import { spawn, spawnSync } from 'node:child_process';
import console from 'node:console';
import { existsSync, readFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout } from 'node:timers';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';
import { parseEnv } from 'node:util';

/**
 * `pnpm dev:local`: the whole local development environment with one command.
 *
 *   1. Checks the tools: Node (the version in .node-version), pnpm and git-ignored .env.local.
 *   2. Checks PostgreSQL and Redis on loopback. A service that is installed but stopped (for
 *      example after a reboot) is started with its own configuration; nothing is installed,
 *      reset or deleted. A missing one stops here with what to do.
 *   3. Runs the API (`pnpm dev:api`) and the web app (`pnpm dev:web`) together; Ctrl+C stops
 *      both, and if one exits the other is stopped too.
 *
 * `pnpm dev:local --check` only runs steps 1 and 2.
 *
 * Redis is started only with a configuration file, never bare: a bare `redis-server` writes
 * its dump.rdb into whatever folder it was started from. Set REDIS_CONF to choose the file.
 */
const root = fileURLToPath(new URL('..', import.meta.url));
const checkOnly = process.argv.includes('--check');
const windows = platform() === 'win32';

const ok = (message) => console.log(`  ok   ${message}`);
const info = (message) => console.log(`  ...  ${message}`);
function fail(message, help) {
  console.error(`  FAIL ${message}`);
  for (const line of help) console.error(`       ${line}`);
  process.exit(1);
}

function readEnvFile(name) {
  const file = join(root, name);
  return existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : undefined;
}

function which(command) {
  const result = spawnSync(windows ? 'where' : 'which', [command], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.split(/\r?\n/)[0].trim() : undefined;
}

/** Connects and, for Redis, sends PING; resolves with whether the service answered. */
function probe(port, host, ping) {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host });
    const done = (answer) => {
      socket.destroy();
      resolve(answer);
    };
    socket.setTimeout(1500, () => done(false));
    socket.once('error', () => done(false));
    socket.once('connect', () => {
      if (!ping) return done(true);
      socket.write('*1\r\n$4\r\nPING\r\n');
    });
    socket.once('data', (data) => done(data.toString().startsWith('+PONG')));
  });
}

async function waitFor(port, host, ping, seconds) {
  for (let elapsed = 0; elapsed < seconds * 2; elapsed += 1) {
    if (await probe(port, host, ping)) return true;
    await sleep(500);
  }
  return false;
}

function loopback(url, name, defaultPort) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    fail(`${name} in .env.local is not a URL`, ['Check .env.example for the expected form.']);
  }
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) {
    return undefined;
  }
  return { host: '127.0.0.1', port: Number(parsed.port || defaultPort) };
}

// 1. Tools and configuration.
console.log('Meduzellar local development: checking the environment');
const wanted = readFileSync(join(root, '.node-version'), 'utf8').trim();
const major = (version) => version.replace(/^v/, '').split('.')[0];
if (major(process.version) !== major(wanted)) {
  fail(`Node ${process.version}; this repository uses Node ${wanted}`, [
    `Install Node ${major(wanted)} (see .node-version) and run the command again.`,
  ]);
}
ok(`Node ${process.version}`);
if (!which('pnpm')) fail('pnpm not found', ['Enable it with: corepack enable pnpm']);
ok('pnpm');
const env = { ...readEnvFile('.env'), ...readEnvFile('.env.local'), ...process.env };
if (!readEnvFile('.env.local')) {
  fail('.env.local is missing', [
    'Copy .env.example to .env.local and fill in the local values.',
    'See docs/LOCAL_DEVELOPMENT.md.',
  ]);
}
ok('.env.local');

// 2. PostgreSQL.
const databaseUrl = env.MDZ_DATABASE_IDENTITY_URL;
const postgres = databaseUrl ? loopback(databaseUrl, 'MDZ_DATABASE_IDENTITY_URL', 5432) : undefined;
if (postgres) {
  if (await probe(postgres.port, postgres.host, false)) {
    ok(`PostgreSQL on ${postgres.host}:${postgres.port}`);
  } else {
    const app = '/Applications/Postgres.app';
    if (platform() === 'darwin' && existsSync(app)) {
      info('PostgreSQL is not running; starting Postgres.app');
      spawnSync('open', ['-g', '-a', app]);
      if (!(await waitFor(postgres.port, postgres.host, false, 30))) {
        fail('Postgres.app did not start PostgreSQL within 30 seconds', [
          'Open Postgres.app and press Start, then run the command again.',
        ]);
      }
      ok(`PostgreSQL on ${postgres.host}:${postgres.port} (started)`);
    } else {
      fail(`PostgreSQL is not answering on ${postgres.host}:${postgres.port}`, [
        'Start your local PostgreSQL 17 (Postgres.app, a service, or WSL) and run again.',
        'First time? See docs/LOCAL_DEVELOPMENT.md (pnpm --filter @meduzellar/api db:local).',
      ]);
    }
  }
} else {
  info('No loopback MDZ_DATABASE_IDENTITY_URL in .env.local: PostgreSQL check skipped');
}

// 3. Redis.
const redis = env.REDIS_URL ? loopback(env.REDIS_URL, 'REDIS_URL', 6379) : undefined;
if (redis) {
  if (await probe(redis.port, redis.host, true)) {
    ok(`Redis on ${redis.host}:${redis.port}`);
  } else if (windows) {
    fail(`Redis is not answering on ${redis.host}:${redis.port}`, [
      'On Windows Redis runs in WSL: wsl -- sudo service redis-server start',
    ]);
  } else {
    const local = join(homedir(), '.local', 'redis');
    const server =
      which('redis-server') ??
      [
        join(local, 'bin', 'redis-server'),
        '/usr/local/bin/redis-server',
        '/opt/homebrew/bin/redis-server',
      ].find(existsSync);
    const config = [
      env.REDIS_CONF,
      join(local, 'redis.conf'),
      '/opt/homebrew/etc/redis.conf',
      '/usr/local/etc/redis.conf',
    ].find((file) => file && existsSync(file));
    if (!server) {
      fail('Redis is not installed (redis-server not found)', [
        'Install Redis 7 or newer, then run the command again. See docs/LOCAL_DEVELOPMENT.md.',
      ]);
    }
    if (!config) {
      fail('Redis is installed but no configuration file was found', [
        'Set REDIS_CONF to your redis.conf (with port, dir and daemonize yes).',
        'Redis is never started without one: it would write dump.rdb into this folder.',
      ]);
    }
    info(`Redis is not running; starting ${server} ${config}`);
    const started = spawnSync(server, [config], { encoding: 'utf8' });
    if (started.status !== 0 || !(await waitFor(redis.port, redis.host, true, 15))) {
      fail(`Redis did not start on ${redis.host}:${redis.port}`, [
        `Check its log file (see ${config}) and run the command again.`,
      ]);
    }
    ok(`Redis on ${redis.host}:${redis.port} (started)`);
  }
} else {
  info('No loopback REDIS_URL in .env.local: Redis check skipped');
}

if (checkOnly) {
  console.log('Environment ready.');
  process.exit(0);
}

// 4. API and web together. Each runs in its own process group, so stopping reaches every
// process under it (pnpm starts the API through another Node process).
console.log('Starting the API and the web app (Ctrl+C stops both)');
let stopping = false;
const children = [
  ['api', ['dev:api']],
  ['web', ['dev:web']],
].map(([name, args]) => {
  const child = spawn('pnpm', args, {
    cwd: root,
    stdio: 'inherit',
    shell: windows,
    detached: !windows,
  });
  child.on('exit', (code, signal) => {
    if (stopping) return;
    console.error(`\n${name} stopped (${signal ?? `exit ${code}`}); stopping the rest.`);
    stop(code ?? 1);
  });
  return child;
});

function signalGroup(child, signal) {
  try {
    if (windows) child.kill(signal);
    else process.kill(-child.pid, signal);
  } catch {
    // Already gone.
  }
}

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) signalGroup(child, 'SIGINT');
  // Anything still running after 10 seconds is ended.
  setTimeout(() => {
    for (const child of children) signalGroup(child, 'SIGKILL');
    process.exit(code);
  }, 10_000).unref();
}
process.on('SIGINT', () => stop(130));
process.on('SIGTERM', () => stop(143));
