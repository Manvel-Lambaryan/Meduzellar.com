import { defineConfig } from 'prisma/config';

const connection = process.env.MDZ_PRISMA_VERIFIED_TARGET;
if (connection) {
  try {
    const url = new URL(connection);
    if (
      url.hostname !== 'ep-round-flower-bg25eo0d.c-9.eu-central-1.aws.neon.tech' ||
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

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: connection,
  },
});
