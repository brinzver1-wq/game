/** Lets Android open `/t/…` links in the app. Set ANDROID_PACKAGE and ANDROID_SHA256_FINGERPRINTS. */
import { env } from '@/server/env.ts';
export const dynamic = 'force-dynamic';
export const GET = () => Response.json(env.android.fingerprints.length ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: env.android.package, sha256_cert_fingerprints: env.android.fingerprints } }] : []);
