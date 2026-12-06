import { defineConfig } from 'prisma/config';

const connection = process.env.MDZ_PRISMA_VERIFIED_TARGET;
if (connection) {
  try {
    const url = new URL(connection);
    if (
      ![
        // development branch br-spring-queen-bgwocfcj
        'ep-round-flower-bg25eo0d.c-9.eu-central-1.aws.neon.tech',
        // production branch br-rough-block-bg8crst9
        'ep-cold-butterfly-bgonr70i.c-9.eu-central-1.aws.neon.tech',
      ].includes(url.hostname) ||
      url.pathname !== '/neondb' ||
      url.username !== 'mdz_migrator' ||
      url.searchParams.getAll('sslmode').join() !== 'verify-full'
    ) {
      throw new Error();
    }
  } catch {
    throw new Error('Invalid Platform Prisma target');
  }
}

/**
 * Local development and test databases (B-01 infra decision: Homebrew PostgreSQL on loopback).
 * Only `scripts/local-database.mjs` sets this; never in production, never with the Neon target.
 */
const local = process.env.MDZ_PRISMA_LOCAL_TARGET;
if (local) {
  try {
    const url = new URL(local);
    if (
      connection ||
      process.env.NODE_ENV === 'production' ||
      !['127.0.0.1', 'localhost'].includes(url.hostname) ||
      !/^\/meduzellar_(dev|test)$/.test(url.pathname) ||
      url.username !== 'mdz_migrator' ||
      url.search
    ) {
      throw new Error();
    }
  } catch {
    throw new Error('Invalid local Prisma target');
  }
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: connection ?? local,
  },
});
