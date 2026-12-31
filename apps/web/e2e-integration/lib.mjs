/**
 * Helpers for the scenarios that drive the real web build against real API instances.
 * Settings come from the environment (see README.md); everything here is synthetic.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

export const WEB = process.env.E2E_WEB_URL ?? 'http://localhost:3410';
const mailbox = process.env.E2E_MAILBOX_DIR;
if (!mailbox) throw new Error('E2E_MAILBOX_DIR must name the mailbox directory of the test API');
if (!['localhost', '127.0.0.1'].includes(new globalThis.URL(WEB).hostname))
  throw new Error('These scenarios create accounts: they run against a local test stack only');
export const shots = process.env.E2E_SCREENSHOT_DIR ?? join(mailbox, 'screenshots');
mkdirSync(shots, { recursive: true });
export const sleep = (ms) => new Promise((resolve) => globalThis.setTimeout(resolve, ms));
let n = 0;
const run = Math.floor(Math.random() * 200);
const code = (to) =>
  readdirSync(join(mailbox, 'email'))
    .filter((file) => file.endsWith('.json'))
    .map((file) => JSON.parse(readFileSync(join(mailbox, 'email', file), 'utf8')))
    .find((message) => message.to === to)
    .text.match(/\b\d{6}\b/)[0];
export const headers = (ip) => ({ Origin: WEB, 'x-forwarded-for': ip });
export const launch = () => chromium.launch({ channel: 'chrome' });
export async function context(browser) {
  const ctx = await browser.newContext({ baseURL: WEB });
  ctx.ip = `10.${run}.0.${++n}`;
  return ctx;
}
export async function api(ctx, method, path, data) {
  const res = await ctx.request.fetch(WEB + '/api/v1/' + path, {
    method,
    headers: headers(ctx.ip),
    ...(data ? { data } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // Not every answer has a body.
  }
  return { status: res.status(), json };
}
export async function ok(ctx, method, path, data) {
  const r = await api(ctx, method, path, data);
  if (r.status >= 300)
    throw new Error(`${method} ${path} -> ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}
export async function account(browser, name) {
  const ctx = await context(browser);
  const email = `e2e-${name.toLowerCase()}-${Date.now().toString(36)}@example.com`;
  await ok(ctx, 'POST', 'auth/register', {
    email,
    password: 'correct horse battery',
    consentVersion: 1,
    intent: 'USER',
  });
  await ok(ctx, 'POST', 'auth/email-verifications', { code: code(email) });
  const username = `${name.toLowerCase()}${Date.now().toString(36)}`.slice(0, 20);
  const { profile } = await ok(ctx, 'PUT', 'messenger/profile', {
    username,
    displayName: name,
    discoverable: true,
    showLastSeen: true,
  });
  return { ctx, email, id: profile.accountId, name };
}
/** One named step; a failure is reported and the run continues. */
export function steps() {
  const results = [];
  return {
    results,
    async step(name, run) {
      try {
        await run();
        results.push(['PASS', name]);
        process.stdout.write(`PASS ${name}\n`);
      } catch (error) {
        results.push(['FAIL', name]);
        const why = String(error.message).split('\n').slice(0, 6).join(' | ');
        process.stdout.write(`FAIL ${name} :: ${why}\n`);
      }
    },
    /** Prints the totals and makes a failed step or a page error fail the process. */
    finish(pageErrors) {
      const failed = results.filter((result) => result[0] === 'FAIL').length;
      process.stdout.write(
        `${JSON.stringify({ passed: results.length - failed, failed, pageErrors })}\n`,
      );
      if (failed || pageErrors.length) process.exitCode = 1;
    },
  };
}
