/**
 * Google OIDC adapter against a local issuer (node:test; runs on the compiled API because
 * openid-client is ESM-only). `pnpm --filter @meduzellar/api test:oidc`.
 */
import { URL } from 'node:url';
/* global fetch -- Node 22 global */
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createRequire } from 'node:module';
import { startMockIssuer } from './mock-oidc-issuer.mjs';

const require = createRequire(import.meta.url);
const { GoogleOidc } = require('../dist/identity/oidc.js');

const clientId = 'test-client';
const clientSecret = 'test-secret';
const redirectUri = 'http://localhost:3000/api/v1/auth/oauth/google/callback';
let issuer;
let google;

before(async () => {
  issuer = await startMockIssuer({ clientId, clientSecret });
  google = new GoogleOidc({ clientId, clientSecret, redirectUri, issuer: issuer.issuer }, false);
});
after(() => issuer.close());

/** Runs the browser leg: authorize → redirect back with code and state. */
async function authorize(checks) {
  const url = await google.authorizationUrl(checks);
  const response = await fetch(url, { redirect: 'manual' });
  assert.equal(response.status, 302);
  return new URL(response.headers.get('location')).searchParams;
}

test('builds a PKCE S256 authorization URL with state, nonce and prompt=select_account', async () => {
  const checks = await google.randomChecks();
  const url = await google.authorizationUrl(checks);
  assert.equal(url.origin, issuer.issuer);
  assert.equal(url.searchParams.get('response_type'), 'code');
  assert.equal(url.searchParams.get('scope'), 'openid email profile');
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('prompt'), 'select_account');
  assert.equal(url.searchParams.get('state'), checks.state);
  assert.equal(url.searchParams.get('nonce'), checks.nonce);
  assert.equal(url.searchParams.get('redirect_uri'), redirectUri);
  assert.notEqual(url.searchParams.get('code_challenge'), checks.verifier);
});

test('exchanges the code and returns only identity claims', async () => {
  issuer.state.corrupt = null;
  const checks = await google.randomChecks();
  const claims = await google.exchange(await authorize(checks), checks);
  assert.deepEqual(claims, {
    subject: 'google-sub-1',
    email: 'person@example.com',
    emailVerified: true,
    givenName: 'Ana',
    familyName: 'Lee',
  });
});

test('an unverified provider email is reported as unverified', async () => {
  issuer.state.next = { sub: 'google-sub-2', email: 'other@example.com', email_verified: false };
  const checks = await google.randomChecks();
  const claims = await google.exchange(await authorize(checks), checks);
  assert.equal(claims.emailVerified, false);
  issuer.state.next = { sub: 'google-sub-1', email: 'person@example.com', email_verified: true };
});

test('rejects a state that does not match', async () => {
  const checks = await google.randomChecks();
  const query = await authorize(checks);
  await assert.rejects(google.exchange(query, { ...checks, state: 'forged' }));
});

test('rejects a wrong PKCE verifier at the token endpoint', async () => {
  const checks = await google.randomChecks();
  const query = await authorize(checks);
  const other = await google.randomChecks();
  await assert.rejects(google.exchange(query, { ...checks, verifier: other.verifier }));
});

test('rejects a replayed code', async () => {
  const checks = await google.randomChecks();
  const query = await authorize(checks);
  await google.exchange(query, checks);
  await assert.rejects(google.exchange(query, checks));
});

for (const corrupt of ['nonce', 'aud', 'iss', 'exp', 'signature']) {
  test(`rejects an ID token with a bad ${corrupt}`, async () => {
    issuer.state.corrupt = corrupt;
    try {
      const checks = await google.randomChecks();
      await assert.rejects(google.exchange(await authorize(checks), checks));
    } finally {
      issuer.state.corrupt = null;
    }
  });
}

test('production refuses a plain-HTTP issuer', async () => {
  const strict = new GoogleOidc(
    { clientId, clientSecret, redirectUri, issuer: issuer.issuer },
    true,
  );
  await assert.rejects(strict.authorizationUrl(await strict.randomChecks()));
});
