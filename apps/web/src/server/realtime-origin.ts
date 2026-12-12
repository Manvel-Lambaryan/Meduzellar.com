/**
 * Where the browser opens the Messenger socket (MA-DEC-022). The API serves Socket.IO next
 * to its HTTP routes; HTTP still goes through the same-origin `/api` proxy, the socket cannot.
 *
 * `MEDUZELLAR_REALTIME_ORIGIN` names it explicitly (`none`: no socket at all). Without it, a loopback API origin is used
 * as is (local development and tests). Anything else gets no socket: Vercel Functions cannot
 * hold WebSocket connections, so a hosted realtime origin must be configured on purpose.
 */
export function realtimeOrigin(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const explicit = env.MEDUZELLAR_REALTIME_ORIGIN;
  if (explicit === 'none') return null;
  // On Vercel the loopback default would name the visitor's own computer, in the page and in
  // the CSP: only an origin configured on purpose counts there.
  if (env.VERCEL === '1' && !explicit) return null;
  const candidate = explicit ?? env.MEDUZELLAR_API_ORIGIN ?? 'http://127.0.0.1:4100';
  if (/^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(candidate)) return candidate;
  if (explicit && /^https:\/\/[a-z0-9.-]+(:\d{2,5})?$/.test(explicit)) return explicit;
  return null;
}

/** The CSP `connect-src` entry for that origin: the socket speaks ws:// or wss://. */
export function realtimeConnectSource(origin: string | null): string | null {
  return origin ? origin.replace(/^http/, 'ws') : null;
}
