import { spawn } from 'node:child_process';
import console from 'node:console';
import { createRequire } from 'node:module';
import { networkInterfaces } from 'node:os';
import process from 'node:process';
import { createInterface } from 'node:readline';

const require = createRequire(import.meta.url);
const args = process.argv.slice(2);
const localOnly = args.includes('--local');
const virtualInterface = /virtual|vethernet|wsl|docker|tailscale|loopback|vpn|tun\d|tap\d/i;

const lanAddress = localOnly
  ? undefined
  : Object.entries(networkInterfaces())
      .filter(([name]) => !virtualInterface.test(name))
      .flatMap(([, addresses]) => addresses ?? [])
      .find(
        ({ address, family, internal }) =>
          family === 'IPv4' &&
          !internal &&
          /^(?:10\.|172\.(?:1[6-9]|2\d|3[01])\.|192\.168\.)/.test(address),
      )?.address;

const hostname = lanAddress ? '0.0.0.0' : 'localhost';
const server = spawn(
  process.execPath,
  [
    require.resolve('next/dist/bin/next'),
    'dev',
    '--hostname',
    hostname,
    ...args.filter((arg) => arg !== '--local'),
  ],
  {
    env: { ...process.env, MEDUZELLAR_WEB_LAN_HOST: lanAddress ?? '' },
    stdio: ['inherit', 'pipe', 'inherit'],
  },
);

const output = createInterface({ input: server.stdout });
output.on('line', (line) => {
  if (line.includes('- Network:')) {
    if (lanAddress) console.log(line.replace('0.0.0.0', lanAddress));
    return;
  }
  console.log(line);
});

server.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
server.on('close', (code, signal) => {
  process.exitCode = code ?? (signal === 'SIGINT' ? 130 : 1);
});
process.on('SIGINT', () => {
  if (process.platform !== 'win32') server.kill('SIGINT');
});
process.on('SIGTERM', () => server.kill('SIGTERM'));
