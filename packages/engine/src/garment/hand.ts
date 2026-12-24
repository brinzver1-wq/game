/**
 * The hand as cloth feels it: one smooth, rounded shape without gaps between thumb and fingers. Sleeves slide over it
 * instead of catching on the thumb, and a cuff that is narrower than the hand stays at the wrist.
 */
import type { BodyAsset } from '../body/asset.ts';
import type { BodyMesh } from '../body/model.ts';
import { BAND, type Sdf } from '../cloth/sdf.ts';
import { add3, cross3, dot3, hullPerimeter, mul3, norm3, sub3, type V2, type V3 } from '../math.ts';

/** Evenly spread directions. A shape is stored as its outline in each of them. */
const DIRS = Array.from({ length: 128 }, (_, i): V3 => { const y = 1 - (2 * (i + 0.5)) / 128, r = Math.sqrt(1 - y * y), a = i * Math.PI * (3 - Math.sqrt(5)); return [Math.cos(a) * r, y, Math.sin(a) * r]; });

/** The left hand. The right one is its mirror image. */
export interface Hand {
  /** 1 for skin that belongs to one of the hands. */
  skin: Uint8Array;
  /** How far the shape reaches in every one of the directions above, measured from the wrist. */
  reach: Float64Array;
  wrist: V3;
  /** Direction of the forearm, and two directions across it. */
  along: V3; front: V3; out: V3;
  /** Smallest opening, in cm around, that slips over the hand. */
  round: number;
  /** Circle around the hand at a distance beyond the wrist. */
  ring: (t: number) => { c: V3; r: number };
}

export function handShape(asset: BodyAsset, b: BodyMesh): Hand {
  const of = asset.joints.map((j) => /^(hand|index|middle|ring|pinky|thumb)/.test(j.name)), skin = new Uint8Array(asset.verts), pts: V3[] = [];
  const wrist: V3 = b.joints.hand_l, along = norm3(sub3(wrist, b.joints.lowerarm_l)), front = norm3(sub3([0, 0, 1], mul3(along, along[2]))), out = norm3(cross3(along, front));
  for (let v = 0; v < asset.verts; v++) {
    let on = 0, all = 0; for (let k = v * 4; k < v * 4 + 4; k++) { all += asset.skinW[k]; if (of[asset.skinIdx[k]]) on += asset.skinW[k]; }
    if (on * 2 <= all) continue; skin[v] = 1;
    if (b.pos[v * 3] > 0) pts.push(sub3([b.pos[v * 3], b.pos[v * 3 + 1], b.pos[v * 3 + 2]], wrist));
  }
  const reach = Float64Array.from(DIRS, (n) => Math.max(...pts.map((p) => dot3(n, p))));
  // Outline of the hand at every centimetre, seen along the forearm.
  const rows = Array.from({ length: 24 }, (_, t) => pts.filter((p) => Math.abs(dot3(p, along) - t) < 1.2).map((p): V2 => [dot3(p, front), dot3(p, out)]));
  const round = Math.max(...rows.filter((r) => r.length > 3).map(hullPerimeter));
  const rings = rows.map((r) => { if (r.length < 4) return null; const mid = (k: 0 | 1) => { const q = r.map((p) => p[k]); return (Math.min(...q) + Math.max(...q)) / 2; }, c = [mid(0), mid(1)]; return { c, r: Math.max(...r.map((q) => Math.hypot(q[0] - c[0], q[1] - c[1]))) }; });
  return {
    skin, reach, wrist, along, front, out, round,
    ring: (t) => { const k = Math.min(rows.length - 1, Math.max(0, Math.round(t))); let g = rings[k]; for (let i = k; !g && i >= 0; i--) g = rings[i]; const { c, r } = g ?? { c: [0, 0], r: 3 }; return { c: add3(add3(wrist, mul3(along, t)), add3(mul3(front, c[0]), mul3(out, c[1]))), r }; },
  };
}

/** Lets the shape grow around cloth on the hand, so that the next sleeve lies on top. `x` holds particles, `zone` 2 is a left and 3 a right sleeve. */
export function growHand(h: Hand, reach: Float64Array, x: Float32Array, zone: Uint8Array, pad: number): void {
  for (let i = 0; i < zone.length; i++) {
    if (zone[i] < 2) continue;
    const p = sub3([zone[i] === 2 ? x[i * 3] : -x[i * 3], x[i * 3 + 1], x[i * 3 + 2]], h.wrist); if (dot3(p, h.along) < 0) continue;
    for (let k = 0; k < DIRS.length; k++) reach[k] = Math.max(reach[k], Math.min(h.reach[k] + 1.2, dot3(DIRS[k], p) + pad));
  }
}

/** Adds both hands to a distance field. */
export function addHands(s: Sdf, h: Hand, reach: Float64Array): void {
  let far = 0; for (const r of reach) far = Math.max(far, r); far += BAND;
  const at = (v: number, a: number) => (v - s.origin[a]) / s.h, span = (a: number, lo: number, hi: number, n: number) => [Math.max(0, Math.floor(at(lo, a))), Math.min(n - 1, Math.ceil(at(hi, a)))];
  const [j0, j1] = span(1, h.wrist[1] - far, h.wrist[1] + BAND, s.ny), [k0, k1] = span(2, h.wrist[2] - far, h.wrist[2] + far, s.nz);
  for (const side of [1, -1]) {
    const [i0, i1] = side > 0 ? span(0, h.wrist[0] - far, h.wrist[0] + far, s.nx) : span(0, -h.wrist[0] - far, -h.wrist[0] + far, s.nx);
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const id = i + j * s.nx + k * s.nx * s.ny, now = s.d[id]; let d = -Infinity;
      const x = (s.origin[0] + i * s.h) * side - h.wrist[0], y = s.origin[1] + j * s.h - h.wrist[1], z = s.origin[2] + k * s.h - h.wrist[2];
      for (let q = 0; q < DIRS.length && d < now; q++) { const n = DIRS[q], e = n[0] * x + n[1] * y + n[2] * z - reach[q]; if (e > d) d = e; }
      if (d < now) s.d[id] = d;
    }
  }
}

/** Where a sleeve lies around the wrist and hand: how far its cloth is from the line of the forearm, by position and direction. */
export class Tube {
  private static readonly A = 20;
  private readonly rows: Float32Array[] = [];
  private readonly h: Hand;
  private end = -Infinity;
  static readonly START = -5;
  constructor(h: Hand, x: Float32Array, zone: Uint8Array, side: 2 | 3) {
    this.h = h;
    for (let i = 0; i < zone.length; i++) {
      if (zone[i] !== side) continue; const { t, a, r } = this.at(x[i * 3] * (side === 2 ? 1 : -1), x[i * 3 + 1], x[i * 3 + 2]); if (t < Tube.START - 2 || t > 30) continue;
      const row = (this.rows[Math.round((t - Tube.START + 2) / 1.5)] ??= new Float32Array(Tube.A).fill(Infinity)), k = Math.floor(a); row[k] = Math.min(row[k], r); this.end = Math.max(this.end, t);
    }
  }
  /** Position along the forearm (0 at the wrist), direction in steps around it, distance from it. */
  at(x: number, y: number, z: number) { const h = this.h, p = sub3([x, y, z], h.wrist), t = dot3(p, h.along), f = dot3(p, h.front), o = dot3(p, h.out); return { t, r: Math.hypot(f, o), a: ((Math.atan2(o, f) / (2 * Math.PI) + 1) % 1) * Tube.A, f, o }; }
  /** Distance from the line of the forearm to this sleeve, null where it does not reach. Just beyond its end, cloth from inside may widen slowly. */
  radius(t: number, a: number): number | null {
    if (t < Tube.START || t > this.end + 3) return null;
    const k = Math.round((Math.min(t, this.end - 0.5) - Tube.START + 2) / 1.5), c = Math.floor(a); let s = 0, w = 0;
    for (let i = -1; i <= 1; i++) for (let j = -2; j <= 2; j++) { const v = this.rows[k + i]?.[(c + j + Tube.A) % Tube.A] ?? Infinity; if (v < Infinity) { const q = Math.exp(-(i * i + j * j)); s += v * q; w += q; } }
    return w ? s / w + Math.max(0, t - this.end) * 0.3 : null;
  }
}
