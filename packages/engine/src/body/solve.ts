/**
 * Finds the body that matches what the user told us.
 *
 * The unknowns are a few shape numbers. We look for the values that reproduce the given height, weight and tape
 * measurements while staying as close as possible to a natural body (Gauss-Newton with a Gaussian prior). Anything the
 * user did not enter is read off the resulting body and reported as an estimate, never as a fact.
 */
import type { BodyAsset } from './asset.ts';
import { LOCAL_SHAPES, morphWeights, neutralShape, poseBody, restVertices, STANDING, type BodyMesh, type BodyShape, type LocalShape } from './model.ts';
import { measureBody, MEASURES, type MeasureKey, type Measurements } from './measure.ts';
import { clamp, round1 } from '../math.ts';

export interface BodyInput {
  /** Which clothing block the person normally shops. Drives the starting shape only. */
  block: 'female' | 'male' | 'neutral';
  heightCm: number;
  weightKg?: number;
  /** -1 = softer, 0 = average, 1 = more muscular. */
  build?: number;
  measurements?: Partial<Record<MeasureKey, number>>;
}
export interface MeasuredValue { value: number; source: 'given' | 'estimated'; plusMinus: number }
export interface SolvedBody {
  shape: BodyShape;
  measurements: Record<MeasureKey, MeasuredValue>;
  weightKg: { value: number; source: 'given' | 'estimated' };
  /** Largest gap between a given measurement and the finished body, in cm. */
  maxErrorCm: number;
  warnings: string[];
}

/** Typical spread of each measurement among people of the same height and weight. Engineering assumption, see docs. */
const SPREAD: Record<MeasureKey, number> = {
  chest: 4, waist: 5, hips: 4, inseam: 2.5, shoulder: 1.8, neck: 1.5, thigh: 3, upperArm: 2, armLength: 2, underbust: 3.5, highHip: 5, calf: 2,
};
const LABEL: Record<MeasureKey, string> = { chest: 'Chest', waist: 'Waist', hips: 'Hips', inseam: 'Inside leg', shoulder: 'Shoulders', neck: 'Neck', thigh: 'Thigh', upperArm: 'Upper arm', armLength: 'Arm', underbust: 'Under the bust', highHip: 'High hip', calf: 'Calf' };
const TAPE_ERROR = 1; // cm. Home tape measuring is rarely better than this.

const LOCAL_PRIOR: Record<LocalShape, number> = {
  bust: 0.3, underbust: 0.3, waist: 0.35, hips: 0.35, shoulder: 0.35, backLength: 0.15, waistToHip: 0.15, torsoDepth: 0.2, vshape: 0.15,
  neck: 0.3, upperarm: 0.3, upperarmLength: 0.3, lowerarmLength: 0.3, thigh: 0.3, knee: 0.12, calf: 0.2, upperlegLength: 0.4, lowerlegLength: 0.4,
  belly: 0.12, buttocks: 0.2,
};

/** A copy of the asset that only holds the vertices needed for measuring, so solving is fast enough for live sliders. */
export function measuringSubset(asset: BodyAsset): BodyAsset {
  const keep = new Set<number>(Object.values(asset.landmarks));
  for (const l of Object.values(asset.loops)) for (const v of l.ab) keep.add(v);
  let floor = Infinity;
  for (let v = 0; v < asset.verts; v++) floor = Math.min(floor, asset.base[v * 3 + 1]);
  for (let v = 0; v < asset.verts; v++) if (asset.base[v * 3 + 1] < floor + 1.2) keep.add(v);
  const ids = [...keep].sort((a, b) => a - b);
  const to = new Int32Array(asset.verts).fill(-1);
  ids.forEach((v, i) => { to[v] = i; });
  const pick = <T extends Float32Array | Uint8Array>(src: T, size: number): T => {
    const out = new (src.constructor as new (n: number) => T)(ids.length * size);
    ids.forEach((v, i) => { for (let a = 0; a < size; a++) out[i * size + a] = src[v * size + a]; });
    return out;
  };
  return {
    ...asset,
    verts: ids.length,
    base: pick(asset.base, 3),
    skinIdx: pick(asset.skinIdx, 4),
    skinW: pick(asset.skinW, 4),
    tris: new Uint16Array(0),
    morphs: asset.morphs.map((m) => {
      const at: number[] = [];
      m.idx.forEach((v, i) => { if (to[v] >= 0) at.push(i); });
      return { ...m, idx: Uint16Array.from(at, (i) => to[m.idx[i]]), d: Int16Array.from(at.flatMap((i) => [m.d[i * 3], m.d[i * 3 + 1], m.d[i * 3 + 2]])) };
    }),
    loops: Object.fromEntries(Object.entries(asset.loops).map(([k, l]) => [k, { ...l, ab: l.ab.map((v) => to[v]) }])) as BodyAsset['loops'],
    landmarks: Object.fromEntries(Object.entries(asset.landmarks).map(([k, v]) => [k, to[v]])) as BodyAsset['landmarks'],
  };
}

/** Body volume in litres and its derivative with respect to every morph weight. */
function volume(asset: BodyAsset, W: Float64Array): { litres: number; dW: Float64Array } {
  const p = restVertices(asset, W), g = new Float64Array(p.length), T = asset.tris;
  let vol = 0;
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
    const ax = p[a], ay = p[a + 1], az = p[a + 2], bx = p[b], by = p[b + 1], bz = p[b + 2], cx = p[c], cy = p[c + 1], cz = p[c + 2];
    const x = by * cz - bz * cy, y = bz * cx - bx * cz, z = bx * cy - by * cx;
    vol += ax * x + ay * y + az * z;
    g[a] += x; g[a + 1] += y; g[a + 2] += z;
    g[b] += cy * az - cz * ay; g[b + 1] += cz * ax - cx * az; g[b + 2] += cx * ay - cy * ax;
    g[c] += ay * bz - az * by; g[c + 1] += az * bx - ax * bz; g[c + 2] += ax * by - ay * bx;
  }
  const dW = new Float64Array(asset.morphs.length);
  asset.morphs.forEach((m, k) => {
    let s = 0;
    for (let i = 0, j = 0; i < m.idx.length; i++, j += 3) { const v = m.idx[i] * 3; s += g[v] * m.d[j] + g[v + 1] * m.d[j + 1] + g[v + 2] * m.d[j + 2]; }
    dW[k] = (s * m.scale) / 6000;
  });
  return { litres: vol / 6000, dW };
}
/** Whole-body density including air in the lungs, kg per litre. */
const density = (block: number) => 1.0 + 0.02 * block;

/** Solves A x = b for a small symmetric positive definite matrix. */
function cholesky(A: Float64Array, b: Float64Array, n: number): Float64Array {
  const L = A.slice(), x = b.slice();
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = L[i * n + j];
    for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
    L[i * n + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j * n + j];
  }
  for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) x[i] -= L[i * n + k] * x[k]; x[i] /= L[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) x[i] -= L[k * n + i] * x[k]; x[i] /= L[i * n + i]; }
  return x;
}

export class BodySolver {
  readonly asset: BodyAsset;
  private readonly sub: BodyAsset;
  constructor(asset: BodyAsset) {
    this.asset = asset;
    this.sub = measuringSubset(asset);
  }

  mesh(shape: BodyShape): BodyMesh { return poseBody(this.asset, shape, STANDING); }

  solve(input: BodyInput): SolvedBody {
    const block = { female: 0, male: 1, neutral: 0.5 }[input.block];
    const H = input.heightCm, given = input.measurements ?? {};
    const keys = MEASURES.filter((k) => given[k] !== undefined);
    const useLocal = LOCAL_SHAPES.filter((k) => LOCAL_PRIOR[k] > 0);
    const hasCup = block < 1;
    // The female source shapes are wider at the hips than size charts expect, so the prior is moved to typical proportions.
    const tilt: Partial<Record<LocalShape, number>> = { bust: -0.22 * (1 - block), hips: -0.42 * (1 - block), thigh: -0.2 * (1 - block), buttocks: -0.12 * (1 - block), upperarmLength: 0.48 - 0.26 * block, lowerarmLength: 0.48 - 0.26 * block };
    const mean = [0.5, 0.5 + 0.35 * clamp(input.build ?? 0, -1, 1), ...(hasCup ? [-0.35] : []), ...useLocal.map((k) => tilt[k] ?? 0)];
    const sd = [0.24, 0.08, ...(hasCup ? [0.4] : []), ...useLocal.map((k) => LOCAL_PRIOR[k])];
    const lo = [-0.12, 0, ...(hasCup ? [-1] : []), ...useLocal.map(() => -1.3)];
    const hi = [1.5, 1, ...(hasCup ? [1.3] : []), ...useLocal.map(() => 1.3)];
    const n = mean.length;
    // Tall and short people differ in proportions, not only in size.
    const proportion = this.proportionFor(block, H);
    const toShape = (x: ArrayLike<number>): BodyShape => {
      const local: BodyShape['local'] = {};
      const o = hasCup ? 3 : 2;
      useLocal.forEach((k, i) => { local[k] = x[o + i]; });
      return { block, weight: x[0], muscle: x[1], height: proportion, cup: hasCup ? x[2] : 0, local, scale: 1 };
    };
    const evaluate = (x: ArrayLike<number>) => {
      const s = toShape(x);
      const b = poseBody(this.sub, s, STANDING), k = H / b.height, m = measureBody(b);
      for (const key of MEASURES) m[key] *= k;
      return { m, k, shape: s };
    };
    let x = Float64Array.from(mean);
    const eps = 0.02;
    for (let it = 0; it < 7; it++) {
      const at = evaluate(x);
      const A = new Float64Array(n * n), r = new Float64Array(n);
      for (let i = 0; i < n; i++) { A[i * n + i] += 1 / sd[i] ** 2; r[i] += (mean[i] - x[i]) / sd[i] ** 2; }
      const rows: { j: Float64Array; e: number; s: number }[] = keys.map((k) => ({ j: new Float64Array(n), e: given[k]! - at.m[k], s: 0.12 }));
      const W0 = morphWeights(this.asset, at.shape);
      const mass = input.weightKg ? { row: { j: new Float64Array(n), e: 0, s: 0.4 }, v: volume(this.asset, W0) } : null;
      const rho = density(block);
      for (let i = 0; i < n; i++) {
        const y = x.slice(); y[i] += eps;
        const f = keys.length ? evaluate(y) : null;
        if (f) keys.forEach((k, q) => { rows[q].j[i] = (f.m[k] - at.m[k]) / eps; });
        if (mass) {
          const W1 = morphWeights(this.asset, toShape(y));
          let s = 0;
          for (let k = 0; k < W1.length; k++) if (W1[k] !== W0[k]) s += mass.v.dW[k] * (W1[k] - W0[k]);
          mass.row.j[i] = (s * at.k ** 3 * rho) / eps;
        }
      }
      if (mass) { mass.row.e = input.weightKg! - mass.v.litres * at.k ** 3 * rho; rows.push(mass.row); }
      for (const { j, e, s } of rows) for (let a = 0; a < n; a++) { r[a] += (j[a] * e) / s ** 2; for (let b = 0; b < n; b++) A[a * n + b] += (j[a] * j[b]) / s ** 2; }
      const dx = cholesky(A, r, n);
      let step = 0;
      x = x.map((v, i) => { const u = clamp(v + clamp(dx[i], -0.6, 0.6), lo[i], hi[i]); step = Math.max(step, Math.abs(u - v)); return u; });
      if (step < 0.004) break;
    }
    const end = evaluate(x);
    const shape = { ...end.shape, scale: end.k };
    const measurements = Object.fromEntries(MEASURES.map((k) => [k, {
      value: given[k] ?? round1(end.m[k]), source: given[k] !== undefined ? 'given' : 'estimated', plusMinus: given[k] !== undefined ? TAPE_ERROR : SPREAD[k],
    }])) as SolvedBody['measurements'];
    const errors = keys.map((k) => ({ k, e: end.m[k] - given[k]! }));
    const maxErrorCm = errors.reduce((s, { e }) => Math.max(s, Math.abs(e)), 0);
    const litres = volume(this.asset, morphWeights(this.asset, shape)).litres * shape.scale ** 3;
    const warnings = errors.filter(({ e }) => Math.abs(e) > 2)
      .map(({ k, e }) => `${LABEL[k]}: the model only gets to ${Math.round(end.m[k])} cm together with your other numbers, ${Math.round(Math.abs(e))} cm ${e > 0 ? 'more' : 'less'} than you entered. Please measure again.`);
    return {
      shape, measurements, maxErrorCm: round1(maxErrorCm), warnings,
      weightKg: { value: round1(input.weightKg ?? litres * density(block)), source: input.weightKg ? 'given' : 'estimated' },
    };
  }

  /** Picks the tall/short proportion setting whose natural height is closest to H. */
  private proportionFor(block: number, H: number): number {
    const h = (p: number) => poseBody(this.sub, { ...neutralShape(block), height: p }, STANDING).height;
    let a = -1, b = 1;
    if (H <= h(a)) return a;
    if (H >= h(b)) return b;
    for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (h(m) < H) a = m; else b = m; }
    return (a + b) / 2;
  }
}
export type { Measurements };
