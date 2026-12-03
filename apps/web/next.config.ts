import { isIPv4 } from 'node:net';
import type { NextConfig } from 'next';

const developmentScriptPolicy = process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : '';
const lanHost = process.env.MEDUZELLAR_WEB_LAN_HOST;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  reactStrictMode: true,
  async rewrites() {
    return [
      { source: '/brand/welcome/:asset*', destination: '/welcome-preview-assets/:asset*' },
      { source: '/brand/404/:asset*', destination: '/not-found-preview-assets/:asset*' },
    ];
  },
  ...(process.env.NODE_ENV === 'development' && {
    allowedDevOrigins: ['127.0.0.1', ...(lanHost && isIPv4(lanHost) ? [lanHost] : [])],
  }),
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Content-Security-Policy',
            value: `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'${developmentScriptPolicy}; connect-src 'self'`,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
