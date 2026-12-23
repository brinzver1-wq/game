import { beforeAll, describe, expect, it } from 'vitest';
import { buildSdf, sampleSdf } from '../src/cloth/sdf.ts';
import { cutFor, decodeHidden, dress, encodeDressed, readGlb, type Dressed } from '../src/index.ts';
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
