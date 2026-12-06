/**
 * Input policy for the public early-access endpoint. Pure functions only, so
 * the rules are unit-testable without a database.
 */

export const maxBodyBytes = 1024;

const localPart = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const domainLabel = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

/** Returns the normalized address, or null when it is not a plausible email. */
export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254) return null;
  const at = email.lastIndexOf('@');
  if (at < 1 || at !== email.indexOf('@')) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64 || !localPart.test(local)) return null;
  const labels = domain.split('.');
  if (labels.length < 2 || !labels.every((label) => domainLabel.test(label))) return null;
  if (!/^[a-z]{2,63}$/.test(labels.at(-1) ?? '')) return null;
  return email;
}

export type SignupInput =
  | { kind: 'valid'; email: string }
  | { kind: 'bot' }
  | { kind: 'invalid'; reason: 'request' | 'email' | 'consent' };

/** Validates the parsed JSON body `{ email, consent, website }`. */
export function parseSignup(body: unknown): SignupInput {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { kind: 'invalid', reason: 'request' };
  }
  const record = body as Record<string, unknown>;
  const allowed = new Set(['email', 'consent', 'website']);
  if (Object.keys(record).some((key) => !allowed.has(key))) {
    return { kind: 'invalid', reason: 'request' };
  }
  // Honeypot: the field is hidden from people, so any value means automation.
  if (record.website !== undefined && record.website !== '') return { kind: 'bot' };
  if (record.consent !== true) return { kind: 'invalid', reason: 'consent' };
  const email = normalizeEmail(record.email);
  return email ? { kind: 'valid', email } : { kind: 'invalid', reason: 'email' };
}

/** Same-origin check for a state-changing request from the browser. */
export function isSameOrigin(origin: string | null, host: string | null): boolean {
  if (!origin || !host) return false;
  try {
    const url = new URL(origin);
    return ['http:', 'https:'].includes(url.protocol) && url.host === host.toLowerCase();
  } catch {
    return false;
  }
}

/** Accepts only the pooled Neon URL of the insert-only web role. */
export function validDatabaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !/^ep-[a-z0-9-]+-pooler\.[a-z0-9.-]+\.neon\.tech$/.test(url.hostname) ||
      url.username !== 'mdz_web_early_access' ||
      !url.password ||
      url.pathname !== '/neondb' ||
      url.hash ||
      url.searchParams.getAll('sslmode').join() !== 'verify-full'
    ) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}
