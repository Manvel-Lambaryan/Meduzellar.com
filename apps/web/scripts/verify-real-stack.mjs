/**
 * Real-stack browser check (no mocks): the built API and the built web app, started here
 * against the local test database `meduzellar_test` and Redis database 11, driven by Chrome
 * through Playwright with several separate browser contexts (separate people on one machine).
 *
 *   pnpm --filter @meduzellar/api build && pnpm --filter @meduzellar/web build
 *   node apps/web/scripts/verify-real-stack.mjs [--keep]
 *
 * Covers MA-DEC-022/035/036/037/038 messaging, media, voice messages and calls, MA-DEC-039
 * personal settings and MA-DEC-040 Office workspaces. Nothing here touches the development
 * database, production, or any external service: email codes go to a temporary folder
 * (EMAIL_ADAPTER=file), media to a temporary folder, and the Messenger key is generated for
 * this run only. The report (steps with PASS or FAIL) is written next to the screenshots in
 * the temporary folder, whose path is printed. This is automated testing on one computer;
 * it is not a test between two physical devices.
 */
/* global fetch -- Node 22 global here, the browser's own inside page.evaluate */
import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import console from 'node:console';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, URL } from 'node:url';
import { chromium, expect } from '@playwright/test';

const keep = process.argv.includes('--keep');
const root = fileURLToPath(new URL('../../..', import.meta.url));
const work = mkdtempSync(join(tmpdir(), 'mdz-real-stack-'));
const mailbox = join(work, 'mailbox');
const shots = join(work, 'screenshots');
mkdirSync(shots, { recursive: true });
const apiPort = 4210;
const webPort = 3410;
const web = `http://127.0.0.1:${webPort}`;
const api = `http://127.0.0.1:${apiPort}`;
const database = (role) => `postgresql://${role}@127.0.0.1:5432/meduzellar_test`;

const apiEnv = {
  PATH: process.env.PATH,
  NODE_ENV: 'development',
  PLATFORM_API_PORT: String(apiPort),
  PLATFORM_WEB_ORIGIN: web,
  PLATFORM_PUBLIC_ORIGIN: web,
  IDENTITY_ENABLED: '1',
  IDENTITY_COOKIE_SECURE: '0',
  WORKSPACES_ENABLED: '1',
  MESSENGER_ENABLED: '1',
  MESSENGER_CALLS: '1',
  MESSENGER_KEK: randomBytes(32).toString('hex'),
  MESSENGER_KEK_ID: 'verify-1',
  MESSENGER_VOICE_DIR: join(work, 'voice'),
  MESSENGER_MEDIA_DIR: join(work, 'media'),
  MDZ_DATABASE_LOCAL: '1',
  MDZ_DATABASE_IDENTITY_URL: database('mdz_api_identity'),
  MDZ_DATABASE_MESSENGER_URL: database('mdz_api_messenger'),
  MDZ_DATABASE_ORGANIZATIONS_URL: database('mdz_api_organizations'),
  MDZ_DATABASE_SUPPORT_URL: database('mdz_api_support'),
  MDZ_DATABASE_API_OWNER_POOLS: '4',
  MDZ_DATABASE_OWNER_POOL_MAX: '3',
  MDZ_DATABASE_CONNECTION_LIMIT: '30',
  MDZ_DATABASE_API_REPLICAS: '1',
  MDZ_DATABASE_WORKER_CONNECTIONS: '0',
  MDZ_DATABASE_RESERVED_CONNECTIONS: '1',
  REDIS_URL: 'redis://127.0.0.1:6379/11',
  IDENTITY_CODE_PEPPER: randomBytes(32).toString('hex'),
  IDENTITY_DATA_KEY: randomBytes(32).toString('hex'),
  IDENTITY_CONSENT_VERSION: '1',
  EMAIL_ADAPTER: 'file',
  SMS_ADAPTER: 'none',
  IDENTITY_PHONE_REQUIRED: '0',
  IDENTITY_MAILBOX_DIR: mailbox,
  BREACHED_PASSWORD_CHECK: '0',
};

const children = [];
// The servers started here never outlive this script, whatever ends it.
process.on('exit', () => {
  for (const { child } of children) child.kill('SIGTERM');
});
process.on('unhandledRejection', (error) => {
  console.error('unhandled', error);
});
function start(name, command, args, env, cwd) {
  const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = [];
  child.stdout.on('data', (chunk) => log.push(String(chunk)));
  child.stderr.on('data', (chunk) => log.push(String(chunk)));
  children.push({ name, child, log });
  return child;
}

async function waitFor(url, seconds = 60) {
  for (let i = 0; i < seconds * 4; i++) {
    try {
      const response = await fetch(url);
      if (response.status < 500) return;
    } catch {
      // not yet
    }
    await sleep(250);
  }
  throw new Error(`${url} did not start`);
}

// ─── Report ─────────────────────────────────────────────────────────────────────────────

const report = [];
async function step(name, run) {
  const started = Date.now();
  try {
    await run();
    report.push({ name, result: 'PASS', ms: Date.now() - started });
    console.log(`PASS  ${name}`);
  } catch (error) {
    const message = String(error?.message ?? error)
      .split('\n')
      .slice(0, 6)
      .join(' ');
    report.push({ name, result: 'FAIL', ms: Date.now() - started, error: message });
    console.log(`FAIL  ${name}\n      ${message}`);
  }
}
const check = (condition, message) => {
  if (!condition) throw new Error(message);
};

// ─── Accounts over HTTP (the browser part signs in through the page) ────────────────────

/** The JSON answer, or `fallback` when the body is not JSON. */
function parsed(text, fallback) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

let visitors = 0;
const password = 'correct horse battery staple';

function client() {
  const cookies = new Map();
  const ip = `10.31.0.${++visitors}`;
  return {
    cookies,
    async call(method, path, body, headers = {}) {
      const response = await fetch(`${api}/api/v1/${path}`, {
        method,
        headers: {
          Origin: web,
          'X-Forwarded-For': ip,
          'User-Agent': 'Mozilla/5.0 (Macintosh) Chrome/131.0 Safari/537.36',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(cookies.size
            ? { Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') }
            : {}),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      for (const line of response.headers.getSetCookie()) {
        const [name, value] = line.split(';')[0].split('=');
        if (value) cookies.set(name, value);
        else cookies.delete(name);
      }
      const text = await response.text();
      return { status: response.status, body: parsed(text, text) };
    },
  };
}

function codeFor(address) {
  const directory = join(mailbox, 'email');
  const mails = readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(join(directory, name), 'utf8')))
    .filter((entry) => entry.to === address);
  return mails[0]?.text.match(/\b\d{6}\b/)?.[0];
}

const run = Date.now().toString(36);
async function person(label, intent, givenName, username) {
  const http = client();
  const email = `${label}-${run}@example.com`;
  const registered = await http.call('POST', 'auth/register', {
    email,
    password,
    consentVersion: 1,
    intent,
    givenName,
    familyName: 'Test',
  });
  check(registered.status === 201, `register ${label}: ${JSON.stringify(registered.body)}`);
  const verified = await http.call('POST', 'auth/email-verifications', { code: codeFor(email) });
  check(verified.status === 204, `verify ${label}: ${verified.status}`);
  const accountId = (await http.call('GET', 'auth/account')).body.accountId;
  if (username) {
    const profile = await http.call('PUT', 'messenger/profile', {
      username: `${username}_${run}`.slice(0, 32),
      displayName: `${givenName} Test`,
    });
    check(profile.status === 200, `profile ${label}: ${JSON.stringify(profile.body)}`);
  }
  return { label, email, accountId, http, name: `${givenName} Test` };
}

// ─── Browser helpers ────────────────────────────────────────────────────────────────────

let browser;
async function context() {
  const ctx = await browser.newContext({ baseURL: web, viewport: { width: 1440, height: 900 } });
  await ctx.grantPermissions(['microphone'], { origin: web });
  return ctx;
}

/** Hands an HTTP session to a browser context (the same HttpOnly cookie the page would get). */
async function adopt(ctx, who) {
  await ctx.addCookies(
    [...who.http.cookies].map(([name, value]) => ({
      name,
      value,
      url: web,
      httpOnly: true,
      sameSite: 'Lax',
    })),
  );
}

async function signInPage(page, email, secret) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(secret);
  await page.getByRole('button', { name: /^Sign in$/ }).click();
  await page.waitForURL(/\/(home|chat|onboarding)/, { timeout: 20_000 });
}

/** A same-origin API call made by the page itself, with its cookie. */
function pageCall(page, method, path, body) {
  return page.evaluate(
    async ({ method, path, body }) => {
      const response = await fetch(`/api/v1/${path}`, {
        method,
        credentials: 'same-origin',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      const json = (() => {
        try {
          return text ? JSON.parse(text) : null;
        } catch {
          return null;
        }
      })();
      return { status: response.status, body: json, bytes: text.length };
    },
    { method, path, body },
  );
}

/** One message in the open conversation (the chat list preview is not a message). */
const message = (page, text) => page.getByTestId('message').filter({ hasText: text });
async function optionsOf(page, text) {
  await message(page, text).last().hover();
  await message(page, text).last().getByRole('button', { name: 'Message options' }).click();
  return message(page, text).last().getByRole('group', { name: 'Message options' });
}
async function choose(page, item, file) {
  await page.getByRole('button', { name: 'Attach' }).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser', { timeout: 15_000 }),
    page.getByRole('group', { name: 'Attach' }).getByRole('button', { name: item }).click(),
  ]);
  await chooser.setFiles(file);
}

const shot = (page, name) => page.screenshot({ path: join(shots, `${name}.png`), fullPage: false });

// A 2×2 PNG, built here so no picture file is stored in the repository.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z8DAwMDAxMDAwMDAAAANHQEDasKb6QAAAABJRU5ErkJggg==',
  'base64',
);

// ─── The run ────────────────────────────────────────────────────────────────────────────

async function main() {
  start('api', process.execPath, [join(root, 'apps/api/dist/main.js')], apiEnv, root);
  await waitFor(`${api}/health`);
  start(
    'web',
    join(root, 'apps/web/node_modules/.bin/next'),
    ['start', '--hostname', '127.0.0.1', '--port', String(webPort)],
    { PATH: process.env.PATH, MEDUZELLAR_API_ORIGIN: api, HOME: process.env.HOME },
    join(root, 'apps/web'),
  );
  await waitFor(`${web}/`);
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });

  let A, B, OA, OM, OB, U;
  await step('accounts: two Individuals, two Office owners, a member and an outsider', async () => {
    A = await person('anna', 'USER', 'Anna', 'anna');
    B = await person('bob', 'USER', 'Bob', 'bob');
    U = await person('uma', 'USER', 'Uma', 'uma');
    OA = await person('olivia', 'OFFICE', 'Olivia');
    OM = await person('mark', 'USER', 'Mark');
    OB = await person('oscar', 'OFFICE', 'Oscar');
  });
  if (!A || !B || !U || !OA || !OM || !OB) return;

  const ctxA = await context();
  const ctxB = await context();
  const ctxU = await context();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();
  const pageU = await ctxU.newPage();

  await step('sign in through the page (A and B, separate browser contexts)', async () => {
    await signInPage(pageA, A.email, password);
    await signInPage(pageB, B.email, password);
    await adopt(ctxU, U);
    await pageU.goto('/settings');
  });

  let conversationId;
  await step('A opens a private chat with B', async () => {
    await pageA.goto('/chat');
    const opened = await pageCall(pageA, 'POST', 'conversations', { peerAccountId: B.accountId });
    check(opened.status === 200 || opened.status === 201, `open: ${opened.status}`);
    conversationId = opened.body.conversation.id;
    await pageA.goto(`/chat/${conversationId}`);
    await pageB.goto(`/chat/${conversationId}`);
    await expect(pageA.getByLabel('Message', { exact: true })).toBeVisible({ timeout: 20_000 });
    await expect(pageB.getByLabel('Message', { exact: true })).toBeVisible({ timeout: 20_000 });
  });

  const hello = `Hello Bob ${run}`;
  await step('text message reaches B in real time and B answers', async () => {
    await pageA.getByLabel('Message', { exact: true }).fill(hello);
    await pageA.keyboard.press('Enter');
    await expect(message(pageB, hello)).toBeVisible({ timeout: 15_000 });
    await pageB.getByLabel('Message', { exact: true }).fill(`Hi Anna ${run}`);
    await pageB.keyboard.press('Enter');
    await expect(message(pageA, `Hi Anna ${run}`)).toBeVisible({ timeout: 15_000 });
    await shot(pageA, '01-chat-a');
    await shot(pageB, '02-chat-b');
  });

  await step('messages stay after a reload (persistence)', async () => {
    await pageB.reload();
    await expect(message(pageB, hello)).toBeVisible({ timeout: 20_000 });
  });

  await step('A edits the message and B sees the change', async () => {
    const menu = await optionsOf(pageA, hello);
    await menu.getByRole('button', { name: 'Edit' }).click();
    const box = pageA.getByLabel('Edit message', { exact: true });
    await box.fill(`${hello} (edited)`);
    await pageA.keyboard.press('Enter');
    await expect(message(pageB, `${hello} (edited)`)).toBeVisible({ timeout: 15_000 });
  });

  await step('A deletes a message for everyone and it disappears for B', async () => {
    const doomed = `Delete me ${run}`;
    await pageA.getByLabel('Message', { exact: true }).fill(doomed);
    await pageA.keyboard.press('Enter');
    await expect(message(pageB, doomed)).toBeVisible({ timeout: 15_000 });
    const menu = await optionsOf(pageA, doomed);
    await menu.getByRole('button', { name: 'Delete for everyone' }).click();
    await pageA
      .getByTestId('confirm-dialog')
      .getByRole('button', { name: 'Delete for everyone' })
      .click();
    await expect(message(pageB, doomed)).toHaveCount(0, { timeout: 15_000 });
  });

  let imageUrl;
  let fileUrl;
  await step('A sends a picture and a document; B receives both', async () => {
    await choose(pageA, 'Photo', { name: 'square.png', mimeType: 'image/png', buffer: png });
    await choose(pageA, 'Document', {
      name: `notes-${run}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from(`Private notes ${run}\n`),
    });
    await pageA.getByLabel('Message', { exact: true }).fill(`Files ${run}`);
    await pageA.getByRole('button', { name: 'Send', exact: true }).click();
    const picture = pageB.locator('img[src*="/attachments/"]').last();
    await expect(picture).toBeVisible({ timeout: 30_000 });
    imageUrl = await picture.getAttribute('src');
    const link = pageB.locator(`a[href*="/attachments/"][aria-label*="notes-${run}"]`).last();
    await expect(link).toBeAttached({ timeout: 30_000 });
    fileUrl = await link.getAttribute('href');
    await shot(pageB, '03-media-b');
  });

  await step('only members can download: B 200, outsider 404, signed out 401', async () => {
    check(fileUrl && imageUrl, 'no attachment links');
    const own = await pageB.evaluate(async (url) => {
      const r = await fetch(url, { credentials: 'same-origin' });
      return { status: r.status, text: await r.text(), cache: r.headers.get('cache-control') };
    }, fileUrl);
    check(own.status === 200, `B download: ${own.status}`);
    check(own.text === `Private notes ${run}\n`, 'downloaded bytes differ');
    check(/no-store/.test(own.cache ?? ''), `cache-control: ${own.cache}`);
    await pageU.goto('/');
    const outsider = await pageU.evaluate(
      async (url) => (await fetch(url, { credentials: 'same-origin' })).status,
      fileUrl,
    );
    check(outsider === 404, `outsider got ${outsider}`);
    const anonymous = await fetch(`${web}${imageUrl}`);
    check(anonymous.status === 401, `signed out got ${anonymous.status}`);
  });

  await step('picture and document are still there after B reloads', async () => {
    await pageB.reload();
    await expect(pageB.locator('img[src*="/attachments/"]').last()).toBeVisible({
      timeout: 20_000,
    });
  });

  await step('A records and sends a voice message; B receives it', async () => {
    await pageA.getByRole('button', { name: 'Voice message' }).first().click();
    await sleep(2500);
    await pageA.getByRole('button', { name: 'Stop recording' }).click();
    await pageA.getByRole('button', { name: 'Send voice message' }).click();
    await expect
      .poll(
        async () => {
          const history = await pageCall(pageB, 'GET', `conversations/${conversationId}/messages`);
          const items = history.body?.items ?? history.body?.messages ?? [];
          return items.some((m) => m.kind === 'voice' && m.state === 'VISIBLE');
        },
        { timeout: 20_000 },
      )
      .toBe(true);
  });

  await step('voice call: A calls, B accepts, both connect (WebRTC on this computer)', async () => {
    await pageA.getByRole('button', { name: 'Voice call' }).click();
    await pageB.getByRole('button', { name: 'Accept' }).click({ timeout: 20_000 });
    await expect(pageA.getByText(`Connected with ${B.name}`)).toBeAttached({ timeout: 30_000 });
    await expect(pageB.getByText(`Connected with ${A.name}`)).toBeAttached({ timeout: 30_000 });
    await shot(pageA, '04-call-a');
    await pageA.getByRole('button', { name: 'End call' }).first().click();
  });

  // ─── Personal settings ───────────────────────────────────────────────────────────────

  await step('Region & formatting: saved, survives reload, seen by a second session', async () => {
    await pageA.goto('/settings#personal/language');
    const card = pageA.locator('section', { hasText: 'Region & formatting' });
    await card.getByLabel('Time zone').selectOption('Asia/Yerevan');
    await expect(card.getByLabel('Time zone')).toBeEnabled();
    await card.getByLabel('Clock').selectOption('H24');
    await expect(card.getByLabel('Clock')).toBeEnabled();
    await pageA.reload();
    const again = pageA.locator('section', { hasText: 'Region & formatting' });
    await expect(again.getByLabel('Time zone')).toHaveValue('Asia/Yerevan');
    await expect(again.getByLabel('Clock')).toHaveValue('H24');
    const second = client();
    const signed = await second.call('POST', 'auth/sessions', { email: A.email, password });
    check(signed.status === 200 || signed.status === 201, `second sign-in ${signed.status}`);
    const prefs = await second.call('GET', 'auth/account/preferences');
    check(prefs.body.timeZone === 'Asia/Yerevan' && prefs.body.timeFormat === 'H24', 'not shared');
    A.second = second;
    await shot(pageA, '05-settings-region');
  });

  await step(
    'B allows no new chats: the outsider is refused, the existing chat works',
    async () => {
      await pageB.goto('/settings#personal/privacy');
      const card = pageB.locator('section', { hasText: 'Who can reach me' });
      await card.getByLabel('Who can start a chat with me').selectOption('NOBODY');
      await expect(card.getByLabel('Who can start a chat with me')).toBeEnabled();
      const refused = await pageCall(pageU, 'POST', 'conversations', {
        peerAccountId: B.accountId,
      });
      check(refused.status === 403, `outsider opened a chat: ${refused.status}`);
      const existing = await pageCall(pageA, 'POST', 'conversations', {
        peerAccountId: B.accountId,
      });
      check(existing.status < 300, `existing chat refused: ${existing.status}`);
    },
  );

  await step('blocked people: listed in settings and unblocked there', async () => {
    const blocked = await pageCall(pageA, 'POST', 'messenger/blocks', { accountId: U.accountId });
    check(blocked.status === 204, `block ${blocked.status}`);
    await pageA.goto('/settings#personal/privacy');
    const card = pageA.locator('section', { hasText: 'Blocked people' });
    await expect(card.getByText(U.name)).toBeVisible({ timeout: 15_000 });
    await card.getByRole('button', { name: `Unblock ${U.name}` }).click();
    await expect(card.getByText('You have not blocked anyone.')).toBeVisible();
    const list = await pageCall(pageA, 'GET', 'messenger/blocks');
    check(list.body.items.length === 0, 'still blocked on the server');
  });

  await step('storage card shows the files A sent', async () => {
    await pageA.goto('/settings#personal/storage');
    const card = pageA.locator('section', { hasText: 'Messenger storage' });
    await expect(card.getByText('Pictures')).toBeVisible({ timeout: 15_000 });
  });

  await step('support request: sent from settings, visible only to its author', async () => {
    await pageA.goto('/settings#personal/help');
    const card = pageA.locator('section', { hasText: 'Support requests' });
    await card.getByLabel('Subject').fill(`Question ${run}`);
    await card.getByLabel('What happened').fill('The verification check sent this request.');
    await card.getByRole('button', { name: 'Send request' }).click();
    await expect(card.getByText(`Question ${run}`)).toBeVisible({ timeout: 15_000 });
    const others = await pageCall(pageU, 'GET', 'support/requests');
    check(!others.body.items.some((r) => r.subject === `Question ${run}`), 'leaked to another');
  });

  const newPassword = 'another long horse battery';
  await step('password change signs the other session out; the new password works', async () => {
    await pageA.goto('/settings#personal/privacy');
    const form = pageA.getByRole('form', { name: 'Change password' });
    await form.getByLabel('Current password').fill(password);
    await form.getByLabel('New password', { exact: true }).fill(newPassword);
    await form.getByLabel('Repeat new password').fill(newPassword);
    await form.getByRole('button', { name: 'Change password' }).click();
    await expect(
      form.getByText(/Password changed\. \d+ other sessions? (was|were) signed out/),
    ).toBeVisible({
      timeout: 15_000,
    });
    const ended = await A.second.call('GET', 'auth/account');
    check(ended.status === 401, `other session still works: ${ended.status}`);
    const old = await client().call('POST', 'auth/sessions', { email: A.email, password });
    check(old.status >= 400, 'old password still works');
    const still = await pageCall(pageA, 'GET', 'auth/account');
    check(still.status === 200, 'the session that changed it was ended');
  });

  await step('sign out and back in with the new password: settings are kept', async () => {
    await pageCall(pageA, 'DELETE', 'auth/sessions/current');
    await ctxA.clearCookies();
    await signInPage(pageA, A.email, newPassword);
    await pageA.goto('/settings#personal/language');
    const card = pageA.locator('section', { hasText: 'Region & formatting' });
    await expect(card.getByLabel('Time zone')).toHaveValue('Asia/Yerevan', { timeout: 15_000 });
  });

  // ─── Office ──────────────────────────────────────────────────────────────────────────

  const ctxOA = await context();
  const ctxOM = await context();
  const ctxOB = await context();
  await adopt(ctxOA, OA);
  await adopt(ctxOM, OM);
  await adopt(ctxOB, OB);
  const pageOA = await ctxOA.newPage();
  const pageOM = await ctxOM.newPage();
  const pageOB = await ctxOB.newPage();
  await pageOB.goto('/settings');
  let workspaceA;

  await step('Office A owner creates the workspace in settings', async () => {
    await pageOA.goto('/settings#office/workspace');
    const card = pageOA
      .locator('section', { hasText: 'Your role' })
      .or(
        pageOA.locator('section', { has: pageOA.getByRole('form', { name: 'Create workspace' }) }),
      );
    await card
      .first()
      .getByRole('form', { name: 'Create workspace' })
      .getByLabel('Workspace name')
      .fill(`Office A ${run}`);
    await pageOA.getByRole('button', { name: 'Create workspace' }).click();
    await expect(pageOA.getByText('Owner', { exact: true })).toBeVisible({ timeout: 15_000 });
    const list = await pageCall(pageOA, 'GET', 'organizations/workspaces');
    workspaceA = list.body.items[0];
    check(workspaceA?.role === 'OWNER', 'no owned workspace');
    await shot(pageOA, '06-office-workspace');
  });

  await step('an Individual cannot create a workspace (403)', async () => {
    const refused = await pageCall(pageU, 'POST', 'organizations/workspaces', { name: 'Nope' });
    check(refused.status === 403, `got ${refused.status}`);
  });

  await step('owner invites the member; the member accepts in personal settings', async () => {
    await pageOA.goto('/settings#office/members');
    const form = pageOA.getByRole('form', { name: 'Invite someone' });
    await form.getByLabel('Email address').fill(OM.email);
    await form.getByRole('button', { name: 'Invite' }).click();
    await expect(form.getByText(/Invitation recorded/)).toBeVisible({ timeout: 15_000 });
    await pageOM.goto('/settings#personal/account');
    const card = pageOM.locator('section', { hasText: 'Workspace invitations' });
    await expect(card.getByText(`Office A ${run}`)).toBeVisible({ timeout: 15_000 });
    await card.getByRole('button', { name: 'Accept' }).click();
    await expect(card.getByText(`You joined Office A ${run}.`)).toBeVisible();
  });

  await step('the member sees the member list but cannot invite or edit (UI and API)', async () => {
    await pageOM.goto('/settings#office/members');
    await expect(pageOM.getByRole('table', { name: 'Members' })).toContainText('Olivia Test', {
      timeout: 15_000,
    });
    await expect(pageOM.getByText('Your role does not allow inviting people here.')).toBeVisible();
    const edit = await pageOM.evaluate(
      async ({ id, version }) =>
        (
          await fetch(`/api/v1/organizations/workspaces/${id}`, {
            method: 'PATCH',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'If-Match': String(version) },
            body: JSON.stringify({ name: 'Taken over' }),
          })
        ).status,
      { id: workspaceA.id, version: workspaceA.version },
    );
    check(edit === 403, `member edit got ${edit}`);
    await shot(pageOM, '07-office-member');
  });

  await step('owner limits the member list to administrators; the member sees why', async () => {
    await pageOA.goto('/settings#office/members');
    await pageOA.getByLabel('Who sees the member list').selectOption('ADMINS');
    await expect(pageOA.getByLabel('Who sees the member list')).toBeEnabled();
    await pageOM.reload();
    await expect(
      pageOM.getByText('In this workspace only administrators see the member list.'),
    ).toBeVisible({ timeout: 15_000 });
  });

  await step('tenant isolation: Office B owner gets 404 for every Office A route', async () => {
    const created = await pageCall(pageOB, 'POST', 'organizations/workspaces', {
      name: `Office B ${run}`,
    });
    check(created.status === 201 || created.status === 200, `B create ${created.status}`);
    for (const path of ['', '/members', '/invitations', '/audit']) {
      const got = await pageCall(pageOB, 'GET', `organizations/workspaces/${workspaceA.id}${path}`);
      check(got.status === 404, `${path || '/'} gave ${got.status}`);
    }
    const listed = await pageCall(pageOB, 'GET', 'organizations/workspaces');
    check(!listed.body.items.some((w) => w.id === workspaceA.id), 'A is listed for B');
  });

  await step('audit trail lists the workspace events for the owner', async () => {
    await pageOA.goto('/settings#office/audit');
    await expect(pageOA.getByRole('table', { name: 'Audit trail' })).toContainText('Olivia Test', {
      timeout: 15_000,
    });
    await shot(pageOA, '08-office-audit');
  });

  await step('dark theme renders the settings page', async () => {
    await pageA.emulateMedia({ colorScheme: 'dark' });
    await pageA.goto('/settings#personal/privacy');
    await expect(pageA.locator('section', { hasText: 'Who can reach me' })).toBeVisible();
    await shot(pageA, '09-settings-dark');
  });
}

try {
  await main();
} catch (error) {
  report.push({ name: 'run', result: 'FAIL', error: String(error?.stack ?? error) });
  console.error(error);
} finally {
  await browser?.close().catch(() => {});
  for (const { child } of children) child.kill('SIGTERM');
  const failed = report.filter((r) => r.result === 'FAIL').length;
  writeFileSync(
    join(work, 'report.json'),
    JSON.stringify({ run, randomId: randomUUID(), steps: report }, null, 2),
  );
  for (const { name, log } of children)
    writeFileSync(join(work, `${name}.log`), log.join('').slice(-200_000));
  console.log(`\n${report.length - failed} passed, ${failed} failed. Output: ${work}`);
  if (!keep && !failed) rmSync(join(work, 'mailbox'), { recursive: true, force: true });
  process.exitCode = failed ? 1 : 0;
}
