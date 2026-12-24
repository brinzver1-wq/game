/** A body grown by the clothes on it, so that whatever comes next lies on top: the next garment, or long hair. */
import type { BodyAsset } from '../body/asset.ts';
import type { BodyMesh } from '../body/model.ts';
import { buildSdf, type Sdf } from './sdf.ts';

/** Neighbour lists of the body mesh, shared by every call. */
const adjacency = new WeakMap<BodyAsset, { at: Uint32Array; nb: Uint32Array }>();
export function neighbours(asset: BodyAsset) {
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

/** Which way is out at every body vertex. */
export function bodyNormals(b: BodyMesh): Float32Array {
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

/**
 * `extent` says how far the clothes reach from every body vertex, in cm. Around them the surface slopes down softly.
 * Nowhere does the body grow by more than `most`. `yMin` leaves out everything below that height.
 */
export function grownSdf(asset: BodyAsset, b: BodyMesh, normals: Float32Array, extent: Float32Array, { most, yMin }: { most?: Float32Array; yMin?: number } = {}): Sdf {
  const { at, nb } = neighbours(asset), e = extent.slice();
  for (let r = 0; r < 4; r++) {
    const o = e.slice();
    for (let v = 0; v < asset.verts; v++) { let s = 0; for (let q = at[v]; q < at[v + 1]; q++) s += o[nb[q]]; e[v] = Math.max(extent[v], Math.min(most?.[v] ?? Infinity, (s / (at[v + 1] - at[v])) * 0.96)); }
  }
  const p = b.pos.slice();
  for (let v = 0; v < asset.verts; v++) if (e[v] > 0.02) for (let a = 0; a < 3; a++) p[v * 3 + a] += normals[v * 3 + a] * (e[v] + 0.15);
  return buildSdf(p, b.tris, 1, { yMin, overlaps: true });
}
