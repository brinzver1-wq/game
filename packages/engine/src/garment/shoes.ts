/** Shoes built around the avatar's own feet: stacked horizontal outlines, offset outwards, plus a sole. */
import type { BodyMesh } from '../body/model.ts';
import { lerp, smoothstep, type V2, type V3 } from '../math.ts';

export interface ShoeSpec {
  style: 'sneaker' | 'runner' | 'boot' | 'loafer';
  /** Sole thickness in cm. Lifts the whole avatar. */
  sole?: number;
  /** Height of the shaft at the ankle in cm. */
  shaft?: number;
}
export type ShoePart = 'upper' | 'sole' | 'accent' | 'laces';
export interface ShoeMesh {
  pos: Float32Array;
  tris: Uint32Array;
  /** Index ranges (in triangles) per part. */
  parts: { part: ShoePart; from: number; count: number }[];
  /** Closed outer shell, used as a collider for trouser hems. */
  shell: { pos: Float32Array; tris: Uint32Array };
  sole: number;
}

const DEFAULTS: Record<ShoeSpec['style'], { sole: number; shaft: number; room: number }> = {
  sneaker: { sole: 2.6, shaft: 8.4, room: 0.75 }, runner: { sole: 3.4, shaft: 7.8, room: 0.8 }, boot: { sole: 2.8, shaft: 15.5, room: 0.8 }, loafer: { sole: 1.8, shaft: 6, room: 0.5 },
};
const AROUND = 56;
const lerpAt = (at: (lv: number, j: number, k: number) => V3, lv: number, j: number, k: number): V3 => { const i = Math.floor(j), f = j - i, a = at(lv, i, k), b = at(lv, i + 1, k); return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)]; };

export function buildShoes(b: BodyMesh, spec: ShoeSpec): ShoeMesh {
  const d = DEFAULTS[spec.style], sole = spec.sole ?? d.sole, shaft = spec.shaft ?? d.shaft, room = d.room;
  const P = b.pos, J = b.joints, ankle = J.foot_l, ball = J.ball_l;
  const ax = ball[0] - ankle[0], az = ball[2] - ankle[2], al = Math.hypot(ax, az), dir: V2 = [ax / al, az / al];
  // Work in the foot's own frame: s runs from heel to toe, w across the foot.
  const toS = (x: number, z: number): V2 => [(x - ankle[0]) * dir[0] + (z - ankle[2]) * dir[1], (x - ankle[0]) * dir[1] - (z - ankle[2]) * dir[0]];
  const toW = (s: number, w: number): V2 => [ankle[0] + s * dir[0] + w * dir[1], ankle[2] + s * dir[1] - w * dir[0]];
  const edges: number[] = [];
  for (let t = 0; t < b.tris.length; t += 3) for (let e = 0; e < 3; e++) {
    const i = b.tris[t + e] * 3, j = b.tris[t + ((e + 1) % 3)] * 3;
    if (i < j && P[i] > 0.5 && P[i + 1] < shaft + 7 && P[j + 1] < shaft + 9) edges.push(i, j);
  }
  const tiltAt = (y: number) => 0.2 * smoothstep(2.5, 7.5, y) * (spec.style === 'boot' ? 0.25 : 1);
  /** Outline of the foot on a slightly tilted plane, as a smooth convex curve from heel to toe and back. */
  const outline = (y: number, off: number): V2[] | null => {
    const k = tiltAt(y), pts: V2[] = [];
    for (let e = 0; e < edges.length; e += 2) {
      const i = edges[e], j = edges[e + 1], a = toS(P[i], P[i + 2]), c = toS(P[j], P[j + 2]);
      const fa = P[i + 1] - y - k * a[0], fc = P[j + 1] - y - k * c[0];
      if (fa > 0 === fc > 0) continue;
      const t = fa / (fa - fc); pts.push([lerp(a[0], c[0], t), lerp(a[1], c[1], t)]);
    }
    if (pts.length < 3) return null;
    const ring: V2[] = [];
    for (let i = 0; i < 160; i++) {
      const th = Math.PI + (i / 160) * Math.PI * 2, n: V2 = [Math.cos(th), Math.sin(th)];
      let best = pts[0], h = -Infinity;
      for (const p of pts) { const q = p[0] * n[0] + p[1] * n[1]; if (q > h) { h = q; best = p; } }
      ring.push([best[0] + n[0] * off, best[1] + n[1] * off]);
    }
    // Resample both sides separately so that heel and toe line up between levels.
    let toe = 0; ring.forEach((p, i) => { if (p[0] > ring[toe][0]) toe = i; });
    const half = (from: number, to: number) => {
      const seg = ring.slice(from, to + 1); if (to === 160) seg.push(ring[0]);
      const len = [0]; for (let i = 1; i < seg.length; i++) len.push(len[i - 1] + Math.hypot(seg[i][0] - seg[i - 1][0], seg[i][1] - seg[i - 1][1]));
      const out: V2[] = []; let q = 0;
      for (let i = 0; i < AROUND / 2; i++) { const L = (len[len.length - 1] * i) / (AROUND / 2); while (q < len.length - 2 && len[q + 1] < L) q++; const t = (L - len[q]) / (len[q + 1] - len[q] || 1); out.push([lerp(seg[q][0], seg[q + 1][0], t), lerp(seg[q][1], seg[q + 1][1], t)]); }
      return out;
    };
    return [...half(0, toe), ...half(toe, 160)];
  };
  /** Rounds off the corners of the foot outline, so the sole gets the smooth curve of a shoe last. */
  const rounded = (r: V2[], times = 10): V2[] => { let o = r; for (let q = 0; q < times; q++) o = o.map((p, j): V2 => { const a = o[(j + AROUND - 1) % AROUND], c = o[(j + 1) % AROUND]; return [p[0] * 0.5 + (a[0] + c[0]) * 0.25, p[1] * 0.5 + (a[1] + c[1]) * 0.25]; }); return o; };
  const base = rounded(outline(1.1, room + 0.18)!), toeS = Math.max(...base.map((p) => p[0])), heelS = Math.min(...base.map((p) => p[0]));
  const spring = (s: number) => 1.1 * smoothstep(0.66, 1.08, (s - heelS) / (toeS - heelS)) ** 1.6;
  const rows: { ring: V2[]; y: (s: number) => number }[] = [];
  const N = spec.style === 'boot' ? 26 : 20;
  for (let i = 0; i <= N; i++) {
    const y = lerp(0.3, shaft, i / N), ring = outline(Math.max(0.9, y), room * (y > 6 ? lerp(1, 1.15, smoothstep(6, 12, y)) : 1));
    if (!ring) break;
    const k = tiltAt(y), lift = room * smoothstep(0.4, 2.4, y);
    rows.push({ ring: i < 4 ? rounded(ring, 10 - i * 2) : ring, y: (s) => y + lift + k * s });
  }
  let grid: V3[][] = rows.map((r) => r.ring.map(([s, w]): V3 => [s, r.y(s), w]));
  // Relax the shell so that toes and tendons do not print through.
  for (let it = 0; it < 14; it++) grid = grid.map((row, i) => row.map((p, j) => {
    if (i === 0) return p;
    const l = row[(j + AROUND - 1) % AROUND], r = row[(j + 1) % AROUND], u = grid[i - 1][j], o = i < grid.length - 1 ? grid[i + 1][j] : null;
    return [0, 1, 2].map((a) => p[a] * 0.5 + (o ? (l[a] + r[a] + u[a] + o[a]) / 4 : (l[a] + r[a]) / 2) * 0.5) as V3;
  }));
  const pos: number[] = [], tris: number[] = [], parts: ShoeMesh['parts'] = [];
  const put = ([s, y, w]: V3) => { const [x, z] = toW(s, w); pos.push(x, y + spring(s), z); return pos.length / 3 - 1; };
  const ringIds = (r: V3[]) => r.map(put);
  const band = (a: number[], c: number[]) => { for (let j = 0; j < AROUND; j++) { const k = (j + 1) % AROUND; tris.push(a[j], c[j], a[k], a[k], c[j], c[k]); } };
  const part = (name: ShoePart, fn: () => void) => { const from = tris.length / 3; fn(); parts.push({ part: name, from, count: tris.length / 3 - from }); };
  const ids: number[][] = [];
  part('upper', () => {
    for (const r of grid) ids.push(ringIds(r));
    for (let i = 1; i < ids.length; i++) band(ids[i - 1], ids[i]);
    // Rolled collar: the edge turns inwards so the shoe has visible thickness.
    const top = grid[grid.length - 1], c = top.reduce((s, p) => [s[0] + p[0] / AROUND, 0, s[2] + p[2] / AROUND] as V3, [0, 0, 0] as V3);
    const inner = (k: number, dy: number) => ringIds(top.map((p): V3 => { const l = Math.hypot(p[0] - c[0], p[2] - c[2]) || 1; return [p[0] - ((p[0] - c[0]) / l) * k, p[1] + dy, p[2] - ((p[2] - c[2]) / l) * k]; }));
    const r1 = inner(0.25, 0.18), r2 = inner(0.6, 0.05), r3 = inner(0.7, -1.2);
    band(ids[ids.length - 1], r1); band(r1, r2); band(r2, r3);
  });
  // Outline of the foot at height y, k cm further out.
  const out = (k: number, y: number): V3[] => base.map(([s, w], j) => { const a = base[(j + AROUND - 1) % AROUND], c = base[(j + 1) % AROUND], tx = c[0] - a[0], tw = c[1] - a[1], l = Math.hypot(tx, tw) || 1; return [s + (tw / l) * k, y, w - (tx / l) * k]; });
  const sg = (() => { const o = out(1, 0), i = out(0, 0); return Math.max(...o.map((p) => p[0])) > Math.max(...i.map((p) => p[0])) ? 1 : -1; })();
  const runner = spec.style === 'runner', heeled = spec.style === 'loafer' || spec.style === 'boot';
  // Dress shoes have a thin welt and a separate heel, sneakers a cup that wraps the foot.
  const prof: [number, number][] = spec.style === 'loafer' ? [[-0.1, 0.3], [0.34, 0.25], [0.4, 0.05], [0.4, -0.3], [0.3, -sole * 0.6], [0.2, -sole]]
    : heeled ? [[-0.1, 0.9], [0.5, 0.8], [0.6, 0.5], [0.6, -0.4], [0.45, -sole * 0.7], [0.35, -sole]]
    : [[-0.1, 1.4], [0.28, 1.3], [0.42, 0.95], [runner ? 0.95 : 0.5, -sole * 0.35], [runner ? 0.8 : 0.5, -sole * 0.75], [0.25, -sole]];
  part('sole', () => {
    const length = toeS - heelS, arch = (s: number, y: number) => { const t = (s - heelS) / length; return heeled && y < -0.35 ? Math.min(0, y + 0.55) * -(smoothstep(0.29, 0.33, t) * (1 - 0.55 * smoothstep(0.5, 0.66, t))) : 0; };
    const rings = prof.map(([k, y]) => ringIds(out(k * sg, y).map(([s, q, w]): V3 => [s, q + arch(s, y), w])));
    for (let i = 1; i < rings.length; i++) band(rings[i], rings[i - 1]);
    const mid = base.reduce((m, p) => [m[0] + p[0] / AROUND, m[1] + p[1] / AROUND] as V2, [0, 0] as V2), c = put([mid[0], -sole, mid[1]]), last = rings[rings.length - 1];
    for (let j = 0; j < AROUND; j++) tris.push(c, last[j], last[(j + 1) % AROUND]);
  });
  const laced = spec.style === 'sneaker' || spec.style === 'runner', ridge = AROUND / 2, eyelets = Math.round(grid.length * 0.42);
  if (laced) part('laces', () => {
    // Laces cross the instep between two rows of eyelets that follow the front ridge of the shell.
    const from = eyelets, to = grid.length - 2, n = 6;
    for (let q = 0; q < n; q++) {
      const lv = lerp(from, to, q / (n - 1)), i = Math.min(grid.length - 2, Math.floor(lv)), f = lv - i, line: V3[] = [];
      for (let a = -3; a <= 3; a++) { const j = (ridge + a + AROUND) % AROUND, p = grid[i][j], u = grid[i + 1][j]; line.push([lerp(p[0], u[0], f) + 0.12, lerp(p[1], u[1], f) + 0.22 + 0.1 * (1 - Math.abs(a) / 3), lerp(p[2], u[2], f)]); }
      const tube = line.map((p) => [0, 1, 2, 3, 4].map((m) => { const th = (m / 5) * Math.PI * 2; return put([p[0] + Math.cos(th) * 0.3, p[1] + Math.sin(th) * 0.17, p[2]]); }));
      for (let i2 = 1; i2 < tube.length; i2++) for (let m = 0; m < 5; m++) { const a = tube[i2 - 1], c = tube[i2], k = (m + 1) % 5; tris.push(a[m], a[k], c[m], a[k], c[k], c[m]); }
    }
  });
  if (spec.style === 'loafer') part('accent', () => {
    const ridge = AROUND / 2, last = grid.length - 1, at = (lv: number, j: number, k: number): V3 => {
      const i = Math.min(last - 1, Math.floor(lv)), f = lv - i, q = (jj: number, a: number) => lerp(grid[i][(jj + AROUND) % AROUND][a], grid[i + 1][(jj + AROUND) % AROUND][a], f), p: V3 = [q(j, 0), q(j, 1), q(j, 2)];
      const u: V3 = [q(j + 1, 0) - q(j - 1, 0), q(j + 1, 1) - q(j - 1, 1), q(j + 1, 2) - q(j - 1, 2)], up = grid[i + 1][(j + AROUND) % AROUND], lo = grid[i][(j + AROUND) % AROUND], v: V3 = [up[0] - lo[0], up[1] - lo[1], up[2] - lo[2]];
      const n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1, s = n[1] * 2 + (p[0] - (heelS + toeS) / 2) * n[0] + p[2] * n[2] > 0 ? 1 : -1; return [p[0] + (n[0] / l) * k * s, p[1] + (n[1] / l) * k * s, p[2] + (n[2] / l) * k * s];
    };
    // Raised seam around the top of the toe.
    const seam: V3[] = []; for (let j = ridge - 15; j <= ridge + 15; j += 0.5) seam.push(lerpAt(at, last * (0.42 + 0.0007 * (j - ridge) ** 2), j, 0.05));
    let prev: number[] | null = null; for (const p of seam) { const r = [0, 1, 2, 3, 4, 5].map((m) => { const th = (m / 6) * Math.PI * 2; return put([p[0] + Math.cos(th) * 0.13, p[1] + Math.sin(th) * 0.16, p[2] + Math.sin(th) * 0.05]); }); if (prev) for (let m = 0; m < 6; m++) { const k = (m + 1) % 6; tris.push(prev[m], prev[k], r[m], prev[k], r[k], r[m]); } prev = r; }
    // The strap across the instep, with the slot that gives the penny loafer its name.
    const a0 = last * 0.66, a1 = last * 0.9, cols: number[][] = []; for (let j = ridge - 13; j <= ridge + 13; j++) { const mid = Math.abs(j - ridge), k = 0.2; cols.push([[a0, 0], [a0 + 0.2, k], [lerp(a0, a1, 0.38), k + 0.04], [lerp(a0, a1, 0.5), mid < 3 ? 0.02 : k + 0.05], [lerp(a0, a1, 0.62), k + 0.04], [a1 - 0.2, k], [a1, 0]].map(([lv, o]) => put(at(lv, j, o)))); }
    for (let c = 1; c < cols.length; c++) for (let m = 1; m < 7; m++) { const p = cols[c - 1], q = cols[c]; tris.push(p[m - 1], q[m - 1], p[m], q[m - 1], q[m], p[m]); }
  });
  // Mirror to the right foot.
  const n = pos.length / 3, all = new Float32Array(n * 6); all.set(pos);
  for (let i = 0; i < n; i++) { all[(n + i) * 3] = -pos[i * 3]; all[(n + i) * 3 + 1] = pos[i * 3 + 1]; all[(n + i) * 3 + 2] = pos[i * 3 + 2]; }
  const T: number[] = [], groups: ShoeMesh['parts'] = [];
  for (const g of parts) {
    const from = T.length / 3;
    for (let t = g.from * 3; t < (g.from + g.count) * 3; t += 3) { T.push(tris[t], tris[t + 1], tris[t + 2]); T.push(n + tris[t], n + tris[t + 2], n + tris[t + 1]); }
    groups.push({ part: g.part, from, count: T.length / 3 - from });
  }
  // Closed shell: sole and upper with a lid on both ends, raised by the height of the laces so that no trouser leg sinks into them.
  const laces = (i: number, j: number) => (laced ? 0.55 * smoothstep(eyelets - 2, eyelets, i) * (1 - smoothstep(3, 6, Math.abs(j - ridge))) : 0);
  const edge = prof[1][1] + 0.2, above = grid.findIndex((row) => row.every((p) => p[1] > edge)), soles = prof.slice(1).reverse().map(([k, y]) => out(k * sg, y)), lay = [...soles, ...grid.slice(above)];
  const sp: number[] = [], st: number[] = [];
  for (const side of [1, -1]) {
    const start = sp.length / 3, vid = (i: number, j: number) => start + i * AROUND + (j % AROUND);
    lay.forEach((r, i) => r.forEach(([s, y, w], j) => { const [x, z] = toW(s, w); sp.push(x * side, y + spring(s) + laces(i - soles.length + above, j), z); }));
    const c0 = sp.length / 3; for (const r of [lay[0], lay[lay.length - 1]]) { const m = r.reduce((q, p) => [q[0] + p[0] / AROUND, q[1] + p[1] / AROUND, q[2] + p[2] / AROUND] as V3, [0, 0, 0] as V3), [x, z] = toW(m[0], m[2]); sp.push(x * side, m[1], z); }
    for (let i = 1; i < lay.length; i++) for (let j = 0; j < AROUND; j++) st.push(vid(i - 1, j), vid(i, j), vid(i - 1, j + 1), vid(i - 1, j + 1), vid(i, j), vid(i, j + 1));
    for (let j = 0; j < AROUND; j++) { st.push(c0, vid(0, j), vid(0, j + 1)); st.push(c0 + 1, vid(lay.length - 1, j + 1), vid(lay.length - 1, j)); }
  }
  return { pos: all, tris: Uint32Array.from(T), parts: groups, shell: { pos: Float32Array.from(sp), tris: Uint32Array.from(st) }, sole };
}
