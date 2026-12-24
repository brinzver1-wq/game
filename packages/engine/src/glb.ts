/**
 * Reads and writes GLB (binary glTF 2.0), the format BODY ID stores try-on results in. Files open in any glTF viewer.
 * Positions are quantised to 16 bit (KHR_mesh_quantization). Units on disk are metres, in memory centimetres.
 */
import type { BodyAsset } from './body/asset.ts';
import type { BodyMesh } from './body/model.ts';
import type { Dressed } from './dress.ts';
import type { PanelInfo } from './garment/pattern.ts';

export interface GlbMesh {
  name: string;
  /** cm */
  pos: Float32Array;
  normal: Float32Array;
  uv?: Float32Array;
  /** Four bytes per vertex: stretch, distance from skin, two spare. See `packFit`. */
  fit?: Uint8Array;
  index: Uint32Array;
  color?: [number, number, number];
  roughness?: number;
  doubleSided?: boolean;
  extras?: Record<string, unknown>;
}

export function writeGlb(meshes: GlbMesh[], extras: Record<string, unknown> = {}): Uint8Array {
  const chunks: Uint8Array[] = [], views: object[] = [], accessors: object[] = [];
  let size = 0;
  const add = (a: ArrayBufferView, target: number, stride?: number) => {
    const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), pad = (4 - (b.length % 4)) % 4;
    views.push({ buffer: 0, byteOffset: size, byteLength: b.length, target, ...(stride ? { byteStride: stride } : {}) });
    chunks.push(b, new Uint8Array(pad)); size += b.length + pad;
    return views.length - 1;
  };
  const acc = (o: object) => { accessors.push(o); return accessors.length - 1; };
  const nodes: object[] = [], gm: object[] = [], materials: object[] = [];
  for (const m of meshes) {
    const n = m.pos.length / 3, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < m.pos.length; i++) { const a = i % 3; if (m.pos[i] < lo[a]) lo[a] = m.pos[i]; if (m.pos[i] > hi[a]) hi[a] = m.pos[i]; }
    const mid = lo.map((v, a) => (v + hi[a]) / 2), half = Math.max(1e-3, ...lo.map((v, a) => (hi[a] - v) / 2));
    const q = new Int16Array(n * 4), nn = new Int8Array(n * 4), qlo = [32767, 32767, 32767], qhi = [-32767, -32767, -32767];
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) {
      const v = Math.round(((m.pos[i * 3 + a] - mid[a]) / half) * 32767); q[i * 4 + a] = v; qlo[a] = Math.min(qlo[a], v); qhi[a] = Math.max(qhi[a], v);
      nn[i * 4 + a] = Math.round(m.normal[i * 3 + a] * 127);
    }
    const attributes: Record<string, number> = {
      POSITION: acc({ bufferView: add(q, 34962, 8), componentType: 5122, normalized: true, count: n, type: 'VEC3', min: qlo.map((v) => v / 32767), max: qhi.map((v) => v / 32767) }),
      NORMAL: acc({ bufferView: add(nn, 34962, 4), componentType: 5120, normalized: true, count: n, type: 'VEC3' }),
    };
    if (m.uv) attributes.TEXCOORD_0 = acc({ bufferView: add(m.uv, 34962), componentType: 5126, count: n, type: 'VEC2' });
    if (m.fit) attributes._FIT = acc({ bufferView: add(m.fit, 34962), componentType: 5121, normalized: true, count: n, type: 'VEC4' });
    const idx = n < 65535 ? Uint16Array.from(m.index) : m.index;
    const indices = acc({ bufferView: add(idx, 34963), componentType: n < 65535 ? 5123 : 5125, count: idx.length, type: 'SCALAR' });
    materials.push({ name: m.name, doubleSided: m.doubleSided ?? true, pbrMetallicRoughness: { baseColorFactor: [...(m.color ?? [0.7, 0.7, 0.7]), 1], metallicFactor: 0, roughnessFactor: m.roughness ?? 0.9 } });
    gm.push({ name: m.name, primitives: [{ attributes, indices, material: materials.length - 1 }] });
    nodes.push({ name: m.name, mesh: gm.length - 1, translation: mid.map((v) => v / 100), scale: [half / 100, half / 100, half / 100], ...(m.extras ? { extras: m.extras } : {}) });
  }
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0', generator: 'BODY ID' }, extensionsUsed: ['KHR_mesh_quantization'], extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0, scenes: [{ nodes: nodes.map((_, i) => i), extras }], nodes, meshes: gm, materials, accessors, bufferViews: views, buffers: [{ byteLength: size }],
  }));
  const jl = Math.ceil(json.length / 4) * 4, out = new Uint8Array(12 + 8 + jl + 8 + size), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); out.fill(0x20, 20, 20 + jl); out.set(json, 20);
  dv.setUint32(20 + jl, size, true); dv.setUint32(24 + jl, 0x004e4942, true);
  let o = 28 + jl; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** Reads files written by `writeGlb`. Not a general glTF loader. */
export function readGlb(input: ArrayBuffer | Uint8Array): { meshes: GlbMesh[]; extras: Record<string, unknown> } {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input), dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a GLB file');
  const jl = dv.getUint32(12, true), j = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jl))), bin = b.slice(28 + jl).buffer;
  const view = (i: number) => { const a = j.accessors[i]; return { a, at: j.bufferViews[a.bufferView].byteOffset as number }; };
  const meshes = j.nodes.map((node: { name: string; mesh: number; translation: number[]; scale: number[]; extras?: Record<string, unknown> }): GlbMesh => {
    const prim = j.meshes[node.mesh].primitives[0], P = view(prim.attributes.POSITION), n = P.a.count as number, q = new Int16Array(bin, P.at, n * 4), k = (node.scale[0] * 100) / 32767;
    const pos = new Float32Array(n * 3), normal = new Float32Array(n * 3), N = new Int8Array(bin, view(prim.attributes.NORMAL).at, n * 4);
    for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) { pos[i * 3 + a] = q[i * 4 + a] * k + node.translation[a] * 100; normal[i * 3 + a] = N[i * 4 + a] / 127; }
    const I = view(prim.indices), m = j.materials[prim.material].pbrMetallicRoughness;
    return {
      name: node.name, pos, normal, extras: node.extras, color: m.baseColorFactor.slice(0, 3), roughness: m.roughnessFactor,
      uv: prim.attributes.TEXCOORD_0 === undefined ? undefined : new Float32Array(bin, view(prim.attributes.TEXCOORD_0).at, n * 2),
      fit: prim.attributes._FIT === undefined ? undefined : new Uint8Array(bin, view(prim.attributes._FIT).at, n * 4),
      index: Uint32Array.from(I.a.componentType === 5123 ? new Uint16Array(bin, I.at, I.a.count) : new Uint32Array(bin, I.at, I.a.count)),
    };
  });
  return { meshes, extras: j.scenes[0].extras ?? {} };
}

/** Smooth normals computed on shared points, then handed to every vertex that sits on one. */
export function smoothNormals(p: Float32Array, tri: ArrayLike<number>): Float32Array {
  const n = new Float32Array(p.length);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (const i of [a, b, c]) { n[i] += x; n[i + 1] += y; n[i + 2] += z; }
  }
  for (let i = 0; i < n.length; i += 3) { const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l; }
  return n;
}
const rgb = (hex: string): [number, number, number] => { const v = parseInt(hex.slice(1), 16); return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255].map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)) as [number, number, number]; };

/** Fit channels: stretch 0-15 % and distance 0-8 cm, each in one byte. */
export const packFit = (strain: number, gap: number): [number, number] => [Math.max(0, Math.min(255, Math.round((strain / 0.15) * 255))), Math.max(0, Math.min(255, Math.round((gap / 8) * 255)))];

export interface GarmentExtras { panels: PanelInfo[] }
export interface LookExtras { version: 1; sole: number; hidden: string }

/** Everything the viewer needs to show a finished try-on, without the body itself: the app already has that. */
export function encodeDressed(d: Dressed, colours: Record<string, string>): Uint8Array {
  const meshes: GlbMesh[] = d.garments.map((g) => {
    const m = g.mesh, pn = smoothNormals(g.x, m.tris), pos = new Float32Array(m.rn * 3), normal = new Float32Array(m.rn * 3), fit = new Uint8Array(m.rn * 4);
    for (let i = 0; i < m.rn; i++) {
      const p = m.particle[i], [s, q] = packFit(g.strain[p], g.gap[p]);
      for (let a = 0; a < 3; a++) { pos[i * 3 + a] = g.x[p * 3 + a]; normal[i * 3 + a] = pn[p * 3 + a]; }
      fit[i * 4] = s; fit[i * 4 + 1] = q; fit[i * 4 + 2] = m.panel[i];
    }
    const round = (v: number) => Math.round(v * 100) / 100;
    return { name: g.id, pos, normal, uv: m.uv, fit, index: m.rtris.filter((_, i) => !g.covered[Math.floor(i / 3)]), color: rgb(colours[g.id] ?? '#999999'), extras: { panels: m.panels.map((p) => ({ ...p, edges: p.edges.map((e) => ({ seam: e.seam, pts: e.pts.map(([x, y]) => [round(x), round(y)]) })) })) } };
  });
  if (d.shoes) for (const p of d.shoes.parts) {
    const tri = d.shoes.tris.slice(p.from * 3, (p.from + p.count) * 3), used = new Map<number, number>(), index = Uint32Array.from(tri, (v) => { if (!used.has(v)) used.set(v, used.size); return used.get(v)!; });
    const pos = new Float32Array(used.size * 3); used.forEach((to, from) => { for (let a = 0; a < 3; a++) pos[to * 3 + a] = d.shoes!.pos[from * 3 + a]; });
    meshes.push({ name: `shoes:${p.part}`, pos, normal: smoothNormals(pos, index), index, color: rgb(colours[`shoes:${p.part}`] ?? '#eeeeee') });
  }
  const bits = new Uint8Array(Math.ceil(d.hidden.length / 8)); d.hidden.forEach((h, i) => { if (h) bits[i >> 3] |= 1 << (i & 7); });
  let bin = ''; for (const b of bits) bin += String.fromCharCode(b);
  return writeGlb(meshes, { version: 1, sole: d.shoes?.sole ?? 0, hidden: btoa(bin) } satisfies LookExtras);
}
export function decodeHidden(b64: string, verts: number): Uint8Array {
  const s = atob(b64), out = new Uint8Array(verts);
  for (let i = 0; i < verts; i++) out[i] = (s.charCodeAt(i >> 3) >> (i & 7)) & 1;
  return out;
}

/** The avatar as a standard 3D file, for data export. */
export function bodyGlb(asset: BodyAsset, b: BodyMesh, skin: string): Uint8Array {
  const { render } = asset, n = smoothNormals(b.pos, b.tris), pos = new Float32Array(render.n * 3), normal = new Float32Array(render.n * 3);
  for (let i = 0; i < render.n; i++) for (let a = 0; a < 3; a++) { pos[i * 3 + a] = b.pos[render.vert[i] * 3 + a]; normal[i * 3 + a] = n[render.vert[i] * 3 + a]; }
  return writeGlb([{ name: 'body', pos, normal, uv: render.uv, index: Uint32Array.from(render.tri), color: rgb(skin), roughness: 0.6, doubleSided: false }], { units: 'metres', note: 'Digital body exported from BODY ID' });
}
