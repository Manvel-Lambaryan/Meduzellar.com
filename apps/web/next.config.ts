import { isIPv4 } from 'node:net';
import type { NextConfig } from 'next';

const lanHost = process.env.MEDUZELLAR_WEB_LAN_HOST;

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
