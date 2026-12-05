/**
 * Vercel Function entry for the hosted API (G-11, owner 2026-12-05). `pnpm build` compiles
 * src/ with tsc, which emits the decorator metadata Nest's dependency injection needs; this
 * file only hands each request to the initialized Express instance. vercel.json rewrites
 * every path here, and Express still sees the original URL.
 */
import { createApi } from '../dist/server.js';

let ready;

export default async function handler(req, res) {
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
}
