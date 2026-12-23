/** Reads `assets/body.bin` (written by tools/bake-body.ts) into typed arrays. Works in Node and in the browser. */

export interface Morph {
  name: string;
  scale: number;
  idx: Uint16Array;
  d: Int16Array;
  joints: Float32Array;
}
export interface MeasureLoop {
  n: number;
  /** Pairs of vertex indices: each loop point sits on one mesh edge. */
  ab: Uint16Array;
  t: Float32Array;
}
export interface BodyAsset {
  verts: number;
  base: Float32Array;
  tris: Uint16Array;
  /** Render topology: body vertices repeated along UV seams. */
  render: { n: number; vert: Uint16Array; uv: Float32Array; tri: Uint16Array };
  skinIdx: Uint8Array;
  skinW: Uint8Array;
  joints: { name: string; parent: number }[];
  jointIndex: Record<string, number>;
  extra: string[];
  jointCount: number;
  jointBase: Float32Array;
  morphs: Morph[];
  morphIndex: Record<string, number>;
  loops: Record<LoopName, MeasureLoop>;
  landmarks: Record<LandmarkName, number>;
}
export type LoopName =
  | 'neck' | 'neckBase' | 'bust' | 'underbust' | 'waist' | 'highHip' | 'hips'
  | 'thigh' | 'knee' | 'calf' | 'ankle' | 'upperarm' | 'forearm' | 'wrist';
export type LandmarkName = 'crotch' | 'shoulderL' | 'shoulderR' | 'neckSideL' | 'neckSideR' | 'nape' | 'top';

export function parseBodyAsset(input: ArrayBuffer | Uint8Array): BodyAsset {
  // Copy into a fresh, aligned buffer: Node's Buffer may sit at an odd offset inside a shared pool.
  const bytes = input instanceof Uint8Array ? input.slice() : new Uint8Array(input.slice(0));
  const buf = bytes.buffer;
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'BID1') throw new Error('Not a BODY ID body asset');
  const jsonLen = new DataView(buf).getUint32(4, true);
  const meta = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + jsonLen)));
  const o = 8 + jsonLen;
  const f32 = (at: number, n: number) => new Float32Array(buf, o + at, n);
  const u16 = (at: number, n: number) => new Uint16Array(buf, o + at, n);
  const nv: number = meta.verts;
  const morphs: Morph[] = meta.morphs.map((m: { name: string; n: number; scale: number; idx: number; d: number; joints: number }) => ({
    name: m.name, scale: m.scale, idx: u16(m.idx, m.n), d: new Int16Array(buf, o + m.d, m.n * 3), joints: f32(m.joints, meta.jointCount * 3),
  }));
  return {
    verts: nv,
    base: f32(meta.base, nv * 3),
    tris: u16(meta.tris.at, meta.tris.n * 3),
    render: {
      n: meta.render.n,
      vert: u16(meta.render.vert, meta.render.n),
      uv: f32(meta.render.uv, meta.render.n * 2),
      tri: u16(meta.render.tri, meta.tris.n * 3),
    },
    skinIdx: new Uint8Array(buf, o + meta.skin.idx, nv * 4),
    skinW: new Uint8Array(buf, o + meta.skin.w, nv * 4),
    joints: meta.joints,
    jointIndex: Object.fromEntries(meta.joints.map((j: { name: string }, i: number) => [j.name, i])),
    extra: meta.extra,
    jointCount: meta.jointCount,
    jointBase: f32(meta.jointBase, meta.jointCount * 3),
    morphs,
    morphIndex: Object.fromEntries(morphs.map((m, i) => [m.name, i])),
    loops: Object.fromEntries(
      Object.entries(meta.loops as Record<string, { n: number; ab: number; t: number }>).map(([k, l]) => [k, { n: l.n, ab: u16(l.ab, l.n * 2), t: f32(l.t, l.n) }]),
    ) as BodyAsset['loops'],
    landmarks: meta.landmarks,
  };
}
