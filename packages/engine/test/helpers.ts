import { readFileSync } from 'node:fs';
import { BodySolver, parseBodyAsset, type FitProduct } from '../src/index.ts';

export const asset = parseBodyAsset(readFileSync(new URL('../assets/body.bin', import.meta.url)));
export const solver = new BodySolver(asset);
export const man = solver.solve({ block: 'male', heightCm: 182, weightKg: 78, measurements: { chest: 100, waist: 84, hips: 99 } });
export const woman = solver.solve({ block: 'female', heightCm: 168, weightKg: 60 });

export const TEE: FitProduct = {
  category: 't-shirt', fit: 'regular', fabric: 'jersey', stretchPct: 6,
  sizes: [['S', 50, 69, 44], ['M', 55, 71, 47], ['L', 60, 73, 50], ['XL', 65, 75, 53]].map(([label, chest, length, shoulder]) => ({ label: label as string, garment: { chest: chest as number, length: length as number, shoulder: shoulder as number, sleeve: 21 } })),
};
export const JEANS: FitProduct = {
  category: 'jeans', fit: 'regular', fabric: 'denim', stretchPct: 1,
  sizes: [30, 32, 34, 36].map((w, i) => ({ label: String(w), garment: { waist: 39.5 + i * 2.5, hip: 50.5 + i * 2.5, rise: 27 + i * 0.5, inseam: 81, thigh: 30 + i * 1.3, hem: 19 + i * 0.5 } })),
};

export interface Part { x: Float32Array; tris: Uint32Array; /** 1 for triangles that are not drawn. */ skip?: Uint8Array; /** Draws only cloth that shows its outer side. */ outside?: boolean }
/** Looks at cloth from one direction. Returns for every cm² how near the closest cloth is, in cm, -Infinity where there is none. */
export function look(part: Part, yaw: number, up: number): Float32Array {
  const c = Math.cos(up), v = [Math.sin(yaw) * c, Math.sin(up), Math.cos(yaw) * c], r = [Math.cos(yaw), 0, -Math.sin(yaw)], u = [v[1] * r[2] - v[2] * r[1], v[2] * r[0] - v[0] * r[2], v[0] * r[1] - v[1] * r[0]], W = 200, H = 280, z = new Float32Array(W * H).fill(-Infinity), { x, tris: T } = part;
  const at = (i: number) => { const p = [x[i * 3], x[i * 3 + 1], x[i * 3 + 2]], d = (q: number[]) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; return [d(r) + W / 2, d(u) + 40, d(v)]; };
  for (let t = 0; t < T.length; t += 3) {
    if (part.skip?.[t / 3]) continue; const [a, b, q] = [at(T[t]), at(T[t + 1]), at(T[t + 2])], area = (b[0] - a[0]) * (q[1] - a[1]) - (q[0] - a[0]) * (b[1] - a[1]); if (Math.abs(area) < 1e-6 || (part.outside && area < 0)) continue;
    for (let j = Math.ceil(Math.min(a[1], b[1], q[1])); j <= Math.max(a[1], b[1], q[1]); j++) for (let i = Math.ceil(Math.min(a[0], b[0], q[0])); i <= Math.max(a[0], b[0], q[0]); i++) {
      const e = ((i - a[0]) * (q[1] - a[1]) - (q[0] - a[0]) * (j - a[1])) / area, f = ((b[0] - a[0]) * (j - a[1]) - (i - a[0]) * (b[1] - a[1])) / area;
      if (e >= 0 && f >= 0 && e + f <= 1 && i >= 0 && j >= 0 && i < W && j < H) z[i + j * W] = Math.max(z[i + j * W], a[2] + (b[2] - a[2]) * e + (q[2] - a[2]) * f);
    }
  }
  return z;
}
