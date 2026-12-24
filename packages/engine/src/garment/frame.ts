/** Simple silhouettes of a posed body, used to place pattern panels around it before simulation. */
import type { BodyAsset } from '../body/asset.ts';
import type { BodyMesh } from '../body/model.ts';
import { clamp, lerp, type V3 } from '../math.ts';
import { handShape, type Hand } from './hand.ts';

export interface Row { a: number; front: number; back: number }
export interface BodyFrame {
  body: BodyMesh;
  /** Torso half-width, front depth and back depth at a height. */
  torso: (y: number) => Row;
  /** Centre and radii of the left leg at a height. */
  leg: (y: number) => { x: number; z: number; rx: number; rz: number };
  /** Ridge of the shoulder: height and depth at a distance from the spine. */
  ridge: (x: number) => { y: number; z: number };
  arm: { s: V3; e: V3; w: V3; radius: (t: number) => number };
  /** Left arm and hand per centimetre of height: centre x, centre z, radius. */
  armRow: (y: number) => { x: number; z: number; r: number };
  hand: Hand;
  /** How much of every body vertex belongs to an arm: 1 on the arm, 0 on the rest of the body, in between around the shoulder. */
  arms: Float32Array;
  neckY: number; neckHalf: number; shoulderX: number; armpitY: number; waistY: number; hipY: number; crotchY: number; ankleY: number;
}

export function bodyFrame(asset: BodyAsset, b: BodyMesh): BodyFrame {
  const J = asset.jointIndex, n = asset.verts, P = b.pos;
  const kind = new Uint8Array(asset.joints.length); // 1 torso, 2 arm, 3 leg, 4 head
  asset.joints.forEach((j, i) => { kind[i] = /^(pelvis|spine|clavicle|Root)/.test(j.name) ? 1 : /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/.test(j.name) ? 2 : /^(thigh|calf|foot|ball)/.test(j.name) ? 3 : 4; });
  const of = (v: number) => { let best = 0; for (let k = 1; k < 4; k++) if (asset.skinW[v * 4 + k] > asset.skinW[v * 4 + best]) best = k; return kind[asset.skinIdx[v * 4 + best]]; };
  const H = Math.ceil(b.height) + 2;
  const T = Array.from({ length: H }, () => ({ a: 0, front: -99, back: 99 }));
  const L = Array.from({ length: H }, () => ({ x0: 99, x1: -99, z0: 99, z1: -99 }));
  const A = Array.from({ length: H }, () => ({ x0: 99, x1: -99, z0: 99, z1: -99 }));
  const crotchY = b.landmarks.crotch[1];
  const ridgeN = 40, R = Array.from({ length: ridgeN }, () => ({ y: -1, z: 0 }));
  // Walk along every mesh edge, not just the vertices: calves and thighs have rows without a single vertex.
  const kinds = Uint8Array.from({ length: n }, (_, v) => of(v));
  const visit = (x: number, y: number, z: number, k: number) => {
    const r = clamp(Math.round(y), 0, H - 1);
    if (k === 1 || (k === 3 && y > crotchY - 2)) { const t = T[r]; t.a = Math.max(t.a, Math.abs(x)); t.front = Math.max(t.front, z); t.back = Math.min(t.back, z); }
    if (k === 3 && x > 0) { const l = L[r]; l.x0 = Math.min(l.x0, x); l.x1 = Math.max(l.x1, x); l.z0 = Math.min(l.z0, z); l.z1 = Math.max(l.z1, z); }
    if (k === 2 && x > 0) { const l = A[r]; l.x0 = Math.min(l.x0, x); l.x1 = Math.max(l.x1, x); l.z0 = Math.min(l.z0, z); l.z1 = Math.max(l.z1, z); }
    if ((k === 1 || k === 2) && x > 0 && x < ridgeN) { const q = R[Math.floor(x)]; if (y > q.y) { q.y = y; q.z = z; } }
  };
  for (let t = 0; t < b.tris.length; t++) {
    const i = b.tris[t], j = b.tris[t % 3 === 2 ? t - 2 : t + 1];
    if (kinds[i] !== kinds[j]) continue;
    const m = Math.max(1, Math.ceil(Math.max(Math.abs(P[i * 3 + 1] - P[j * 3 + 1]), Math.abs(P[i * 3] - P[j * 3])) * 1.5));
    for (let q = 0; q <= m; q++) { const u = q / m; visit(lerp(P[i * 3], P[j * 3], u), lerp(P[i * 3 + 1], P[j * 3 + 1], u), lerp(P[i * 3 + 2], P[j * 3 + 2], u), kinds[i]); }
  }
  const fill = <Q extends Record<string, number>>(rows: Q[], empty: (q: Q) => boolean) => {
    let last = -1;
    for (let i = 0; i < rows.length; i++) {
      if (empty(rows[i])) continue;
      if (last < 0) for (let k = 0; k < i; k++) rows[k] = { ...rows[i] };
      else for (let k = last + 1; k < i; k++) rows[k] = Object.fromEntries(Object.keys(rows[i]).map((q) => [q, lerp(rows[last][q], rows[i][q], (k - last) / (i - last))])) as Q;
      last = i;
    }
    if (last >= 0) for (let k = last + 1; k < rows.length; k++) rows[k] = { ...rows[last] };
  };
  fill(T, (q) => q.front < q.back); fill(L, (q) => q.x0 > q.x1); fill(A, (q) => q.x0 > q.x1); fill(R, (q) => q.y < 0);
  const at = <Q extends Record<string, number>>(rows: Q[], y: number): Q => {
    const c = clamp(y, 0, H - 1.001), i = Math.floor(c), t = c - i, A = rows[i], B = rows[i + 1] ?? A;
    return Object.fromEntries(Object.keys(A).map((k) => [k, lerp(A[k], B[k], t)])) as Q;
  };
  const S = b.landmarks.shoulderL, s: V3 = b.joints.upperarm_l, e = b.joints.lowerarm_l, w = b.joints.hand_l;
  const girthR = (loop: Float32Array) => { let c: V3 = [0, 0, 0], m = loop.length / 3, r = 0; for (let i = 0; i < m; i++) c = [c[0] + loop[i * 3] / m, c[1] + loop[i * 3 + 1] / m, c[2] + loop[i * 3 + 2] / m]; for (let i = 0; i < m; i++) r = Math.max(r, Math.hypot(loop[i * 3] - c[0], loop[i * 3 + 1] - c[1], loop[i * 3 + 2] - c[2])); return r; };
  const ru = girthR(b.loops.upperarm), rw = girthR(b.loops.wrist), rf = girthR(b.loops.forearm);
  return {
    body: b,
    torso: (y) => at(T, y),
    leg: (y) => { const l = at(L, y); return { x: (l.x0 + l.x1) / 2, z: (l.z0 + l.z1) / 2, rx: (l.x1 - l.x0) / 2, rz: (l.z1 - l.z0) / 2 }; },
    armRow: (y) => { const l = at(A, y); return { x: (l.x0 + l.x1) / 2, z: (l.z0 + l.z1) / 2, r: Math.max(l.x1 - l.x0, l.z1 - l.z0) / 2 }; },
    ridge: (x) => { const c = clamp(Math.abs(x) - 0.5, 0, ridgeN - 1.001), i = Math.floor(c), A = R[i], B = R[i + 1]; return { y: lerp(A.y, B.y, c - i), z: lerp(A.z, B.z, c - i) }; },
    arm: { s, e, w, radius: (t) => (t < 0.45 ? lerp(ru * 1.12, ru, t / 0.45) : t < 0.62 ? lerp(ru, rf, (t - 0.45) / 0.17) : lerp(rf, rw, (t - 0.62) / 0.38)) },
    hand: handShape(asset, b),
    arms: Float32Array.from({ length: n }, (_, v) => { let on = 0, all = 0; for (let k = v * 4; k < v * 4 + 4; k++) { all += asset.skinW[k]; if (kind[asset.skinIdx[k]] === 2) on += asset.skinW[k]; } return on / all; }),
    neckY: b.landmarks.neckSideL[1], neckHalf: Math.abs(b.landmarks.neckSideL[0]), shoulderX: S[0], armpitY: s[1] - 11 * (b.height / 172),
    waistY: b.loops.waist[1], hipY: b.loops.hips[1], crotchY, ankleY: b.joints.foot_l[1],
  };
}
