/** A tape measure around the body. Shows where a measurement is taken. */
import * as THREE from 'three';
import type { MeasureKey } from '@bodyid/engine/body/measure';
import type { BodyMesh } from '@bodyid/engine/body/model';

export type TapeSpot = MeasureKey;
type P3 = [number, number, number];
const LOOP: Partial<Record<MeasureKey, keyof BodyMesh['loops']>> = { chest: 'bust', waist: 'waist', hips: 'hips', neck: 'neck', thigh: 'thigh', upperArm: 'upperarm', underbust: 'underbust', highHip: 'highHip', calf: 'calf' };
const WIDTH = 1.7;

let print: THREE.CanvasTexture | null = null;
/** One metre of tape: a tick per centimetre, a number per ten. */
function tapePrint(): THREE.CanvasTexture {
  if (print) return print;
  const c = document.createElement('canvas'); c.width = 2048; c.height = 64; const g = c.getContext('2d')!, u = c.width / 100;
  g.fillStyle = '#f2c200'; g.fillRect(0, 0, c.width, c.height); g.fillStyle = '#16181a';
  for (let i = 0; i < 100; i++) g.fillRect(i * u - 1, 0, i % 10 ? 2 : 4, i % 10 ? (i % 5 ? 14 : 22) : 30);
  g.font = '700 30px system-ui, sans-serif'; g.textAlign = 'center'; for (let i = 10; i < 100; i += 10) g.fillText(String(i), i * u, 60);
  print = new THREE.CanvasTexture(c); print.wrapS = THREE.RepeatWrapping; print.colorSpace = THREE.SRGBColorSpace; print.anisotropy = 8; return print;
}
/** Convex outline of a loop in its own horizontal plane: a taut tape bridges hollows. */
function taut(loop: Float32Array, gap: number): P3[] {
  const p: P3[] = []; for (let i = 0; i < loop.length; i += 3) p.push([loop[i], loop[i + 1], loop[i + 2]]);
  p.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  const turn = (o: P3, a: P3, b: P3) => (a[0] - o[0]) * (b[2] - o[2]) - (a[2] - o[2]) * (b[0] - o[0]), half = (list: P3[]) => { const h: P3[] = []; for (const q of list) { while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); } h.pop(); return h; };
  const hull = [...half(p), ...half([...p].reverse())], cx = hull.reduce((s, q) => s + q[0], 0) / hull.length, cz = hull.reduce((s, q) => s + q[2], 0) / hull.length;
  return hull.map(([x, y, z]) => { const l = Math.hypot(x - cx, z - cz) || 1; return [x + ((x - cx) / l) * gap, y, z + ((z - cz) / l) * gap]; });
}
/** Evenly spaced points along a path, so the printed ticks do not stretch. */
function resample(path: P3[], closed: boolean, step: number): { at: P3; s: number }[] {
  const pts = closed ? [...path, path[0]] : path, out: { at: P3; s: number }[] = []; let s = 0, next = 0;
  for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]); while (next <= s + l && l) { const t = (next - s) / l; out.push({ at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], s: next }); next += step; } s += l; }
  out.push({ at: pts[pts.length - 1], s }); return out;
}

export class TapeView {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  constructor() {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ map: tapePrint(), roughness: 0.55, side: THREE.DoubleSide }));
    this.mesh.visible = false; this.mesh.castShadow = true; this.mesh.frustumCulled = false;
  }
  /** Path and across-direction of a measurement. */
  private path(b: BodyMesh, spot: TapeSpot): { points: { at: P3; s: number }[]; across: (i: number, at: P3) => P3 } | null {
    const loop = LOOP[spot], m = b.landmarks, j = b.joints;
    if (loop) return { points: resample(taut(b.loops[loop], 0.5), true, 1), across: () => [0, 1, 0] };
    if (spot === 'inseam') { const [, y, z] = m.crotch; return { points: resample([[0, 0.4, z + 3], [0, y, z + 3]], false, 1), across: () => [1, 0, 0] }; }
    if (spot === 'shoulder') { const n = b.loops.neckBase, z = Math.min(...Array.from({ length: n.length / 3 }, (_, i) => n[i * 3 + 2])) - 1, y = (m.shoulderL[1] + m.shoulderR[1]) / 2; return { points: resample([[m.shoulderR[0], m.shoulderR[1] + 1, m.shoulderR[2]], [0, y + 3.5, z], [m.shoulderL[0], m.shoulderL[1] + 1, m.shoulderL[2]]], false, 1), across: () => [0, 0.5, 0.86] }; }
    if (spot === 'armLength') { const o = (p: ArrayLike<number>, k: number): P3 => [p[0] + k, p[1], p[2] + 1]; return { points: resample([o(m.shoulderL, 1.5), o(j.lowerarm_l, 5.2), o(j.hand_l, 4)], false, 1), across: () => [0, 0, 1] }; }
    return null;
  }
  show(b: BodyMesh | null, spot: TapeSpot | null) {
    const p = b && spot ? this.path(b, spot) : null; this.mesh.visible = !!p; if (!p) return;
    const n = p.points.length, pos = new Float32Array(n * 6), uv = new Float32Array(n * 4), idx: number[] = [];
    p.points.forEach(({ at, s }, i) => { const a = p.across(i, at); for (let e = 0; e < 3; e++) { pos[i * 6 + e] = at[e] - (a[e] * WIDTH) / 2; pos[i * 6 + 3 + e] = at[e] + (a[e] * WIDTH) / 2; } uv.set([s / 100, 0, s / 100, 1], i * 4); if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1); });
    this.mesh.geometry.dispose(); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); this.mesh.geometry = g;
  }
  /** Height at which the camera should look to see this measurement. */
  static height(b: BodyMesh, spot: TapeSpot): number {
    const loop = LOOP[spot]; if (loop) { const l = b.loops[loop]; let y = 0; for (let i = 1; i < l.length; i += 3) y += l[i]; return y / (l.length / 3); }
    return spot === 'inseam' ? b.landmarks.crotch[1] * 0.55 : spot === 'shoulder' ? b.landmarks.shoulderL[1] : b.landmarks.shoulderL[1] - 18;
  }
}
