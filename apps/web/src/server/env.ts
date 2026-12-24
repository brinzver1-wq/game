/** All server configuration in one place. Nothing here may be imported from client code. */
import 'server-only';
import { availableParallelism } from 'node:os';
import path from 'node:path';

const root = process.env.BODYID_ROOT ?? path.resolve(/* turbopackIgnore: true */ process.cwd(), process.cwd().endsWith(path.join('apps', 'web')) ? '../..' : '.');
const production = process.env.NODE_ENV === 'production' && process.env.BODYID_ALLOW_DEV_SECRETS !== '1';

function secret(name: string): string {
  const v = process.env[name];
  if (v && v.length >= 32) return v;
  if (production) throw new Error(`${name} must be set to at least 32 random characters in production.`);
  return `dev-only-${name}-not-for-production-0123456789`;
}

export const env = {
  root,
  production,
  /** Public address of the app. Used for links, cookies and origin checks. */
  appUrl: (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
  databaseUrl: process.env.DATABASE_URL || null,
  dataDir: process.env.BODYID_DATA_DIR ?? path.join(root, '.data'),
  engineDir: process.env.BODYID_ENGINE_DIR ?? path.join(root, 'packages', 'engine'),
  get authSecret() { return secret('BETTER_AUTH_SECRET'); },
  get encryptionKey() { return secret('BODYID_ENCRYPTION_KEY'); },
  s3: process.env.S3_BUCKET
    ? { bucket: process.env.S3_BUCKET, endpoint: process.env.S3_ENDPOINT ?? `https://s3.${process.env.S3_REGION ?? 'eu-central-1'}.amazonaws.com`, region: process.env.S3_REGION ?? 'eu-central-1', key: process.env.S3_ACCESS_KEY_ID ?? '', secret: process.env.S3_SECRET_ACCESS_KEY ?? '' }
    : null,
  mail: process.env.RESEND_API_KEY ? { key: process.env.RESEND_API_KEY, from: process.env.MAIL_FROM ?? 'BODY ID <onboarding@resend.dev>', base: process.env.RESEND_BASE_URL ?? 'https://api.resend.com' } : null,
  /** Shown under Settings, Help. */
  supportEmail: process.env.SUPPORT_EMAIL || null,
  fashnKey: process.env.FASHN_API_KEY || null,
  bodygram: process.env.BODYGRAM_API_KEY && process.env.BODYGRAM_ORG_ID ? { key: process.env.BODYGRAM_API_KEY, org: process.env.BODYGRAM_ORG_ID, base: process.env.BODYGRAM_BASE_URL ?? 'https://platform.bodygram.com' } : null,
  /** Demo stores and their product data. Turn off for a real deployment. */
  demo: process.env.BODYID_DEMO !== '0',
  demoSecrets: { norrvik: process.env.DEMO_NORRVIK_SECRET ?? '', kiosk: process.env.DEMO_KIOSK_SECRET ?? '' },
  demoStores: { norrvik: (process.env.DEMO_NORRVIK_URL ?? 'http://localhost:4001').replace(/\/$/, ''), kiosk: (process.env.DEMO_KIOSK_URL ?? 'http://localhost:4002').replace(/\/$/, '') },
  /** How long body photos are kept before automatic deletion. */
  scanRetentionHours: Number(process.env.SCAN_RETENTION_HOURS ?? 24),
  ios: { teamId: process.env.IOS_TEAM_ID ?? '', bundleId: process.env.IOS_BUNDLE_ID ?? 'com.example.bodyid' },
  android: { package: process.env.ANDROID_PACKAGE ?? 'com.example.bodyid', fingerprints: (process.env.ANDROID_SHA256_FINGERPRINTS ?? '').split(',').map((f) => f.trim()).filter(Boolean) },
  /** Calculations at the same time. Two show a chosen piece and its whole outfit in parallel; one core stays free for the website. */
  workers: Math.max(1, Number(process.env.DRAPE_WORKERS) || Math.min(2, availableParallelism() - 1)),
};
