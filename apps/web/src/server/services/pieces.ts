/** The pieces of a look: which size to start with, how each one fits this body, and what can be worn together. */
import 'server-only';
import { CATEGORY, fitReport, type FitReport } from '@bodyid/engine';
import type { LookItem } from '../db/schema.ts';
import { fitProduct, type ProductRow } from '../engine.ts';
import { productsFor, shopperView } from './products.ts';
import type { BodyProfile } from './profile.ts';

export type Products = Awaited<ReturnType<typeof productsFor>>;

export const reportFor = (p: ProductRow, body: BodyProfile): FitReport | null => (CATEGORY[p.category].tryOn === 'drape' ? fitReport(fitProduct(p), { measurements: body.measurements }, body.fitPreference) : null);
/** Feet are not part of the body profile. Without a usual size, EU shoes start near the average for this height; the app says that this is only a starting point. */
function shoeSize(p: ProductRow, body: BodyProfile): string | undefined {
  const usual = p.sizes.find((s) => s.label === body.usualSizes.shoes); if (usual) return usual.label;
  const eu = p.sizes.map((s) => Number(s.label)); if (!eu.length || !eu.every((n) => n >= 33 && n <= 52)) return undefined;
  const guess = (body.input.heightCm * (body.input.block === 'male' ? 0.152 : 0.147) + 1.5) * 1.5; return p.sizes[eu.reduce((best, n, i) => (Math.abs(n - guess) < Math.abs(eu[best] - guess) ? i : best), 0)].label;
}
/** The size we start with: what was asked for, else the best fit, else the first one in the list. */
export const startSize = (p: ProductRow, body: BodyProfile, wanted?: string | null): string | null => p.sizes.find((s) => s.label === wanted)?.label ?? (p.category === 'shoes' ? shoeSize(p, body) : reportFor(p, body)?.recommended) ?? p.sizes[0]?.label ?? null;

export const slotOf = (p: ProductRow) => CATEGORY[p.category].slot;
/** One piece per place on the body. A dress takes the place of a top and a bottom. Later pieces win, the selected one always stays. */
export function settle(items: LookItem[], products: Products): LookItem[] {
  const out: LookItem[] = [], ordered = [...items].sort((a, b) => Number(b.source === 'selected') - Number(a.source === 'selected'));
  const clash = (a: string, b: string) => a === b || (a === 'dress' && (b === 'top' || b === 'bottom')) || (b === 'dress' && (a === 'top' || a === 'bottom'));
  const first = ordered[0]?.source === 'selected' ? ordered.shift()! : null;
  if (first) out.push(first);
  for (const i of ordered.reverse()) { const s = slotOf(products.get(i.productId)!); if (s === 'accessory' ? out.some((o) => o.productId === i.productId) : out.some((o) => clash(s, slotOf(products.get(o.productId)!)))) continue; out.push(i); }
  return out;
}

export async function itemViews(userId: string, items: LookItem[], body: BodyProfile | null) {
  const products = await productsFor(userId, items.map((i) => i.productId));
  return items.flatMap((i) => { const p = products.get(i.productId); return p ? [{ ...i, product: shopperView(p), report: body && reportFor(p, body) }] : []; });
}
export type ItemView = Awaited<ReturnType<typeof itemViews>>[number];
