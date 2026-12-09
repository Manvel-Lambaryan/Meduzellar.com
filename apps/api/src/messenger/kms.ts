import { createSign } from 'node:crypto';

/**
 * Google Cloud KMS for the Messenger key-encryption key (MR-B1, MA-DEC-025).
 *
 * The 32-byte KEK never exists in configuration in clear. It is generated once, encrypted by a
 * Cloud KMS key (`scripts/messenger-kek.mjs`) and stored only as that ciphertext
 * (`MESSENGER_KEK_WRAPPED`). At startup the API asks KMS to decrypt it and keeps the result in
 * memory; there is one KMS call per start, not one per message. The key id is bound to the
 * ciphertext as additional authenticated data, so a blob made for one id cannot be used as another.
 * Rotation: create a new KEK under a new id, re-wrap the data keys, retire the old one.
 *
 * Plain REST over `fetch` with a service-account JWT: no extra dependency. No secret appears in
 * an error message.
 */
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const KMS_URL = 'https://cloudkms.googleapis.com/v1/';
const KEY_NAME =
  /^projects\/[a-z][a-z0-9-]{4,28}[a-z0-9]\/locations\/[a-z0-9-]+\/keyRings\/[A-Za-z0-9_-]{1,63}\/cryptoKeys\/[A-Za-z0-9_-]{1,63}$/;

export type KmsSettings = {
  /** projects/…/locations/…/keyRings/…/cryptoKeys/… (no version: KMS picks the primary). */
  readonly keyName: string;
  readonly kekId: string;
  /** Service-account key file, base64 of the JSON Google issues. */
  readonly credentialsBase64: string;
};

type Fetch = typeof fetch;

type Credentials = { client_email: string; private_key: string };

function readCredentials(base64: string): Credentials {
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(base64, 'base64').toString('utf8'));
  } catch {
    throw new Error('MESSENGER_GCP_CREDENTIALS is not valid');
  }
  const value = parsed as Partial<Credentials> | null;
  if (
    !value ||
    typeof value.client_email !== 'string' ||
    !/^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/.test(value.client_email) ||
    typeof value.private_key !== 'string' ||
    !value.private_key.includes('PRIVATE KEY')
  ) {
    throw new Error('MESSENGER_GCP_CREDENTIALS is not valid');
  }
  return { client_email: value.client_email, private_key: value.private_key };
}

const base64Url = (value: Buffer | string) => Buffer.from(value).toString('base64url');

async function accessToken(credentials: Credentials, fetcher: Fetch, now: number): Promise<string> {
  const issued = Math.floor(now / 1000);
  const claims = {
    iss: credentials.client_email,
    scope: 'https://www.googleapis.com/auth/cloudkms',
    aud: TOKEN_URL,
    iat: issued,
    exp: issued + 600,
  };
  const unsigned = `${base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64Url(JSON.stringify(claims))}`;
  const signature = createSign('RSA-SHA256').update(unsigned).sign(credentials.private_key);
  const response = await fetcher(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${base64Url(signature)}`,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await response.json().catch(() => null)) as { access_token?: unknown } | null;
  if (!response.ok || typeof body?.access_token !== 'string') {
    throw new Error('Google sign-in for KMS failed');
  }
  return body.access_token;
}

async function call(
  settings: KmsSettings,
  operation: 'encrypt' | 'decrypt',
  payload: Record<string, string>,
  fetcher: Fetch,
  now: number,
): Promise<string> {
  if (!KEY_NAME.test(settings.keyName)) throw new Error('MESSENGER_KMS_KEY is not valid');
  const token = await accessToken(readCredentials(settings.credentialsBase64), fetcher, now);
  const response = await fetcher(`${KMS_URL}${settings.keyName}:${operation}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      additionalAuthenticatedData: Buffer.from(
        `meduzellar-messenger-kek:${settings.kekId}`,
      ).toString('base64'),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await response.json().catch(() => null)) as {
    plaintext?: unknown;
    ciphertext?: unknown;
  } | null;
  const result = operation === 'decrypt' ? body?.plaintext : body?.ciphertext;
  if (!response.ok || typeof result !== 'string') throw new Error(`KMS ${operation} failed`);
  return result;
}

/** Asks KMS to decrypt the stored KEK. Fails closed on anything but exactly 32 bytes. */
export async function unwrapKek(
  settings: KmsSettings,
  wrappedBase64: string,
  fetcher: Fetch = fetch,
  now: number = Date.now(),
): Promise<Buffer> {
  const plaintext = await call(settings, 'decrypt', { ciphertext: wrappedBase64 }, fetcher, now);
  const kek = Buffer.from(plaintext, 'base64');
  if (kek.length !== 32) throw new Error('The unwrapped key is not 32 bytes');
  return kek;
}

/** Encrypts a fresh KEK for storage. Used only by `scripts/messenger-kek.mjs`. */
export async function wrapKek(
  settings: KmsSettings,
  kek: Buffer,
  fetcher: Fetch = fetch,
  now: number = Date.now(),
): Promise<string> {
  return call(settings, 'encrypt', { plaintext: kek.toString('base64') }, fetcher, now);
}
