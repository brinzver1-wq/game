import { beforeAll, describe, expect, it } from 'vitest';
import { buildSdf, sampleSdf } from '../src/cloth/sdf.ts';
import { handShape, Tube } from '../src/garment/hand.ts';
import { cutFor, decodeHidden, dress, encodeDressed, readGlb, type Dressed, type FitProduct, type GarmentInput, type Layer } from '../src/index.ts';
import { asset, JEANS, man, solver, TEE } from './helpers.ts';

const body = solver.mesh(man.shape), quick = { spacing: 2.2, frames: 60, substeps: 12 };
const tee = (size: number, tucked = false) => ({ id: 'tee', layer: 2, fabric: TEE.fabric, cut: cutFor(TEE, TEE.sizes[size]).cut, tucked });
const jeans = { id: 'jeans', layer: 1, fabric: JEANS.fabric, cut: cutFor(JEANS, JEANS.sizes[2]).cut };
const mean = (a: ArrayLike<number>) => Array.from(a).reduce((s, v) => s + v, 0) / a.length;

describe('dressing a body', () => {
  let d: Dressed;
  beforeAll(() => { d = dress(asset, body, [jeans, tee(1)], { ...quick, shoes: { style: 'sneaker' } }); });
  it('keeps cloth outside the skin', () => {
    const sdf = buildSdf(body.pos, body.tris, 1), s = new Float64Array(4);
    for (const g of d.garments) {
      let inside = 0;
      for (let i = 0; i < g.mesh.n; i++) { sampleSdf(sdf, g.x[i * 3], g.x[i * 3 + 1], g.x[i * 3 + 2], s); if (s[0] < -0.2) inside++; }
      expect(inside / g.mesh.n, g.id).toBeLessThan(0.002);
    }
  });
  it('keeps every garment at the size it was cut', () => {
    for (const g of d.garments) { expect(Math.abs(mean(g.strain)), g.id).toBeLessThan(0.05); for (const v of g.x) expect(Number.isFinite(v)).toBe(true); }
  });
  it('shows the difference between sizes in 3D', () => {
    const [s, xl] = [0, 3].map((i) => dress(asset, body, [tee(i)], quick).garments[0]);
    expect(mean(s.gap)).toBeLessThan(mean(xl.gap));
    const width = (x: Float32Array) => { let lo = 99, hi = -99; for (let i = 0; i < x.length; i += 3) if (x[i + 1] < 115) { lo = Math.min(lo, x[i]); hi = Math.max(hi, x[i]); } return hi - lo; };
    expect(width(xl.x)).toBeGreaterThan(width(s.x) + 2);
  });
  it('holds a tucked shirt close to the body below the waistband', () => {
    const t = dress(asset, body, [jeans, tee(1, true)], quick).garments.find((g) => g.id === 'tee')!, j = d.garments.find((g) => g.id === 'jeans')!;
    const top = Math.max(...Array.from(j.x).filter((_, i) => i % 3 === 1)), low = [], y = (i: number) => t.x[i * 3 + 1];
    for (let i = 0; i < t.mesh.n; i++) if (y(i) < top - 6) low.push(t.gap[i]);
    expect(low.length).toBeGreaterThan(20);
    expect(mean(low)).toBeLessThan(1.5);
  });
  it('gives the same result when finished layers are reused', () => {
    const kept = new Map<string, Layer>(), keep = { ...quick, layers: kept, bodyKey: 'man' };
    dress(asset, body, [jeans, tee(1)], keep); expect(kept.size).toBe(2);
    const again = dress(asset, body, [jeans, tee(2)], keep), fresh = dress(asset, body, [jeans, tee(2)], quick);
    expect(kept.size).toBe(3); // only the shirt in its new size was calculated
    again.garments.forEach((g, i) => { expect(g.x).toEqual(fresh.garments[i].x); expect(g.gap).toEqual(fresh.garments[i].gap); });
    expect(again.hidden).toEqual(fresh.hidden);
  });
  it('round-trips through GLB', () => {
    const file = encodeDressed(d, { tee: '#ffffff' }), r = readGlb(file), g = r.meshes.find((m) => m.name === 'tee')!, src = d.garments.find((q) => q.id === 'tee')!;
    expect(r.meshes.map((m) => m.name)).toEqual(['jeans', 'tee', 'shoes:upper', 'shoes:sole', 'shoes:laces']);
    let worst = 0; for (let i = 0; i < src.mesh.rn; i++) for (let a = 0; a < 3; a++) worst = Math.max(worst, Math.abs(g.pos[i * 3 + a] - src.x[src.mesh.particle[i] * 3 + a]));
    expect(worst).toBeLessThan(0.01);
    expect(g.index.length).toBe(src.mesh.rtris.length);
    expect(decodeHidden(r.extras.hidden as string, asset.verts)).toEqual(d.hidden);
    expect(file.length).toBeLessThan(700_000);
  });
});

describe('sleeves and hands', () => {
  const hand = handShape(asset, body), long = (id: string, layer: number, sleeve: number, cuff: number, chest = 55, open = false): GarmentInput => {
    const p: FitProduct = { category: open ? 'coat' : 'sweater', fit: 'regular', fabric: 'jersey', sizes: [{ label: 'M', garment: { chest, length: 72, shoulder: 47, sleeve, bicep: chest * 0.36, cuff } }] };
    return { id, layer, fabric: 'jersey', cut: cutFor(p, p.sizes[0]).cut };
  };
  /** How far each particle of the left sleeve is beyond the wrist, and from the line of the forearm. */
  const sleeve = (g: Dressed['garments'][number]) => { const t = new Tube(hand, g.x, g.mesh.zone, 2), out = []; for (let i = 0; i < g.mesh.n; i++) if (g.mesh.zone[i] === 2) out.push(t.at(g.x[i * 3], g.x[i * 3 + 1], g.x[i * 3 + 2])); return out; };
  it('keeps a narrow cuff at the wrist and lets a wide sleeve fall over the hand', () => {
    const end = (cuff: number) => Math.max(...sleeve(dress(asset, body, [long('knit', 2, 74, cuff)], quick).garments[0]).map((p) => p.t));
    expect(hand.round).toBeGreaterThan(20); expect(hand.round).toBeLessThan(32);
    expect(end(9)).toBeLessThan(4); expect(end(20)).toBeGreaterThan(7);
  });
  it('keeps a shirt sleeve inside the sleeve of a coat', () => {
    const d = dress(asset, body, [long('shirt', 2, 68, 12), long('coat', 3, 66, 17, 62, true)], quick), [shirt, coat] = d.garments, outer = new Tube(hand, coat.x, coat.mesh.zone, 2);
    let inside = 0, all = 0; for (const p of sleeve(shirt)) { const lim = outer.radius(p.t, p.a); if (lim === null) continue; all++; if (p.r <= lim + 0.3) inside++; }
    expect(all).toBeGreaterThan(20); expect(inside / all).toBeGreaterThan(0.97);
  });
});
