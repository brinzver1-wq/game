/** Dresses a body: shoes, then bottoms, tops and outerwear, each layer colliding with the ones underneath. */
import type { BodyAsset } from './body/asset.ts';
import type { BodyMesh } from './body/model.ts';
import { FABRICS, PADDING, type FabricName } from './cloth/fabrics.ts';
import { bodyNormals, grownSdf, neighbours } from './cloth/grow.ts';
import { layUnder, underHood } from './cloth/layers.ts';
import { inSight } from './cloth/sight.ts';
import { addToSdf, buildSdf, closestTri, sampleSdf, type Sdf } from './cloth/sdf.ts';
import { simulate, strain, type SimOptions } from './cloth/sim.ts';
import { buildBottom, buildSkirt, waistbandY, type BottomSpec, type SkirtSpec } from './garment/bottom.ts';
import { bodyFrame, type BodyFrame } from './garment/frame.ts';
import type { GarmentMesh } from './garment/pattern.ts';
import { buildShoes, type ShoeMesh, type ShoeSpec } from './garment/shoes.ts';
import { clamp, smoothstep } from './math.ts';
import { addHands, growHand } from './garment/hand.ts';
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
  /** Quilted and filled, so it is drawn thicker than its cloth. */
  padded?: boolean;
}
/** A garment after its simulation, before the layers above it press on it. Must not be changed. */
export interface Layer { mesh: GarmentMesh; x: Float32Array; strain: Float32Array; near: Float32Array; far: Float32Array }
export interface DressOptions {
  shoes?: ShoeSpec | null;
  /** Finished layers from earlier calls. Another size of a jacket then does not calculate the shirt under it again. */
  layers?: { get(key: string): Layer | undefined; set(key: string, layer: Layer): void };
  /** Names the body and its pose. Needed with `layers`. */
  bodyKey?: string;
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
  /** 1 for triangles that cannot be seen because something is always in front of them. */
  covered: Uint8Array;
}
export interface Dressed {
  garments: DressedGarment[];
  shoes: ShoeMesh | null;
  /** 1 for skin that is covered by clothing or shoes. */
  hidden: Uint8Array;
}

/** Panels that lie on top of everything worn over the garment: a hood falls over the jacket, a shirt collar stays inside it. */
const OUTSIDE = /^hood$/;
const outsideMask = (m: GarmentMesh) => {
  const o = new Uint8Array(m.n);
  for (let i = 0; i < m.rn; i++) if (OUTSIDE.test(m.panels[m.panel[i]].name)) o[m.particle[i]] = 1;
  return o;
};

/**
 * For every body vertex: how far from the skin the cloth above it lies (nearest and farthest), -1 where uncovered.
 * A sleeve that touches the hip does not cover the hip, and trousers do not cover a hand.
 */
function coverage(asset: BodyAsset, b: BodyMesh, skin: Sdf, arms: Float32Array, m: GarmentMesh, x: Float32Array, legs: boolean) {
  const skip = outsideMask(m);
  const near = new Float32Array(asset.verts).fill(-1), far = new Float32Array(asset.verts).fill(-1), s = new Float64Array(4), { at, nb } = neighbours(asset);
  for (let i = 0; i < x.length / 3; i++) {
    if (skip[i]) continue;
    const px = x[i * 3], py = x[i * 3 + 1], pz = x[i * 3 + 2], t = closestTri(skin, px, py, pz);
    if (t < 0) continue;
    sampleSdf(skin, px, py, pz, s);
    const d = Math.max(0, s[0]), sleeve = m.zone[i] > 1, trunk = legs || m.zone[i] === 1;
    for (let e = 0; e < 3; e++) { const v = b.tris[t + e]; if ((sleeve && arms[v] < 0.02) || (trunk && arms[v] > 0.98)) continue; if (near[v] < 0 || d < near[v]) near[v] = d; if (d > far[v]) far[v] = d; }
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

/** Closes small gaps in a marked area of the body. In an armpit no point of the cloth is nearest to the skin, and yet it is covered. */
function closeGaps(asset: BodyAsset, area: Uint8Array): Uint8Array {
  const { at, nb } = neighbours(asset), seen = area.slice();
  for (let v = 0; v < asset.verts; v++) {
    if (seen[v]) continue; const gap = [v]; seen[v] = 1;
    for (let i = 0; i < gap.length; i++) for (let q = at[gap[i]]; q < at[gap[i] + 1]; q++) if (!seen[nb[q]]) { seen[nb[q]] = 1; gap.push(nb[q]); }
    if (gap.length < 200) for (const g of gap) area[g] = 1; // openings for hands, feet and head have at least four times as many
  }
  return area;
}

/** Spreads the folds of a tucked top evenly round the waist, flat at the waistband and looser further up. */
function smoothTuck(m: GarmentMesh, x: Float32Array, skin: Sdf, waist: number) {
  const s = new Float64Array(4), w = new Float32Array(m.n), sum = new Float32Array(m.n * 3), n = new Uint16Array(m.n);
  for (let i = 0; i < m.n; i++) if (m.zone[i] === 1) w[i] = 0.6 * (1 - smoothstep(waist + 3, waist + 13, x[i * 3 + 1]));
  const settle = () => {
    for (let i = 0; i < m.n; i++) if (w[i] > 0) {
      const k = i * 3; sampleSdf(skin, x[k], x[k + 1], x[k + 2], s); const l = Math.hypot(s[1], s[2], s[3]); if (l < 0.3) continue;
      const d = clamp(s[0], 0.15, 0.4 + Math.max(0, x[k + 1] - waist) * 0.7) - s[0]; for (let a = 0; a < 3; a++) x[k + a] += (s[1 + a] / l) * d;
    }
  };
  settle();
  for (let r = 0; r < 14; r++) {
    sum.fill(0); n.fill(0);
    for (let e = 0; e < m.ea.length; e++) { const a = m.ea[e], b = m.eb[e]; if (!w[a] && !w[b]) continue; n[a]++; n[b]++; for (let k = 0; k < 3; k++) { sum[a * 3 + k] += x[b * 3 + k]; sum[b * 3 + k] += x[a * 3 + k]; } }
    for (let i = 0; i < m.n; i++) if (w[i] && n[i]) for (let k = 0; k < 3; k++) x[i * 3 + k] += (sum[i * 3 + k] / n[i] - x[i * 3 + k]) * w[i];
  }
  settle();
}

interface Worn extends DressedGarment, Layer { tucked: boolean; padded: boolean; legs: boolean }

/** From the outside in: every garment goes just below the cloth that covers it. Only a hood lies on top. */
function stack(asset: BodyAsset, b: BodyMesh, skin: Sdf, done: Worn[]) {
  for (let i = done.length - 2; i >= 0; i--) {
    const g = done[i], hood = outsideMask(g.mesh);
    // Trousers go over the body of a tucked shirt, but not over its sleeves.
    for (const legs of [true, false]) {
      const outer = done.slice(i + 1).filter((c) => c.legs === legs); if (!outer.length) continue;
      const area = closeGaps(asset, Uint8Array.from({ length: asset.verts }, (_, v) => (outer.some((c) => c.near[v] >= 0) ? 1 : 0)));
      const under = Uint8Array.from({ length: g.mesh.n }, (_, p) => { const t = closestTri(skin, g.x[p * 3], g.x[p * 3 + 1], g.x[p * 3 + 2]); return t < 0 ? 2 : area[b.tris[t]] & area[b.tris[t + 1]] & area[b.tris[t + 2]]; });
      layUnder(g.mesh, g.x, outer, skin, legs ? g.mesh.zone.map((z) => (z === 1 ? 0 : 1)) : hood, under).forEach((c, t) => { if (c) g.covered[t] = 1; });
    }
    if (hood.includes(1)) liftHood(b, skin, g, hood, done.slice(i + 1));
  }
  if (done.length > 1) inSight({ x: b.pos, tris: b.tris }, done.map((g) => ({ x: g.x, tris: g.mesh.tris, covered: g.covered }))).forEach((seen, i) => { const g = done[i]; for (let t = 0; t < seen.length; t++) if (!seen[t]) g.covered[t] = 1; });
}

/** Lays a hood over the collar and the back of the garments worn over it. */
function liftHood(b: BodyMesh, skin: Sdf, g: Worn, hood: Uint8Array, outer: Worn[]) {
  const s = new Float64Array(4), m = g.mesh, lift = new Float32Array(m.n);
  for (let p = 0; p < m.n; p++) if (hood[p]) {
    const k = p * 3, t = closestTri(skin, g.x[k], g.x[k + 1], g.x[k + 2]); if (t < 0) continue;
    let top = -1; for (const c of outer) for (let e = 0; e < 3; e++) { const d = c.far[b.tris[t + e]]; if (d >= 0) top = Math.max(top, d + (c.padded ? PADDING : 0) + 0.35); }
    // Whatever lies lower goes up. The folds of the hood keep their order: 0 ends up at `top`, `top` + 1 stays where it is.
    sampleSdf(skin, g.x[k], g.x[k + 1], g.x[k + 2], s); const d = Math.max(0, s[0]); if (top > 0 && d < top + 1) lift[p] = top + d / (top + 1) - d;
  }
  for (let r = 0; r < 5; r++) {
    const sum = new Float32Array(m.n), n = new Uint8Array(m.n);
    for (let e = 0; e < m.ea.length; e++) { const a = m.ea[e], c = m.eb[e]; if (hood[a] && hood[c]) { sum[a] += lift[c]; n[a]++; sum[c] += lift[a]; n[c]++; } }
    for (let p = 0; p < m.n; p++) if (n[p]) lift[p] = Math.max(lift[p], (sum[p] / n[p]) * 0.95);
  }
  for (let p = 0; p < m.n; p++) if (lift[p]) {
    const k = p * 3; sampleSdf(skin, g.x[k], g.x[k + 1], g.x[k + 2], s); const l = Math.hypot(s[1], s[2], s[3]); if (l > 0.3) for (let a = 0; a < 3; a++) g.x[k + a] += (s[1 + a] / l) * lift[p];
  }
  for (const c of outer) underHood(c.mesh, c.x, m, g.x, hood, skin).forEach((v, t) => { if (v) c.covered[t] = 1; });
}

export function dress(asset: BodyAsset, b: BodyMesh, items: GarmentInput[], o: DressOptions = {}): Dressed {
  const h = o.spacing ?? 1.6, frames = o.frames ?? 105, substeps = o.substeps ?? 14;
  const f: BodyFrame = bodyFrame(asset, b), skin = buildSdf(b.pos, b.tris, 1), normals = bodyNormals(b), verts = asset.verts;
  const shoes = o.shoes ? buildShoes(b, o.shoes) : null;
  const floor = shoes ? -shoes.sole + 0.4 : 0.4;
  const bottom = items.find((i) => i.cut.kind !== 'top'), waist = bottom ? (bottom.cut.kind === 'bottom' ? waistbandY(f, bottom.cut.spec) : f.waistY) : null;
  // A tucked top goes on before the trousers, everything else from the inside out.
  const order = [...items].sort((a, c) => (a.tucked && waist !== null ? 0.5 : a.layer) - (c.tucked && waist !== null ? 0.5 : c.layer));
  // How far clothes may push the next layer outwards. A shirt tucked into a waistband is pressed flat there and only billows above it.
  const most = Float32Array.from({ length: verts }, (_, v) => (waist !== null && order.some((i) => i.tucked) ? clamp((b.pos[v * 3 + 1] - waist - 1.5) * 0.6, 0.5, 6) : 6));
  const extent = new Float32Array(verts), hands = f.hand.reach.slice(), done: Worn[] = [], keep = o.bodyKey === undefined ? undefined : o.layers;
  let step = 0, key = JSON.stringify([o.bodyKey, o.shoes ?? null, h, frames, substeps]);
  for (const g of order) {
    const fabric = FABRICS[g.fabric], tucked = !!g.tucked && waist !== null && g.cut.kind === 'top';
    // In steps of 3 cm, so that a shirt stays the same under trousers in the next size. The waistband covers the difference.
    const cinch = tucked ? Math.floor((waist! - 1) / 3) * 3 : undefined;
    // A garment depends on everything under it, never on what comes on top.
    key += JSON.stringify([g.cut, g.fabric, cinch ?? null]);
    let layer = keep?.get(key);
    if (!layer) {
      const collider = extent.some((e) => e > 0) ? grownSdf(asset, b, normals, extent, { most }) : cloneSdf(skin);
      if (shoes) addToSdf(collider, shoes.shell.pos, shoes.shell.tris);
      addHands(collider, f.hand, hands);
      const sim: SimOptions = { frames, substeps, floor, cinch, onFrame: (i) => o.onProgress?.((step + (i + 1) / frames) / order.length) };
      let mesh: GarmentMesh;
      if (g.cut.kind === 'top') { const t = buildTop(f, g.cut.spec, h); mesh = t.mesh; sim.guard = t.guard; sim.swing = t.swing; }
      else { const t = g.cut.kind === 'bottom' ? buildBottom(f, g.cut.spec, h) : buildSkirt(f, g.cut.spec, h); mesh = t.mesh; sim.attach = t.attach; sim.side = t.side; }
      sim.lift = mesh.lift;
      const x = simulate(mesh, mesh.x0.slice(), collider, fabric, sim);
      layer = { mesh, x, strain: strain(mesh, x), ...coverage(asset, b, skin, f.arms, mesh, x, g.cut.kind !== 'top') };
      keep?.set(key, layer);
    }
    const { near, far } = layer;
    growHand(f.hand, hands, layer.x, layer.mesh.zone, fabric.thickness * 0.5);
    for (let v = 0; v < verts; v++) if (far[v] >= 0 && !f.hand.skin[v]) {
      extent[v] = Math.max(extent[v], Math.min(far[v], tucked ? most[v] : 6) + fabric.thickness * 0.5);
    }
    done.push({ ...layer, tucked, padded: !!g.padded, legs: g.cut.kind !== 'top', id: g.id, x: layer.x.slice(), gap: new Float32Array(layer.mesh.n), covered: new Uint8Array(layer.mesh.tris.length / 3) });
    o.onProgress?.(++step / order.length);
  }
  for (const g of done) if (g.tucked) smoothTuck(g.mesh, g.x, skin, waist!);
  stack(asset, b, skin, done);
  const s = new Float64Array(4), hidden = new Uint8Array(verts), { at, nb } = neighbours(asset);
  for (const g of done) {
    for (let p = 0; p < g.mesh.n; p++) { sampleSdf(skin, g.x[p * 3], g.x[p * 3 + 1], g.x[p * 3 + 2], s); g.gap[p] = s[0]; }
    for (let v = 0; v < verts; v++) if (g.near[v] >= 0) hidden[v] = 1;
  }
  if (shoes) { const top = Math.max(...Array.from(shoes.shell.pos).filter((_, i) => i % 3 === 1)) - 2.5; for (let v = 0; v < verts; v++) if (b.pos[v * 3 + 1] < Math.min(top, 9)) hidden[v] = 1; }
  // Keep the skin next to hems, cuffs and necklines where it is: only skin well inside a garment is hidden.
  closeGaps(asset, hidden);
  for (let r = 0; r < 2; r++) { const old = hidden.slice(); for (let v = 0; v < verts; v++) if (old[v]) for (let q = at[v]; q < at[v + 1]; q++) if (!old[nb[q]]) { hidden[v] = 0; break; } }
  return { garments: items.map((i) => { const { id, mesh, x, strain: st, gap, covered } = done.find((d) => d.id === i.id)!; return { id, mesh, x, strain: st, gap, covered }; }), shoes, hidden };
}
const cloneSdf = (s: Sdf): Sdf => ({ ...s, d: s.d.slice() });
