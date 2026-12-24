import { beforeAll, describe, expect, it } from 'vitest';
import { buildSdf, sampleSdf } from '../src/cloth/sdf.ts';
import { handShape } from '../src/garment/hand.ts';
import { cutFor, decodeHidden, dress, encodeDressed, readGlb, type Dressed, type FitProduct, type GarmentInput, type Layer } from '../src/index.ts';
import { asset, JEANS, look, man, solver, TEE } from './helpers.ts';
import { Tube } from './tube.ts';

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

describe('layers', () => {
  const HOODIE: FitProduct = { category: 'hoodie', fit: 'relaxed', fabric: 'fleece', sizes: [{ label: 'M', garment: { chest: 60, length: 70, shoulder: 52, sleeve: 63, cuff: 9 } }] };
  const JACKET: FitProduct = { category: 'jacket', fit: 'relaxed', fabric: 'nylon', construction: { neck: 'stand', open: true, ribHem: 4, ribCuff: 4 }, sizes: [{ label: 'M', garment: { chest: 66, length: 98, shoulder: 54, sleeve: 65, cuff: 12 } }] }; // long and open: legs and shirt show in front
  const wear = (id: string, layer: number, p: FitProduct, more: Partial<GarmentInput> = {}): GarmentInput => ({ id, layer, fabric: p.fabric, cut: cutFor(p, p.sizes[0]).cut, ...more });
  const VIEWS = Array.from({ length: 12 }, (_, i): [number, number] => [(i / 6) * Math.PI, i % 2 ? 0.35 : 0]), of = (d: Dressed, id: string) => d.garments.find((g) => g.id === id)!;
  const panels = (g: Dressed['garments'][number], name: RegExp) => Array.from(g.covered, (c, t) => (name.test(g.mesh.panels[g.mesh.panel[g.mesh.rtris[t * 3]]].name) ? c : -1)).filter((c) => c >= 0);
  let d: Dressed, padded: Dressed;
  beforeAll(() => { const kept = new Map<string, Layer>(), o = { ...quick, layers: kept, bodyKey: 'man' }; d = dress(asset, body, [jeans, wear('hoodie', 2, HOODIE), wear('jacket', 3, JACKET)], o); padded = dress(asset, body, [jeans, wear('hoodie', 2, HOODIE), wear('jacket', 3, JACKET, { padded: true })], o); });

  it('shows nothing of a hoodie through the jacket over it', () => {
    const inner = of(d, 'hoodie'), outer = of(d, 'jacket'), hood = Uint8Array.from(inner.covered, (c, t) => (c || inner.mesh.panels[inner.mesh.panel[inner.mesh.rtris[t * 3]]].name === 'hood' ? 1 : 0));
    let through = 0, jacket = 0;
    for (const [yaw, up] of VIEWS) {
      const a = look({ x: inner.x, tris: inner.mesh.tris, skip: hood }, yaw, up), b = look({ x: outer.x, tris: outer.mesh.tris, skip: outer.covered, outside: true }, yaw, up);
      for (let i = 0; i < a.length; i++) { if (b[i] > -Infinity) jacket++; if (a[i] > b[i] && a[i] < b[i] + 3) through++; }
    }
    expect(jacket / VIEWS.length).toBeGreaterThan(3000); expect(through / VIEWS.length).toBeLessThan(1);
  });
  it('leaves out only cloth that nobody can see', () => {
    for (const inner of [of(d, 'hoodie'), of(d, 'jeans')]) {
      let holes = 0; expect(inner.covered.filter((c) => c).length).toBeGreaterThan(inner.covered.length * 0.15);
      for (const [yaw, up] of VIEWS) {
        const all = d.garments.map((g) => look({ x: g.x, tris: g.mesh.tris, skip: g.covered }, yaw, up)), missing = look({ x: inner.x, tris: inner.mesh.tris, skip: inner.covered.map((c) => 1 - c) }, yaw, up);
        const skin = look({ x: body.pos, tris: Uint32Array.from(body.tris) }, yaw, up);
        for (let i = 0; i < missing.length; i++) if (missing[i] > -Infinity && all.every((z) => z[i] < missing[i] - 3) && skin[i] < missing[i]) holes++;
      }
      expect(holes / VIEWS.length).toBeLessThan(2);
    }
  });
  it('lays the hood over the jacket and hides the collar under it', () => {
    expect(panels(of(d, 'hoodie'), /^hood$/).every((c) => c === 0)).toBe(true);
    expect(panels(of(d, 'jacket'), /^(front|back|sleeve)/).every((c) => c === 0)).toBe(true); expect(panels(of(d, 'jacket'), /^stand$/)).toContain(1);
    const height = (g: Dressed) => mean(Array.from(of(g, 'hoodie').gap).filter((_, i) => hoods.has(i))), m = of(d, 'hoodie').mesh, hoods = new Set(Array.from({ length: m.rn }, (_, i) => i).filter((i) => m.panels[m.panel[i]].name === 'hood').map((i) => m.particle[i]));
    expect(height(padded)).toBeGreaterThan(height(d) + 0.5);
  });
  it('tucks the body of a shirt into trousers and leaves its sleeves alone', () => {
    const kept = new Map<string, Layer>(), shirt = of(dress(asset, body, [jeans, wear('shirt', 2, HOODIE, { tucked: true })], { ...quick, layers: kept, bodyKey: 'man' }), 'shirt'), raw = [...kept.values()].find((l) => l.mesh === shirt.mesh)!;
    let torso = 0, sleeves = 0; for (let i = 0; i < shirt.mesh.n; i++) { const moved = Math.hypot(...[0, 1, 2].map((a) => shirt.x[i * 3 + a] - raw.x[i * 3 + a])); if (shirt.mesh.zone[i] > 1) sleeves += moved; else torso += moved; }
    expect(torso).toBeGreaterThan(1); expect(sleeves).toBe(0);
  });
});

describe('shoes', () => {
  it.each(['runner', 'sneaker', 'boot'] as const)('lets long trousers fall over a %s', (style) => {
    const wide: FitProduct = { ...JEANS, fit: 'relaxed', sizes: [{ label: 'L', garment: { waist: 42, hip: 54, rise: 28, inseam: 88, thigh: 33, hem: 24 } }] };
    const d = dress(asset, body, [{ id: 'wide', layer: 1, fabric: wide.fabric, cut: cutFor(wide, wide.sizes[0]).cut }], { ...quick, shoes: { style } }), g = d.garments[0], shoe = { x: d.shoes!.pos, tris: d.shoes!.tris }; let through = 0;
    for (let i = 0; i < 12; i++) {
      const [yaw, up] = [(i / 6) * Math.PI, i % 2 ? 0.35 : 0.05], a = look(shoe, yaw, up), b = look({ x: g.x, tris: g.mesh.tris, outside: true }, yaw, up);
      for (let k = 0; k < a.length; k++) if (a[k] > b[k] && a[k] < b[k] + 2) through++;
    }
    expect(through / 12).toBeLessThan(1);
  });
});

describe('distance field', () => {
  it('treats a mesh that overlaps itself as one solid', () => {
    const box = (x0: number, x1: number) => { const P = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? x1 : x0, i & 2 ? 20 : 0, i & 4 ? 20 : 0]), T = [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5]; return { P: P.flat(), T }; };
    const a = box(0, 14), b = box(8, 24), P = Float32Array.from([...a.P, ...b.P]), T = Uint16Array.from([...a.T, ...b.T.map((i) => i + 8)]), at = (overlaps: boolean, x: number) => { const s = new Float64Array(4); sampleSdf(buildSdf(P, T, 1, { overlaps }), x, 10, 10, s); return s[0]; };
    expect(at(true, -3)).toBeCloseTo(3, 1); expect(at(true, 11)).toBeLessThan(-6); // well inside of both boxes
    expect(at(false, 9)).toBeCloseTo(-1, 1); // otherwise the hidden end of the second box counts as a surface
  });
});
