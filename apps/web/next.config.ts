import path from 'node:path';
import type { NextConfig } from 'next';

const root = path.join(import.meta.dirname, '..', '..');
const https = (process.env.APP_URL ?? '').startsWith('https://');
const common = [
  { key: 'x-content-type-options', value: 'nosniff' }, { key: 'x-frame-options', value: 'DENY' }, { key: 'cross-origin-opener-policy', value: 'same-origin-allow-popups' },
  { key: 'permissions-policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()' },
  ...(https ? [{ key: 'strict-transport-security', value: 'max-age=31536000; includeSubDomains' }] : []),
];
export default {
  transpilePackages: ['@bodyid/engine', '@bodyid/viewer'],
  serverExternalPackages: ['@electric-sql/pglite', 'postgres', 'sharp'],
  turbopack: { root },
  outputFileTracingRoot: root,
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  // Lets a phone in the same network load the development server (see `npm run dev:phone`).
  allowedDevOrigins: process.env.APP_URL ? [new URL(process.env.APP_URL).hostname] : [],
  async headers() {
    return [
      { source: '/:path*', headers: [...common, { key: 'referrer-policy', value: 'strict-origin-when-cross-origin' }] },
      // Links from shops contain a one-time token. It must not travel on in a Referer header or end up in a cache.
      { source: '/t/:token', headers: [{ key: 'referrer-policy', value: 'no-referrer' }, { key: 'cache-control', value: 'no-store' }, { key: 'x-robots-tag', value: 'noindex' }] },
      { source: '/widget.js', headers: [{ key: 'cache-control', value: 'public, max-age=300, stale-while-revalidate=86400' }, { key: 'access-control-allow-origin', value: '*' }, { key: 'cross-origin-resource-policy', value: 'cross-origin' }] },
      { source: '/img/:file*', headers: [{ key: 'cache-control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] },
    ];
  },
} satisfies NextConfig;
