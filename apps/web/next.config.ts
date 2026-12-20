import { resolve } from 'node:path';
import type { NextConfig } from 'next';

const apiOrigin = new URL(process.env.API_ORIGIN ?? 'http://127.0.0.1:4000').origin;

const config: NextConfig = {
  ...(process.env.CONTAINER_BUILD === '1'
    ? { output: 'standalone' as const, outputFileTracingRoot: resolve(__dirname, '../..') }
    : {}),
  poweredByHeader: false,
  devIndicators: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
    ];
  },
  async rewrites() {
    if (process.env.CONTAINER_BUILD === '1') return [];
    return [{ source: '/api/v1/:path*', destination: `${apiOrigin}/api/v1/:path*` }];
  },
};

export default config;
