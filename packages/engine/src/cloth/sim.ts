/**
 * Position-based cloth (XPBD with small sub-steps, Macklin et al. 2019).
 * Edge lengths come straight from the flat pattern, so a garment that is 106 cm around the chest really is 106 cm.
 */
import { sampleSdf, type Sdf } from './sdf.ts';

export interface Fabric {
  /** Resistance to stretching: 1 = barely stretches (denim), lower = more give (jersey, rib). */
  stretch: number;
  /** Resistance to folding: 0 = very soft, 1 = stiff. */
  bend: number;
  friction: number;
  /** Fabric thickness in cm, also the gap kept from the body. */
  thickness: number;
}
export interface ClothMesh {
  n: number;
  /** Triangles over welded particles. */
  tris: Uint32Array;
  /** Rest edges: particle a, particle b, rest length, stiffness multiplier. */
  ea: Uint32Array; eb: Uint32Array; el: Float32Array; ek: Float32Array;
  /** Bending pairs: opposite corners of two neighbouring triangles. */
  ba: Uint32Array; bb: Uint32Array; bl: Float32Array; bk: Float32Array;
}
export interface Attachment {
  /** Keeps a particle at a height (a waistband on the body), leaving it free to move sideways. */
  i: number; y: number; k: number;
}
/** Gently swings the front edges of an open jacket apart, then lets go. */
export interface Swing { i: number; x: number }
export interface SimOptions {
  frames: number;
  substeps: number;
  gravity?: number;
  attach?: Attachment[];
  swing?: Swing[];
  /** Side of the x = 0 plane a particle must stay on (-1, 0, 1). Stops trouser legs passing through each other. */
  side?: Int8Array;
  /** Extra body distance per particle. */
  lift?: Float32Array;
  /** Boundary between body panels and sleeves, see `armGuard`. */
  guard?: { zone: Uint8Array; top: number; x: Float32Array; z: Float32Array; r: Float32Array };
  floor?: number;
  /** Tucked in: below this height the cloth is held close to the body. */
  cinch?: number;
  onFrame?: (frame: number, x: Float32Array) => void;
}

export function simulate(m: ClothMesh, x: Float32Array, sdf: Sdf, fabric: Fabric, o: SimOptions): Float32Array {
  const n = m.n, dt = 1 / 60 / o.substeps, dt2 = dt * dt;
  const v = new Float32Array(n * 3), p = new Float32Array(n * 3), s = new Float64Array(4);
  const G = (o.gravity ?? 981) * dt;
  const ne = m.ea.length, nb = m.ba.length;
  const eAlpha = Float32Array.from(m.ek, (k) => (2e-7 * Math.pow(10, (1 - fabric.stretch) * 2.4)) / k / dt2);
  const bAlpha = Float32Array.from(m.bk, (k) => (4e-3 * Math.pow(10, -fabric.bend * 4)) / k / dt2);
  const settle = Math.max(6, Math.round(o.frames * 0.16));
  const W = o.guard, floor = o.floor ?? -Infinity;
  for (let f = 0; f < o.frames; f++) {
    // Seams first close without gravity, then the garment falls into place, then motion is damped out.
    const g = f < settle ? 0 : G * Math.min(1, (f - settle + 1) / 8);
    const late = f > o.frames * 0.75;
    const drag = f < settle ? 0.8 : late ? 0.93 : 0.985;
    const vmax = f < settle ? 60 : 260;
    for (let q = 0; q < o.substeps; q++) {
      for (let i = 0; i < n; i++) {
        const k = i * 3;
        v[k + 1] -= g;
        let sp = Math.hypot(v[k], v[k + 1], v[k + 2]);
        sp = sp > vmax ? (vmax / sp) * drag : drag;
        p[k] = x[k]; p[k + 1] = x[k + 1]; p[k + 2] = x[k + 2];
        x[k] += v[k] * sp * dt; x[k + 1] += v[k + 1] * sp * dt; x[k + 2] += v[k + 2] * sp * dt;
      }
      for (let e = 0; e < ne; e++) {
        const a = m.ea[e] * 3, b = m.eb[e] * 3;
        const dx = x[a] - x[b], dy = x[a + 1] - x[b + 1], dz = x[a + 2] - x[b + 2];
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
        const c = (l - m.el[e]) / (l * (2 + eAlpha[e]));
        x[a] -= dx * c; x[a + 1] -= dy * c; x[a + 2] -= dz * c;
        x[b] += dx * c; x[b + 1] += dy * c; x[b + 2] += dz * c;
      }
      for (let e = 0; e < nb; e++) {
        const a = m.ba[e] * 3, b = m.bb[e] * 3;
        const dx = x[a] - x[b], dy = x[a + 1] - x[b + 1], dz = x[a + 2] - x[b + 2];
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9;
        const c = (l - m.bl[e]) / (l * (2 + bAlpha[e]));
        x[a] -= dx * c; x[a + 1] -= dy * c; x[a + 2] -= dz * c;
        x[b] += dx * c; x[b + 1] += dy * c; x[b + 2] += dz * c;
      }
      if (o.swing && f > settle && f < o.frames * 0.7) for (const t of o.swing) x[t.i * 3] += (t.x - x[t.i * 3]) * 0.012;
      if (o.attach) for (const t of o.attach) x[t.i * 3 + 1] += (t.y - x[t.i * 3 + 1]) * t.k;
      for (let i = 0; i < n; i++) {
        const k = i * 3;
        if (o.side && o.side[i] !== 0) { const lim = 0.25 * o.side[i]; if ((x[k] - lim) * o.side[i] < 0) x[k] = lim; }
        if (W && W.zone[i] && x[k + 1] < W.top) {
          // The arm separates body panels (inside) from sleeves (outside) at every height.
          const j = x[k + 1] < 0 ? 0 : x[k + 1] | 0, dz = x[k + 2] - W.z[j], r = W.r[j];
          if (dz < r && dz > -r) {
            const b = W.x[j] - Math.sqrt(r * r - dz * dz), zone = W.zone[i];
            if (zone === 1) { if (x[k] > b) x[k] = b; else if (x[k] < -b) x[k] = -b; }
            else if (zone === 2) { if (x[k] < b) x[k] = b; } else if (x[k] > -b) x[k] = -b;
          }
        }
        if (x[k + 1] < floor) x[k + 1] = floor;
        sampleSdf(sdf, x[k], x[k + 1], x[k + 2], s);
        if (o.cinch !== undefined && x[k + 1] < o.cinch && f > settle && s[0] > 0.7) {
          const gl = Math.hypot(s[1], s[2], s[3]), q = gl > 0.3 ? ((s[0] - 0.7) * 0.06) / gl : 0;
          x[k] -= s[1] * q; x[k + 1] -= s[2] * q; x[k + 2] -= s[3] * q;
        }
        const pen = fabric.thickness + (o.lift ? o.lift[i] : 0) - s[0];
        if (pen > 0) {
          const gl = Math.hypot(s[1], s[2], s[3]) || 1;
          const nx = s[1] / gl, ny = s[2] / gl, nz = s[3] / gl;
          x[k] += nx * pen; x[k + 1] += ny * pen; x[k + 2] += nz * pen;
          // Coulomb friction: cancel sideways slip up to an amount proportional to how hard the cloth is pressed.
          const mx = x[k] - p[k], my = x[k + 1] - p[k + 1], mz = x[k + 2] - p[k + 2], mn = mx * nx + my * ny + mz * nz;
          const tx = mx - mn * nx, ty = my - mn * ny, tz = mz - mn * nz, tl = Math.hypot(tx, ty, tz);
          if (tl > 1e-9) { const r = Math.min(1, (fabric.friction * pen + 0.0004 * fabric.friction) / tl); x[k] -= tx * r; x[k + 1] -= ty * r; x[k + 2] -= tz * r; }
        }
        v[k] = (x[k] - p[k]) / dt; v[k + 1] = (x[k + 1] - p[k + 1]) / dt; v[k + 2] = (x[k + 2] - p[k + 2]) / dt;
      }
    }
    o.onFrame?.(f, x);
  }
  return x;
}

/** Stretch of every particle's surrounding edges relative to the pattern: 0.03 means 3 % longer than cut. */
export function strain(m: ClothMesh, x: Float32Array): Float32Array {
  const s = new Float32Array(m.n), c = new Uint16Array(m.n);
  for (let e = 0; e < m.ea.length; e++) {
    const a = m.ea[e], b = m.eb[e];
    const r = Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]) / m.el[e] - 1;
    s[a] += r; s[b] += r; c[a]++; c[b]++;
  }
  for (let i = 0; i < m.n; i++) s[i] /= c[i] || 1;
  return s;
}
