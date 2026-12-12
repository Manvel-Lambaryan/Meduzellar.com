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

// Voice messages and calls (MA-DEC-035, MA-DEC-036) are development only, so the deployed site
// keeps the microphone closed. Open it here when voice is authorized in production.
const microphone = process.env.VERCEL === '1' ? '()' : '(self)';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  reactStrictMode: true,
  ...(process.env.NODE_ENV === 'development' && {
    allowedDevOrigins: ['127.0.0.1', ...(lanHost && isIPv4(lanHost) ? [lanHost] : [])],
  }),
  ...(process.env.NODE_ENV === 'development' && {
    // The API's CSRF origin, the session cookies and the Google redirect URI are registered
    // for http://localhost. On 127.0.0.1 or [::1] the page is another origin and every
    // sign-in call is refused (403), so development sends loopback aliases to localhost.
    async redirects() {
      const port = process.env.PORT ?? '3000';
      return [
        {
          source: '/:path*',
          has: [{ type: 'host' as const, value: '(?:127\\.0\\.0\\.1|\\[::1\\])' }],
          destination: `http://localhost:${port}/:path*`,
          permanent: false,
        },
      ];
    },
  }),
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          // Microphone for Messenger voice messages (MA-DEC-035), this origin only, never in a
          // frame. Site-wide because /chat is usually reached by client-side navigation, which
          // keeps the first page's policy.
          {
            key: 'Permissions-Policy',
            value: `camera=(), microphone=${microphone}, geolocation=()`,
          },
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
