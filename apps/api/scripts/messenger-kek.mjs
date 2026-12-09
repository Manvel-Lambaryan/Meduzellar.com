/**
 * Creates the Messenger key-encryption key for production (MA-DEC-025) and prints it as Google
 * Cloud KMS ciphertext, ready for MESSENGER_KEK_WRAPPED. The clear key exists only in this
 * process's memory and is never printed or written.
 *
 *   MESSENGER_KMS_KEY=projects/…/cryptoKeys/… MESSENGER_KEK_ID=gcp-1 \
 *   node scripts/messenger-kek.mjs path/to/service-account.json
 *
 * Run `pnpm build` first. The service account needs Cloud KMS CryptoKey Encrypter/Decrypter
 * on that one key. Keep the printed value; losing it (or the KMS key) makes stored messages
 * unreadable.
 */
import { randomBytes } from 'node:crypto';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { wrapKek } from '../dist/messenger/kms.js';

const file = process.argv[2];
const keyName = process.env.MESSENGER_KMS_KEY ?? '';
const kekId = process.env.MESSENGER_KEK_ID ?? '';
if (!file || !keyName || !/^[a-z0-9-]{1,32}$/.test(kekId)) {
  console.error(
    'Usage: MESSENGER_KMS_KEY=… MESSENGER_KEK_ID=gcp-1 node scripts/messenger-kek.mjs <service-account.json>',
  );
  process.exit(1);
}
const kek = randomBytes(32);
try {
  const credentialsBase64 = readFileSync(file).toString('base64');
  const wrapped = await wrapKek({ keyName, kekId, credentialsBase64 }, kek);
  console.log('MESSENGER_KEK_ID=' + kekId);
  console.log('MESSENGER_KEK_WRAPPED=' + wrapped);
} catch (error) {
  console.error('Could not wrap the key: ' + (error instanceof Error ? error.message : 'error'));
  process.exitCode = 1;
} finally {
  kek.fill(0);
}
