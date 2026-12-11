import { NextResponse, type NextRequest } from 'next/server';
import { realtimeConnectSource, realtimeOrigin } from './server/realtime-origin';

/** The Messenger socket (MA-DEC-022) is the only other origin a page may connect to. */
const realtimeSource = realtimeConnectSource(realtimeOrigin());

/**
 * Per-request Content Security Policy with a script nonce.
 *
 * Next.js reads the nonce from the request's CSP header and attaches it to
 * its own scripts. That requires request-time rendering, which the root
 * layout enforces. Static assets are excluded by the matcher and keep the
 * baseline headers from next.config.ts.
 */
export function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith('/api/v1/')) return toApi(request);
  const nonce = btoa(crypto.randomUUID());
  // Cloudflare Turnstile (bot check on registration, recovery and phone codes). Allowed on
  // every page because the auth pages are reached by client-side navigation, which keeps the
  // first page's CSP. In CSP3 browsers `strict-dynamic` ignores the script host and trusts
  // the script our nonced code inserts; the host covers older browsers and the frame.
  const turnstile = 'https://challenges.cloudflare.com';
  const development = process.env.NODE_ENV === 'development';
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' ${turnstile}${development ? " 'unsafe-eval'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    // Voice messages (MA-DEC-035): stored ones play from same-origin /api, a fresh recording
    // is previewed from a blob: URL before it is sent.
    "media-src 'self' blob:",
    // Marketplace archives go straight from the browser to Vercel Blob with a one-time token.
    `connect-src 'self' https://vercel.com/api/blob https://vercel.com/api/blob/${realtimeSource ? ` ${realtimeSource}` : ''}`,
    `frame-src ${turnstile}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(development ? [] : ['upgrade-insecure-requests']),
  ].join('; ');

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Content-Security-Policy', csp);
  requestHeaders.set('x-nonce', nonce);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

/** Same validation as next.config.ts, which fails the build on a bad origin. */
const apiOrigin = process.env.MEDUZELLAR_API_ORIGIN ?? 'http://127.0.0.1:4100';

/**
 * Same-origin `/api` (G-4): forwards to the API with the proxy secret and the visitor's IP
 * address. Headers a browser sends under these names are always replaced or removed. On
 * Vercel, `x-real-ip` is set by the platform and cannot be chosen by the visitor.
 */
function toApi(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete('x-mdz-proxy-secret');
  headers.delete('x-mdz-client-ip');
  const secret = process.env.MDZ_PROXY_SECRET;
  if (secret) {
    headers.set('x-mdz-proxy-secret', secret);
    const ip =
      request.headers.get('x-real-ip') ??
      request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (ip && ip.length <= 45) headers.set('x-mdz-client-ip', ip);
  }
  const target = new URL(request.nextUrl.pathname + request.nextUrl.search, apiOrigin);
  return NextResponse.rewrite(target, { request: { headers } });
}

export const config = {
  matcher: [
    {
      source: '/((?!_next/static|_next/image|art/|brand/|favicon.ico|robots.txt|sitemap.xml).*)',
      missing: [{ type: 'header', key: 'next-router-prefetch' }],
    },
  ],
};
