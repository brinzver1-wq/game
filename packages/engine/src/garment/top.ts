/** T-shirts, long sleeves, sweatshirts, shirts and jackets. */
import { bezier, buildGarment, mirrored, polyLength, reversed, samplePoly, type GarmentMesh, type PanelDef } from './pattern.ts';
import type { BodyFrame } from './frame.ts';
import { clamp, cross3, lerp, lerp3, norm3, smoothstep, sub3, type V2, type V3 } from '../math.ts';

/** Flat garment measurements in cm, named the way size charts name them. */
export interface TopSpec {
  /** Pit to pit, garment lying flat. */
  chest: number;
  /** High point of the shoulder to hem. */
  length: number;
  /** Seam to seam across the back. */
  shoulder: number;
  /** Shoulder seam to cuff. 0 = sleeveless. */
  sleeve: number;
  hem?: number;
  /** Sleeve width at the armhole, flat. */
  bicep?: number;
  /** Sleeve opening, flat. */
  cuff?: number;
  neckWidth?: number;
  neckDepth?: number;
  neck?: 'crew' | 'v' | 'stand' | 'collar' | 'none';
  /** Heights of ribbed trims in cm. */
  ribHem?: number;
  ribCuff?: number;
  /** Open front (jackets, open shirts). */
  open?: boolean;
}

export function topPattern(f: BodyFrame, g: TopSpec, ease = 2.2): PanelDef[] {
  const C = g.chest / 2, SH = Math.min(g.shoulder / 2, C + 6), NW = (g.neckWidth ?? 18) / 2, ND = g.neckDepth ?? 9.5, BND = 2.2;
  const ribHem = g.ribHem ?? 0, ribCuff = g.ribCuff ?? 0;
  const L = g.length - ribHem, HEM = (g.hem ?? g.chest) / 2 + (ribHem ? 1.5 : 0);
  const drop = Math.max(2.5, (SH - NW) * 0.33);
  const AD = Math.min(L - 12, 15 + g.chest * 0.205 + Math.max(0, SH - 24) * 0.25);
  const inset = clamp(C - SH, 0, 5) * 0.42;
  const hollow = (k: number) => bezier([SH, -drop], [SH - inset * k, lerp(-drop, -AD, 0.5)], [lerp(SH, C, 0.12) - inset * k * 0.8, -AD + 1.2], [C, -AD]);
  const armF = reversed(hollow(1.15)), armB = reversed(hollow(0.75));
  const neckF = g.neck === 'v' ? [[NW, 0], [NW * 0.93, -ND * 0.18], [0.01, -ND]] as V2[] : bezier([NW, 0], [NW * 0.98, -ND * 0.62], [NW * 0.58, -ND], [0, -ND]);
  const neckB = bezier([NW, 0], [NW * 0.9, -BND * 0.85], [NW * 0.5, -BND], [0, -BND]);
  const side: V2[] = [[HEM, -L], [lerp(HEM, C, 0.5) - (ribHem ? 0 : 0.6), lerp(-L, -AD, 0.5)], [C, -AD]];
  const hps = f.neckY + 0.8;

  // --- initial placement
  const yDrop = 1.02;
  const wall = (x: number, y: number, back: boolean): V3 => {
    const Y = hps + y * yDrop, row = f.torso(Math.min(Y, f.armpitY + 3)), below = f.torso(Math.max(f.crotchY + 2, Math.min(Y - 3, f.armpitY)));
    const a = Math.max(row.a, below.a) + ease, zf = Math.max(row.front, below.front) + ease, zb = Math.min(row.back, below.back) - ease, zc = (zf + zb) / 2;
    const w = y < -AD ? lerp(C, HEM, (-y - AD) / (L - AD || 1)) : C;
    const phi = (clamp(x / w, -1.1, 1.1) * Math.PI) / 2;
    const ell: V3 = [a * Math.sin(phi), Y, zc + (back ? zb - zc : zf - zc) * Math.pow(Math.max(0, Math.cos(phi)), 0.8)];
    // Near the shoulder seam the panel bends over the top of the shoulder.
    const ax = Math.abs(x), seamY = ax < NW ? 0 : lerp(0, -drop, clamp((ax - NW) / (SH - NW), 0, 1.2));
    const s = clamp((seamY - y) / 13, 0, 1), r = f.ridge(clamp(ax, NW * 0.8, SH));
    const top: V3 = [x, Math.max(r.y + 1.3, hps + seamY - 1), r.z + (back ? -0.4 : 0.4)];
    const k = Math.sqrt(1 - (1 - s) ** 2);
    return [lerp(top[0], ell[0], s), Math.max(ell[1] + (1 - s) * Math.max(0, top[1] - (hps + seamY)), Math.min(ell[1], top[1])), lerp(top[2], ell[2], k)];
  };
  const panels: PanelDef[] = [];
  const hemSeam = (n: string) => (ribHem ? { seam: n } : {});
  const neckSeam = (n: string) => (g.neck && g.neck !== 'none' && g.neck !== 'v' ? { seam: n } : {});
  if (!g.open) {
    panels.push({
      name: 'front', part: 'main', place: ([x, y]) => wall(x, y, false),
      edges: [
        { pts: [[-HEM, -L], [HEM, -L]], ...hemSeam('hemF') }, { pts: side, seam: 'sideL' }, { pts: armF, seam: 'armFL' }, { pts: [[SH, -drop], [NW, 0]], seam: 'shL' },
        { pts: [...neckF, ...reversed(mirrored(neckF)).slice(1)], ...neckSeam('neckF') },
        { pts: [[-NW, 0], [-SH, -drop]], seam: 'shR', rev: true }, { pts: reversed(mirrored(armF)), seam: 'armFR', rev: true }, { pts: reversed(mirrored(side)), seam: 'sideR', rev: true },
      ],
    });
  } else {
    // Two fronts that meet at the centre. `gap` leaves the jacket hanging open.
    for (const s of [1, -1]) {
      const m = (p: V2[]) => (s > 0 ? p : mirrored(p)), S = s > 0 ? 'L' : 'R';
      const edges = [
        { pts: [[0, -L], [HEM, -L]] as V2[], ...hemSeam('hemF' + S) }, { pts: side, seam: 'side' + S }, { pts: armF, seam: 'armF' + S }, { pts: [[SH, -drop], [NW, 0]] as V2[], seam: 'sh' + S },
        { pts: neckF, ...neckSeam('neckF' + S) }, { pts: [[0, -ND], [0, -L]] as V2[] },
      ];
      panels.push({
        name: 'front' + S, part: 'main',
        place: ([x, y]) => { const gap = 7.5 * smoothstep(-2, -26, y); const q = wall(Math.abs(x) + gap * (1 - Math.abs(x) / C), y, false); return [q[0] * s, q[1], q[2] + 1.2]; },
        edges: s > 0 ? edges : [...edges].reverse().map((e) => ({ ...e, pts: reversed(m(e.pts)), rev: 'seam' in e ? true : undefined })),
      });
    }
  }
  panels.push({
    name: 'back', part: 'main', flip: true, place: ([x, y]) => wall(x, y, true),
    edges: [
      { pts: [[-HEM, -L], [HEM, -L]], ...hemSeam('hemB') }, { pts: side, seam: 'sideL' }, { pts: armB, seam: 'armBL' }, { pts: [[SH, -drop], [NW, 0]], seam: 'shL' },
      { pts: [...neckB, ...reversed(mirrored(neckB)).slice(1)], ...neckSeam('neckB') },
      { pts: [[-NW, 0], [-SH, -drop]], seam: 'shR', rev: true }, { pts: reversed(mirrored(armB)), seam: 'armBR', rev: true }, { pts: reversed(mirrored(side)), seam: 'sideR', rev: true },
    ],
  });

  // --- sleeves
  if (g.sleeve > 0) {
    const B = g.bicep ?? g.chest * 0.36, CU = (g.cuff ?? B * 0.86) + (ribCuff ? 1.2 : 0), hole = (polyLength(armF) + polyLength(armB)) / 2;
    const cap = (h: number) => bezier([B, 0], [B * 0.58, h * 0.04], [B * 0.5, h], [0, h]);
    let h0 = 0.5, h1 = 22;
    for (let i = 0; i < 24; i++) { const m = (h0 + h1) / 2; if (polyLength(cap(m)) < hole) h0 = m; else h1 = m; }
    const CH = h0, SL = Math.max(4, g.sleeve - ribCuff - CH), front = cap(CH), back = reversed(mirrored(front));
    const { s: S0, e: E0, w: W0 } = f.arm, up = Math.hypot(...sub3(E0, S0)), lowLen = Math.hypot(...sub3(W0, E0)), total = up + lowLen;
    const armPoint = (a: number, th: number, r: number, side: number): V3 => {
      const c = a < up ? lerp3(S0, E0, a / up) : lerp3(E0, W0, (a - up) / lowLen);
      const d = norm3(a < up ? sub3(E0, S0) : sub3(W0, E0));
      const fr = norm3(cross3(d, norm3(cross3([0, 0, 1], d)))), out = norm3(cross3(fr[2] < 0 ? [-fr[0], -fr[1], -fr[2]] : fr, d));
      const F: V3 = fr[2] < 0 ? [-fr[0], -fr[1], -fr[2]] : fr, O: V3 = out[0] < 0 ? [-out[0], -out[1], -out[2]] : out;
      const p: V3 = [0, 1, 2].map((k) => c[k] + (O[k] * Math.cos(th) + F[k] * Math.sin(th)) * r) as V3;
      return [p[0] * side, p[1], p[2]];
    };
    const outward = SH - f.shoulderX;
    const place = (side: number) => ([x, y]: V2): V3 => {
      const w = y > 0 ? B : lerp(B, CU, -y / SL), a = Math.max(-2, CH - y + Math.max(-3, outward) - 1.5);
      return armPoint(a, (clamp(x / w, -1, 1) * Math.PI) * 0.97, f.arm.radius(a / total) + ease * 0.8, side);
    };
    for (const side of [1, -1]) {
      const S = side > 0 ? 'L' : 'R';
      panels.push({
        name: 'sleeve' + S, part: 'main', flip: side > 0 ? true : false, place: place(side),
        edges: [
          { pts: [[-CU, -SL], [CU, -SL]], ...(ribCuff ? { seam: 'cuff' + S } : {}) }, { pts: [[CU, -SL], [B, 0]], seam: 'under' + S }, { pts: front, seam: 'armF' + S },
          { pts: back, seam: 'armB' + S, rev: true }, { pts: [[-B, 0], [-CU, -SL]], seam: 'under' + S, rev: true },
        ],
      });
      if (ribCuff) {
        const W = CU * 0.74;
        panels.push({
          name: 'cuff' + S, part: 'rib', flip: side > 0 ? true : false, stretch: 0.25, bend: 2,
          place: ([x, y]) => armPoint(g.sleeve + Math.max(-3, outward) - 1.5 - ribCuff - y, (x / W) * Math.PI * 0.97, f.arm.radius(Math.min(1, (g.sleeve + outward) / total)) + ease * 0.6, side),
          edges: [{ pts: [[-W, -ribCuff], [W, -ribCuff]] }, { pts: [[W, -ribCuff], [W, 0]], seam: 'cuffv' + S }, { pts: [[W, 0], [-W, 0]], seam: 'cuff' + S, rev: true }, { pts: [[-W, 0], [-W, -ribCuff]], seam: 'cuffv' + S, rev: true }],
        });
      }
    }
  }

  // --- ribbed hem
  const hemY = (y: number) => -L + y;
  if (ribHem) {
    const W = HEM * 0.86;
    if (!g.open) for (const back of [false, true]) panels.push({
      name: back ? 'hemB' : 'hemF', part: 'rib', flip: back, stretch: 0.25, bend: 2, place: ([x, y]) => wall((x / W) * HEM, hemY(y), back),
      edges: [{ pts: [[-W, -ribHem], [W, -ribHem]] }, { pts: [[W, -ribHem], [W, 0]], seam: 'hemvL' }, { pts: [[W, 0], [-W, 0]], seam: back ? 'hemB' : 'hemF', rev: true }, { pts: [[-W, 0], [-W, -ribHem]], seam: 'hemvR', rev: true }],
    });
    else {
      const fl = panels.find((p) => p.name === 'frontL')!.place, fr = panels.find((p) => p.name === 'frontR')!.place;
      panels.push({
        name: 'hemB', part: 'rib', flip: true, stretch: 0.25, bend: 2, place: ([x, y]) => wall((x / W) * HEM, hemY(y), true),
        edges: [{ pts: [[-W, -ribHem], [W, -ribHem]] }, { pts: [[W, -ribHem], [W, 0]], seam: 'hemvL' }, { pts: [[W, 0], [-W, 0]], seam: 'hemB', rev: true }, { pts: [[-W, 0], [-W, -ribHem]], seam: 'hemvR', rev: true }],
      }, {
        name: 'hemFL', part: 'rib', stretch: 0.25, bend: 2, place: ([x, y]) => fl([(x / W) * HEM, hemY(y)]),
        edges: [{ pts: [[0, -ribHem], [W, -ribHem]] }, { pts: [[W, -ribHem], [W, 0]], seam: 'hemvL' }, { pts: [[W, 0], [0, 0]], seam: 'hemFL', rev: true }, { pts: [[0, 0], [0, -ribHem]] }],
      }, {
        name: 'hemFR', part: 'rib', stretch: 0.25, bend: 2, place: ([x, y]) => fr([(x / W) * HEM, hemY(y)]),
        edges: [{ pts: [[-W, -ribHem], [0, -ribHem]] }, { pts: [[0, -ribHem], [0, 0]] }, { pts: [[0, 0], [-W, 0]], seam: 'hemFR', rev: false }, { pts: [[-W, 0], [-W, -ribHem]], seam: 'hemvR', rev: true }],
      });
    }
  }

  // --- neck trim: crew rib, stand collar or shirt collar
  if (g.neck && g.neck !== 'none' && g.neck !== 'v') {
    const hgt = g.neck === 'crew' ? 2 : g.neck === 'stand' ? 5 : 4.2, squeeze = g.neck === 'crew' ? 0.9 : 0.97;
    const lf = polyLength(neckF), lb = polyLength(neckB), sf = samplePoly(neckF, 20), sb = samplePoly(neckB, 20);
    /** Point on the neckline: 0 = left shoulder, going round the front to the right shoulder, then the back. */
    const ring = (d: number): V3 => {
      const at = (poly: V2[], t: number, back: boolean, sign: number): V3 => { const i = clamp(t, 0, 1) * 20, k = Math.min(19, Math.floor(i)), p: V2 = [lerp(poly[k][0], poly[k + 1][0], i - k), lerp(poly[k][1], poly[k + 1][1], i - k)]; const q = wall(p[0], p[1], back); return [q[0] * sign, q[1], q[2]]; };
      if (d < lf) return at(sf, d / lf, false, 1);
      if (d < 2 * lf) return at(sf, 2 - d / lf, false, -1);
      if (d < 2 * lf + lb) return at(sb, (d - 2 * lf) / lb, true, -1);
      return at(sb, 2 - (d - 2 * lf) / lb, true, 1);
    };
    const raise = (p: V3, y: number): V3 => { const c: V3 = [0, 0, f.body.joints.neck_01[2] + 2], k = g.neck === 'crew' ? 0.35 : 0.12; return [lerp(p[0], c[0], (y * k) / 8), p[1] + y * 0.9, lerp(p[2], c[2], (y * k) / 8)]; };
    const q = squeeze;
    if (!g.open) panels.push({
      name: 'neck', part: 'rib', flip: true, stretch: 0.5, bend: 2, place: ([x, y]) => raise(ring(x / q), y),
      edges: [
        { pts: [[0, 0], [2 * lf * q, 0]], seam: 'neckF' }, { pts: [[2 * lf * q, 0], [(2 * lf + 2 * lb) * q, 0]], seam: 'neckB', rev: true },
        { pts: [[(2 * lf + 2 * lb) * q, 0], [(2 * lf + 2 * lb) * q, hgt]], seam: 'neckv' }, { pts: [[(2 * lf + 2 * lb) * q, hgt], [0, hgt]] }, { pts: [[0, hgt], [0, 0]], seam: 'neckv', rev: true },
      ],
    });
    else {
      // Starts at the centre of the right front, runs round the back, ends at the centre of the left front.
      const total = (2 * lf + 2 * lb) * q, fr = panels.find((p) => p.name === 'frontR')!.place, fl = panels.find((p) => p.name === 'frontL')!.place;
      const open = (d: number): V3 => {
        if (d < lf) { const i = (1 - d / lf) * 20, k = Math.min(19, Math.floor(i)); return fr([-lerp(sf[k][0], sf[k + 1][0], i - k), lerp(sf[k][1], sf[k + 1][1], i - k)]); }
        if (d < lf + 2 * lb) return ring(d + lf);
        const i = clamp((d - lf - 2 * lb) / lf, 0, 1) * 20, k = Math.min(19, Math.floor(i)); return fl([lerp(sf[k][0], sf[k + 1][0], i - k), lerp(sf[k][1], sf[k + 1][1], i - k)]);
      };
      panels.push({
        name: 'collar', part: g.neck === 'collar' ? 'main' : 'rib', flip: true, stretch: 0.8, bend: 5, place: ([x, y]) => raise(open(x / q), y),
        edges: [
          { pts: [[0, 0], [lf * q, 0]], seam: 'neckFR', rev: true }, { pts: [[lf * q, 0], [(lf + 2 * lb) * q, 0]], seam: 'neckB', rev: true }, { pts: [[(lf + 2 * lb) * q, 0], [total, 0]], seam: 'neckFL' },
          { pts: [[total, 0], [total, hgt]] }, { pts: [[total, hgt], [0, hgt]] }, { pts: [[0, hgt], [0, 0]] },
        ],
      });
    }
  }
  return panels;
}

export const buildTop = (f: BodyFrame, g: TopSpec, h: number): GarmentMesh => buildGarment(topPattern(f, g), h);
