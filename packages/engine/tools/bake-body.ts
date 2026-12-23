/**
 * Bakes the parametric body asset used by the engine.
 *
 *   node packages/engine/tools/bake-body.ts <path-to-anny-package>
 *
 * Input: the `anny` Python wheel (https://pypi.org/project/anny/), unzipped. Only its `data/mpfb2` folder is read. That
 * folder is MakeHuman data released under CC0 1.0, so the baked result can be used commercially.
 *
 * Output (committed to the repo, so nobody needs to run this to use the app):
 *   assets/body.bin        mesh, UVs, morph targets, joints, skin weights, measuring loops
 *   assets/skin-masks.webp R = lips, G = natural redness, B = eyebrows
 *   assets/layer-mask.webp R = base-layer garment, G = its seams, B = nails
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import sharp from 'sharp';

const root = process.argv[2];
if (!root) throw new Error('Usage: node bake-body.ts <path-to-anny-package>');
const DATA = join(root, 'data/mpfb2');
const OUT = join(import.meta.dirname, '../assets');
mkdirSync(OUT, { recursive: true });

const BODY_VERTS = 13380;
const DM = 10; // MakeHuman works in decimetres, the engine in centimetres.

// ---------------------------------------------------------------- mesh
const verts: number[] = [];
const uvs: number[] = [];
const quads: number[][] = [];
const quadUvs: number[][] = [];
let group = '';
for (const line of readFileSync(join(DATA, '3dobjs/base.obj'), 'utf8').split('\n')) {
  if (line.startsWith('v ')) for (const s of line.slice(2).trim().split(/\s+/)) verts.push(+s * DM);
  else if (line.startsWith('vt ')) uvs.push(...line.slice(3).trim().split(/\s+/).slice(0, 2).map(Number));
  else if (line.startsWith('g ')) group = line.slice(2).trim();
  else if (line.startsWith('f ') && group === 'body') {
    const corner = line.slice(2).trim().split(/\s+/).map((c) => c.split('/').map((n) => +n - 1));
    quads.push(corner.map((c) => c[0]));
    quadUvs.push(corner.map((c) => c[1]));
  }
}
const NALL = verts.length / 3;
const base = Float64Array.from(verts);

function target(path: string): Float64Array {
  const d = new Float64Array(NALL * 3);
  for (const line of gunzipSync(readFileSync(join(DATA, 'targets', path + '.target.gz'))).toString().split('\n')) {
    if (!line || line[0] === '#') continue;
    const [i, x, y, z] = line.trim().split(/\s+/).map(Number);
    d[i * 3] = x * DM;
    d[i * 3 + 1] = y * DM;
    d[i * 3 + 2] = z * DM;
  }
  return d;
}
const add = (a: Float64Array, b: Float64Array, k = 1) => a.map((v, i) => v + b[i] * k);

// ---------------------------------------------------------------- morphs
const LEVELS = ['min', 'average', 'max'] as const;
const morphs: { name: string; d: Float64Array }[] = [];
const sexBase: Record<string, Float64Array> = {};
for (const sex of ['female', 'male']) {
  let d = new Float64Array(NALL * 3);
  // An even blend of the three source head/body types gives one neutral starting face for everybody.
  for (const r of ['african', 'asian', 'caucasian']) d = add(d, target(`macrodetails/${r}-${sex}-young`), 1 / 3);
  sexBase[sex] = d;
  morphs.push({ name: `${sex}`, d });
  for (const m of LEVELS)
    for (const w of LEVELS)
      morphs.push({ name: `${sex}:${m}:${w}`, d: target(`macrodetails/universal-${sex}-young-${m}muscle-${w}weight`) });
  for (const h of ['min', 'max'])
    morphs.push({ name: `${sex}:${h}height`, d: target(`macrodetails/height/${sex}-young-averagemuscle-averageweight-${h}height`) });
  morphs.push({
    name: `${sex}:ideal`,
    d: target(`macrodetails/proportions/${sex}-young-averagemuscle-averageweight-idealproportions`),
  });
}
for (const c of ['min', 'max'])
  morphs.push({ name: `cup:${c}`, d: target(`breast/female-young-averagemuscle-averageweight-${c}cup-averagefirmness`) });

const LOCAL: [string, string][] = [
  ['bust', 'torso/measure-bust-circ'],
  ['underbust', 'torso/measure-underbust-circ'],
  ['waist', 'torso/measure-waist-circ'],
  ['hips', 'torso/measure-hips-circ'],
  ['shoulder', 'torso/measure-shoulder-dist'],
  ['backLength', 'torso/measure-napetowaist-dist'],
  ['waistToHip', 'torso/measure-waisttohip-dist'],
  ['torsoDepth', 'torso/torso-scale-depth'],
  ['vshape', 'torso/torso-vshape'],
  ['neck', 'neck/measure-neck-circ'],
  ['upperarm', 'arms/measure-upperarm-circ'],
  ['upperarmLength', 'arms/measure-upperarm-length'],
  ['lowerarmLength', 'arms/measure-lowerarm-length'],
  ['thigh', 'legs/measure-thigh-circ'],
  ['knee', 'legs/measure-knee-circ'],
  ['calf', 'legs/measure-calf-circ'],
  ['upperlegLength', 'legs/measure-upperleg-height'],
  ['lowerlegLength', 'legs/measure-lowerleg-height'],
  ['belly', 'stomach/stomach-pregnant'],
  ['buttocks', 'buttocks/buttocks-volume'],
];
for (const [name, path] of LOCAL)
  for (const s of ['decr', 'incr']) morphs.push({ name: `${name}:${s}`, d: target(`${path}-${s}`) });

// ---------------------------------------------------------------- masks from the source texture set
const MASK = 2048;
async function mask(name: string) {
  const { data } = await sharp(join(DATA, `textures/mpfb_${name}.jpg`)).greyscale().raw().toBuffer({ resolveWithObject: true });
  return data;
}
const [mAreola, mGenital, mCrotch, mLips, mFace, mEars, mNailsH, mNailsF, mLids] = await Promise.all(
  ['aureolae', 'genitals', 'crotch', 'lips', 'face', 'ears', 'fingernails', 'toenails', 'eyelids'].map(mask),
);
const vertUv = new Float64Array(BODY_VERTS * 2);
quads.forEach((q, f) => q.forEach((v, c) => {
  vertUv[v * 2] = uvs[quadUvs[f][c] * 2];
  vertUv[v * 2 + 1] = uvs[quadUvs[f][c] * 2 + 1];
}));
const sample = (m: Buffer, u: number, v: number) =>
  m[Math.min(MASK - 1, Math.max(0, Math.round((1 - v) * MASK))) * MASK + Math.min(MASK - 1, Math.max(0, Math.round(u * MASK)))] / 255;

// ---------------------------------------------------------------- mannequin smoothing
// The avatar is never shown undressed, and anatomical detail under a fitted base layer is unwanted. Smoothing is linear,
// so applying the same operator to the base and to every morph keeps all body shapes consistent.
const nbr: Set<number>[] = Array.from({ length: BODY_VERTS }, () => new Set());
for (const q of quads) for (let i = 0; i < 4; i++) {
  nbr[q[i]].add(q[(i + 1) % 4]);
  nbr[q[(i + 1) % 4]].add(q[i]);
}
function ringGrow(seed: Set<number>, rings: number) {
  const s = new Set(seed);
  for (let r = 0; r < rings; r++) for (const v of [...s]) for (const n of nbr[v]) s.add(n);
  return s;
}
const areola = new Set<number>();
const genital = new Set<number>();
for (let v = 0; v < BODY_VERTS; v++) {
  if (sample(mAreola, vertUv[v * 2], vertUv[v * 2 + 1]) > 0.1) areola.add(v);
  if (Math.max(sample(mGenital, vertUv[v * 2], vertUv[v * 2 + 1]), sample(mCrotch, vertUv[v * 2], vertUv[v * 2 + 1])) > 0.3) genital.add(v);
}
const nippleVerts = [...areola];
const plain = ['female', 'male'].reduce((p, s) => add(add(p, sexBase[s], 0.5), morphs.find((m) => m.name === `${s}:average:average`)!.d, 0.5), base.slice());
/** The navel: the front-centre dent between crotch and chest. */
const navel = new Set<number>();
{
  let best = -1, dent = 0;
  for (let v = 0; v < BODY_VERTS; v++) {
    const [x, y, z] = [base[v * 3], base[v * 3 + 1], base[v * 3 + 2]];
    if (Math.abs(x) > 1.5 || z < 3 || y < -5 || y > 22) continue;
    const mean = [...nbr[v]].reduce((s, n) => s + base[n * 3 + 2], 0) / nbr[v].size;
    if (mean - z > dent) { dent = mean - z; best = v; }
  }
  if (best >= 0) navel.add(best);
}
/**
 * Replaces a patch by the smoothest surface that continues the slope of the skin around it (a thin-plate fill). The
 * result depends linearly on the surrounding vertices, so the same matrix works for the base mesh and for every morph.
 */
function plateFill(patch: Set<number>) {
  const free = [...patch], at = new Map(free.map((v, i) => [v, i])), n = free.length;
  const rows = [...ringGrow(patch, 1)].map((v) => ({ v, nb: [...nbr[v]] }));
  const N = new Float64Array(n * n);
  // Weights follow the real edge lengths of the average body, so tightly packed rings do not turn into a peak.
  const coef = rows.map(({ v, nb }) => {
    const len = nb.map((q) => Math.hypot(...[0, 1, 2].map((a) => plain[v * 3 + a] - plain[q * 3 + a])) + 0.03), sum = len.reduce((a, l) => a + 1 / l, 0);
    // Bending energy per area: dividing by the local edge length keeps small faces from hiding sharp curvature.
    const e = nb.length / len.reduce((a, l) => a + l, 0);
    return [[v, e], ...nb.map((q, i) => [q, -e / len[i] / sum])] as [number, number][];
  });
  for (const c of coef) for (const [p, k] of c) for (const [q, m] of c) if (at.has(p) && at.has(q)) N[at.get(p)! * n + at.get(q)!] += k * m;
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = N[i * n + j];
    for (let k = 0; k < j; k++) s -= N[i * n + k] * N[j * n + k];
    N[i * n + j] = i === j ? Math.sqrt(s) : s / N[j * n + j];
  }
  return (p: Float64Array) => {
    for (let a = 0; a < 3; a++) {
      const r = new Float64Array(n);
      for (const c of coef) {
        let known = 0;
        for (const [q, m] of c) if (!at.has(q)) known += m * p[q * 3 + a];
        for (const [q, m] of c) if (at.has(q)) r[at.get(q)!] -= m * known;
      }
      for (let i = 0; i < n; i++) { for (let k = 0; k < i; k++) r[i] -= N[i * n + k] * r[k]; r[i] /= N[i * n + i]; }
      for (let i = n - 1; i >= 0; i--) { for (let k = i + 1; k < n; k++) r[i] -= N[k * n + i] * r[k]; r[i] /= N[i * n + i]; }
      free.forEach((v, i) => { p[v * 3 + a] = r[i]; });
    }
  };
}
const fills = [ringGrow(areola, 2), ringGrow(navel, 5), ringGrow(genital, 1)].map(plateFill);
const mannequin = (p: Float64Array) => { for (const f of fills) f(p); };
mannequin(base);
for (const m of morphs) mannequin(m.d);

// ---------------------------------------------------------------- skeleton
const groups = JSON.parse(readFileSync(join(DATA, 'mesh_metadata/basemesh_vertex_groups.json'), 'utf8')) as Record<string, number[][]>;
const cube = (name: string) => groups[name].flatMap((r) => (Array.isArray(r) ? Array.from({ length: r[1] - r[0] + 1 }, (_, i) => r[0] + i) : [r as unknown as number]));
type End = { strategy: string; cube_name?: string; vertex_indices?: number[]; vertex_index?: number };
const rig = JSON.parse(readFileSync(join(DATA, 'rigs/standard/rig.game_engine.json'), 'utf8')) as Record<string, { head: End; tail: End; parent: string }>;
const endVerts = (e: End) =>
  e.strategy === 'CUBE' ? cube(e.cube_name!) : e.strategy === 'MEAN' ? e.vertex_indices! : [e.vertex_index!];
// Parents first, so posing is a single forward pass.
const order: string[] = [];
const visit = (b: string) => { if (order.includes(b)) return; if (rig[b].parent) visit(rig[b].parent); order.push(b); };
Object.keys(rig).forEach(visit);
const joints = order.map((name) => ({ name, parent: order.indexOf(rig[name].parent), head: endVerts(rig[name].head), tail: endVerts(rig[name].tail) }));
const extra = ['joint-l-eye', 'joint-r-eye', 'joint-head', 'joint-head-2', 'joint-jaw', 'joint-neck'].map((n) => ({ name: n, v: cube(n) }));
const jointSets = [...joints.flatMap((j) => [j.head, j.tail]), ...extra.map((e) => e.v)];
const jointPos = (p: Float64Array) => jointSets.map((set) => [0, 1, 2].map((a) => set.reduce((s, v) => s + p[v * 3 + a], 0) / set.length));

const w = JSON.parse(readFileSync(join(DATA, 'rigs/standard/weights.game_engine.json'), 'utf8')).weights as Record<string, [number, number][]>;
const per: [number, number][][] = Array.from({ length: BODY_VERTS }, () => []);
order.forEach((b, bi) => { for (const [v, k] of w[b] ?? []) if (v < BODY_VERTS) per[v].push([bi, k]); });
const skinIdx = new Uint8Array(BODY_VERTS * 4);
const skinW = new Uint8Array(BODY_VERTS * 4);
per.forEach((list, v) => {
  const top = list.sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, t) => s + t[1], 0) || 1;
  let left = 255;
  top.forEach(([b, k], i) => {
    const q = i === top.length - 1 ? left : Math.min(left, Math.round((k / sum) * 255));
    skinIdx[v * 4 + i] = b;
    skinW[v * 4 + i] = q;
    left -= q;
  });
  if (!top.length) throw new Error('vertex without weights ' + v);
});

// ---------------------------------------------------------------- measuring loops
// A tape measure is a plane cut through the body. We cut the average body once and store where each cut crosses mesh
// edges. Because the loop is tied to the mesh, it stays on the same anatomical landmark for every body shape.
const avgBody = (() => {
  let p = base.slice();
  for (const s of ['female', 'male']) {
    p = add(p, sexBase[s], 0.5);
    p = add(p, morphs.find((m) => m.name === `${s}:average:average`)!.d, 0.5);
  }
  return p;
})();
const J = Object.fromEntries(joints.map((j, i) => [j.name, jointPos(avgBody)[i * 2]])) as Record<string, number[]>;
const tris: number[][] = quads.flatMap((q) => [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]);
type Loop = { a: number; b: number; t: number }[];
function slice(point: number[], normal: number[]): Loop[] {
  const len = Math.hypot(...normal);
  const n = normal.map((x) => x / len);
  const dist = (v: number) => (avgBody[v * 3] - point[0]) * n[0] + (avgBody[v * 3 + 1] - point[1]) * n[1] + (avgBody[v * 3 + 2] - point[2]) * n[2] + 1e-7;
  const cuts = new Map<string, { a: number; b: number; t: number; next: string[] }>();
  for (const t of tris) {
    const d = t.map(dist);
    const hit: string[] = [];
    for (let e = 0; e < 3; e++) {
      const i = t[e], j = t[(e + 1) % 3], di = d[e], dj = d[(e + 1) % 3];
      if (di > 0 === dj > 0) continue;
      const [a, b, da, db] = i < j ? [i, j, di, dj] : [j, i, dj, di];
      const key = a + '_' + b;
      if (!cuts.has(key)) cuts.set(key, { a, b, t: da / (da - db), next: [] });
      hit.push(key);
    }
    if (hit.length === 2) { cuts.get(hit[0])!.next.push(hit[1]); cuts.get(hit[1])!.next.push(hit[0]); }
  }
  const loops: Loop[] = [];
  const seen = new Set<string>();
  for (const start of cuts.keys()) {
    if (seen.has(start)) continue;
    const loop: Loop = [];
    let cur: string | undefined = start;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      const c: { a: number; b: number; t: number; next: string[] } = cuts.get(cur)!;
      loop.push({ a: c.a, b: c.b, t: c.t });
      cur = c.next.find((k) => !seen.has(k));
    }
    if (loop.length > 8) loops.push(loop);
  }
  return loops;
}
const pt = (p: Float64Array, c: Loop[number]) => [0, 1, 2].map((a) => p[c.a * 3 + a] * (1 - c.t) + p[c.b * 3 + a] * c.t);
const centre = (l: Loop) => [0, 1, 2].map((a) => l.reduce((s, c) => s + pt(avgBody, c)[a], 0) / l.length);
/** The loop whose centre is closest to a point: separates torso from arms and one leg from the other. */
const pick = (loops: Loop[], near: number[]) =>
  loops.reduce((best, l) => (Math.hypot(...centre(l).map((x, i) => x - near[i])) < Math.hypot(...centre(best).map((x, i) => x - near[i])) ? l : best));
const perimeter = (l: Loop) => l.reduce((s, c, i) => s + Math.hypot(...pt(avgBody, c).map((x, a) => x - pt(avgBody, l[(i + 1) % l.length])[a])), 0);
const torso = (y: number) => pick(slice([0, y, 0], [0, 1, 0]), [0, y, 0]);

const nippleY = nippleVerts.reduce((s, v) => s + avgBody[v * 3 + 1], 0) / nippleVerts.length;
let crotchV = -1;
for (let v = 0; v < BODY_VERTS; v++)
  if (Math.abs(avgBody[v * 3]) < 0.6 && avgBody[v * 3 + 1] > J.calf_l[1] && (crotchV < 0 || avgBody[v * 3 + 1] < avgBody[crotchV * 3 + 1])) crotchV = v;
const crotchY = avgBody[crotchV * 3 + 1];
const scan = (from: number, to: number, better: (a: number, b: number) => boolean) => {
  let best = from, val = perimeter(torso(from));
  for (let y = from; y <= to; y += 0.5) { const p = perimeter(torso(y)); if (better(p, val)) { val = p; best = y; } }
  return best;
};
const hipY = scan(crotchY + 3, crotchY + 18, (a, b) => a > b);
const waistY = scan(hipY + 12, nippleY - 9, (a, b) => a < b);
const along = (a: number[], b: number[], t: number) => a.map((x, i) => x + (b[i] - x) * t);
const limb = (a: number[], b: number[], t: number) => { const p = along(a, b, t); return pick(slice(p, b.map((x, i) => x - a[i])), p); };
const scanLimb = (a: number[], b: number[], from: number, to: number, better: (x: number, y: number) => boolean) => {
  let best = limb(a, b, from);
  for (let t = from; t <= to; t += 0.02) { const l = limb(a, b, t); if (better(perimeter(l), perimeter(best))) best = l; }
  return best;
};
const loops: Record<string, Loop> = {
  neck: scanLimb(J.neck_01, J.head, 0.15, 0.75, (a, b) => a < b),
  neckBase: limb(J.neck_01, J.head, 0.0),
  bust: torso(nippleY),
  underbust: torso(nippleY - 7),
  waist: torso(waistY),
  highHip: torso((waistY + hipY) / 2),
  hips: torso(hipY),
  thigh: pick(slice([J.thigh_l[0], crotchY - 2.5, 0], [0, 1, 0]), [J.thigh_l[0], crotchY - 2.5, 0]),
  knee: limb(J.thigh_l, J.calf_l, 1),
  calf: scanLimb(J.calf_l, J.foot_l, 0.1, 0.6, (a, b) => a > b),
  ankle: scanLimb(J.calf_l, J.foot_l, 0.65, 0.95, (a, b) => a < b),
  upperarm: limb(J.upperarm_l, J.lowerarm_l, 0.52),
  forearm: scanLimb(J.lowerarm_l, J.hand_l, 0.1, 0.4, (a, b) => a > b),
  wrist: limb(J.lowerarm_l, J.hand_l, 0.95),
};
for (const [k, l] of Object.entries(loops)) console.log(k.padEnd(10), 'points', String(l.length).padStart(3), 'girth', perimeter(l).toFixed(1).padStart(6), 'y', centre(l)[1].toFixed(1));

// Single-vertex landmarks used for lengths and garment placement.
const nearest = (score: (x: number, y: number, z: number, v: number) => number) => {
  let best = 0, s = Infinity;
  for (let v = 0; v < BODY_VERTS; v++) { const k = score(avgBody[v * 3], avgBody[v * 3 + 1], avgBody[v * 3 + 2], v); if (k < s) { s = k; best = v; } }
  return best;
};
const nk = centre(loops.neckBase);
const landmarks: Record<string, number> = {
  crotch: crotchV,
  // Bony tip of the shoulder: the highest skin point just outside the shoulder joint.
  shoulderL: nearest((x, y, z) => Math.hypot(x - (J.upperarm_l[0] + 1.6), (z - J.upperarm_l[2]) * 0.6) * 4 - y),
  shoulderR: nearest((x, y, z) => Math.hypot(x + (J.upperarm_l[0] + 1.6), (z - J.upperarm_l[2]) * 0.6) * 4 - y),
  // Side of the neck where a shoulder seam starts ("high point shoulder" on a size chart).
  neckSideL: nearest((x, y, z) => Math.hypot(x - 6.6, y - nk[1] - 1, (z - nk[2]) * 0.7) + (z > nk[2] + 4 ? 10 : 0)),
  neckSideR: nearest((x, y, z) => Math.hypot(x + 6.6, y - nk[1] - 1, (z - nk[2]) * 0.7) + (z > nk[2] + 4 ? 10 : 0)),
  nape: nearest((x, y, z) => Math.abs(x) * 5 + Math.abs(y - nk[1] - 1) * 2 + z),
  top: nearest((_x, y) => -y),
};

// ---------------------------------------------------------------- paint masks in UV space
const S = 2048;
const posMap = new Float32Array(S * S * 3).fill(NaN);
quads.forEach((q, f) => {
  for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) {
    const P = [i, j, k].map((c) => [uvs[quadUvs[f][c] * 2] * S, (1 - uvs[quadUvs[f][c] * 2 + 1]) * S]);
    const V = [i, j, k].map((c) => q[c]);
    const area = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]);
    if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.floor(Math.min(...P.map((p) => p[0]))) - 1, x1 = Math.ceil(Math.max(...P.map((p) => p[0]))) + 1;
    const y0 = Math.floor(Math.min(...P.map((p) => p[1]))) - 1, y1 = Math.ceil(Math.max(...P.map((p) => p[1]))) + 1;
    for (let y = Math.max(0, y0); y <= Math.min(S - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(S - 1, x1); x++) {
      const px = x + 0.5, py = y + 0.5;
      const b1 = ((px - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (py - P[0][1])) / area;
      const b2 = ((P[1][0] - P[0][0]) * (py - P[0][1]) - (px - P[0][0]) * (P[1][1] - P[0][1])) / area;
      const b0 = 1 - b1 - b2;
      const o = (y * S + x) * 3;
      const inside = Math.min(b0, b1, b2);
      if (inside < -0.35 || (inside < 0 && !Number.isNaN(posMap[o]))) continue; // slight bleed over UV seams
      for (let a = 0; a < 3; a++) posMap[o + a] = b0 * avgBody[V[0] * 3 + a] + b1 * avgBody[V[1] * 3 + a] + b2 * avgBody[V[2] * 3 + a];
    }
  }
});
const smooth = (e0: number, e1: number, x: number) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
const xj = jointPos(avgBody).slice(joints.length * 2);
const eye = xj[0];
const headC = along(xj[2], xj[3], 0.5);
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
// Eyebrow = many short tapered strokes following an arched line above the eye.
const strokes = Array.from({ length: 620 }, () => {
  const t = rnd(), across = (rnd() - 0.5) * 2;
  const thick = (0.42 * (1 - Math.pow(Math.abs(t - 0.3) * 1.35, 2.2))) * (t > 0.9 ? 0.5 : 1);
  const x = eye[0] - 1.55 + t * 4.15;
  const y = eye[1] + 1.72 + 0.62 * Math.sin(Math.min(1, t * 1.18) * Math.PI * 0.62) - (t > 0.66 ? (t - 0.66) * 1.5 : 0) + across * Math.max(0.05, thick) * 0.62;
  const ang = 1.15 - t * 1.25 + (rnd() - 0.5) * 0.35;
  return { x, y, dx: Math.cos(ang), dy: Math.sin(ang), len: 0.34 + rnd() * 0.36, k: 0.55 + rnd() * 0.45 };
});
const skin = Buffer.alloc(S * S * 3);
const layer = Buffer.alloc(S * S * 3);
const blob = (p: number[], c: number[], r: number) => Math.exp(-((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2) / (r * r));
const J2 = Object.fromEntries(joints.map((j, i) => [j.name, jointPos(avgBody)[i * 2]])) as Record<string, number[]>;
const knuckles = ['index_01', 'middle_01', 'ring_01', 'pinky_01', 'index_02', 'middle_02', 'ring_02', 'pinky_02', 'index_03', 'middle_03', 'ring_03', 'pinky_03', 'thumb_02', 'thumb_03'].map((n) => J2[n + '_l']);
const shoulderX = avgBody[landmarks.shoulderL * 3];
const strapIn = shoulderX * 0.42, strapOut = shoulderX * 0.74;
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const i = y * S + x, o = i * 3;
  if (Number.isNaN(posMap[o])) continue;
  const p = [Math.abs(posMap[o]), posMap[o + 1], posMap[o + 2]];
  const u = (x + 0.5) / S, v = 1 - (y + 0.5) / S;
  // --- skin
  skin[o] = 255 * sample(mLips, u, v);
  const cheek = 0.75 * blob(p, [eye[0] + 1.4, eye[1] - 3.4, eye[2] + 2], 2.1);
  const nose = 0.6 * blob(p, [0, eye[1] - 3.6, eye[2] + 4.6], 1.5);
  const ears = 0.7 * sample(mEars, u, v);
  const lids = 0.45 * sample(mLids, u, v);
  const hand = Math.max(...knuckles.map((k) => 0.5 * blob(p, k, 1.0)));
  const elbow = 0.4 * blob(p, J2.lowerarm_l, 4.2), knee = 0.35 * blob(p, [J2.calf_l[0], J2.calf_l[1], J2.calf_l[2] + 5], 4.6);
  const toes = 0.45 * smooth(J2.ball_l[2] + 2, J2.ball_l[2] + 7, p[2]) * smooth(12, 4, p[1] - J2.ball_l[1]);
  skin[o + 1] = 255 * Math.min(1, Math.max(cheek, nose, ears, lids, hand, elbow, knee, toes));
  if (sample(mFace, u, v) > 0.5 && p[1] > eye[1] + 0.8 && p[1] < eye[1] + 3.6 && p[0] < eye[0] + 3.6) {
    let b = 0;
    for (const s of strokes) {
      const rx = p[0] - s.x, ry = p[1] - s.y, l = rx * s.dx + ry * s.dy, n = Math.abs(rx * s.dy - ry * s.dx);
      if (l < 0 || l > s.len) continue;
      b = Math.max(b, s.k * smooth(0.075, 0.02, n) * (1 - (l / s.len) * 0.5));
    }
    const t = (p[0] - (eye[0] - 1.55)) / 4.15;
    if (t > 0 && t < 1) {
      const mid = eye[1] + 1.95 + 0.62 * Math.sin(Math.min(1, t * 1.18) * Math.PI * 0.62) - (t > 0.66 ? (t - 0.66) * 1.5 : 0);
      b = Math.max(b, 0.42 * smooth(0.5, 0.05, Math.abs(p[1] - mid) / Math.max(0.12, 0.75 * (1 - Math.pow(Math.abs(t - 0.3) * 1.35, 2.2)))) * smooth(0, 0.12, t) * smooth(1, 0.8, t));
    }
    skin[o + 2] = 255 * Math.min(1, b);
  }
  // --- base layer: a fitted sleeveless top and mid-thigh shorts, like the suit worn in a body scanner
  const front = p[2] > J2.spine_03[2] - 1;
  const legLine = crotchY - 13 - (p[0] - J2.thigh_l[0]) * 0.12;
  const neckDrop = front ? 9.5 : 5.5;
  const neckY = J2.neck_01[1] - 1.5 - neckDrop * Math.sqrt(Math.max(0, 1 - (p[0] / strapIn) ** 2));
  const armY = nippleY + 8.5;
  const armX = p[1] > armY ? strapOut + (shoulderX * 0.98 - strapOut) * (1 - smooth(armY, armY + 6.5, p[1])) : 1e3;
  const onArm = p[0] > shoulderX * 0.93 && p[1] > armY - 24 - (p[0] - shoulderX) * 1.0 && p[1] > crotchY + 6 && p[0] > shoulderX * 0.93 + Math.max(0, armY - p[1]) * 0.02;
  let d = Math.min(p[1] - legLine, 60);
  d = Math.min(d, p[0] < strapIn ? neckY - p[1] : J2.neck_01[1] + 6 - p[1], p[0] < strapIn ? 99 : p[0] - strapIn + (neckY + neckDrop < p[1] ? 0 : 99));
  d = Math.min(d, armX - p[0]);
  if (onArm && p[1] > crotchY + 8) d = Math.min(d, shoulderX * 0.93 - p[0]);
  layer[o] = 255 * smooth(-0.08, 0.08, d);
  const hem = Math.min(Math.abs(d - 0.9), Math.abs(p[1] - (hipY + waistY) / 2 - 2) < 60 ? Math.abs(p[1] - ((hipY + waistY) / 2 + 2)) : 9, 9);
  layer[o + 1] = d > 0 ? 255 * smooth(0.12, 0.03, hem) : 0;
  layer[o + 2] = 255 * Math.max(sample(mNailsH, u, v), sample(mNailsF, u, v));
}
await Promise.all([
  sharp(skin, { raw: { width: S, height: S, channels: 3 } }).blur(0.6).webp({ quality: 90, smartSubsample: true }).toFile(join(OUT, 'skin-masks.webp')),
  sharp(layer, { raw: { width: S, height: S, channels: 3 } }).webp({ quality: 92, smartSubsample: true }).toFile(join(OUT, 'layer-mask.webp')),
]);

// ---------------------------------------------------------------- write body.bin
const chunks: Buffer[] = [];
let offset = 0;
const put = (arr: ArrayBufferView) => {
  const pad = (4 - (offset % 4)) % 4;
  if (pad) { chunks.push(Buffer.alloc(pad)); offset += pad; }
  const at = offset;
  const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  chunks.push(b);
  offset += b.length;
  return at;
};
// Render vertices: a body vertex is repeated where the UV map has a seam.
const remap = new Map<string, number>();
const rv: number[] = [], ruv: number[] = [], rtri: number[] = [];
quads.forEach((q, f) => {
  const c = q.map((v, k) => {
    const key = v + '_' + quadUvs[f][k];
    let r = remap.get(key);
    if (r === undefined) { r = rv.length; remap.set(key, r); rv.push(v); ruv.push(uvs[quadUvs[f][k] * 2], uvs[quadUvs[f][k] * 2 + 1]); }
    return r;
  });
  rtri.push(c[0], c[1], c[2], c[0], c[2], c[3]);
});
const meta = {
  version: 1,
  licence: 'Derived from MakeHuman base mesh and targets (CC0 1.0), via the anny package by NAVER Corp.',
  verts: BODY_VERTS,
  base: put(Float32Array.from(base.subarray(0, BODY_VERTS * 3))),
  tris: { at: put(Uint16Array.from(tris.flat())), n: tris.length },
  render: { n: rv.length, vert: put(Uint16Array.from(rv)), uv: put(Float32Array.from(ruv)), tri: put(Uint16Array.from(rtri)) },
  skin: { idx: put(skinIdx), w: put(skinW) },
  joints: joints.map((j) => ({ name: j.name, parent: j.parent })),
  extra: extra.map((e) => e.name),
  jointBase: put(Float32Array.from(jointPos(base).flat())),
  jointCount: jointSets.length,
  morphs: morphs.map((m) => {
    const idx: number[] = [];
    let max = 1e-6;
    for (let v = 0; v < BODY_VERTS; v++) {
      const a = Math.max(Math.abs(m.d[v * 3]), Math.abs(m.d[v * 3 + 1]), Math.abs(m.d[v * 3 + 2]));
      if (a > 0.004) idx.push(v);
      max = Math.max(max, a);
    }
    const q = new Int16Array(idx.length * 3);
    idx.forEach((v, i) => { for (let a = 0; a < 3; a++) q[i * 3 + a] = Math.round((m.d[v * 3 + a] / max) * 32767); });
    return { name: m.name, n: idx.length, scale: max / 32767, idx: put(Uint16Array.from(idx)), d: put(q), joints: put(Float32Array.from(jointPos(m.d).flat())) };
  }),
  loops: Object.fromEntries(Object.entries(loops).map(([k, l]) => [k, { n: l.length, ab: put(Uint16Array.from(l.flatMap((c) => [c.a, c.b]))), t: put(Float32Array.from(l.map((c) => c.t))) }])),
  landmarks,
};
const json = Buffer.from(JSON.stringify(meta));
const head = Buffer.alloc(8);
head.write('BID1', 0);
head.writeUInt32LE(json.length, 4);
const padJson = Buffer.alloc((4 - ((8 + json.length) % 4)) % 4, 0x20);
head.writeUInt32LE(json.length + padJson.length, 4);
writeFileSync(join(OUT, 'body.bin'), Buffer.concat([head, json, padJson, ...chunks]));
console.log('render verts', rv.length, 'morphs', morphs.length, 'bytes', offset, 'head', headC.map((x) => x.toFixed(1)).join(','));
