/** Finds the cloth that nobody can see, by looking at the whole outfit from all around. Whatever is hidden need not be sent. */
interface Mesh { x: Float32Array; tris: ArrayLike<number> }
export interface Seen extends Mesh { /** 1 for triangles that are not drawn. */ covered: Uint8Array }

const PIXEL = 0.8, W = 260, H = 330, FLOOR = 25, NOTHING = -1e9;
/** Sixteen directions around the body, each from slightly below, level and from above. */
const VIEWS = Array.from({ length: 48 }, (_, i) => {
  const yaw = (Math.floor(i / 3) / 8) * Math.PI, up = [-0.3, 0.08, 0.45][i % 3], c = Math.cos(up), s = Math.sin(up);
  return { right: [Math.cos(yaw), 0, -Math.sin(yaw)], up: [-Math.sin(yaw) * s, c, -Math.cos(yaw) * s], to: [Math.sin(yaw) * c, s, Math.cos(yaw) * c] };
});

/** Every point as pixel position and nearness to the viewer. */
function project(x: Float32Array, v: (typeof VIEWS)[number], out: Float32Array) {
  const [r, u, t] = [v.right, v.up, v.to];
  for (let i = 0; i < x.length; i += 3) {
    out[i] = (x[i] * r[0] + x[i + 2] * r[2]) / PIXEL + W / 2;
    out[i + 1] = (x[i] * u[0] + x[i + 1] * u[1] + x[i + 2] * u[2] + FLOOR) / PIXEL;
    out[i + 2] = x[i] * t[0] + x[i + 1] * t[1] + x[i + 2] * t[2];
  }
}
/** Draws the nearness of the closest surface into `z`. A `solid` only shows its outer side. */
function draw(p: Float32Array, tris: ArrayLike<number>, z: Float32Array, solid: boolean, skip?: Uint8Array) {
  z.fill(NOTHING);
  for (let t = 0; t < tris.length; t += 3) {
    if (skip?.[t / 3]) continue;
    const a = tris[t] * 3, b = tris[t + 1] * 3, c = tris[t + 2] * 3, ax = p[a], ay = p[a + 1], bx = p[b] - ax, by = p[b + 1] - ay, cx = p[c] - ax, cy = p[c + 1] - ay, area = bx * cy - cx * by; if ((solid ? area : Math.abs(area)) < 1e-9) continue;
    const i0 = Math.max(0, Math.ceil(ax + Math.min(0, bx, cx))), i1 = Math.min(W - 1, Math.floor(ax + Math.max(0, bx, cx))), j0 = Math.max(0, Math.ceil(ay + Math.min(0, by, cy))), j1 = Math.min(H - 1, Math.floor(ay + Math.max(0, by, cy)));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = i - ax, y = j - ay, e = (x * cy - cx * y) / area, f = (bx * y - x * by) / area; if (e < -1e-6 || f < -1e-6 || e + f > 1.000001) continue;
      const d = p[a + 2] + (p[b + 2] - p[a + 2]) * e + (p[c + 2] - p[a + 2]) * f, o = i + j * W; if (d > z[o]) z[o] = d;
    }
  }
}
/** Nearness between the pixels, NOTHING at the edge of a piece. */
function at(z: Float32Array, x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y); if (i < 0 || j < 0 || i >= W - 1 || j >= H - 1) return NOTHING;
  const o = i + j * W, a = z[o], b = z[o + 1], c = z[o + W], d = z[o + W + 1]; if (a === NOTHING || b === NOTHING || c === NOTHING || d === NOTHING) return NOTHING;
  const u = x - i, v = y - j; return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}

/**
 * Marks the triangles of every garment that can be seen from anywhere, with a margin of a few centimetres.
 * `worn` goes from the innermost to the outermost garment.
 */
export function inSight(body: Mesh, worn: Seen[]): Uint8Array[] {
  const seen = worn.map((g) => new Uint8Array(g.tris.length / 3)), p = worn.map((g) => new Float32Array(g.x.length)), z = worn.map(() => new Float32Array(W * H)), skin = new Float32Array(W * H), bp = new Float32Array(body.x.length);
  for (const v of VIEWS) {
    project(body.x, v, bp); draw(bp, body.tris, skin, true); worn.forEach((g, i) => { project(g.x, v, p[i]); draw(p[i], g.tris, z[i], false, g.covered); });
    for (let i = 0; i < worn.length; i++) {
      const T = worn[i].tris, q = p[i], s = seen[i];
      for (let t = 0; t < T.length; t += 3) {
        if (s[t / 3]) continue; const a = T[t] * 3, b = T[t + 1] * 3, c = T[t + 2] * 3;
        const ux = (q[b] - q[a]) * PIXEL, uy = (q[b + 1] - q[a + 1]) * PIXEL, uz = q[b + 2] - q[a + 2], wx = (q[c] - q[a]) * PIXEL, wy = (q[c + 1] - q[a + 1]) * PIXEL, wz = q[c + 2] - q[a + 2];
        const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; if (nz * nz < 0.05 * (nx * nx + ny * ny + nz * nz)) continue; // seen from the side it is only a line
        // Hidden means: a garment over it, the body or another part of itself is in front of the middle and of all corners.
        for (let k = 0; k < 4 && !s[t / 3]; k++) {
          const wa = k === 0 ? 0.6 : k === 3 ? 1 / 3 : 0.2, wb = k === 1 ? 0.6 : k === 3 ? 1 / 3 : 0.2, wc = 1 - wa - wb, x = q[a] * wa + q[b] * wb + q[c] * wc, y = q[a + 1] * wa + q[b + 1] * wb + q[c + 1] * wc, d = q[a + 2] * wa + q[b + 2] * wb + q[c + 2] * wc;
          let hidden = at(skin, x, y) > d + 1 || at(z[i], x, y) > d + 1; for (let o = i + 1; o < worn.length && !hidden; o++) hidden = at(z[o], x, y) > d + 0.02;
          if (!hidden) s[t / 3] = 1;
        }
      }
    }
  }
  // Two rows of triangles more, for everything between these directions.
  worn.forEach((g, i) => { const T = g.tris, near = new Uint8Array(g.x.length / 3), s = seen[i]; for (let r = 0; r < 2; r++) { for (let t = 0; t < T.length; t++) if (s[Math.floor(t / 3)]) near[T[t]] = 1; for (let t = 0; t < T.length; t += 3) if (near[T[t]] || near[T[t + 1]] || near[T[t + 2]]) s[t / 3] = 1; } });
  return seen;
}
