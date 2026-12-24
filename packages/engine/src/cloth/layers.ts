/** Keeps an outfit in order: what is worn underneath stays underneath, on the body as well as where cloth hangs free. */
import type { GarmentMesh } from '../garment/pattern.ts';
import { sampleSdf, type Sdf } from './sdf.ts';

const CELL = 2;
/** Room between two layers, in cm. */
const GAP = 0.35;

/** The triangles of a garment sorted into cubes, so that a line only looks at the few in its way. */
class Grid {
  /** Triangle found last (index into the triangle array). */
  tri = -1;
  private readonly lo = [Infinity, Infinity, Infinity];
  private readonly n: number[];
  private readonly at: Uint32Array;
  private readonly list: Uint32Array;
  private readonly seen: Uint32Array;
  private turn = 0;
  private readonly x: Float32Array;
  private readonly tris: Uint32Array;
  constructor(x: Float32Array, tris: Uint32Array, skip?: Uint8Array) {
    this.x = x; this.tris = tris; const { lo } = this, hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < x.length; i++) { const a = i % 3; if (x[i] < lo[a]) lo[a] = x[i]; if (x[i] > hi[a]) hi[a] = x[i]; }
    const n = (this.n = hi.map((v, a) => Math.floor((v - lo[a]) / CELL) + 1)), at = (this.at = new Uint32Array(n[0] * n[1] * n[2] + 1)); this.seen = new Uint32Array(tris.length / 3);
    const each = (f: (cell: number, t: number) => void) => {
      const p = [0, 0, 0], q = [0, 0, 0];
      for (let t = 0; t < tris.length; t += 3) {
        const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3; if (skip && (skip[tris[t]] || skip[tris[t + 1]] || skip[tris[t + 2]])) continue;
        for (let k = 0; k < 3; k++) { p[k] = Math.floor((Math.min(x[a + k], x[b + k], x[c + k]) - lo[k]) / CELL); q[k] = Math.floor((Math.max(x[a + k], x[b + k], x[c + k]) - lo[k]) / CELL); }
        for (let k = p[2]; k <= q[2]; k++) for (let j = p[1]; j <= q[1]; j++) for (let i = p[0]; i <= q[0]; i++) f(i + n[0] * (j + n[1] * k), t);
      }
    };
    each((c) => { at[c + 1]++; }); for (let c = 1; c < at.length; c++) at[c] += at[c - 1];
    const list = (this.list = new Uint32Array(at[at.length - 1])), next = at.slice(); each((c, t) => { list[next[c]++] = t; });
  }
  /** Farthest point within `reach` where a line goes through the cloth, -1 if there is none. `way` 1 counts passages from the inner to the outer side, -1 the opposite ones, 0 both. */
  last(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, reach: number, way: 1 | -1 | 0): number {
    const { x, tris, lo, n, at, list, seen } = this, turn = ++this.turn; let best = -1, before = -1; this.tri = -1;
    for (let s = 0; ; s = Math.min(reach, s + CELL / 4)) {
      const i = Math.floor((ox + dx * s - lo[0]) / CELL), j = Math.floor((oy + dy * s - lo[1]) / CELL), k = Math.floor((oz + dz * s - lo[2]) / CELL), cell = i + n[0] * (j + n[1] * k);
      if (i >= 0 && j >= 0 && k >= 0 && i < n[0] && j < n[1] && k < n[2] && cell !== before) {
        before = cell;
        for (let e = at[cell]; e < at[cell + 1]; e++) {
          const t = list[e]; if (seen[t / 3] === turn) continue; seen[t / 3] = turn;
          const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3, ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2], vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2];
          const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx, det = ux * hx + uy * hy + uz * hz; if ((way ? -det * way : Math.abs(det)) < 1e-9) continue;
          const px = ox - x[a], py = oy - x[a + 1], pz = oz - x[a + 2], f = 1 / det, u = f * (px * hx + py * hy + pz * hz); if (u < -0.02 || u > 1.02) continue;
          const qx = py * uz - pz * uy, qy = pz * ux - px * uz, qz = px * uy - py * ux, v = f * (dx * qx + dy * qy + dz * qz); if (v < -0.02 || u + v > 1.02) continue;
          const d = f * (vx * qx + vy * qy + vz * qz); if (d >= 0 && d <= reach && d > best) { best = d; this.tri = t; }
        }
      }
      if (s >= reach) return best;
    }
  }
}

/** Which way is out at every particle: the normal of the cloth, evened out over its folds. */
function outward(m: GarmentMesh, x: Float32Array, even: number): Float32Array {
  let n: Float32Array = new Float32Array(m.n * 3); const T = m.tris;
  for (let t = 0; t < T.length; t += 3) {
    const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3, ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2], vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; for (const i of [a, b, c]) { n[i] += nx; n[i + 1] += ny; n[i + 2] += nz; }
  }
  for (let r = 0; r < even; r++) { const s = n.slice(); for (let e = 0; e < m.ea.length; e++) { const a = m.ea[e] * 3, b = m.eb[e] * 3; for (let k = 0; k < 3; k++) { s[a + k] += n[b + k]; s[b + k] += n[a + k]; } } n = s; }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}

/** Directions towards somebody who walks around the body. */
const VIEWS = Array.from({ length: 12 }, (_, i) => [Math.sin((i / 6) * Math.PI) * 0.97, 0.24, Math.cos((i / 6) * Math.PI) * 0.97]);

/**
 * Moves the cloth `x` under the garments worn over it. Only what is in the way moves: every point of it looks inwards for
 * outer cloth it has come through, and every point of the outer cloth looks outwards for cloth that lies on top of it.
 * Around such places the cloth follows softly, so that no dents appear. Particles marked in `free` stay where they are.
 *
 * In an armpit, arm and body press so many folds together that some cloth still ends up on the wrong side. So the result
 * marks triangles that must not be drawn: covered ones with the outer garment right behind them.
 * `under` tells for every particle whether it is inside the outer garments: 1 yes, 0 no, 2 too far from the body to say.
 */
export function layUnder(m: GarmentMesh, x: Float32Array, over: { mesh: GarmentMesh; x: Float32Array }[], skin: Sdf, free: Uint8Array, under: Uint8Array): Uint8Array {
  const outer = over.map((o) => ({ ...o, grid: new Grid(o.x, o.mesh.tris), out: new Float32Array() as Float32Array })), s = new Float64Array(4), size = new Float32Array(m.n), move = new Float32Array(m.n * 3), count = new Uint16Array(m.n);
  for (const even of [6, 6, 6]) {
    for (const o of outer) o.out = outward(o.mesh, o.x, even);
    const out = outward(m, x, even), mine = new Grid(x, m.tris, free); let any = false; size.fill(0); move.fill(0);
    const ask = (i: number, d: number, n: Float32Array, k: number) => { if (d <= size[i] || free[i]) return; any = true; size[i] = d; for (let a = 0; a < 3; a++) move[i * 3 + a] = -n[k + a] * d; };
    for (const o of outer) {
      for (let i = 0; i < m.n; i++) {
        if (free[i]) continue; const k = i * 3, nx = out[k], ny = out[k + 1], nz = out[k + 2]; sampleSdf(skin, x[k], x[k + 1], x[k + 2], s);
        const d = o.grid.last(x[k] + nx * GAP, x[k + 1] + ny * GAP, x[k + 2] + nz * GAP, -nx, -ny, -nz, GAP + Math.min(6, Math.max(0, s[0]) * 1.6 + 0.5), -1); if (d > 0) ask(i, d, out, k);
      }
      for (let i = 0; i < o.mesh.n; i++) {
        const k = i * 3, n = o.out, d = mine.last(o.x[k] - n[k] * GAP, o.x[k + 1] - n[k + 1] * GAP, o.x[k + 2] - n[k + 2] * GAP, n[k], n[k + 1], n[k + 2], GAP + 4, 1);
        if (d > 0) for (let e = 0; e < 3; e++) ask(m.tris[mine.tri + e], d, n, k);
      }
    }
    if (!any) break;
    for (let r = 0; r < 6; r++) {
      const sum = new Float32Array(m.n * 3); count.fill(0);
      for (let e = 0; e < m.ea.length; e++) { const a = m.ea[e], b = m.eb[e]; count[a]++; count[b]++; for (let k = 0; k < 3; k++) { sum[a * 3 + k] += move[b * 3 + k]; sum[b * 3 + k] += move[a * 3 + k]; } }
      for (let i = 0; i < m.n; i++) if (count[i] && !free[i]) { const k = i * 3, f = 0.92 / count[i], l = Math.hypot(sum[k], sum[k + 1], sum[k + 2]) * f; if (l > size[i]) { size[i] = l; for (let a = 0; a < 3; a++) move[k + a] = sum[k + a] * f; } }
    }
    for (let i = 0; i < m.n; i++) if (size[i] > 0) {
      const k = i * 3; for (let a = 0; a < 3; a++) x[k + a] += move[k + a];
      sampleSdf(skin, x[k], x[k + 1], x[k + 2], s); const l = Math.hypot(s[1], s[2], s[3]); if (s[0] < 0.12 && l > 0.3) for (let a = 0; a < 3; a++) x[k + a] += (s[1 + a] / l) * (0.12 - s[0]);
    }
  }
  const out = outward(m, x, 3), drop = new Uint8Array(m.tris.length / 3), mid = [0, 0, 0], depth = new Float32Array(m.n);
  const edge = Float32Array.from(over.flatMap((o) => o.mesh.hems.flatMap((h) => h.verts.flatMap((v) => { const k = o.mesh.particle[v] * 3; return [o.x[k], o.x[k + 1], o.x[k + 2]]; }))));
  for (let i = 0; i < m.n; i++) if (under[i] && !free[i]) {
    const k = i * 3, nx = out[k], ny = out[k + 1], nz = out[k + 2]; let d = Infinity;
    if (under[i] === 2 && !outer.some((o) => o.grid.last(x[k], x[k + 1], x[k + 2], nx, ny, nz, 8, 0) > 0 || o.grid.last(x[k], x[k + 1], x[k + 2], -nx, -ny, -nz, 4, 0) > 0)) continue;
    for (let e = 0; e < edge.length; e += 3) { const a = edge[e] - x[k], b = edge[e + 1] - x[k + 1], c = edge[e + 2] - x[k + 2], q = a * a + b * b + c * c; if (q < d) d = q; }
    depth[i] = Math.sqrt(d);
  }
  for (let t = 0; t < m.tris.length; t += 3) {
    const a = m.tris[t], b = m.tris[t + 1], c = m.tris[t + 2], d = Math.min(depth[a], depth[b], depth[c]); if (d < 3) continue; // near an edge, inner cloth may well be in front
    for (let k = 0; k < 3; k++) mid[k] = (x[a * 3 + k] + x[b * 3 + k] + x[c * 3 + k]) / 3;
    if (VIEWS.some((v) => outer.some((o) => o.grid.last(mid[0], mid[1], mid[2], -v[0], -v[1], -v[2], 2.5, -1) >= 0))) drop[t / 3] = 1;
  }
  return drop;
}

const COLLAR = /^(stand|leaf|neck)$/;
/** Marks the triangles of a collar that a hood hides. It lies over them, and from inside the neckline it hides them as well. */
export function underHood(m: GarmentMesh, x: Float32Array, over: GarmentMesh, ox: Float32Array, hood: Uint8Array, skin: Sdf): Uint8Array {
  const grid = new Grid(ox, over.tris, hood.map((h) => 1 - h)), T = m.tris, covered = new Uint8Array(T.length / 3), s = new Float64Array(4), c = [0, 0, 0], rest: number[] = [];
  const group = Uint32Array.from({ length: m.n }, (_, i) => i), top = (i: number): number => (group[i] === i ? i : (group[i] = top(group[i])));
  for (let t = 0; t < T.length; t += 3) {
    if (!COLLAR.test(m.panels[m.panel[m.rtris[t]]].name)) continue;
    for (let k = 0; k < 3; k++) c[k] = (x[T[t] * 3 + k] + x[T[t + 1] * 3 + k] + x[T[t + 2] * 3 + k]) / 3;
    sampleSdf(skin, c[0], c[1], c[2], s); const l = Math.hypot(s[1], s[2], s[3]);
    if (l > 0.3 && grid.last(c[0], c[1], c[2], s[1] / l, s[2] / l, s[3] / l, 8, 0) >= 0) covered[t / 3] = 1;
    else { rest.push(t); for (const e of [1, 2]) group[top(T[t + e])] = top(T[t]); }
  }
  // A strip that sticks out here and there is not a collar any more. Only the big parts beside the hood stay, like those of a coat.
  const area = new Float32Array(m.n);
  for (const t of rest) { const [a, b, d] = [T[t] * 3, T[t + 1] * 3, T[t + 2] * 3], u = [0, 1, 2].map((k) => x[b + k] - x[a + k]), v = [0, 1, 2].map((k) => x[d + k] - x[a + k]); area[top(T[t])] += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2; }
  if (covered.includes(1)) for (const t of rest) if (area[top(T[t])] < 40) covered[t / 3] = 1;
  return covered;
}
