/** Trousers, jeans, shorts and skirts. */
import { bezier, buildGarment, mirrored, reversed, type EdgeDef, type GarmentMesh, type PanelDef } from './pattern.ts';
import type { BodyFrame } from './frame.ts';
import type { Attachment } from '../cloth/sim.ts';
import { clamp, lerp, smoothstep, type V2, type V3 } from '../math.ts';

/** Flat garment measurements in cm. All widths are half circumferences, garment lying flat. */
export interface BottomSpec {
  waist: number;
  hip: number;
  /** Crotch seam to the top of the waistband, front. */
  rise: number;
  inseam: number;
  thigh: number;
  knee?: number;
  /** Leg opening. */
  hem: number;
  waistband?: number;
  /** Elasticated waist (joggers): grips the body instead of hanging from it. */
  elastic?: boolean;
  ribCuff?: number;
}

/** Height at which the waistband sits when the crotch seam is at its natural place. */
export const waistbandY = (f: BodyFrame, g: BottomSpec) => f.crotchY - 1.2 + g.rise;

export function bottomPattern(f: BodyFrame, g: BottomSpec, ease = 2): PanelDef[] {
  const WB = g.waistband ?? 3.8, cuff = g.ribCuff ?? 0;
  const rise = g.rise - WB, IN = Math.max(4, g.inseam - cuff), HQ = g.hip / 2, WQ = g.waist / 2;
  const total = Math.max(3, 2 * g.thigh - 2 * HQ); // crotch extensions, front + back
  const knee = g.knee ?? lerp(g.thigh, g.hem, 0.62), kneeY = -Math.min(IN * 0.52, f.crotchY * 0.47);
  const hemHalf = g.hem + (cuff ? 1.5 : 0);
  const topY = f.crotchY - 1.2;
  const inseamBody = f.crotchY;

  const legPanel = (back: boolean): EdgeDef[] => {
    const ext = total * (back ? 0.64 : 0.36), riseHere = rise + (back ? 3.2 : 0), shift = back ? 1.6 : 0.4;
    // Darts: the panel is cut wider than the waistband and the extra width is taken in when they are sewn together.
    const WT = WQ + clamp((HQ - WQ - 1.5) * (back ? 0.62 : 0.42), 0, 6);
    const width = HQ + ext, cx = (HQ - ext) / 2, w = (t: number) => (back ? 1.04 : 0.96) * t;
    const kn = Math.min(w(knee) / 2, width / 2 + 0.5), hm = w(hemHalf) / 2;
    const inner: V2[] = kneeY > -IN + 6
      ? [...bezier([cx - hm, -IN], [cx - lerp(hm, kn, 0.45), lerp(-IN, kneeY, 0.45)], [cx - kn, lerp(-IN, kneeY, 0.8)], [cx - kn, kneeY], 10), ...bezier([cx - kn, kneeY], [cx - kn - 0.2, kneeY * 0.6], [-ext + 0.9, -7], [-ext, 0], 12).slice(1)]
      : [[cx - hm, -IN], [-ext, 0]];
    const hipLevel = rise * 0.3;
    const outer: V2[] = kneeY > -IN + 6
      ? [...bezier([cx + hm, -IN], [cx + lerp(hm, kn, 0.45), lerp(-IN, kneeY, 0.45)], [cx + kn, lerp(-IN, kneeY, 0.8)], [cx + kn, kneeY], 10), ...bezier([cx + kn, kneeY], [cx + kn + 0.4, kneeY * 0.55], [HQ - 0.2, -5], [HQ, hipLevel], 12).slice(1), ...bezier([HQ, hipLevel], [HQ + 0.1, hipLevel + rise * 0.26], [lerp(shift + WT, HQ, 0.45), rise * 0.78], [shift + WT, rise], 10).slice(1)]
      : [[cx + hm, -IN], [HQ, hipLevel], [shift + WT, rise]];
    const crotch = bezier([-ext, 0], [-ext * 0.35, 0.3], [0, ext * 0.55], [back ? shift * 0.35 : 0, ext * (back ? 1.35 : 1.5)], 12);
    const N = back ? 'B' : 'F';
    return [
      { pts: [[cx - hm, -IN], [cx + hm, -IN]], ...(cuff ? { seam: 'cuff' + N } : {}) },
      { pts: outer, seam: 'out' },
      { pts: [[shift + WT, rise], [shift, riseHere]], seam: 'waist' + N },
      { pts: [[shift, riseHere], ...reversed(crotch)], seam: 'centre' + N, rev: true },
      { pts: reversed(inner), seam: 'in', rev: true },
    ];
  };
  const place = (back: boolean, side: number) => {
    const ext = total * (back ? 0.64 : 0.36), cx = (HQ - ext) / 2;
    return ([x, y]: V2): V3 => {
      const Y = topY + (y > 0 ? y * (rise + (back ? 0 : 0)) / (rise + (back ? 3.2 * (1 - clamp(x / HQ, 0, 1)) : 0)) : (y * Math.min(IN, inseamBody - 5)) / IN);
      const row = f.torso(Math.max(Y, f.crotchY)), a = row.a + ease, zf = row.front + ease, zb = row.back - ease, zc = (zf + zb) / 2;
      const wTop = lerp(HQ, WQ + 1, clamp(y / rise, 0, 1)), phi = (clamp(x / wTop, 0, 1.05) * Math.PI) / 2;
      const pelvis: V3 = [Math.max(0.15, a * Math.sin(phi)), Y, zc + (back ? zb - zc : zf - zc) * Math.pow(Math.max(0, Math.cos(phi)), 0.7)];
      const l = f.leg(Math.max(6, Math.min(Y, f.crotchY - 1))), half = lerp(HQ + ext, y < kneeY ? hemHalf : knee, clamp(-y / IN, 0, 1)) / 2;
      const t = clamp((x - cx) / half, -1, 1);
      // Start as a tube with the garment's own circumference, so that wide legs do not have to unfold from around the ankle.
      const tube = (half * 2) / Math.PI, grow = Math.max(1, tube / (0.5 * (l.rx + l.rz) + ease)), rx = (l.rx + ease) * grow, rz = (l.rz + ease) * grow, mx = Math.max(l.x, Math.min(rx + 0.5, l.x + 5)), inner = Math.min(rx, mx - 0.4);
      const leg: V3 = [mx + (t < 0 ? inner : rx) * Math.sin((t * Math.PI) / 2), Y, l.z + (back ? -1 : 1) * rz * Math.cos((t * Math.PI) / 2)];
      const k = smoothstep(-3, 8, y), p: V3 = [lerp(leg[0], pelvis[0], k), lerp(leg[1], pelvis[1], k), lerp(leg[2], pelvis[2], k)];
      return [p[0] * side, p[1], p[2]];
    };
  };
  const panels: PanelDef[] = [];
  for (const side of [1, -1]) for (const back of [false, true]) {
    const S = side > 0 ? 'L' : 'R', e = legPanel(back).map((q) => ({ ...q, seam: q.seam && (q.seam.startsWith('centre') ? q.seam : q.seam + S) }));
    panels.push({
      name: (back ? 'back' : 'front') + S, part: 'main', flip: back, place: ([x, y]) => place(back, side)([x * side, y]),
      edges: side > 0 ? e : [...e].reverse().map((q) => ({ ...q, pts: reversed(mirrored(q.pts)), rev: !q.rev })),
    });
    if (cuff) {
      const W = (g.hem * 0.78) / 2, cxp = (HQ - total * (back ? 0.64 : 0.36)) / 2;
      const pts: EdgeDef[] = [
        { pts: [[-W, -cuff], [W, -cuff]] }, { pts: [[W, -cuff], [W, 0]], seam: 'cuffo' + S }, { pts: [[W, 0], [-W, 0]], seam: (back ? 'cuffB' : 'cuffF') + S, rev: true }, { pts: [[-W, 0], [-W, -cuff]], seam: 'cuffi' + S, rev: true },
      ];
      panels.push({
        name: (back ? 'cuffB' : 'cuffF') + S, part: 'rib', flip: back, stretch: 0.25, bend: 2,
        place: ([x, y]) => { const q = place(back, side)([cxp + ((x * side) / W) * (hemHalf / 2), -IN]); return [q[0], q[1] + y * 0.6, q[2]]; },
        edges: side > 0 ? pts : [...pts].reverse().map((q) => ({ ...q, pts: reversed(mirrored(q.pts)), rev: !q.rev })),
      });
    }
  }
  // Waistband: one strip from the centre front, round the body, back to the centre front.
  const bandY = topY + rise, len = g.waist * 2;
  panels.push({
    name: 'waistband', part: g.elastic ? 'rib' : 'waistband', flip: false, stretch: g.elastic ? 0.2 : 4, bend: g.elastic ? 2 : 6,
    place: ([x, y]) => {
      const phi = (x / len) * Math.PI * 2, row = f.torso(bandY + y), a = row.a + ease, zf = row.front + ease, zb = row.back - ease, zc = (zf + zb) / 2, c = Math.cos(phi);
      return [a * Math.sin(phi), bandY + y + (1 - c) * 0.8, zc + (c > 0 ? zf - zc : zc - zb) * c];
    },
    edges: [
      { pts: [[0, 0], [len / 4, 0]], seam: 'waistFL', rev: true }, { pts: [[len / 4, 0], [len / 2, 0]], seam: 'waistBL' },
      { pts: [[len / 2, 0], [(3 * len) / 4, 0]], seam: 'waistBR', rev: true }, { pts: [[(3 * len) / 4, 0], [len, 0]], seam: 'waistFR' },
      { pts: [[len, 0], [len, WB]], seam: 'bandv' }, { pts: [[len, WB], [0, WB]] }, { pts: [[0, WB], [0, 0]], seam: 'bandv', rev: true },
    ],
  });
  return panels;
}

export interface BottomBuild { mesh: GarmentMesh; attach: Attachment[]; side: Int8Array }

export function buildBottom(f: BodyFrame, g: BottomSpec, h: number): BottomBuild {
  const mesh = buildGarment(bottomPattern(f, g), h), y = waistbandY(f, g);
  const attach: Attachment[] = [], side = new Int8Array(mesh.n), done = new Set<number>();
  const band = mesh.panels.findIndex((p) => p.name === 'waistband'), WB = g.waistband ?? 3.8;
  for (let i = 0; i < mesh.rn; i++) {
    const p = mesh.particle[i], panel = mesh.panels[mesh.panel[i]];
    if (mesh.panel[i] === band) {
      // A belt line: slightly lower in front than at the back, like real trousers.
      if (!done.has(p)) { done.add(p); const c = Math.cos((mesh.uv[i * 2] / (g.waist * 2)) * Math.PI * 2); attach.push({ i: p, y: y - WB + mesh.uv[i * 2 + 1] + (1 - c) * 0.9, k: 0.06 }); }
    } else if (mesh.uv[i * 2 + 1] < -1.5) side[p] = /L$/.test(panel.name) ? 1 : -1;
  }
  for (const v of [...(mesh.seams.centreF?.[0] ?? []), ...(mesh.seams.centreB?.[0] ?? [])]) side[mesh.particle[v]] = 0;
  return { mesh, attach, side };
}

export interface SkirtSpec { waist: number; hip: number; length: number; hem: number; waistband?: number }

export function buildSkirt(f: BodyFrame, g: SkirtSpec, h: number): BottomBuild {
  const WB = g.waistband ?? 3, L = g.length - WB, y0 = f.waistY - 1, ease = 2, drop = Math.min(20, L * 0.4);
  const side: V2[] = [...bezier([g.hem / 2, -L], [g.hem / 2, -L * 0.7], [g.hip / 2 + 0.3, -drop - 6], [g.hip / 2, -drop], 12), ...bezier([g.hip / 2, -drop], [g.hip / 2, -drop * 0.6], [g.waist / 2 + 0.6, -4], [g.waist / 2, 0], 10).slice(1)];
  const place = (back: boolean) => ([x, y]: V2): V3 => {
    const Y = y0 + y, row = f.torso(Math.max(Y, f.crotchY)), leg = f.leg(Math.min(Y, f.crotchY - 1));
    const a = Math.max(row.a, Y < f.crotchY ? leg.x + leg.rx : 0) + ease, zf = row.front + ease, zb = row.back - ease, zc = (zf + zb) / 2;
    const w = y > -drop ? lerp(g.waist / 2, g.hip / 2, clamp(-y / drop, 0, 1)) : lerp(g.hip / 2, g.hem / 2, clamp((-y - drop) / (L - drop), 0, 1)), phi = (clamp(x / w, -1, 1) * Math.PI) / 2;
    const grow = Math.max(1, ((w * 4) / Math.PI) / (a + (zf - zb) / 2));
    return [a * grow * Math.sin(phi), Y, zc + (back ? zb - zc : zf - zc) * grow * Math.pow(Math.max(0, Math.cos(phi)), 0.7)];
  };
  const panel = (back: boolean): PanelDef => ({
    name: back ? 'back' : 'front', part: 'main', flip: back, place: place(back),
    edges: [{ pts: [[-g.hem / 2, -L], [g.hem / 2, -L]] }, { pts: side, seam: 'sideL' }, { pts: [[g.waist / 2, 0], [-g.waist / 2, 0]], seam: back ? 'waistB' : 'waistF' }, { pts: reversed(mirrored(side)), seam: 'sideR', rev: true }],
  });
  const band = (back: boolean): PanelDef => ({
    name: back ? 'bandB' : 'bandF', part: 'waistband', flip: back, stretch: 4, bend: 6, place: ([x, y]) => { const q = place(back)([x, 0]); return [q[0], q[1] + y, q[2]]; },
    edges: [{ pts: [[-g.waist / 2, 0], [g.waist / 2, 0]], seam: back ? 'waistB' : 'waistF', rev: true }, { pts: [[g.waist / 2, 0], [g.waist / 2, WB]], seam: 'bandL' }, { pts: [[g.waist / 2, WB], [-g.waist / 2, WB]] }, { pts: [[-g.waist / 2, WB], [-g.waist / 2, 0]], seam: 'bandR', rev: true }],
  });
  const mesh = buildGarment([panel(false), panel(true), band(false), band(true)], h), attach: Attachment[] = [], seen = new Set<number>();
  for (let i = 0; i < mesh.rn; i++) if (mesh.panels[mesh.panel[i]].part === 'waistband' && !seen.has(mesh.particle[i])) { seen.add(mesh.particle[i]); attach.push({ i: mesh.particle[i], y: y0 + mesh.uv[i * 2 + 1], k: 0.06 }); }
  return { mesh, attach, side: new Int8Array(mesh.n) };
}
