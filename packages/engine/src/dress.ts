/** Dresses a body: shoes, then bottoms, tops and outerwear, each layer colliding with the ones underneath. */
import type { BodyAsset } from './body/asset.ts';
import type { BodyMesh } from './body/model.ts';
import { FABRICS, type FabricName } from './cloth/fabrics.ts';
import { addToSdf, buildSdf, closestTri, sampleSdf, type Sdf } from './cloth/sdf.ts';
import { simulate, strain, type SimOptions } from './cloth/sim.ts';
import { buildBottom, buildSkirt, waistbandY, type BottomSpec, type SkirtSpec } from './garment/bottom.ts';
import { bodyFrame, type BodyFrame } from './garment/frame.ts';
import type { GarmentMesh } from './garment/pattern.ts';
import { buildShoes, type ShoeMesh, type ShoeSpec } from './garment/shoes.ts';
import { buildTop, type TopSpec } from './garment/top.ts';

export type Cut =
  | { kind: 'top'; spec: TopSpec }
  | { kind: 'bottom'; spec: BottomSpec }
  | { kind: 'skirt'; spec: SkirtSpec };
export interface GarmentInput {
  id: string;
  cut: Cut;
  fabric: FabricName;
  /** Position in the outfit: 1 bottoms, 2 tops and dresses, 3 outerwear. */
  layer: number;
  /** Worn inside the waistband. */
  tucked?: boolean;
}
export interface DressOptions {
  shoes?: ShoeSpec | null;
  /** Particle spacing in cm. Smaller is finer and slower. */
  spacing?: number;
  frames?: number;
  substeps?: number;
  onProgress?: (done: number) => void;
}
export interface DressedGarment {
  id: string;
  mesh: GarmentMesh;
  /** Final particle positions in cm. */
  x: Float32Array;
  /** Local stretch, 0.03 = 3 % longer than the pattern. */
  strain: Float32Array;
  /** Distance from the skin in cm. */
  gap: Float32Array;
}
export interface Dressed {
  garments: DressedGarment[];
  shoes: ShoeMesh | null;
  /** 1 for skin that is covered by clothing or shoes. */
  hidden: Uint8Array;
}

/** Neighbour lists of the body mesh, shared by every call. */
const adjacency = new WeakMap<BodyAsset, { at: Uint32Array; nb: Uint32Array }>();
function neighbours(asset: BodyAsset) {
  let a = adjacency.get(asset);
  if (!a) {
    const sets: Set<number>[] = Array.from({ length: asset.verts }, () => new Set());
    for (let t = 0; t < asset.tris.length; t += 3) for (let e = 0; e < 3; e++) { const i = asset.tris[t + e], j = asset.tris[t + ((e + 1) % 3)]; sets[i].add(j); sets[j].add(i); }
    const at = new Uint32Array(asset.verts + 1), nb: number[] = [];
    sets.forEach((s, i) => { nb.push(...s); at[i + 1] = nb.length; });
    a = { at, nb: Uint32Array.from(nb) };
    adjacency.set(asset, a);
  }
  return a;
}

function bodyNormals(b: BodyMesh): Float32Array {
  const p = b.pos, n = new Float32Array(p.length), T = b.tris;
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, c = T[t + 1] * 3, d = T[t + 2] * 3;
    const ux = p[c] - p[a], uy = p[c + 1] - p[a + 1], uz = p[c + 2] - p[a + 2], vx = p[d] - p[a], vy = p[d + 1] - p[a + 1], vz = p[d + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, c, d]) { n[i] += x; n[i + 1] += y; n[i + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

/** Panels that lie on top of everything worn over the garment (a hood over a jacket, a shirt collar over a sweater). */
const OUTSIDE = /^(hood|leaf)$/;
const outsideMask = (m: GarmentMesh) => {
  const o = new Uint8Array(m.n);
  for (let i = 0; i < m.rn; i++) if (OUTSIDE.test(m.panels[m.panel[i]].name)) o[m.particle[i]] = 1;
  return o;
};

/** For every body vertex: how far from the skin the cloth above it lies (nearest and farthest), -1 where uncovered. */
function coverage(asset: BodyAsset, b: BodyMesh, skin: Sdf, x: Float32Array, skip?: Uint8Array) {
  const near = new Float32Array(asset.verts).fill(-1), far = new Float32Array(asset.verts).fill(-1), s = new Float64Array(4), { at, nb } = neighbours(asset);
  for (let i = 0; i < x.length / 3; i++) {
    if (skip?.[i]) continue;
    const px = x[i * 3], py = x[i * 3 + 1], pz = x[i * 3 + 2], t = closestTri(skin, px, py, pz);
    if (t < 0) continue;
    sampleSdf(skin, px, py, pz, s);
    const d = Math.max(0, s[0]);
    for (let e = 0; e < 3; e++) { const v = b.tris[t + e]; if (near[v] < 0 || d < near[v]) near[v] = d; if (d > far[v]) far[v] = d; }
  }
  // Cloth particles are sparser than skin vertices in places, so close the small holes.
  for (let r = 0; r < 3; r++) {
    const a = near.slice(), c = far.slice();
    for (let v = 0; v < asset.verts; v++) {
      if (near[v] >= 0) continue;
      let n = 0, lo = Infinity, hi = 0;
      for (let q = at[v]; q < at[v + 1]; q++) { const o = nb[q]; if (near[o] >= 0) { n++; lo = Math.min(lo, near[o]); hi = Math.max(hi, far[o]); } }
      if (n * 2 >= at[v + 1] - at[v]) { a[v] = lo; c[v] = hi; }
    }
    near.set(a); far.set(c);
  }
  return { near, far };
}

/** The body grown to include the layer underneath, so the next garment lies on top of it. */
function grownSdf(asset: BodyAsset, b: BodyMesh, normals: Float32Array, extent: Float32Array): Sdf {
  const { at, nb } = neighbours(asset), e = extent.slice();
  for (let r = 0; r < 4; r++) {
    const o = e.slice();
    for (let v = 0; v < asset.verts; v++) { let s = 0; for (let q = at[v]; q < at[v + 1]; q++) s += o[nb[q]]; e[v] = Math.max(extent[v], (s / (at[v + 1] - at[v])) * 0.96); }
  }
  const p = b.pos.slice();
  for (let v = 0; v < asset.verts; v++) if (e[v] > 0.02) for (let a = 0; a < 3; a++) p[v * 3 + a] += normals[v * 3 + a] * (e[v] + 0.15);
  return buildSdf(p, b.tris, 1);
}

export function dress(asset: BodyAsset, b: BodyMesh, items: GarmentInput[], o: DressOptions = {}): Dressed {
  const h = o.spacing ?? 1.6, frames = o.frames ?? 105, substeps = o.substeps ?? 14;
  const f: BodyFrame = bodyFrame(asset, b), skin = buildSdf(b.pos, b.tris, 1), normals = bodyNormals(b), verts = asset.verts;
  const shoes = o.shoes ? buildShoes(b, o.shoes) : null;
  const floor = shoes ? -shoes.sole + 0.4 : 0.4;
  const bottom = items.find((i) => i.cut.kind !== 'top'), waist = bottom ? (bottom.cut.kind === 'bottom' ? waistbandY(f, bottom.cut.spec) : f.waistY) : null;
  // A tucked top goes on before the trousers, everything else from the inside out.
  const order = [...items].sort((a, c) => (a.tucked && waist !== null ? 0.5 : a.layer) - (c.tucked && waist !== null ? 0.5 : c.layer));
  const extent = new Float32Array(verts), done: (DressedGarment & { near: Float32Array; far: Float32Array; tucked: boolean })[] = [];
  let step = 0;
  for (const g of order) {
    const collider = extent.some((e) => e > 0) ? grownSdf(asset, b, normals, extent) : cloneSdf(skin);
    if (shoes) addToSdf(collider, shoes.shell.pos, shoes.shell.tris);
    const fabric = FABRICS[g.fabric], tucked = !!g.tucked && waist !== null && g.cut.kind === 'top';
    const sim: SimOptions = { frames, substeps, floor, onFrame: (i) => o.onProgress?.((step + (i + 1) / frames) / order.length) };
    let mesh: GarmentMesh;
    if (g.cut.kind === 'top') { const t = buildTop(f, g.cut.spec, h); mesh = t.mesh; sim.guard = t.guard; sim.swing = t.swing; if (tucked) sim.cinch = waist! - 1; }
    else { const t = g.cut.kind === 'bottom' ? buildBottom(f, g.cut.spec, h) : buildSkirt(f, g.cut.spec, h); mesh = t.mesh; sim.attach = t.attach; sim.side = t.side; }
    sim.lift = mesh.lift;
    const x = simulate(mesh, mesh.x0.slice(), collider, fabric, sim), over = outsideMask(mesh), c = coverage(asset, b, skin, x, over);
    for (let v = 0; v < verts; v++) if (c.far[v] >= 0) {
      // Under a waistband a tucked shirt is pressed flat, however loose it is above.
      const e = tucked && b.pos[v * 3 + 1] < waist! ? Math.min(c.far[v], 0.5) : c.far[v];
      extent[v] = Math.max(extent[v], Math.min(e, 6) + fabric.thickness * 0.5);
    }
    done.push({ id: g.id, mesh, x, strain: strain(mesh, x), gap: new Float32Array(mesh.n), near: c.near, far: c.far, tucked });
    step++;
  }
  // Pull inner layers just below the cloth that covers them, and lay hoods and collars on top.
  const s = new Float64Array(4);
  done.forEach((g, i) => {
    const over = outsideMask(g.mesh);
    for (const outer of done.slice(i + 1)) for (let p = 0; p < g.mesh.n; p++) {
      const k = p * 3, t = closestTri(skin, g.x[k], g.x[k + 1], g.x[k + 2]);
      if (t < 0) continue;
      let lo = Infinity, hi = -1;
      for (let e = 0; e < 3; e++) { const v = b.tris[t + e]; if (outer.near[v] >= 0) { lo = Math.min(lo, outer.near[v]); hi = Math.max(hi, outer.far[v]); } }
      if (hi < 0) continue;
      sampleSdf(skin, g.x[k], g.x[k + 1], g.x[k + 2], s);
      const l = Math.hypot(s[1], s[2], s[3]);
      if (l < 0.3) continue;
      const want = over[p] ? Math.max(s[0], hi + 0.35) : Math.min(s[0], Math.max(0.12, lo - 0.4));
      for (let a = 0; a < 3; a++) g.x[k + a] += (s[1 + a] / l) * (want - s[0]);
    }
  });
  const hidden = new Uint8Array(verts), { at, nb } = neighbours(asset);
  for (const g of done) {
    for (let p = 0; p < g.mesh.n; p++) { sampleSdf(skin, g.x[p * 3], g.x[p * 3 + 1], g.x[p * 3 + 2], s); g.gap[p] = s[0]; }
    for (let v = 0; v < verts; v++) if (g.near[v] >= 0) hidden[v] = 1;
  }
  if (shoes) { const top = Math.max(...Array.from(shoes.shell.pos).filter((_, i) => i % 3 === 1)) - 2.5; for (let v = 0; v < verts; v++) if (b.pos[v * 3 + 1] < Math.min(top, 9)) hidden[v] = 1; }
  // Keep the skin next to hems, cuffs and necklines where it is: only skin well inside a garment is hidden.
  for (let r = 0; r < 2; r++) { const old = hidden.slice(); for (let v = 0; v < verts; v++) if (old[v]) for (let q = at[v]; q < at[v + 1]; q++) if (!old[nb[q]]) { hidden[v] = 0; break; } }
  return { garments: items.map((i) => { const { id, mesh, x, strain: st, gap } = done.find((d) => d.id === i.id)!; return { id, mesh, x, strain: st, gap }; }), shoes, hidden };
}
const cloneSdf = (s: Sdf): Sdf => ({ ...s, d: s.d.slice() });
