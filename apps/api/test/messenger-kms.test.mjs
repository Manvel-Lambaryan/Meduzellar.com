import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { loadMessengerConfig } from '../dist/messenger/messenger.config.js';
import { unwrapKek, wrapKek } from '../dist/messenger/kms.js';

const { Response } = globalThis;
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const credentials = Buffer.from(
  JSON.stringify({
    client_email: 'messenger@meduzellar-prod.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }),
).toString('base64');
const keyName =
  'projects/meduzellar-prod/locations/europe/keyRings/messenger/cryptoKeys/message-kek';
const settings = { keyName, kekId: 'gcp-1', credentialsBase64: credentials };

/** A stand-in for Google: "encrypts" by reversing the bytes and checks the bound key id. */
function google(log = []) {
  return async (url, init) => {
    const target = String(url);
    log.push(target);
    if (target === 'https://oauth2.googleapis.com/token') {
      assert.match(String(init.body), /assertion=/);
      return Response.json({ access_token: 'token' });
    }
    assert.equal(init.headers.authorization, 'Bearer token');
    const body = JSON.parse(init.body);
    assert.equal(
      Buffer.from(body.additionalAuthenticatedData, 'base64').toString(),
      'meduzellar-messenger-kek:gcp-1',
    );
    if (target.endsWith(':encrypt')) {
      const clear = Buffer.from(body.plaintext, 'base64');
      return Response.json({ ciphertext: Buffer.from(clear).reverse().toString('base64') });
    }
    const wrapped = Buffer.from(body.ciphertext, 'base64');
    return Response.json({ plaintext: Buffer.from(wrapped).reverse().toString('base64') });
  };
}

test('a wrapped key unwraps to the same 32 bytes', async () => {
  const kek = Buffer.alloc(32, 7);
  const wrapped = await wrapKek(settings, kek, google());
  assert.deepEqual(await unwrapKek(settings, wrapped, google()), kek);
});

test('anything but 32 bytes is refused', async () => {
  const short = Buffer.alloc(16, 1).toString('base64');
  await assert.rejects(unwrapKek(settings, short, google()), /32 bytes/);
});

test('a bad key name or credentials fail before any request', async () => {
  const log = [];
  await assert.rejects(unwrapKek({ ...settings, keyName: 'x' }, 'AA==', google(log)), /KMS_KEY/);
  await assert.rejects(
    unwrapKek({ ...settings, credentialsBase64: 'e30=' }, 'AA==', google(log)),
    /CREDENTIALS/,
  );
  assert.equal(log.length, 0);
});

const identity = {
  production: true,
  trustedOrigins: ['https://meduzellar.vercel.app'],
  redisUrl: 'redis://x',
};

test('production Messenger needs KMS, a real id, and never Vercel or a clear key', async () => {
  const kek = Buffer.alloc(32, 9);
  const wrapped = await wrapKek(settings, kek, google());
  const env = {
    MESSENGER_ENABLED: '1',
    NODE_ENV: 'production',
    MESSENGER_KEK_ID: 'gcp-1',
    MESSENGER_KEK_WRAPPED: wrapped,
    MESSENGER_KMS_KEY: keyName,
    MESSENGER_GCP_CREDENTIALS: credentials,
  };
  const config = await loadMessengerConfig(env, identity, google());
  assert.deepEqual(config.kek, kek);
  assert.equal(config.kekId, 'gcp-1');
  await assert.rejects(loadMessengerConfig({ ...env, VERCEL: '1' }, identity, google()), /Vercel/);
  await assert.rejects(
    loadMessengerConfig({ ...env, MESSENGER_KEK: 'a'.repeat(64) }, identity, google()),
    /clear/,
  );
  await assert.rejects(
    loadMessengerConfig({ ...env, MESSENGER_KEK_ID: 'dev-1' }, identity, google()),
    /MESSENGER_KEK_ID/,
  );
  await assert.rejects(loadMessengerConfig(env, undefined, google()), /IDENTITY/);
  assert.equal(await loadMessengerConfig({ NODE_ENV: 'production' }, identity), undefined);
});
