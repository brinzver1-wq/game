/**
 * Compares a garment with a body, zone by zone, and picks a size.
 *
 * Everything here is arithmetic on published measurements. Results are estimates: they inherit the uncertainty of the
 * body measurements and of the size chart, and `confidence` says how often the same size wins when both are varied
 * within that uncertainty.
 */
import type { MeasuredValue, SolvedBody } from '../body/solve.ts';
import type { MeasureKey } from '../body/measure.ts';
import { CATEGORY, type Fit, type FitProduct, type SizeRow } from '../product.ts';
import { cutFor, DESIGN_EASE } from './cut.ts';
import { clamp, round1 } from '../math.ts';

export type Verdict = 'too-tight' | 'snug' | 'good' | 'roomy' | 'too-loose';
export interface Zone {
  key: string;
  label: string;
  /** Body and garment measurement in cm (full circumference or length). */
  body: number;
  garment: number;
  /** garment - body. */
  ease: number;
  /** Ease this kind of garment is designed for. */
  target: [number, number];
  plusMinus: number;
  verdict: Verdict;
  /** One plain sentence. */
  note: string;
  assumed: boolean;
}
export interface SizeFit { label: string; zones: Zone[]; score: number; wearable: boolean }
export interface FitReport {
  sizes: SizeFit[];
  recommended: string | null;
  /** Share of plausible measurement combinations in which the recommended size comes out best (0-1). */
  confidence: number;
  runnerUp: string | null;
  /** What the comparison is based on. */
  basis: 'garment' | 'body-chart' | 'none';
  notes: string[];
}
export type FitPreference = Fit | 'as-designed';

/** How far a preference moves the wanted ease, in cm. */
const SHIFT: Record<FitPreference, number> = { slim: -4, regular: 0, relaxed: 5, oversized: 10, 'as-designed': 0 };
const TAPE = 1.5; // cm, typical tolerance on a published garment measurement

interface Rule { key: string; label: string; body: MeasureKey; garment: (row: Dims) => number | undefined; target: (p: FitProduct) => [number, number]; weight: number; kind: 'girth' | 'length'; field: string }
type Dims = Record<string, number | undefined>;

const isOuter = (p: FitProduct) => CATEGORY[p.category].slot === 'outer';
const TOP_RULES: Rule[] = [
  { key: 'chest', label: 'Chest', body: 'chest', garment: (g) => g.chest && g.chest * 2, target: (p) => DESIGN_EASE[isOuter(p) ? 'outer' : 'top'][p.fit], weight: 1, kind: 'girth', field: 'chest' },
  { key: 'shoulder', label: 'Shoulders', body: 'shoulder', garment: (g) => g.shoulder, target: (p) => ({ slim: [-1, 2], regular: [0, 4], relaxed: [3, 9], oversized: [7, 17] } as const)[p.fit] as [number, number], weight: 0.45, kind: 'length', field: 'shoulder' },
  { key: 'waist', label: 'Waist', body: 'waist', garment: (g) => g.waist && g.waist * 2, target: (p) => [DESIGN_EASE.top[p.fit][0], DESIGN_EASE.top[p.fit][1] + 6], weight: 0.6, kind: 'girth', field: 'waist' },
];
const BOTTOM_RULES: Rule[] = [
  { key: 'waist', label: 'Waist', body: 'waist', garment: (g) => g.waist && g.waist * 2, target: (p) => DESIGN_EASE.bottomWaist[p.fit], weight: 1, kind: 'girth', field: 'waist' },
  { key: 'hips', label: 'Hips', body: 'hips', garment: (g) => g.hip && g.hip * 2, target: (p) => DESIGN_EASE.bottomHip[p.fit], weight: 0.9, kind: 'girth', field: 'hip' },
  { key: 'thigh', label: 'Thigh', body: 'thigh', garment: (g) => g.thigh && g.thigh * 2, target: (p) => ({ slim: [0, 5], regular: [4, 11], relaxed: [9, 18], oversized: [14, 28] } as const)[p.fit] as [number, number], weight: 0.5, kind: 'girth', field: 'thigh' },
];
const rulesFor = (p: FitProduct): Rule[] => (CATEGORY[p.category].slot === 'bottom' ? (p.category === 'skirt' ? BOTTOM_RULES.slice(0, 2) : BOTTOM_RULES) : TOP_RULES);

const cm = (x: number) => `${Math.abs(round1(x))} cm`;
function describe(z: { kind: Rule['kind']; label: string; ease: number; verdict: Verdict; target: [number, number] }): string {
  if (z.kind === 'length') return z.ease < z.target[0] - 1 ? `Seam sits ${cm(z.ease - z.target[0])} further in than intended.` : z.ease > z.target[1] + 1 ? `Seam drops ${cm(z.ease)} past your shoulder.` : 'Seam sits where it was designed to.';
  if (z.ease < 0) return `${cm(z.ease)} smaller than you. The fabric has to stretch.`;
  const room = `${cm(z.ease)} of room`;
  return { 'too-tight': `Only ${room}, tighter than this style allows.`, snug: `${room}, on the close side.`, good: `${room}, as designed.`, roomy: `${room}, a bit looser than designed.`, 'too-loose': `${room}, much looser than designed.` }[z.verdict];
}

function judge(ease: number, [lo, hi]: [number, number], give: number, kind: Rule['kind']): Verdict {
  const span = Math.max(4, hi - lo);
  if (ease < Math.min(-give, lo - span * 0.9) || (kind === 'girth' && ease < -give)) return 'too-tight';
  if (ease < lo - 0.5) return 'snug';
  if (ease > hi + span) return 'too-loose';
  if (ease > hi + 1) return 'roomy';
  return 'good';
}

type Body = Pick<SolvedBody, 'measurements'>;

export function sizeFit(p: FitProduct, row: SizeRow, body: Body, preference: FitPreference = 'as-designed'): SizeFit {
  const { cut, assumed } = cutFor(p, row), dims = cut.spec as unknown as Dims, zones: Zone[] = [];
  const at = (k: MeasureKey): MeasuredValue => body.measurements[k];
  let score = 0, total = 0, wearable = true;
  for (const r of rulesFor(p)) {
    const garment = r.garment(dims);
    if (!garment) continue;
    const b = at(r.body), ease = garment - b.value, target = r.target(p), give = (garment * (p.stretchPct ?? 2)) / 100;
    const verdict = judge(ease, target, give, r.kind), guess = assumed.includes(r.field as never);
    zones.push({ key: r.key, label: r.label, body: b.value, garment: round1(garment), ease: round1(ease), target, plusMinus: round1(Math.hypot(b.plusMinus, TAPE)), verdict, note: describe({ kind: r.kind, label: r.label, ease, verdict, target }), assumed: guess });
    const s = r.kind === 'girth' ? SHIFT[preference] : SHIFT[preference] * 0.35, want = clamp(ease, target[0] + s, target[1] + s) * 0.35 + ((target[0] + target[1]) / 2 + s) * 0.65;
    // Too small is worse than too big: a tight garment cannot be worn at all.
    const d = ease - want, soft = Math.max(3, (target[1] - target[0]) / 2), w = r.weight * (guess ? 0.35 : 1);
    score += w * (d < 0 ? 1.7 : 1) * (d / soft) ** 2; total += w;
    if (r.kind === 'girth' && ease < -give - 1) { wearable = false; score += 6 * w; }
  }
  // Lengths are shown, but do not decide the size: people wear them differently.
  const arm = at('shoulder').value / 2 + at('armLength').value;
  if (cut.kind === 'top' && cut.spec.sleeve > 40) {
    const ease = cut.spec.sleeve + cut.spec.shoulder / 2 - arm;
    zones.push({ key: 'sleeve', label: 'Sleeve length', body: round1(arm), garment: round1(cut.spec.sleeve + cut.spec.shoulder / 2), ease: round1(ease), target: [-1, 4], plusMinus: round1(Math.hypot(at('armLength').plusMinus, TAPE)), verdict: ease < -4 ? 'too-tight' : ease < -1.5 ? 'snug' : ease > 9 ? 'too-loose' : ease > 5 ? 'roomy' : 'good', note: ease < -1.5 ? `Ends ${cm(ease)} above your wrist.` : ease > 1.5 ? `Ends ${cm(ease)} past your wrist.` : 'Ends at your wrist.', assumed: assumed.includes('sleeve') });
  }
  if (cut.kind === 'bottom' && p.category !== 'shorts') {
    const ease = cut.spec.inseam - at('inseam').value;
    zones.push({ key: 'inseam', label: 'Leg length', body: at('inseam').value, garment: cut.spec.inseam, ease: round1(ease), target: [-6, 2], plusMinus: round1(Math.hypot(at('inseam').plusMinus, TAPE)), verdict: ease < -10 ? 'too-tight' : ease < -6 ? 'snug' : ease > 6 ? 'too-loose' : ease > 2 ? 'roomy' : 'good', note: ease < 0 ? `${cm(ease)} shorter than your inside leg.` : `${cm(ease)} longer than your inside leg.`, assumed: assumed.includes('inseam') });
  }
  return { label: row.label, zones, score: total ? score / total : 0, wearable };
}

/** Distance of a body from the ranges on a "made for" chart, 0 = inside every range. */
function chartScore(row: SizeRow, body: Body, preference: FitPreference): number {
  let s = 0, n = 0;
  for (const [k, r] of Object.entries(row.body ?? {}) as [MeasureKey, [number, number]][]) {
    const v = body.measurements[k].value + SHIFT[preference] * 0.8, half = Math.max(1.5, (r[1] - r[0]) / 2);
    s += ((v - (r[0] + r[1]) / 2) / half) ** 2; n++;
  }
  return n ? s / n : 0;
}

const basisOf = (p: FitProduct): FitReport['basis'] => CATEGORY[p.category].tryOn !== 'drape' ? 'none' : p.sizes.some((s) => s.garment && Object.keys(s.garment).length) ? 'garment' : p.sizes.some((s) => s.body && Object.keys(s.body).length) ? 'body-chart' : 'none';

/** How far the best size is from right for this body: below 0.5 it fits as designed, from 1 it is a compromise. Infinity: no size can be worn.
 *  Quick enough for whole catalogues. 0 when the shop publishes no sizes to compare. */
export function misfit(p: FitProduct, body: Body, preference: FitPreference = 'as-designed'): number {
  const basis = basisOf(p); if (basis === 'none') return 0;
  return Math.min(...p.sizes.map((r) => { if (basis === 'body-chart') return chartScore(r, body, preference); const f = sizeFit(p, r, body, preference); return f.wearable ? f.score : Infinity; }));
}

const noise = (() => {
  // Fixed pseudo-random draws, so the same input always gives the same confidence.
  let seed = 20260714; const u = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  return Array.from({ length: 120 * 16 }, () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u()));
})();

export function fitReport(p: FitProduct, body: Body, preference: FitPreference = 'as-designed'): FitReport {
  const basis = basisOf(p);
  const sizes = p.sizes.map((r) => sizeFit(p, r, body, preference)), notes: string[] = [];
  if (basis === 'none') return { sizes, recommended: null, confidence: 0, runnerUp: null, basis, notes: [CATEGORY[p.category].tryOn === 'drape' ? 'This product has no size chart, so no size can be suggested.' : 'Sizing advice is not available for this category yet.'] };
  const scoreAll = (b: Body) => p.sizes.map((r, i) => (basis === 'garment' ? (b === body ? sizes[i] : sizeFit(p, r, b, preference)).score : chartScore(r, b, preference)));
  const base = scoreAll(body), best = base.indexOf(Math.min(...base));
  const wins = new Array(p.sizes.length).fill(0), keys = Object.keys(body.measurements) as MeasureKey[], draws = 120;
  for (let d = 0; d < draws; d++) {
    const m = Object.fromEntries(keys.map((k, i) => { const v = body.measurements[k]; return [k, { ...v, value: v.value + noise[d * 16 + i] * v.plusMinus * 0.6 }]; })) as Body['measurements'];
    const s = scoreAll({ measurements: m }); wins[s.indexOf(Math.min(...s))]++;
  }
  const order = wins.map((w, i) => ({ w, i })).filter(({ i }) => i !== best).sort((a, b) => b.w - a.w || base[a.i] - base[b.i]);
  if (basis === 'body-chart') notes.push('The shop only publishes body sizes, so the garment shape in 3D is an assumption.');
  if (!sizes[best].wearable && basis === 'garment') notes.push('None of the listed sizes is likely to fit comfortably.');
  const guessed = Object.values(body.measurements).filter((v) => v.source === 'estimated').length;
  if (guessed > keys.length - 3) notes.push('Your chest, waist and hip measurements are estimated from height and weight. Measuring them makes this more reliable.');
  return { sizes, recommended: p.sizes[best]?.label ?? null, confidence: wins[best] / draws, runnerUp: order[0] && order[0].w > 0 ? p.sizes[order[0].i].label : null, basis, notes };
}
