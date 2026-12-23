/** Shape model: a short list of shape numbers -> a posed, measured 3D body. */
import type { BodyAsset, LandmarkName, LoopName } from './asset.ts';
import { add3, cross3, dot3, len3, norm3, sub3, type V3 } from '../math.ts';

export const LOCAL_SHAPES = [
  'bust', 'underbust', 'waist', 'hips', 'shoulder', 'backLength', 'waistToHip', 'torsoDepth', 'vshape', 'neck', 'upperarm',
  'upperarmLength', 'lowerarmLength', 'thigh', 'knee', 'calf', 'upperlegLength', 'lowerlegLength', 'belly', 'buttocks',
] as const;
export type LocalShape = (typeof LOCAL_SHAPES)[number];

/** The canonical, provider-independent description of a body. This is what BODY ID stores. */
export interface BodyShape {
  /** 0 = female block, 1 = male block. In-between values are valid. */
  block: number;
  /** 0 = very slim, 0.5 = average, 1 = heavy. */
  weight: number;
  /** 0 = soft, 0.5 = average, 1 = muscular. */
  muscle: number;
  /** -1 = proportions of a short person, 1 = proportions of a tall person. */
  height: number;
  cup: number;
  local: Partial<Record<LocalShape, number>>;
  /** Final uniform scale, solved so that the body has exactly the requested height. */
  scale: number;
}
export const neutralShape = (block = 0.5): BodyShape => ({ block, weight: 0.5, muscle: 0.5, height: 0, cup: 0, local: {}, scale: 1 });

const tri3 = (v: number): V3 => [Math.max(0, 1 - 2 * v), v < 0.5 ? Math.max(0, 2 * v) : 2 - 2 * v, Math.max(0, 2 * v - 1)];
const LV = ['min', 'average', 'max'];

/** Blend weight of every morph target for a given shape. */
export function morphWeights(asset: BodyAsset, s: BodyShape): Float64Array {
  const W = new Float64Array(asset.morphs.length);
  const set = (name: string, k: number) => { W[asset.morphIndex[name]] += k; };
  const wm = tri3(s.muscle), ww = tri3(s.weight);
  for (const [sex, g] of [['female', 1 - s.block], ['male', s.block]] as const) {
    if (g === 0) continue;
    set(sex, g);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (wm[i] * ww[j] !== 0) set(`${sex}:${LV[i]}:${LV[j]}`, g * wm[i] * ww[j]);
    if (s.height < 0) set(`${sex}:minheight`, -s.height * g);
    if (s.height > 0) set(`${sex}:maxheight`, s.height * g);
    set(`${sex}:ideal`, 0.35 * g);
  }
  const f = 1 - s.block;
  if (s.cup < 0) set('cup:min', -s.cup * f);
  if (s.cup > 0) set('cup:max', s.cup * f);
  for (const k of LOCAL_SHAPES) {
    const v = s.local[k] ?? 0;
    if (v < 0) set(`${k}:decr`, -v);
    if (v > 0) set(`${k}:incr`, v);
  }
  return W;
}

export function restVertices(asset: BodyAsset, W: Float64Array, scale = 1): Float32Array {
  const p = Float32Array.from(asset.base);
  asset.morphs.forEach((m, k) => {
    const w = W[k] * m.scale;
    if (w === 0) return;
    for (let i = 0, j = 0; i < m.idx.length; i++, j += 3) {
      const v = m.idx[i] * 3;
      p[v] += m.d[j] * w;
      p[v + 1] += m.d[j + 1] * w;
      p[v + 2] += m.d[j + 2] * w;
    }
  });
  if (scale !== 1) for (let i = 0; i < p.length; i++) p[i] *= scale;
  return p;
}
export function restJoints(asset: BodyAsset, W: Float64Array, scale = 1): Float32Array {
  const p = Float32Array.from(asset.jointBase);
  asset.morphs.forEach((m, k) => { if (W[k]) for (let i = 0; i < p.length; i++) p[i] += m.joints[i] * W[k]; });
  if (scale !== 1) for (let i = 0; i < p.length; i++) p[i] *= scale;
  return p;
}

// ------------------------------------------------------------------------------------------------ pose
type M34 = Float64Array; // row-major 3x4
const mul = (a: M34, b: M34): M34 => {
  const r = new Float64Array(12);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) r[i * 4 + j] = a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j === 3 ? a[i * 4 + 3] : 0);
  return r;
};
const apply = (m: M34, x: number, y: number, z: number): V3 => [
  m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11],
];
/** Rotation matrix around an axis, as a 3x4 that keeps `pivot` fixed. */
function about(pivot: V3, axis: V3, angle: number): M34 {
  const [x, y, z] = axis, c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  const r = [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x, t * x * z - s * y, t * y * z + s * x, t * z * z + c];
  const m = new Float64Array(12);
  for (let i = 0; i < 3; i++) {
    m[i * 4] = r[i * 3]; m[i * 4 + 1] = r[i * 3 + 1]; m[i * 4 + 2] = r[i * 3 + 2];
    m[i * 4 + 3] = pivot[i] - (r[i * 3] * pivot[0] + r[i * 3 + 1] * pivot[1] + r[i * 3 + 2] * pivot[2]);
  }
  return m;
}
const IDENT: M34 = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
/** Smallest rotation around `pivot` that turns direction `from` into direction `to`. */
function aim(pivot: V3, from: V3, to: V3): M34 {
  const a = norm3(from), b = norm3(to), c = cross3(a, b), l = len3(c);
  return l < 1e-6 ? IDENT : about(pivot, [c[0] / l, c[1] / l, c[2] / l], Math.atan2(l, dot3(a, b)));
}
const linear = (m: M34, v: V3): V3 => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[4] * v[0] + m[5] * v[1] + m[6] * v[2], m[8] * v[0] + m[9] * v[1] + m[10] * v[2]];

export interface Pose {
  /** Angle between the upper arm and vertical, in degrees. */
  arm: number;
}
/** Relaxed fitting-room stance. Arms are held slightly away so that sleeves and side seams stay visible. */
export const STANDING: Pose = { arm: 17 };

export interface BodyMesh {
  /** Posed vertices in centimetres. y is up, the floor is y = 0, the body faces +z. */
  pos: Float32Array;
  tris: Uint16Array;
  joints: Record<string, V3>;
  tails: Record<string, V3>;
  loops: Record<LoopName, Float32Array>;
  landmarks: Record<LandmarkName, V3>;
  height: number;
}

export function poseBody(asset: BodyAsset, s: BodyShape, pose: Pose = STANDING): BodyMesh {
  const W = morphWeights(asset, s);
  const rest = restVertices(asset, W, s.scale);
  const J = restJoints(asset, W, s.scale);
  const nj = asset.joints.length;
  const head = (i: number): V3 => [J[i * 6], J[i * 6 + 1], J[i * 6 + 2]];
  const tail = (i: number): V3 => [J[i * 6 + 3], J[i * 6 + 4], J[i * 6 + 5]];
  const ji = asset.jointIndex;
  const G: M34[] = new Array(nj);
  const rad = Math.PI / 180;
  for (let i = 0; i < nj; i++) {
    const { name, parent } = asset.joints[i];
    const P = parent < 0 ? IDENT : G[parent];
    const side = name.endsWith('_l') ? 1 : -1;
    const bone = name.replace(/_[lr]$/, '');
    const h = apply(P, ...head(i));
    const aimTo = (child: V3, to: V3) => mul(aim(h, linear(P, sub3(child, head(i))), to), P);
    const at = (n: string) => head(ji[n + (side > 0 ? '_l' : '_r')]);
    let g = P;
    if (bone === 'clavicle') g = mul(about(h, [0, 0, 1], -side * 0.045), P);
    else if (bone === 'upperarm') g = aimTo(at('lowerarm'), [side * Math.sin(pose.arm * rad), -Math.cos(pose.arm * rad), -0.03]);
    else if (bone === 'lowerarm') g = aimTo(at('hand'), [side * Math.sin((pose.arm - 6) * rad), -Math.cos((pose.arm - 6) * rad), 0.17]);
    else if (bone === 'hand') {
      // Hands hang down, palm towards the thigh and turned slightly back: index finger in front, little finger behind.
      const down = norm3([side * 0.04, -1, 0.14]), hung = aimTo(tail(i), down);
      const across = sub3(apply(hung, ...at('pinky_01')), apply(hung, ...at('index_01'))), want: V3 = [side * 0.42, 0, -0.9];
      const flat = (v: V3): V3 => norm3(sub3(v, [down[0] * dot3(v, down), down[1] * dot3(v, down), down[2] * dot3(v, down)]));
      const u = flat(across), w = flat(want), c = cross3(u, w);
      g = mul(about(h, down, Math.atan2(dot3(c, down), dot3(u, w))), hung);
    } else if (/^(index|middle|ring|pinky)_0[123]$/.test(bone)) {
      // Fingers close up and curl gently towards the palm: straight, spread fingers look like a mannequin.
      const [finger, seg] = bone.split('_'), hand = G[ji['hand' + (side > 0 ? '_l' : '_r')]];
      const across = norm3(sub3(apply(hand, ...at('pinky_01')), apply(hand, ...at('index_01'))));
      let base = P;
      if (seg === '01') {
        const now = norm3(linear(P, sub3(at(finger + '_02'), head(i)))), axis = norm3(linear(hand, sub3(tail(ji['hand' + (side > 0 ? '_l' : '_r')]), at('hand'))));
        base = aimTo(at(finger + '_02'), norm3([now[0] * 0.4 + axis[0] * 0.6, now[1] * 0.4 + axis[1] * 0.6, now[2] * 0.4 + axis[2] * 0.6]));
      }
      const k = { index: 0.16, middle: 0.22, ring: 0.27, pinky: 0.3 }[finger]!;
      g = mul(about(h, across, side * k * (seg === '01' ? 0.75 : 1.2)), base);
    } else if (bone === 'thumb_01') {
      g = aimTo(at('thumb_02'), norm3([-side * 0.3, -0.85, 0.42]));
    } else if (bone === 'thigh') g = aimTo(at('calf'), [side * 0.028, -1, 0.0]);
    else if (bone === 'calf') g = aimTo(at('foot'), [side * 0.012, -1, -0.045]);
    else if (bone === 'foot') {
      // Keep soles flat on the floor, toes turned out a few degrees.
      const m = about(h, [0, 1, 0], side * 0.1), r0 = head(i);
      g = mul(m, Float64Array.from([1, 0, 0, h[0] - r0[0], 0, 1, 0, h[1] - r0[1], 0, 0, 1, h[2] - r0[2]]));
    }
    G[i] = g;
  }
  const n = asset.verts, pos = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    const x = rest[v * 3], y = rest[v * 3 + 1], z = rest[v * 3 + 2];
    let a = 0, b = 0, c = 0;
    for (let k = 0; k < 4; k++) {
      const w = asset.skinW[v * 4 + k] / 255;
      if (!w) continue;
      const m = G[asset.skinIdx[v * 4 + k]];
      a += w * (m[0] * x + m[1] * y + m[2] * z + m[3]);
      b += w * (m[4] * x + m[5] * y + m[6] * z + m[7]);
      c += w * (m[8] * x + m[9] * y + m[10] * z + m[11]);
    }
    pos[v * 3] = a; pos[v * 3 + 1] = b; pos[v * 3 + 2] = c;
  }
  let floor = Infinity;
  for (let i = 1; i < pos.length; i += 3) if (pos[i] < floor) floor = pos[i];
  const pel = apply(G[ji.pelvis], ...head(ji.pelvis));
  const shift: V3 = [0, -floor, -pel[2]];
  for (let i = 0; i < pos.length; i += 3) { pos[i + 1] += shift[1]; pos[i + 2] += shift[2]; }
  const joints: Record<string, V3> = {}, tails: Record<string, V3> = {};
  asset.joints.forEach((j, i) => {
    joints[j.name] = add3(apply(G[i], ...head(i)), shift);
    tails[j.name] = add3(apply(G[i], ...tail(i)), shift);
  });
  asset.extra.forEach((name, i) => {
    const o = (nj * 2 + i) * 3;
    joints[name] = add3(apply(G[ji[name === 'joint-neck' ? 'neck_01' : 'head']], J[o], J[o + 1], J[o + 2]), shift);
  });
  const mesh: BodyMesh = {
    pos, tris: asset.tris, joints, tails,
    loops: Object.fromEntries(Object.entries(asset.loops).map(([k, l]) => {
      const out = new Float32Array(l.n * 3);
      for (let i = 0; i < l.n; i++) for (let a = 0; a < 3; a++) out[i * 3 + a] = pos[l.ab[i * 2] * 3 + a] * (1 - l.t[i]) + pos[l.ab[i * 2 + 1] * 3 + a] * l.t[i];
      return [k, out];
    })) as BodyMesh['loops'],
    landmarks: Object.fromEntries(Object.entries(asset.landmarks).map(([k, v]) => [k, [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]]])) as BodyMesh['landmarks'],
    height: 0,
  };
  mesh.height = mesh.landmarks.top[1];
  return mesh;
}
