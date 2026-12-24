/** From a size-chart row to a complete cutting pattern. Whatever the shop does not publish is filled in and listed. */
import type { Cut } from '../dress.ts';
import type { Fit, FitProduct, GarmentKey, SizeRow } from '../product.ts';
import type { TopSpec } from '../garment/top.ts';
import { round1 } from '../math.ts';

/** Ease (garment minus body, full circumference in cm) a garment of this fit is normally designed with. */
export const DESIGN_EASE: Record<'top' | 'outer' | 'bottomWaist' | 'bottomHip', Record<Fit, [number, number]>> = {
  top: { slim: [2, 8], regular: [7, 15], relaxed: [13, 23], oversized: [20, 34] },
  outer: { slim: [8, 14], regular: [12, 22], relaxed: [18, 30], oversized: [26, 42] },
  bottomWaist: { slim: [-1, 3], regular: [0, 4], relaxed: [1, 6], oversized: [2, 9] },
  bottomHip: { slim: [0, 5], regular: [4, 10], relaxed: [8, 18], oversized: [14, 28] },
};
const mid = ([a, b]: [number, number]) => (a + b) / 2;

export interface CutResult {
  cut: Cut;
  /** Measurements that are not on the size chart and were filled in from typical proportions. */
  assumed: GarmentKey[];
}

export function cutFor(p: FitProduct, row: SizeRow): CutResult {
  const g = { ...row.garment }, c = p.construction ?? {}, assumed: GarmentKey[] = [];
  const need = (k: GarmentKey, guess: () => number) => { if (g[k] === undefined) { g[k] = round1(guess()); assumed.push(k); } return g[k]!; };
  const range = (k: 'chest' | 'waist' | 'hips') => (row.body?.[k] ? mid(row.body[k]!) : null);
  const outer = p.category === 'jacket' || p.category === 'coat';

  if (p.category === 'trousers' || p.category === 'jeans' || p.category === 'shorts') {
    const waistBody = range('waist'), hipBody = range('hips');
    const waist = need('waist', () => ((waistBody ?? (hipBody ?? 98) * 0.82) + mid(DESIGN_EASE.bottomWaist[p.fit])) / 2);
    const hip = need('hip', () => ((hipBody ?? waist * 2 * 1.2) + mid(DESIGN_EASE.bottomHip[p.fit])) / 2);
    const wide = { slim: 0.55, regular: 0.6, relaxed: 0.64, oversized: 0.68 }[p.fit], thigh = need('thigh', () => hip * wide);
    const inseam = need('inseam', () => (p.category === 'shorts' ? 20 : 79));
    const hem = need('hem', () => (p.category === 'shorts' ? thigh * 0.94 : thigh * { slim: 0.54, regular: 0.64, relaxed: 0.72, oversized: 0.8 }[p.fit]));
    const rise = need('rise', () => 28);
    return { assumed, cut: { kind: 'bottom', spec: { waist, hip, rise, inseam, thigh, hem, knee: g.knee, waistband: c.waistband, elastic: c.elastic, ribCuff: c.ribCuff } } };
  }
  if (p.category === 'skirt') {
    const waist = need('waist', () => ((range('waist') ?? 72) + 2) / 2), hip = need('hip', () => ((range('hips') ?? waist * 2 + 25) + mid(DESIGN_EASE.bottomHip[p.fit])) / 2);
    return { assumed, cut: { kind: 'skirt', spec: { waist, hip, length: need('length', () => 60), hem: need('hem', () => hip * 1.15), waistband: c.waistband } } };
  }
  const ease = mid(DESIGN_EASE[outer ? 'outer' : 'top'][p.fit]);
  // The chest this size is made for. Shoulders and sleeves follow the person, not the width of the garment.
  const made = range('chest') ?? (g.chest === undefined ? 96 : g.chest * 2 - ease), chest = need('chest', () => (made + ease) / 2);
  const shoulder = need('shoulder', () => made * { slim: 0.42, regular: 0.445, relaxed: 0.49, oversized: 0.545 }[p.fit]);
  // The lower a shoulder seam sits, the shorter the sleeve: from the neck to the wrist it is the same way in every cut.
  const sleeve = need('sleeve', () => (p.category === 't-shirt' ? 22 : 58.5 + made * 0.25 - shoulder / 2));
  // Long sleeves narrow towards the wrist: buttoned cuffs on shirts, room for a sleeve underneath on jackets.
  const cuff = g.cuff ?? (sleeve > 32 && !c.ribCuff ? (outer ? 14.5 : p.category === 'shirt' ? 12.5 : 11) : undefined);
  const spec: TopSpec = {
    chest,
    length: need('length', () => (p.category === 'dress' ? 100 : p.category === 'coat' ? 98 : 60 + chest * 0.2)),
    shoulder, sleeve,
    waist: g.waist, hem: g.hem, bicep: g.bicep, cuff,
    neck: c.neck ?? { shirt: 'collar', hoodie: 'hood', jacket: 'stand', coat: 'collar' }[p.category as string] as TopSpec['neck'] ?? 'crew',
    neckWidth: c.neckWidth, neckDepth: c.neckDepth, open: c.open ?? outer, ribHem: c.ribHem, ribCuff: c.ribCuff,
  };
  return { cut: { kind: 'top', spec }, assumed };
}
