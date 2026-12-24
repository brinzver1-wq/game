/** Registers the two fictional demo shops. Their products arrive the normal way, through the public API. */
import 'server-only';
import { sha256 } from './crypto.ts';
import { db, t } from './db/client.ts';
import { env } from './env.ts';

const DEMO = [
  { slug: 'norrvik', name: 'Norrvik', tagline: 'Quiet essentials, measured in centimetres', accent: '#2f3b35', key: 'pk_demo_norrvik_publishable' },
  { slug: 'kiosk', name: 'Kiosk 66', tagline: 'Street goods from the corner', accent: '#e4401f', key: 'pk_demo_kiosk66_publishable' },
] as const;
export async function seedDemoStores(): Promise<void> {
  if (!env.demo) return;
  const d = await db();
  for (const s of DEMO) {
    const secret = env.demoSecrets[s.slug]; if (secret.length < 24) { console.warn(`[demo] ${s.name} is switched off: DEMO_${s.slug.toUpperCase()}_SECRET is not set. Run "npm run setup".`); continue; }
    const website = env.demoStores[s.slug], row = { name: s.name, tagline: s.tagline, website, origins: [new URL(website).origin], accent: s.accent, publishableKey: s.key, secretHash: sha256(secret), secretHint: `sk_…${secret.slice(-4)}`, demo: true, listed: true };
    await d.insert(t.retailer).values({ id: `ret_demo_${s.slug}`, slug: s.slug, ...row }).onConflictDoUpdate({ target: t.retailer.slug, set: row });
  }
}
