import { headers } from 'next/headers';
import { classify, type SessionCheck } from '../components/account-access';

export type { SessionCheck };

/**
 * Server-side session check for authenticated pages (`/home`, `/chat`).
 *
 * Asks the Identity API (`GET /api/v1/auth/account`, read-only, sets no cookie) with the
 * visitor's own cookie, over the same origin and proxy secret as `src/proxy.ts`. The API
 * stays the only judge of the session: nothing here reads or trusts the cookie value.
 */

/** Same default and validation as next.config.ts, which fails the build on a bad origin. */
const apiOrigin = process.env.MEDUZELLAR_API_ORIGIN ?? 'http://127.0.0.1:4100';

export async function checkSession(): Promise<SessionCheck> {
  const incoming = await headers();
  const cookie = incoming.get('cookie');
  if (!cookie) return { kind: 'signed-out' };

  const forward = new Headers({ Accept: 'application/json', cookie });
  const userAgent = incoming.get('user-agent');
  if (userAgent) forward.set('user-agent', userAgent);
  const secret = process.env.MDZ_PROXY_SECRET;
  if (secret) {
    forward.set('x-mdz-proxy-secret', secret);
    const ip = incoming.get('x-real-ip') ?? incoming.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (ip && ip.length <= 45) forward.set('x-mdz-client-ip', ip);
  }

  try {
    const response = await fetch(new URL('/api/v1/auth/account', apiOrigin), {
      headers: forward,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    const body: unknown = await response.json().catch(() => null);
    return classify(response.status, body);
  } catch {
    return { kind: 'unavailable' };
  }
}
