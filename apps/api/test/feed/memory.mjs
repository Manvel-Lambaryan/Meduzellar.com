// Run the Prisma dev dependency in Node's native module context. PGlite dynamically
// imports its WASM loader, which Jest's default VM cannot do without extra flags.
import { createRequire } from 'node:module';
const resolveHere = createRequire(import.meta.url);
const core = createRequire(resolveHere.resolve('jest'));
const config = createRequire(core.resolve('@jest/core'));
const { TestEnvironment } = createRequire(config.resolve('jest-config'))('jest-environment-node');
const prisma = createRequire(resolveHere.resolve('prisma/package.json'));
const { PGlite } = createRequire(prisma.resolve('@prisma/dev'))('@electric-sql/pglite');
export default class extends TestEnvironment {
  async setup() {
    await super.setup();
    this.global.createFeedDatabase = () => new PGlite('memory://');
  }
}
