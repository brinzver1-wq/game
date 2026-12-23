/** Reads tape measurements off a posed body, following the landmarks used on clothing size charts. */
import type { BodyMesh } from './model.ts';
import { cross3, dot3, hullPerimeter, len3, norm3, sub3, type V2, type V3 } from '../math.ts';

export const MEASURES = ['chest', 'waist', 'hips', 'inseam', 'shoulder', 'neck', 'thigh', 'upperArm', 'armLength', 'underbust', 'highHip', 'calf'] as const;
export type MeasureKey = (typeof MEASURES)[number];
export type Measurements = Record<MeasureKey, number>;

/** Girth of a loop, measured in the loop's own plane with a taut tape. */
export function girth(loop: Float32Array): number {
  const n = loop.length / 3;
  const c: V3 = [0, 0, 0];
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) c[a] += loop[i * 3 + a] / n;
  const at = (i: number): V3 => [loop[i * 3] - c[0], loop[i * 3 + 1] - c[1], loop[i * 3 + 2] - c[2]];
  let nrm: V3 = [0, 0, 0];
  for (let i = 0; i < n; i++) { const x = cross3(at(i), at((i + 1) % n)); nrm = [nrm[0] + x[0], nrm[1] + x[1], nrm[2] + x[2]]; }
  nrm = norm3(nrm);
  const u = norm3(cross3(Math.abs(nrm[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1], nrm)), v = cross3(nrm, u);
  const pts: V2[] = [];
  for (let i = 0; i < n; i++) { const p = at(i); pts.push([dot3(p, u), dot3(p, v)]); }
  return hullPerimeter(pts);
}

export function measureBody(b: BodyMesh): Measurements {
  const L = b.loops, m = b.landmarks, j = b.joints;
  return {
    chest: girth(L.bust), waist: girth(L.waist), hips: girth(L.hips),
    inseam: m.crotch[1],
    shoulder: len3(sub3(m.shoulderL, m.shoulderR)),
    neck: girth(L.neck), thigh: girth(L.thigh), upperArm: girth(L.upperarm),
    armLength: len3(sub3(m.shoulderL, j.lowerarm_l)) + len3(sub3(j.lowerarm_l, j.hand_l)),
    underbust: girth(L.underbust), highHip: girth(L.highHip), calf: girth(L.calf),
  };
}
