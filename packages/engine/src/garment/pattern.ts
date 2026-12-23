/** Turns flat pattern panels into one welded cloth mesh. Pattern units are centimetres, exactly as on a size chart. */
import Delaunator from 'delaunator';
import type { ClothMesh } from '../cloth/sim.ts';
import type { V2, V3 } from '../math.ts';

export interface EdgeDef {
  /** Outline from start to end, both included. */
  pts: V2[];
  /** Edges that share a seam name are sewn together. */
  seam?: string;
  /** Set when this edge runs against the seam's direction. */
  rev?: boolean;
  /** A fold line rather than a flat seam: no resistance to bending across it (turned-down collars, hoods). */
  hinge?: boolean;
}
export type Part = 'main' | 'rib' | 'waistband' | 'contrast';
export interface PanelDef {
  name: string;
  part: Part;
  /** Counter-clockwise outline. */
  edges: EdgeDef[];
  /** Initial position around the body. */
  place: (p: V2) => V3;
  /** Reverse the winding so that normals point outwards (back panels). */
  flip?: boolean;
  /** Stiffness multipliers for this panel. */
  stretch?: number;
  bend?: number;
  /** Extra distance kept from the body, for parts that lie on top of the same garment (collar leaf, hood). */
  lift?: number | ((p: V2) => number);
  zone?: Zone;
}
/** Which side of the arm a panel belongs to. Keeps body panels and sleeves from passing through each other. */
export type Zone = 'body' | 'sleeveL' | 'sleeveR';
export interface PanelInfo {
  name: string;
  part: Part;
  flip: boolean;
  /** Range of render vertices. */
  from: number;
  to: number;
  /** Outline in pattern cm, one polyline per edge, so that seams and stitching can be drawn exactly. */
  edges: { seam: string | null; pts: V2[] }[];
}
export interface GarmentMesh extends ClothMesh {
  /** Render vertices: one per panel vertex, so texture coordinates can jump at seams. */
  rn: number;
  particle: Uint32Array;
  uv: Float32Array;
  panel: Uint8Array;
  rtris: Uint32Array;
  panels: PanelInfo[];
  /** Seam name -> one chain of render vertices per side. */
  seams: Record<string, number[][]>;
  /** Free edges (hems, cuffs, neck opening) as chains of render vertices. */
  hems: { panel: string; verts: number[] }[];
  x0: Float32Array;
  lift: Float32Array;
  /** 0 = free, 1 = body panel, 2 = left sleeve, 3 = right sleeve. */
  zone: Uint8Array;
}

export const polyLength = (p: V2[]) => p.reduce((s, q, i) => (i ? s + Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) : 0), 0);
export function samplePoly(p: V2[], n: number): V2[] {
  const total = polyLength(p), out: V2[] = [p[0]];
  let seg = 1, done = 0;
  for (let i = 1; i < n; i++) {
    const want = (total * i) / n;
    for (;;) {
      const l = Math.hypot(p[seg][0] - p[seg - 1][0], p[seg][1] - p[seg - 1][1]);
      if (done + l >= want || seg === p.length - 1) { const t = l ? (want - done) / l : 0; out.push([p[seg - 1][0] + (p[seg][0] - p[seg - 1][0]) * t, p[seg - 1][1] + (p[seg][1] - p[seg - 1][1]) * t]); break; }
      done += l; seg++;
    }
  }
  out.push(p[p.length - 1]);
  return out;
}
export const bezier = (a: V2, b: V2, c: V2, d: V2, n = 24): V2[] => Array.from({ length: n + 1 }, (_, i) => {
  const t = i / n, u = 1 - t;
  return [0, 1].map((k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]) as V2;
});
export const reversed = (p: V2[]) => [...p].reverse();
export const mirrored = (p: V2[]) => p.map(([x, y]) => [-x, y] as V2);

const inside = (poly: V2[], x: number, y: number) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

export function buildGarment(defs: PanelDef[], h: number): GarmentMesh {
  const seamLen: Record<string, number> = {};
  for (const d of defs) for (const e of d.edges) if (e.seam) seamLen[e.seam] = Math.max(seamLen[e.seam] ?? 0, polyLength(e.pts));
  const pv: V2[] = [], pos: V3[] = [], panelOf: number[] = [], rtris: number[] = [];
  const seamSides: Record<string, number[][]> = {}, hinges = new Set<string>();
  const panels: GarmentMesh['panels'] = [], hems: GarmentMesh['hems'] = [];
  defs.forEach((d, pi) => {
    const from = pv.length, border: V2[] = [], spans: { e: EdgeDef; at: number; n: number }[] = [];
    for (const e of d.edges) {
      const n = Math.max(1, Math.round((e.seam ? seamLen[e.seam] : polyLength(e.pts)) / h));
      spans.push({ e, at: border.length, n });
      border.push(...samplePoly(e.pts, n).slice(0, -1));
    }
    const pts = [...border];
    const xs = border.map((p) => p[0]), ys = border.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), dy = h * 0.866;
    for (let r = 0, y = y0 + dy * 0.8; y < y1; y += dy, r++) for (let x = x0 + (r % 2 ? h * 0.5 : 0) + h * 0.3; x < x1; x += h) {
      if (!inside(border, x, y)) continue;
      let near = false;
      for (const b of border) if (Math.abs(b[0] - x) < h && Math.hypot(b[0] - x, b[1] - y) < h * 0.62) { near = true; break; }
      if (!near) pts.push([x, y]);
    }
    const D = new Delaunator(Float64Array.from(pts.flat())), T = D.triangles;
    for (let t = 0; t < T.length; t += 3) {
      const [a, b, c] = [T[t], T[t + 1], T[t + 2]], A = pts[a], B = pts[b], C = pts[c];
      if (!inside(border, (A[0] + B[0] + C[0]) / 3, (A[1] + B[1] + C[1]) / 3)) continue;
      const area = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]);
      if (Math.abs(area) < h * h * 0.02) continue;
      const ccw = area > 0 !== !!d.flip;
      rtris.push(from + a, from + (ccw ? b : c), from + (ccw ? c : b));
    }
    for (const p of pts) { pv.push(p); pos.push(d.place(p)); panelOf.push(pi); }
    for (const { e, at, n } of spans) {
      const ids = Array.from({ length: n + 1 }, (_, i) => from + ((at + i) % border.length));
      if (e.seam) { (seamSides[e.seam] ??= []).push(e.rev ? ids.reverse() : ids); if (e.hinge) hinges.add(e.seam); }
      else hems.push({ panel: d.name, verts: ids });
    }
    panels.push({ name: d.name, part: d.part, flip: !!d.flip, from, to: pv.length, edges: d.edges.map((e) => ({ seam: e.seam ?? null, pts: samplePoly(e.pts, Math.max(1, Math.min(16, Math.round(polyLength(e.pts) / 2.5)))) })) });
  });
  // Sew: vertices at the same step along a seam become one particle.
  const parent = pv.map((_, i) => i);
  const find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  for (const sides of Object.values(seamSides)) for (let s = 1; s < sides.length; s++) sides[s].forEach((v, i) => { parent[find(v)] = find(sides[0][i]); });
  const id = new Map<number, number>(), particle = new Uint32Array(pv.length);
  pv.forEach((_, i) => { const r = find(i); if (!id.has(r)) id.set(r, id.size); particle[i] = id.get(r)!; });
  const n = id.size, x0 = new Float32Array(n * 3), cnt = new Uint8Array(n);
  pos.forEach((p, i) => { const k = particle[i]; cnt[k]++; for (let a = 0; a < 3; a++) x0[k * 3 + a] += p[a]; });
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) x0[i * 3 + a] /= cnt[i];
  const lift = new Float32Array(n), zone = new Uint8Array(n), ZONES = { body: 1, sleeveL: 2, sleeveR: 3 };
  pv.forEach((p, i) => { const d = defs[panelOf[i]], l = typeof d.lift === 'function' ? d.lift(p) : d.lift ?? 0; lift[particle[i]] = Math.max(lift[particle[i]], l); if (d.zone) zone[particle[i]] = zone[particle[i]] && zone[particle[i]] !== ZONES[d.zone] ? 0 : ZONES[d.zone]; });
  const fold = new Set<string>();
  for (const name of hinges) { const v = seamSides[name][0]; for (let i = 1; i < v.length; i++) { const a = particle[v[i - 1]], b = particle[v[i]]; fold.add(Math.min(a, b) + '_' + Math.max(a, b)); } }

  // Constraints. Rest lengths are measured on the flat pattern.
  const ea: number[] = [], eb: number[] = [], el: number[] = [], ek: number[] = [];
  const wings = new Map<string, { o: number; u: number; v: number; k: number }[]>();
  const seen = new Set<string>();
  for (let t = 0; t < rtris.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = rtris[t + e], b = rtris[t + ((e + 1) % 3)], c = rtris[t + ((e + 2) % 3)], def = defs[panelOf[a]];
    const lo = Math.min(a, b), hi = Math.max(a, b), key = lo + '_' + hi;
    const len = Math.hypot(pv[a][0] - pv[b][0], pv[a][1] - pv[b][1]);
    if (!seen.has(key)) { seen.add(key); if (particle[a] !== particle[b]) { ea.push(particle[a]); eb.push(particle[b]); el.push(len); ek.push(def.stretch ?? 1); } }
    const pa = particle[a], pb = particle[b], swap = pa > pb, P = swap ? pv[b] : pv[a], Q = swap ? pv[a] : pv[b];
    const ux = (Q[0] - P[0]) / len, uy = (Q[1] - P[1]) / len, rx = pv[c][0] - P[0], ry = pv[c][1] - P[1];
    const w = wings.get(swap ? pb + '_' + pa : pa + '_' + pb);
    const wing = { o: particle[c], u: rx * ux + ry * uy, v: Math.abs(rx * uy - ry * ux), k: def.bend ?? 1 };
    if (w) w.push(wing); else wings.set(swap ? pb + '_' + pa : pa + '_' + pb, [wing]);
  }
  const ba: number[] = [], bb: number[] = [], bl: number[] = [], bk: number[] = [];
  for (const [key, w] of wings) if (w.length === 2 && w[0].o !== w[1].o && !fold.has(key)) { ba.push(w[0].o); bb.push(w[1].o); bl.push(Math.hypot(w[0].u - w[1].u, w[0].v + w[1].v)); bk.push(Math.min(w[0].k, w[1].k)); }
  // A fixed shuffle: solving constraints in mesh order would pull the garment towards one side.
  let seed = 1234567;
  const shuffle = (...arrs: number[][]) => { for (let i = arrs[0].length - 1; i > 0; i--) { seed = (seed * 48271) % 2147483647; const j = seed % (i + 1); for (const A of arrs) [A[i], A[j]] = [A[j], A[i]]; } };
  shuffle(ea, eb, el, ek); shuffle(ba, bb, bl, bk);
  const tris = Uint32Array.from(rtris, (i) => particle[i]);
  return {
    n, tris, x0,
    ea: Uint32Array.from(ea), eb: Uint32Array.from(eb), el: Float32Array.from(el), ek: Float32Array.from(ek),
    ba: Uint32Array.from(ba), bb: Uint32Array.from(bb), bl: Float32Array.from(bl), bk: Float32Array.from(bk),
    rn: pv.length, particle, uv: Float32Array.from(pv.flat()), panel: Uint8Array.from(panelOf), rtris: Uint32Array.from(rtris), panels,
    seams: seamSides, hems, lift, zone,
  };
}
