/**
 * Signed distance field of a closed mesh on a regular grid (1 cm by default).
 * Cloth particles look up "how far am I from the body, and which way is out" in constant time.
 */
import type { V3 } from '../math.ts';

export interface Sdf {
  h: number;
  origin: V3;
  nx: number; ny: number; nz: number;
  /** Signed distance in cm, negative inside. Clamped to +/-BAND away from the surface. */
  d: Float32Array;
  /** Closest triangle for every node inside the band, -1 elsewhere. */
  tri: Int32Array;
}
export const BAND = 7;

/** Squared distance from a point to a triangle (Ericson, Real-Time Collision Detection 5.1.5). */
function pointTri2(px: number, py: number, pz: number, P: Float32Array, a: number, b: number, c: number): number {
  const ax = P[a], ay = P[a + 1], az = P[a + 2];
  const abx = P[b] - ax, aby = P[b + 1] - ay, abz = P[b + 2] - az, acx = P[c] - ax, acy = P[c + 1] - ay, acz = P[c + 2] - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let u = 0, v = 0;
  if (!(d1 <= 0 && d2 <= 0)) {
    const bpx = apx - abx, bpy = apy - aby, bpz = apz - abz;
    const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    if (d3 >= 0 && d4 <= d3) u = 1;
    else {
      const vc = d1 * d4 - d3 * d2;
      if (vc <= 0 && d1 >= 0 && d3 <= 0) u = d1 / (d1 - d3);
      else {
        const cpx = apx - acx, cpy = apy - acy, cpz = apz - acz;
        const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
        if (d6 >= 0 && d5 <= d6) v = 1;
        else {
          const vb = d5 * d2 - d1 * d6;
          if (vb <= 0 && d2 >= 0 && d6 <= 0) v = d2 / (d2 - d6);
          else {
            const va = d3 * d6 - d5 * d4;
            if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { v = (d4 - d3) / (d4 - d3 + (d5 - d6)); u = 1 - v; }
            else { const k = 1 / (va + vb + vc); u = vb * k; v = vc * k; }
          }
        }
      }
    }
  }
  const x = apx - abx * u - acx * v, y = apy - aby * u - acy * v, z = apz - abz * u - acz * v;
  return x * x + y * y + z * z;
}

/**
 * Distance field of a mesh on a grid with `h` cm between its points. `yMin` leaves out everything below that height.
 * `overlaps` is for a mesh that may run through itself, like a body that was grown by a layer of clothes and now overlaps in
 * every hollow: surfaces inside of it are ignored, or the next garment would get caught on them.
 */
export function buildSdf(P: Float32Array, T: Uint16Array | Uint32Array, h = 1, { yMin = -Infinity, overlaps = false } = {}): Sdf {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) for (let a = 0; a < 3; a++) {
    if (P[i + 1] < yMin) continue;
    if (P[i + a] < lo[a]) lo[a] = P[i + a];
    if (P[i + a] > hi[a]) hi[a] = P[i + a];
  }
  const pad = BAND + h;
  const origin: V3 = [lo[0] - pad, lo[1] - pad, lo[2] - pad];
  const nx = Math.ceil((hi[0] - lo[0] + 2 * pad) / h) + 1, ny = Math.ceil((hi[1] - lo[1] + 2 * pad) / h) + 1, nz = Math.ceil((hi[2] - lo[2] + 2 * pad) / h) + 1;
  const N = nx * ny * nz, sx = 1, sy = nx, sz = nx * ny;
  const d2 = new Float32Array(N).fill(Infinity), tri = new Int32Array(N).fill(-1);
  const inside = new Uint8Array(N);
  let queue: number[] = [];
  /** Grid points next to a triangle, from the lowest to the highest along one axis. */
  const span = (a: number, b: number, c: number, k: number, n: number) => [Math.max(0, Math.floor((Math.min(P[a + k], P[b + k], P[c + k]) - origin[k]) / h)), Math.min(n - 1, Math.ceil((Math.max(P[a + k], P[b + k], P[c + k]) - origin[k]) / h))];
  // 1. The inside. Rays run along x through every (y, z) node and count how often they go in and out, so that places where the
  //    mesh overlaps itself are inside, too. The tiny offset avoids hitting edges exactly.
  const hits: [x: number, way: 1 | -1][][] = Array.from({ length: ny * nz }, () => []);
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
    if (Math.max(P[a + 1], P[b + 1], P[c + 1]) < yMin) continue;
    const ay = P[a + 1] - origin[1], az = P[a + 2] - origin[2], by = P[b + 1] - origin[1], bz = P[b + 2] - origin[2], cy = P[c + 1] - origin[1], cz = P[c + 2] - origin[2];
    const area = (by - ay) * (cz - az) - (cy - ay) * (bz - az);
    if (Math.abs(area) < 1e-9) continue;
    const [j0, j1] = span(a, b, c, 1, ny), [k0, k1] = span(a, b, c, 2, nz);
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) {
      const y = j * h + 0.000713, z = k * h + 0.000397;
      const u = ((y - ay) * (cz - az) - (cy - ay) * (z - az)) / area, v = ((by - ay) * (z - az) - (y - ay) * (bz - az)) / area;
      if (u < 0 || v < 0 || u + v > 1) continue;
      hits[j + k * ny].push([P[a] + u * (P[b] - P[a]) + v * (P[c] - P[a]) - origin[0], area < 0 ? 1 : -1]);
    }
  }
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) {
    const r = hits[j + k * ny];
    if (r.length < 2) continue;
    r.sort((a, b) => a[0] - b[0]);
    for (let q = 0, n = 0; q + 1 < r.length; q++) {
      n += r[q][1];
      if (n) for (let i = Math.ceil(r[q][0] / h); i <= Math.min(nx - 1, Math.floor(r[q + 1][0] / h)); i++) inside[i + j * sy + k * sz] = 1;
    }
  }
  /** Is the cell around a point (from the origin, in cm) inside with all its corners? */
  const solid = (x: number, y: number, z: number) => {
    const o = Math.floor(x / h) + Math.floor(y / h) * sy + Math.floor(z / h) * sz;
    return !!(inside[o] && inside[o + sx] && inside[o + sy] && inside[o + sx + sy] && inside[o + sz] && inside[o + sx + sz] && inside[o + sy + sz] && inside[o + sx + sy + sz]);
  };
  /** Does a triangle lie inside, with the mesh on both of its sides? */
  const buried = (a: number, b: number, c: number) => {
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = (1.2 * h) / (Math.hypot(nx, ny, nz) || 1);
    const [x, y, z] = [0, 1, 2].map((k) => (P[a + k] + P[b + k] + P[c + k]) / 3 - origin[k]);
    return solid(x + nx * l, y + ny * l, z + nz * l) && solid(x - nx * l, y - ny * l, z - nz * l);
  };
  // 2. Exact distances right next to the surface.
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
    if (Math.max(P[a + 1], P[b + 1], P[c + 1]) < yMin || (overlaps && buried(a, b, c))) continue;
    const [i0, i1] = span(a, b, c, 0, nx), [j0, j1] = span(a, b, c, 1, ny), [k0, k1] = span(a, b, c, 2, nz);
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const id = i + j * sy + k * sz;
      const q = pointTri2(origin[0] + i * h, origin[1] + j * h, origin[2] + k * h, P, a, b, c);
      if (q < d2[id]) { if (tri[id] < 0) queue.push(id); d2[id] = q; tri[id] = t; }
    }
  }
  // 3. Spread the closest triangle outwards, ring by ring, until the band is filled.
  const band2 = BAND * BAND;
  const steps = [sx, -sx, sy, -sy, sz, -sz];
  for (let ring = 0; queue.length && ring < BAND / h + 3; ring++) {
    const next: number[] = [];
    for (const id of queue) {
      const t = tri[id], a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
      for (const s of steps) {
        const o = id + s;
        if (o < 0 || o >= N || tri[o] === t) continue;
        const i = o % nx, j = ((o / sy) | 0) % ny, k = (o / sz) | 0;
        const q = pointTri2(origin[0] + i * h, origin[1] + j * h, origin[2] + k * h, P, a, b, c);
        if (q < d2[o] - 1e-6 && q < band2) { d2[o] = q; tri[o] = t; next.push(o); }
      }
    }
    queue = next;
  }
  const d = new Float32Array(N);
  for (let i = 0; i < N; i++) { const v = tri[i] < 0 ? BAND : Math.sqrt(d2[i]); d[i] = inside[i] ? -v : v; }
  return { h, origin, nx, ny, nz, d, tri };
}

/** Trilinear lookup. Writes [distance, gx, gy, gz] into `out`; the gradient points away from the body. */
export function sampleSdf(s: Sdf, x: number, y: number, z: number, out: Float64Array): void {
  const fx = (x - s.origin[0]) / s.h, fy = (y - s.origin[1]) / s.h, fz = (z - s.origin[2]) / s.h;
  const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz);
  if (i < 0 || j < 0 || k < 0 || i >= s.nx - 1 || j >= s.ny - 1 || k >= s.nz - 1) { out[0] = BAND; out[1] = 0; out[2] = 0; out[3] = 0; return; }
  const u = fx - i, v = fy - j, w = fz - k, sy = s.nx, sz = s.nx * s.ny, o = i + j * sy + k * sz, d = s.d;
  const a = d[o], b = d[o + 1], c = d[o + sy], e = d[o + sy + 1], f = d[o + sz], g = d[o + sz + 1], m = d[o + sz + sy], n = d[o + sz + sy + 1];
  const x00 = a + (b - a) * u, x10 = c + (e - c) * u, x01 = f + (g - f) * u, x11 = m + (n - m) * u;
  const y0 = x00 + (x10 - x00) * v, y1 = x01 + (x11 - x01) * v;
  out[0] = y0 + (y1 - y0) * w;
  out[1] = ((b - a) * (1 - v) + (e - c) * v) * (1 - w) + ((g - f) * (1 - v) + (n - m) * v) * w;
  out[2] = (x10 - x00) * (1 - w) + (x11 - x01) * w;
  out[3] = y1 - y0;
}

/** Closest body triangle (index into the triangle array) near a point, or -1. */
export function closestTri(s: Sdf, x: number, y: number, z: number): number {
  const i = Math.round((x - s.origin[0]) / s.h), j = Math.round((y - s.origin[1]) / s.h), k = Math.round((z - s.origin[2]) / s.h);
  if (i < 0 || j < 0 || k < 0 || i >= s.nx || j >= s.ny || k >= s.nz) return -1;
  return s.tri[i + j * s.nx + k * s.nx * s.ny];
}

/** Adds another closed mesh to an existing field (shoes on feet). The grid must already cover it. */
export function addToSdf(s: Sdf, P: Float32Array, T: Uint32Array): void {
  const o = buildSdf(P, T, s.h), q = new Float64Array(4);
  for (let k = 0; k < s.nz; k++) for (let j = 0; j < s.ny; j++) for (let i = 0; i < s.nx; i++) {
    sampleSdf(o, s.origin[0] + i * s.h, s.origin[1] + j * s.h, s.origin[2] + k * s.h, q);
    const id = i + j * s.nx + k * s.nx * s.ny;
    if (q[0] < s.d[id]) s.d[id] = q[0];
  }
}
