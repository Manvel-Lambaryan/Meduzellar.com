/**
 * MA-DEC-039 account settings and MA-DEC-040 Office workspaces and support requests: the real
 * API over HTTP against the local PostgreSQL test database and Redis (database 12). Prepare
 * once with `pnpm --filter @meduzellar/api db:local migrate meduzellar_test`, then
 * `pnpm --filter @meduzellar/api test:integration:workspaces`.
 * MDZ_TEST_DB_PORT selects another loopback PostgreSQL port.
 */
/* global fetch -- Node 22 global, as used by the API at runtime */
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { after, before, describe, test } from 'node:test';

const port = process.env.MDZ_TEST_DB_PORT ?? '5432';
const database = (role) => `postgresql://${role}@127.0.0.1:${port}/meduzellar_test`;
const mailbox = mkdtempSync(join(tmpdir(), 'mdz-workspaces-'));
const origin = 'http://localhost:3000';

Object.assign(process.env, {
  NODE_ENV: 'test',
  IDENTITY_ENABLED: '1',
  WORKSPACES_ENABLED: '1',
  PLATFORM_PUBLIC_ORIGIN: origin,
  MDZ_DATABASE_LOCAL: '1',
  MDZ_DATABASE_IDENTITY_URL: database('mdz_api_identity'),
  MDZ_DATABASE_ORGANIZATIONS_URL: database('mdz_api_organizations'),
  MDZ_DATABASE_SUPPORT_URL: database('mdz_api_support'),
  MDZ_DATABASE_API_OWNER_POOLS: '3',
  MDZ_DATABASE_OWNER_POOL_MAX: '3',
  MDZ_DATABASE_CONNECTION_LIMIT: '20',
  MDZ_DATABASE_API_REPLICAS: '1',
  MDZ_DATABASE_WORKER_CONNECTIONS: '0',
  MDZ_DATABASE_RESERVED_CONNECTIONS: '1',
  REDIS_URL: new URL('/12', process.env.MDZ_TEST_REDIS_URL ?? 'redis://127.0.0.1:6379').href,
  IDENTITY_CODE_PEPPER: 'a1'.repeat(32),
  IDENTITY_DATA_KEY: 'b2'.repeat(32),
  EMAIL_ADAPTER: 'file',
  SMS_ADAPTER: 'none',
  IDENTITY_PHONE_REQUIRED: '0',
  IDENTITY_MAILBOX_DIR: mailbox,
  BREACHED_PASSWORD_CHECK: '0',
});

const require = createRequire(import.meta.url);
const { createApi } = require('../dist/server.js');
const Redis = require('ioredis').Redis;

let app;
let base;
let visitors = 0;

/** One browser: its own cookie jar and client address. */
function browser() {
  const cookies = new Map();
  const ip = `10.12.${Math.floor(visitors / 250)}.${(visitors++ % 250) + 1}`;
  return async function call(method, path, { body, headers = {} } = {}) {
    const response = await fetch(`${base}/api/v1/${path}`, {
      method,
      headers: {
        Origin: origin,
        'X-Forwarded-For': ip,
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36',
        ...(method === 'GET' || method === 'DELETE' ? {} : { 'Content-Type': 'application/json' }),
        ...(cookies.size
          ? { Cookie: [...cookies].map(([name, value]) => `${name}=${value}`).join('; ') }
          : {}),
        ...headers,
      },
      ...(method === 'GET' || method === 'DELETE' ? {} : { body: JSON.stringify(body ?? {}) }),
    });
    for (const line of response.headers.getSetCookie()) {
      const [name, value] = line.split(';')[0].split('=');
      if (value) cookies.set(name, value);
      else cookies.delete(name);
    }
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
}

function messagesTo(address) {
  const directory = join(mailbox, 'email');
  return readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(join(directory, name), 'utf8')))
    .filter((entry) => entry.to === address);
}

const password = 'correct horse battery';

async function account(intent, { givenName } = {}) {
  const call = browser();
  const email = `w-${Date.now().toString(36)}-${visitors}@example.com`;
  const registered = await call('POST', 'auth/register', {
    body: { email, password, consentVersion: 1, ...(intent ? { intent } : {}), givenName },
  });
  assert.equal(registered.status, 201, JSON.stringify(registered.body));
  const code = messagesTo(email)[0].text.match(/\b\d{6}\b/)[0];
  const verified = await call('POST', 'auth/email-verifications', { body: { code } });
  assert.equal(verified.status, 204, JSON.stringify(verified.body));
  const accountId = (await call('GET', 'auth/account')).body.accountId;
  return { call, email, accountId };
}

async function signIn(email, secret = password) {
  const call = browser();
  const result = await call('POST', 'auth/sessions', { body: { email, password: secret } });
  return { call, status: result.status };
}

before(async () => {
  const redis = new Redis(process.env.REDIS_URL);
  await redis.flushdb();
  redis.disconnect();
  ({ app } = await createApi(process.env));
  await app.listen(0, '127.0.0.1');
  base = `http://127.0.0.1:${app.getHttpServer().address().port}`;
});

after(async () => {
  await app?.close();
  rmSync(mailbox, { recursive: true, force: true });
});

describe('account preferences (MA-DEC-039)', () => {
  test('defaults, version checks, validation and persistence', async () => {
    const anonymous = browser();
    assert.equal((await anonymous('GET', 'auth/account/preferences')).status, 401);
    const { call } = await account('USER');
    const fresh = await call('GET', 'auth/account/preferences');
    assert.equal(fresh.status, 200);
    assert.deepEqual(fresh.body, {
      language: 'en',
      region: null,
      timeZone: null,
      dateFormat: 'AUTO',
      timeFormat: 'AUTO',
      signInAlerts: false,
      version: 0,
    });
    const patch = (version, body) =>
      call('PATCH', 'auth/account/preferences', {
        body,
        ...(version === null ? {} : { headers: { 'If-Match': String(version) } }),
      });
    assert.equal((await patch(null, { timeFormat: 'H24' })).status, 428);
    assert.equal((await patch(0, { timeZone: 'Mars/Olympus' })).status, 400);
    assert.equal((await patch(0, { language: 'hy' })).status, 400);
    // No mass assignment: unknown fields are refused, never written.
    assert.equal((await patch(0, { timeFormat: 'H24', state: 'SUSPENDED' })).status, 400);
    assert.equal((await patch(0, {})).status, 400);
    const saved = await patch(0, { timeZone: 'Asia/Yerevan', region: 'AM', timeFormat: 'H24' });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.version, 1);
    assert.equal((await patch(0, { dateFormat: 'DMY' })).status, 409);
    const second = await patch(1, { dateFormat: 'DMY' });
    assert.equal(second.body.version, 2);
    const again = await call('GET', 'auth/account/preferences');
    assert.deepEqual(
      [again.body.timeZone, again.body.region, again.body.timeFormat, again.body.dateFormat],
      ['Asia/Yerevan', 'AM', 'H24', 'DMY'],
    );
  });

  test('preferences follow the account to another device', async () => {
    const { call, email } = await account('USER');
    await call('PATCH', 'auth/account/preferences', {
      body: { dateFormat: 'YMD' },
      headers: { 'If-Match': '0' },
    });
    const { call: laptop, status } = await signIn(email);
    assert.equal(status, 201);
    assert.equal((await laptop('GET', 'auth/account/preferences')).body.dateFormat, 'YMD');
  });

  test('sign-in alerts are sent only when switched on', async () => {
    const { call, email } = await account('USER');
    await signIn(email);
    assert.equal(messagesTo(email).filter((m) => m.subject.includes('New sign-in')).length, 0);
    await call('PATCH', 'auth/account/preferences', {
      body: { signInAlerts: true },
      headers: { 'If-Match': '0' },
    });
    await signIn(email);
    const alerts = messagesTo(email).filter((m) => m.subject.includes('New sign-in'));
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].text, /Chrome on macOS/);
  });
});

describe('password change (MA-DEC-039)', () => {
  test('proves the current password, keeps this session and ends the others', async () => {
    const { call, email } = await account('USER');
    const { call: phone } = await signIn(email);
    assert.equal((await phone('GET', 'auth/account')).status, 200);
    const wrong = await call('POST', 'auth/account/password', {
      body: { currentPassword: 'not the password', newPassword: 'a new long passphrase' },
    });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.error.fields[0].code, 'INVALID_CREDENTIALS');
    const short = await call('POST', 'auth/account/password', {
      body: { currentPassword: password, newPassword: 'short' },
    });
    assert.equal(short.status, 400);
    const changed = await call('POST', 'auth/account/password', {
      body: { currentPassword: password, newPassword: 'a new long passphrase' },
    });
    assert.equal(changed.status, 201, JSON.stringify(changed.body));
    assert.equal(changed.body.revokedSessions, 1);
    assert.equal((await call('GET', 'auth/account')).status, 200);
    assert.equal((await phone('GET', 'auth/account')).status, 401);
    assert.equal((await signIn(email)).status, 401);
    assert.equal((await signIn(email, 'a new long passphrase')).status, 201);
    assert.ok(messagesTo(email).some((m) => m.subject.includes('password was changed')));
  });

  test('an anonymous caller cannot change a password', async () => {
    const anonymous = browser();
    const result = await anonymous('POST', 'auth/account/password', {
      body: { currentPassword: password, newPassword: 'a new long passphrase' },
    });
    assert.equal(result.status, 401);
  });
});

describe('Office workspaces (MA-DEC-040)', () => {
  let officeA;
  let officeB;
  let member;
  let outsider;
  let workspaceA;
  let workspaceB;

  before(async () => {
    officeA = await account('OFFICE', { givenName: 'Office A' });
    officeB = await account('OFFICE', { givenName: 'Office B' });
    member = await account('USER', { givenName: 'Mariam' });
    outsider = await account('USER', { givenName: 'Outsider' });
  });

  test('only an Office account creates a workspace, and only one', async () => {
    assert.equal(
      (await member.call('POST', 'organizations/workspaces', { body: { name: 'Mine' } })).status,
      403,
    );
    assert.equal((await browser()('GET', 'organizations/workspaces')).status, 401);
    const created = await officeA.call('POST', 'organizations/workspaces', {
      body: { name: 'Office A Studio' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.role, 'OWNER');
    workspaceA = created.body;
    const twice = await officeA.call('POST', 'organizations/workspaces', {
      body: { name: 'Another' },
    });
    assert.equal(twice.status, 409);
    workspaceB = (
      await officeB.call('POST', 'organizations/workspaces', { body: { name: 'Office B Labs' } })
    ).body;
    assert.equal((await officeA.call('GET', 'organizations/workspaces')).body.items.length, 1);
  });

  test('Office B can neither see nor change Office A', async () => {
    const a = workspaceA.id;
    for (const path of [
      `organizations/workspaces/${a}`,
      `organizations/workspaces/${a}/members`,
      `organizations/workspaces/${a}/invitations`,
      `organizations/workspaces/${a}/audit`,
    ])
      assert.equal((await officeB.call('GET', path)).status, 404, path);
    const patch = await officeB.call('PATCH', `organizations/workspaces/${a}`, {
      body: { name: 'Taken over' },
      headers: { 'If-Match': '1' },
    });
    assert.equal(patch.status, 404);
    const invite = await officeB.call('POST', `organizations/workspaces/${a}/invitations`, {
      body: { email: officeB.email, role: 'ADMIN' },
    });
    assert.equal(invite.status, 404);
    assert.equal(
      (await officeB.call('DELETE', `organizations/workspaces/${a}/members/${officeA.accountId}`))
        .status,
      404,
    );
    // A malformed id is a 404 too, never a 500.
    assert.equal((await officeB.call('GET', 'organizations/workspaces/not-an-id')).status, 404);
  });

  test('settings persist with versions; policies are the owner’s', async () => {
    const path = `organizations/workspaces/${workspaceA.id}`;
    assert.equal((await officeA.call('PATCH', path, { body: { name: 'New name' } })).status, 428);
    const saved = await officeA.call('PATCH', path, {
      body: { description: 'We build things', timeZone: 'Asia/Yerevan', region: 'AM' },
      headers: { 'If-Match': '1' },
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.version, 2);
    assert.equal(
      (await officeA.call('PATCH', path, { body: { name: 'Stale' }, headers: { 'If-Match': '1' } }))
        .status,
      409,
    );
    assert.equal(
      (
        await officeA.call('PATCH', path, {
          body: { ownerAccountId: officeB.accountId },
          headers: { 'If-Match': '2' },
        })
      ).status,
      400,
    );
    const read = await officeA.call('GET', path);
    assert.deepEqual(
      [read.body.description, read.body.timeZone, read.body.region],
      ['We build things', 'Asia/Yerevan', 'AM'],
    );
  });

  test('invitations reach only their account, once, and make a member', async () => {
    const a = workspaceA.id;
    const sent = await officeA.call('POST', `organizations/workspaces/${a}/invitations`, {
      body: { email: member.email.toUpperCase(), role: 'MEMBER' },
    });
    assert.equal(sent.status, 201, JSON.stringify(sent.body));
    assert.match(sent.body.email, /•/);
    const duplicate = await officeA.call('POST', `organizations/workspaces/${a}/invitations`, {
      body: { email: member.email, role: 'MEMBER' },
    });
    assert.equal(duplicate.status, 409);
    // An address without an account gets the same answer (no account discovery).
    const nobody = await officeA.call('POST', `organizations/workspaces/${a}/invitations`, {
      body: { email: `nobody-${Date.now()}@example.com`, role: 'MEMBER' },
    });
    assert.equal(nobody.status, 201);
    assert.deepEqual(Object.keys(nobody.body).sort(), Object.keys(sent.body).sort());
    // The invitation is invisible to everyone but its addressee.
    assert.equal((await outsider.call('GET', 'organizations/invitations')).body.items.length, 0);
    assert.equal(
      (await outsider.call('POST', `organizations/invitations/${sent.body.id}/accept`)).status,
      404,
    );
    const mine = await member.call('GET', 'organizations/invitations');
    assert.equal(mine.body.items.length, 1);
    assert.equal(mine.body.items[0].workspaceName, 'Office A Studio');
    const accepted = await member.call('POST', `organizations/invitations/${sent.body.id}/accept`);
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
    assert.equal(accepted.body.joined, true);
    assert.equal(
      (await member.call('POST', `organizations/invitations/${sent.body.id}/accept`)).status,
      404,
    );
    const again = await officeA.call('POST', `organizations/workspaces/${a}/invitations`, {
      body: { email: member.email, role: 'MEMBER' },
    });
    assert.equal(again.status, 409);
    const members = await member.call('GET', `organizations/workspaces/${a}/members`);
    assert.deepEqual(
      members.body.items.map((m) => [m.name, m.role]),
      [
        ['Office A', 'OWNER'],
        ['Mariam', 'MEMBER'],
      ],
    );
  });

  test('a member cannot do an administrator’s or owner’s work', async () => {
    const a = workspaceA.id;
    const workspace = await member.call('GET', `organizations/workspaces/${a}`);
    assert.equal(workspace.body.role, 'MEMBER');
    assert.equal(workspace.body.permissions.edit, false);
    const refused = [
      await member.call('PATCH', `organizations/workspaces/${a}`, {
        body: { name: 'Mine now' },
        headers: { 'If-Match': String(workspace.body.version) },
      }),
      await member.call('POST', `organizations/workspaces/${a}/invitations`, {
        body: { email: outsider.email, role: 'MEMBER' },
      }),
      await member.call('GET', `organizations/workspaces/${a}/invitations`),
      await member.call('GET', `organizations/workspaces/${a}/audit`),
      await member.call('PATCH', `organizations/workspaces/${a}/members/${member.accountId}`, {
        body: { role: 'ADMIN' },
      }),
      await member.call('DELETE', `organizations/workspaces/${a}/members/${officeA.accountId}`),
    ];
    assert.deepEqual(
      refused.map((r) => r.status),
      [403, 403, 403, 403, 403, 403],
    );
  });

  test('administrators: invite members, never administrators or policies', async () => {
    const a = workspaceA.id;
    assert.equal(
      (
        await officeA.call('PATCH', `organizations/workspaces/${a}/members/${member.accountId}`, {
          body: { role: 'ADMIN' },
        })
      ).status,
      204,
    );
    const admin = member;
    const version = (await admin.call('GET', `organizations/workspaces/${a}`)).body.version;
    assert.equal(
      (
        await admin.call('PATCH', `organizations/workspaces/${a}`, {
          body: { invitePolicy: 'OWNER' },
          headers: { 'If-Match': String(version) },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await admin.call('POST', `organizations/workspaces/${a}/invitations`, {
          body: { email: outsider.email, role: 'ADMIN' },
        })
      ).status,
      403,
    );
    const invited = await admin.call('POST', `organizations/workspaces/${a}/invitations`, {
      body: { email: outsider.email, role: 'MEMBER' },
    });
    assert.equal(invited.status, 201);
    const accepted = await outsider.call(
      'POST',
      `organizations/invitations/${invited.body.id}/accept`,
    );
    assert.equal(accepted.status, 200);
    // An administrator removes members, not other administrators or the owner.
    assert.equal(
      (await admin.call('DELETE', `organizations/workspaces/${a}/members/${officeA.accountId}`))
        .status,
      403,
    );
    assert.equal(
      (
        await officeA.call('PATCH', `organizations/workspaces/${a}/members/${officeA.accountId}`, {
          body: { role: 'MEMBER' },
        })
      ).status,
      403,
    );
    assert.equal(
      (await admin.call('DELETE', `organizations/workspaces/${a}/members/${outsider.accountId}`))
        .status,
      204,
    );
    assert.equal(
      (await outsider.call('GET', `organizations/workspaces/${a}`)).status,
      404,
      'a removed member loses access at once',
    );
  });

  test('owner policies are enforced by the server', async () => {
    const a = workspaceA.id;
    let version = (await officeA.call('GET', `organizations/workspaces/${a}`)).body.version;
    const policy = await officeA.call('PATCH', `organizations/workspaces/${a}`, {
      body: { invitePolicy: 'OWNER', memberDirectory: 'ADMINS' },
      headers: { 'If-Match': String(version) },
    });
    assert.equal(policy.status, 200);
    // The administrator may no longer invite.
    assert.equal(
      (
        await member.call('POST', `organizations/workspaces/${a}/invitations`, {
          body: { email: outsider.email, role: 'MEMBER' },
        })
      ).status,
      403,
    );
    // Demoted to member, the directory is closed to them.
    await officeA.call('PATCH', `organizations/workspaces/${a}/members/${member.accountId}`, {
      body: { role: 'MEMBER' },
    });
    assert.equal((await member.call('GET', `organizations/workspaces/${a}/members`)).status, 403);
    version = policy.body.version;
    await officeA.call('PATCH', `organizations/workspaces/${a}`, {
      body: { invitePolicy: 'ADMINS', memberDirectory: 'MEMBERS' },
      headers: { 'If-Match': String(version) },
    });
    assert.equal((await member.call('GET', `organizations/workspaces/${a}/members`)).status, 200);
  });

  test('invitations can be cancelled; a member can leave; the owner cannot be removed', async () => {
    const a = workspaceA.id;
    const sent = await officeA.call('POST', `organizations/workspaces/${a}/invitations`, {
      body: { email: outsider.email, role: 'MEMBER' },
    });
    assert.equal(
      (await officeA.call('DELETE', `organizations/workspaces/${a}/invitations/${sent.body.id}`))
        .status,
      204,
    );
    assert.equal(
      (await outsider.call('POST', `organizations/invitations/${sent.body.id}/accept`)).status,
      404,
    );
    const list = await officeA.call('GET', `organizations/workspaces/${a}/invitations`);
    assert.equal(list.body.items.find((i) => i.id === sent.body.id).state, 'CANCELLED');
    assert.equal(
      (await officeA.call('DELETE', `organizations/workspaces/${a}/members/${officeA.accountId}`))
        .status,
      403,
    );
    assert.equal(
      (await member.call('DELETE', `organizations/workspaces/${a}/members/${member.accountId}`))
        .status,
      204,
    );
    assert.equal((await member.call('GET', 'organizations/workspaces')).body.items.length, 0);
  });

  test('the audit trail records who did what, for the owner', async () => {
    const audit = await officeA.call('GET', `organizations/workspaces/${workspaceA.id}/audit`);
    assert.equal(audit.status, 200);
    const actions = audit.body.items.map((item) => item.action);
    for (const action of [
      'workspace.created',
      'workspace.updated',
      'policy.updated',
      'invitation.created',
      'invitation.accepted',
      'invitation.cancelled',
      'member.role.admin',
      'member.removed',
      'member.left',
    ])
      assert.ok(actions.includes(action), action);
    // Office B's trail has only its own creation.
    const other = await officeB.call('GET', `organizations/workspaces/${workspaceB.id}/audit`);
    assert.deepEqual(
      other.body.items.map((item) => item.action),
      ['workspace.created'],
    );
  });

  test('support requests: stored, own only, workspace membership checked', async () => {
    const created = await member.call('POST', 'support/requests', {
      body: { category: 'BUG', subject: 'Upload stalls', body: 'The upload stops at 90 percent.' },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.equal(created.body.state, 'OPEN');
    assert.equal(
      (await member.call('POST', 'support/requests', { body: { category: 'BUG', subject: 'x' } }))
        .status,
      400,
    );
    // Not a member of Office B: the same 404 as a workspace that does not exist.
    const foreign = await member.call('POST', 'support/requests', {
      body: {
        category: 'WORKSPACE',
        subject: 'Help with B',
        body: 'Please help with this workspace.',
        workspaceId: workspaceB.id,
      },
    });
    assert.equal(foreign.status, 404);
    const own = await officeB.call('POST', 'support/requests', {
      body: {
        category: 'WORKSPACE',
        subject: 'Help with B',
        body: 'Please help with our workspace.',
        workspaceId: workspaceB.id,
      },
    });
    assert.equal(own.status, 201);
    const mine = await member.call('GET', 'support/requests');
    assert.deepEqual(
      mine.body.items.map((item) => item.subject),
      ['Upload stalls'],
    );
    assert.equal((await browser()('POST', 'support/requests', { body: {} })).status, 401);
  });
});
