/** Hair as layered strand ribbons that start on the scalp, follow a combing direction and fall with gravity. */
import * as THREE from 'three';
import { bodyNormals, grownSdf, neighbours } from '@bodyid/engine/cloth/grow';
import { buildSdf, closestTri, sampleSdf, type Sdf } from '@bodyid/engine/cloth/sdf';
import type { BodyAsset } from '@bodyid/engine/body/asset';
import type { BodyMesh } from '@bodyid/engine/body/model';
import type { HairStyle } from './look-types.ts';

const STYLE: Record<Exclude<HairStyle, 'shaved'>, { n: number; len: number; seg: number; width: number; lift: number; stiff: number; curl: number; spread: number }> = {
  crop: { n: 2100, len: 3, seg: 3, width: 1.5, lift: 0.4, stiff: 0.9, curl: 0, spread: 0.45 },
  short: { n: 1100, len: 7, seg: 6, width: 2, lift: 1.3, stiff: 0.8, curl: 0, spread: 0.22 },
  curly: { n: 1500, len: 6, seg: 12, width: 1.15, lift: 1.7, stiff: 0.88, curl: 0.75, spread: 0.9 },
  bob: { n: 760, len: 27, seg: 18, width: 2.5, lift: 0.8, stiff: 0.3, curl: 0, spread: 0.07 },
  long: { n: 760, len: 47, seg: 24, width: 2.7, lift: 0.8, stiff: 0.25, curl: 0.12, spread: 0.07 },
  bun: { n: 900, len: 15, seg: 9, width: 2.2, lift: 0.22, stiff: 0.95, curl: 0, spread: 0.04 },
};

/** Styles that are long enough to touch the clothes. */
export const REACHES: ReadonlySet<HairStyle> = new Set(['bob', 'long']);
/** A garment as hair feels it: its points, the highest of them, and which ones belong to a hood. */
export interface Cloth { pos: Float32Array; top: number; hood: [from: number, to: number] | null }

const earsOf = new WeakMap<BodyAsset, Uint8Array>();
/** 1 for the points that form the ears. They sit much closer together than those of the head around them, and are the same on every body. */
function ears(asset: BodyAsset): Uint8Array {
  const known = earsOf.get(asset); if (known) return known;
  const { at, nb } = neighbours(asset), P = asset.base, ear = new Uint8Array(asset.verts), o = (asset.joints.length * 2 + asset.extra.indexOf('joint-l-eye')) * 3, eyeY = asset.jointBase[o + 1], eyeZ = asset.jointBase[o + 2], u = (P[asset.landmarks.top * 3 + 1] - eyeY) / 11.6;
  for (let v = 0; v < asset.verts; v++) {
    const x = Math.abs(P[v * 3]) / u, y = (P[v * 3 + 1] - eyeY) / u, z = (P[v * 3 + 2] - eyeZ) / u; if (x < 5 || y < -5 || y > 1.6 || z < -10 || z > -4) continue;
    let edges = 0; for (let e = at[v]; e < at[v + 1]; e++) edges += Math.hypot(P[v * 3] - P[nb[e] * 3], P[v * 3 + 1] - P[nb[e] * 3 + 1], P[v * 3 + 2] - P[nb[e] * 3 + 2]);
    if (edges / (at[v + 1] - at[v]) < 0.6 * u) ear[v] = 1;
  }
  earsOf.set(asset, ear); return ear;
}
/** 0-1 per body vertex: where hair grows. Measured on the head itself, so it follows every head size. */
export function scalpWeight(asset: BodyAsset, b: BodyMesh): Float32Array {
  const w = new Float32Array(b.pos.length / 3), bare = ears(asset), eye = b.joints['joint-l-eye'], top = b.landmarks.top, u = (top[1] - eye[1]) / 11.6, cz = (top[2] + b.joints.head[2]) / 2;
  const sm = (a: number, c: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (c - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < w.length; i++) {
    const x = Math.abs(b.pos[i * 3]) / u, y = (b.pos[i * 3 + 1] - eye[1]) / u, z = (b.pos[i * 3 + 2] - cz) / u;
    if (y < -9 || bare[i]) continue;
    // Hairline height over the eyes: high on the forehead, down in front of the ears, lowest at the nape.
    const front = 6.1 - 0.035 * x * x, line = z > 5.2 ? front : z > 1.6 ? front - (5.2 - z) * (x > 5 ? 1.9 : 0) - (x > 5.6 ? 0.8 : 0) : z > -1.2 ? -0.6 + (z + 1.2) * 0.9 : -5.6 - Math.max(0, 1 - x / 5) * 0.8;
    w[i] = sm(line - 0.6, line + 0.5, y);
  }
  return w;
}

/** One lock of hair: solid in the middle, frayed at the sides, ending in a few pointed tips. */
function strandTexture(): THREE.Texture {
  const W = 128, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d')!; let seed = 11; const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  g.clearRect(0, 0, W, H); g.lineCap = 'round';
  for (let i = 0; i < 520; i++) {
    const u = (r() + r()) / 2, x = 5 + u * (W - 10), mid = 1 - Math.abs(u - 0.5) * 2, len = H * (0.42 + 0.56 * Math.min(1, mid * 1.5) * (0.72 + 0.28 * r())), v = Math.round(118 + 112 * r() * r() + 25 * r()), tip = (Math.round(u * 4) / 4) * (W - 30) + 15;
    g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 1.2 + r() * 2.4; g.beginPath(); g.moveTo(x, -4); g.bezierCurveTo(x + (r() - 0.5) * 5, len * 0.4, x + (r() - 0.5) * 8, len * 0.72, x + (tip - x) * 0.55, len); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.flipY = false; return t;
}
let strands: THREE.Texture | null = null;

export class HairView {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>;
  /** Combed, but not shown yet. */
  private next: THREE.BufferGeometry | null = null;
  private readonly asset: BodyAsset;
  constructor(asset: BodyAsset) {
    this.asset = asset; strands ??= strandTexture();
    const m = new THREE.MeshPhysicalMaterial({ map: strands, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.62, vertexColors: true, specularIntensity: 0.35 });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), m); this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
  }
  // The texture averages about 65 % grey, so the tint is lifted to end up at the chosen colour.
  setColour(hex: string) { this.mesh.material.color.set(hex).multiplyScalar(1.9); }
  /** Head and shoulders with the clothes on them, without hoods. */
  private dressed(b: BodyMesh, skin: Sdf, cloth: Cloth[], yMin: number): { sdf: Sdf; on: (x: number, y: number, z: number) => boolean } {
    const extent = new Float32Array(b.pos.length / 3), s = new Float64Array(4);
    for (const { pos, hood } of cloth) for (let i = 0; i < pos.length / 3; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2]; if (y < yMin + 4 || (hood && i >= hood[0] && i < hood[1])) continue;
      const t = closestTri(skin, x, y, z); if (t < 0) continue; sampleSdf(skin, x, y, z, s);
      for (let e = 0; e < 3; e++) { const v = b.tris[t + e]; extent[v] = Math.max(extent[v], s[0] + 0.2); }
    }
    const sdf = grownSdf(this.asset, b, bodyNormals(b), extent, { yMin });
    return { sdf, on: (x, y, z) => { sampleSdf(sdf, x, y, z, s); const t = s[0] < 0.6 ? closestTri(sdf, x, y, z) : -1; return t >= 0 && extent[b.tris[t]] > 0 && extent[b.tris[t + 1]] > 0 && extent[b.tris[t + 2]] > 0; } };
  }
  /** Combs the hair. It changes at once, or with `later` as soon as `show` is called. */
  build(b: BodyMesh, style: HairStyle, scalp: Float32Array, cloth: Cloth[] = [], later = false) {
    this.mesh.visible = style !== 'shaved'; if (style === 'shaved') return;
    const o = STYLE[style], P = b.pos, T = b.tris, reach = style === 'long' ? 62 : 34, yMin = b.height - reach, skin = buildSdf(P, T, 1, { yMin }), s = new Float64Array(4);
    // Long hair falls over the clothes. A bob ends where it touches them, and so does all hair that hangs into a hood.
    const near = REACHES.has(style) ? cloth.filter((c) => c.top > yMin + 4) : [], clothes = near.length ? this.dressed(b, skin, near, yMin) : null, hood = near.some((c) => c.hood), over = style === 'long' && !hood, sdf = clothes && over ? clothes.sdf : skin, end = clothes && !over ? clothes.on : null;
    // Short and tied hair is trimmed around the ears, everything else falls over them.
    const ear = ears(this.asset), trim = style === 'crop' || style === 'short' || style === 'bun', onEar = (t: number) => t >= 0 && !!(ear[T[t]] || ear[T[t + 1]] || ear[T[t + 2]]);
    let seed = 4242; const r = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    // Triangles of the scalp, weighted by area.
    const list: number[] = [], cum: number[] = []; let total = 0;
    for (let t = 0; t < T.length; t += 3) { const k = (scalp[T[t]] + scalp[T[t + 1]] + scalp[T[t + 2]]) / 3; if (k < 0.45 || (trim && onEar(t))) continue; const [a, c, d] = [T[t] * 3, T[t + 1] * 3, T[t + 2] * 3], u = [0, 1, 2].map((q) => P[c + q] - P[a + q]), v = [0, 1, 2].map((q) => P[d + q] - P[a + q]); total += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]); list.push(t); cum.push(total); }
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
    const top = b.landmarks.top, scale = b.height / 172, crown = [0, top[1] - 1.5, top[2] - 5], knot = [0, top[1] - 3.2 * scale, top[2] - 11.4 * scale], step = (o.len * scale) / o.seg, part = 1.6;
    for (let i = 0; i < o.n; i++) {
      const want = (i + r()) / o.n * total; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < want) lo = m + 1; else hi = m; }
      const t = list[lo]; let a = r(), c = r(); if (a + c > 1) { a = 1 - a; c = 1 - c; }
      const p = [0, 1, 2].map((q) => P[T[t] * 3 + q] * (1 - a - c) + P[T[t + 1] * 3 + q] * a + P[T[t + 2] * 3 + q] * c);
      if (style === 'bun' && p[1] < b.joints['joint-l-eye'][1] + scale && p[2] > (top[2] + b.joints.head[2]) / 2 + 1.4 * scale) continue; // no sideburns, they would be combed across the ear
      sampleSdf(sdf, p[0], p[1], p[2], s); let gl = Math.hypot(s[1], s[2], s[3]) || 1; let n = [s[1] / gl, s[2] / gl, s[3] / gl];
      // Combing direction at the root.
      let d: number[]; const side = p[0] - part > 0 ? 1 : -1, back = (top[2] - p[2]) / 9;
      if (style === 'bun') d = [knot[0] - p[0], knot[1] - p[1], knot[2] - p[2]];
      else if (style === 'bob' || style === 'long') d = p[2] > crown[2] ? [side * 1.1, -0.05, -0.5] : [side * 0.7, -0.3, -0.55 - Math.max(0, back) * 0.7];
      else if (style === 'curly') d = [n[0] + (r() - 0.5) * 0.9, n[1] + 0.2, n[2] + (r() - 0.5) * 0.9];
      else if (style === 'short') { const front = p[2] > crown[2] && n[1] > 0.45; d = front ? [side * -0.35 + 0.55, 0.25, -0.95] : [side * 0.1, -0.9, -0.45]; }
      else { const t = Math.min(1, Math.max(0, (n[1] - 0.25) / 0.5)), m = t * t * (3 - 2 * t); d = [0.2 * m, -0.9 + m, (1 - m) * (n[2] > 0 ? 0.25 : -0.1) + 0.85 * m]; }
      d = d.map((v) => v + (r() - 0.5) * o.spread);
      { const l = Math.hypot(d[0], d[1], d[2]); for (let e = 0; e < 3; e++) p[e] -= (d[e] / l) * (style === 'crop' ? 1.1 : 0.7); } // start a little before the root so partings stay closed
      const layer = 0.12 + r() * o.lift * (style === 'short' ? (n[1] > 0.35 ? 1.25 : 0.32) : 1), len = (0.78 + r() * 0.3) * (style === 'short' ? 0.3 + 0.7 * Math.min(1, Math.max(0, (n[1] - 0.05) / 0.45)) : 1), tone = 0.7 + r() * 0.5, w0 = o.width * (0.7 + r() * 0.6) * scale, phase = r() * 6.28, start = pos.length / 3;
      const cut = style === 'bob' || (hood && style === 'long') ? b.landmarks.nape[1] - 0.5 * scale + (r() - 0.5) * 0.7 - Math.max(0, p[2] - crown[2]) * 0.12 : -Infinity, temple = 6.9 * scale, faceTop = b.joints['joint-l-eye'][1] + 5.4 * scale, faceZ = b.joints['joint-l-eye'][2] - 5 * scale;
      let steps = o.seg, q = p.slice();
      for (let k = 0; k <= steps; k++) {
        const f = k / steps; sampleSdf(sdf, q[0], q[1], q[2], s); gl = Math.hypot(s[1], s[2], s[3]); if (gl > 0.2) n = [s[1] / gl, s[2] / gl, s[3] / gl];
        const off = layer * Math.min(1, f * 3.2 + 0.15); if (s[0] < off && gl > 0.2) for (let e = 0; e < 3; e++) q[e] += n[e] * (off - s[0]);
        const stop = q[1] < cut || (k > 2 && !!end?.(q[0], q[1], q[2])) || (trim && k > 0 && onEar(closestTri(sdf, q[0], q[1], q[2])));
        const dl = Math.hypot(d[0], d[1], d[2]) || 1, dir = d.map((v) => v / dl); let x = [dir[1] * n[2] - dir[2] * n[1], dir[2] * n[0] - dir[0] * n[2], dir[0] * n[1] - dir[1] * n[0]]; const xl = Math.hypot(x[0], x[1], x[2]) || 1; x = x.map((v) => v / xl);
        const wd = w0 * (k === 0 ? 0.8 : 1 - f * 0.25), turn = phase + f * (style === 'curly' ? 15 : 7), sway = o.curl ? Math.sin(turn) * o.curl * Math.min(1, f * 4) : 0, out = style === 'curly' ? Math.cos(turn) * o.curl * Math.min(1, f * 4) : 0;
        for (const g of [-1, 1]) { pos.push(q[0] + x[0] * (g * wd * 0.5 + sway) + n[0] * out, q[1] + x[1] * (g * wd * 0.5 + sway) + n[1] * out, q[2] + x[2] * (g * wd * 0.5 + sway) + n[2] * out); const nx = n.map((v, e) => v + x[e] * g * 0.35), nl = Math.hypot(nx[0], nx[1], nx[2]); nor.push(nx[0] / nl, nx[1] / nl, nx[2] / nl); uv.push(g * 0.5 + 0.5, f * 0.98 + 0.01); const c2 = tone * (0.55 + 0.45 * Math.min(1, f * 2.2 + layer * 0.35)); col.push(c2, c2, c2); }
        if (stop) { steps = k; for (let e = 0; e <= k; e++) for (const g of [0, 1]) uv[(start + e * 2 + g) * 2 + 1] = (e / k) * 0.86 + 0.01; }
        if (k === steps) break;
        // Hair is held up by the head; past its widest point it simply falls. In front it is combed past the temples first, which keeps the face free.
        const parted = style === 'bob' || style === 'long', held = parted && q[2] > faceZ && Math.abs(q[0]) < temple;
        const fall = style === 'crop' || style === 'bun' || held ? 0 : (1 - o.stiff) * (n[1] < 0.25 ? 1.6 : 0.5); d = [dir[0] * (1 - fall * 0.5), dir[1] - fall, dir[2] * (1 - fall * 0.5)];
        if (style === 'bun') { d = [knot[0] - q[0], knot[1] - q[1], knot[2] - q[2]]; const dk = Math.hypot(d[0], d[1], d[2]); if (dk < step) { q = knot.slice(); continue; } }
        if (gl > 0.2 && s[0] < layer + 0.6) { const dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; if (dn < 0 || style === 'bun' || style === 'short') for (let e = 0; e < 3; e++) d[e] -= n[e] * dn * (style === 'short' && dn > 0 ? 0.35 : 1); }
        if (style === 'long' && q[1] < b.landmarks.nape[1] + 4) {
          // Below the jaw, long hair is gathered behind the shoulders instead of spreading over them like a cape.
          const tx = Math.max(-9.5, Math.min(9.5, q[0])), tz = b.landmarks.nape[2] - 1.5 - 2.5 * Math.min(1, (b.landmarks.nape[1] + 4 - q[1]) / 14); d[0] += (tx - q[0]) * 0.16; d[2] += (tz - q[2]) * 0.22;
        }
        if (held) {
          d = [side, 0, -0.45]; if (gl > 0.2) { const dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2], away = Math.max(0, s[0] - layer) * 0.5; for (let e = 0; e < 3; e++) d[e] -= n[e] * (dn + away); } // lies on the head
          if (q[1] < faceTop) d[1] = Math.max(d[1], -0.1);
        }
        else if (parted && q[1] < faceTop && q[2] > faceZ) { d[0] = Math.sign(q[0]) * Math.max(0.12, d[0] * Math.sign(q[0])); d[2] = Math.min(d[2], -0.18); } // frames the face, never crosses it
        const ln = Math.hypot(d[0], d[1], d[2]) || 1; for (let e = 0; e < 3; e++) q[e] += (d[e] / ln) * step * len;
      }
      for (let k = 0; k < steps; k++) { const v = start + k * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    }
    if (style === 'bun') { // the knot itself
      const R = 3.6 * scale, c = [knot[0], knot[1], knot[2] - 1.4 * scale];
      for (let i = 0; i < 160; i++) { const ax = [r() - 0.5, r() - 0.5, r() - 0.5], al = Math.hypot(...ax), A = ax.map((v) => v / al), h = Math.abs(A[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]; let u = [A[1] * h[2] - A[2] * h[1], A[2] * h[0] - A[0] * h[2], A[0] * h[1] - A[1] * h[0]]; const ul = Math.hypot(...u); u = u.map((v) => v / ul); const v = [A[1] * u[2] - A[2] * u[1], A[2] * u[0] - A[0] * u[2], A[0] * u[1] - A[1] * u[0]], from = r() * 6.28, start = pos.length / 3, tone = 0.6 + r() * 0.5, rr = R * (0.9 + r() * 0.14);
        for (let k = 0; k <= 7; k++) { const th = from + k * 0.42, n = u.map((q, e) => q * Math.cos(th) + v[e] * Math.sin(th)); for (const g of [-1, 1]) { pos.push(...n.map((q, e) => c[e] + q * rr * (e === 1 ? 0.86 : 1) + A[e] * g * 0.7)); nor.push(...n); uv.push(g * 0.5 + 0.5, (k / 7) * 0.8 + 0.02); col.push(tone, tone, tone); } if (k < 7) { const q = start + k * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); } } }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
    this.next?.dispose(); this.next = g; if (!later) this.show();
  }
  show() { if (this.next) { this.mesh.geometry.dispose(); this.mesh.geometry = this.next; this.next = null; } }
}
