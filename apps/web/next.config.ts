import { isIPv4 } from 'node:net';
import type { NextConfig } from 'next';

const lanHost = process.env.MEDUZELLAR_WEB_LAN_HOST;

/**
 * Same-origin `/api` (G-4): the browser only ever talks to this origin, and the Identity
 * session cookie stays first-party. `src/proxy.ts` forwards `/api/v1/*` to this origin:
 * loopback locally, the hosted API (with MDZ_PROXY_SECRET) on Vercel.
 */
const apiOrigin = process.env.MEDUZELLAR_API_ORIGIN ?? 'http://127.0.0.1:4100';
if (
  !/^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(apiOrigin) &&
  !/^https:\/\/[a-z0-9.-]+(:\d{2,5})?$/.test(apiOrigin)
) {
  throw new Error('MEDUZELLAR_API_ORIGIN must be a loopback HTTP origin or an HTTPS origin');
}
// A hosted API accepts only calls that carry the shared proxy secret (apps/api web-proxy.ts).
if (
  apiOrigin.startsWith('https:') &&
  !/^[0-9a-f]{64,128}$/i.test(process.env.MDZ_PROXY_SECRET ?? '')
) {
  throw new Error('MDZ_PROXY_SECRET (64-128 hex characters) is required with an HTTPS API origin');
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  reactStrictMode: true,
  ...(process.env.NODE_ENV === 'development' && {
    allowedDevOrigins: ['127.0.0.1', ...(lanHost && isIPv4(lanHost) ? [lanHost] : [])],
  }),
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
        ],
      },
      {
        // Artwork is never a document context: block scripts in SVG and friends.
        source: '/:dir(art|brand)/:path*',
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
