/**
 * Vercel entry: the `api` service of the one Vercel project (root vercel.json, owner
 * 2026-12-05). `pnpm build` compiles src/ with tsc (CommonJS, with the decorator metadata
 * Nest's dependency injection needs); this file only hands each request to the initialized
 * Express instance, which sees the original `/api/v1/...` path. It is CommonJS like dist/,
 * so Vercel's bundler keeps every require next to its module. Locally the API runs from
 * src/main.ts instead.
 */
const { createApi } = require('../dist/server.js');

let ready;

module.exports = async function handler(req, res) {
  // NODE_ENV is not a project variable (it would also change the install and build steps);
  // the running API is always production, so its fail-closed checks apply.
  process.env.NODE_ENV = 'production';
  ready ??= createApi().then(({ app }) => app.getHttpAdapter().getInstance());
  let express;
  try {
    express = await ready;
  } catch (error) {
    // A failed start (for example a missing setting) is retried by the next request.
    ready = undefined;
    throw error;
  }
  express(req, res);
};
