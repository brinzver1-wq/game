/** T-shirts, long sleeves, sweatshirts, hoodies, shirts, dresses and jackets. */
import { bezier, buildGarment, mirrored, polyLength, reversed, samplePoly, type EdgeDef, type GarmentMesh, type PanelDef } from './pattern.ts';
import type { BodyFrame } from './frame.ts';
import type { SimOptions, Swing } from '../cloth/sim.ts';
import { clamp, cross3, lerp, lerp3, norm3, smoothstep, sub3, type V2, type V3 } from '../math.ts';

export type Neck = 'crew' | 'v' | 'scoop' | 'mock' | 'stand' | 'collar' | 'hood' | 'none';
/** Neck finishes that open at the centre front, even when the garment itself is closed. */
const SPLIT = new Set<Neck>(['stand', 'collar', 'hood']);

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
  /** Width at the natural waist, for shaped shirts and dresses. */
  waist?: number;
  hem?: number;
  /** Sleeve width at the armhole, flat. */
  bicep?: number;
  /** Sleeve opening, flat. */
  cuff?: number;
  neckWidth?: number;
  neckDepth?: number;
  neck?: Neck;
  /** Heights of ribbed trims in cm. */
  ribHem?: number;
  ribCuff?: number;
  /** Open front (jackets, open shirts). */
  open?: boolean;
}

export function topPattern(f: BodyFrame, g: TopSpec, ease = 2.2): PanelDef[] {
  const C = g.chest / 2, SH = Math.min(g.shoulder / 2, C + 6), NW = (g.neckWidth ?? (g.neck === 'scoop' ? 22 : g.neck === 'mock' ? 15.5 : 18)) / 2, ND = g.neckDepth ?? { v: 17, scoop: 14, mock: 7, stand: 8, collar: 8.5, hood: 9.5, crew: 9.5, none: 9.5 }[g.neck ?? 'crew'], BND = 2.2;
  const ribHem = g.ribHem ?? 0, ribCuff = g.ribCuff ?? 0;
  const L = g.length - ribHem, HEM = (g.hem ?? g.chest) / 2 + (ribHem ? 1.5 : 0);
  const drop = Math.max(2.5, (SH - NW) * 0.33);
  const AD = Math.min(L - 12, 15 + g.chest * 0.205 + Math.max(0, SH - 24) * 0.25);
  const inset = clamp(C - SH, 0, 5) * 0.42;
  const hollow = (k: number) => bezier([SH, -drop], [SH - inset * k, lerp(-drop, -AD, 0.5)], [lerp(SH, C, 0.12) - inset * k * 0.8, -AD + 1.2], [C, -AD]);
  const armF = reversed(hollow(1.15)), armB = reversed(hollow(0.75));
  const neckF = g.neck === 'v' ? [[NW, 0], [NW * 0.93, -ND * 0.18], [0.01, -ND]] as V2[] : bezier([NW, 0], [NW * 0.98, -ND * 0.62], [NW * 0.58, -ND], [0, -ND]);
  const neckB = bezier([NW, 0], [NW * 0.9, -BND * 0.85], [NW * 0.5, -BND], [0, -BND]);
  // The natural waist sits about 42 cm below the shoulder point. Below it, dresses flare from the hips.
  const wy = -Math.min(42, lerp(L, AD, 0.35)), WA = g.waist ? g.waist / 2 : null;
  const side: V2[] = WA === null
    ? [[HEM, -L], [lerp(HEM, C, 0.5) - (ribHem ? 0 : 0.6), lerp(-L, -AD, 0.5)], [C, -AD]]
    : [...bezier([HEM, -L], [HEM - 0.2, lerp(-L, wy, 0.5)], [lerp(WA, HEM, 0.45), wy - Math.min(16, (L + wy) * 0.4)], [WA, wy], 12), ...bezier([WA, wy], [WA, lerp(wy, -AD, 0.4)], [C - 0.3, lerp(wy, -AD, 0.7)], [C, -AD], 8).slice(1)];
  const hps = f.neckY + 0.8;

  // --- initial placement
  const yDrop = 1.02;
  const wall = (x: number, y: number, back: boolean): V3 => {
    const Y = hps + y * yDrop, row = f.torso(Math.min(Y, f.armpitY + 3)), below = f.torso(Math.max(f.crotchY + 2, Math.min(Y - 3, f.armpitY)));
    const a = Math.max(row.a, below.a) + ease, zf = Math.max(row.front, below.front) + ease, zb = Math.min(row.back, below.back) - ease, zc = (zf + zb) / 2;
    const w = y >= -AD ? C : WA === null ? lerp(C, HEM, (-y - AD) / (L - AD || 1)) : y > wy ? lerp(C, WA, (-y - AD) / (-wy - AD)) : lerp(WA, HEM, (wy - y) / (L + wy || 1));
    const phi = (clamp(x / w, -1.1, 1.1) * Math.PI) / 2;
    // Flared skirts start with their own width instead of being squeezed around the legs.
    const grow = lerp(1, Math.max(1, ((w * 4) / Math.PI) / (a + (zf - zb) / 2)), smoothstep(f.crotchY + 12, f.crotchY - 8, Y));
    const ell: V3 = [a * grow * Math.sin(phi), Y, zc + (back ? zb - zc : zf - zc) * grow * Math.pow(Math.max(0, Math.cos(phi)), 0.8)];
    // Near the shoulder seam the panel bends over the top of the shoulder.
    const ax = Math.abs(x), seamY = ax < NW ? 0 : lerp(0, -drop, clamp((ax - NW) / (SH - NW), 0, 1.2));
    const s = clamp((seamY - y) / 13, 0, 1), r = f.ridge(clamp(ax, NW * 0.8, SH));
    const top: V3 = [x, Math.max(r.y + 1.3, hps + seamY - 1), r.z + (back ? -0.4 : 0.4)];
    const k = Math.sqrt(1 - (1 - s) ** 2);
    return [lerp(top[0], ell[0], s), Math.max(ell[1] + (1 - s) * Math.max(0, top[1] - (hps + seamY)), Math.min(ell[1], top[1])), lerp(top[2], ell[2], k)];
  };
  const panels: PanelDef[] = [];
  const hemSeam = (n: string) => (ribHem ? { seam: n } : {});
  const neck = g.neck ?? 'none', split = SPLIT.has(neck), trimmed = split || neck === 'crew' || neck === 'mock';
  const neckSeam = (n: string) => (trimmed ? { seam: n } : {});
  if (!g.open) {
    const neckEdges: EdgeDef[] = split
      ? [{ pts: neckF, seam: 'neckFL' }, { pts: reversed(mirrored(neckF)), seam: 'neckFR', rev: true }]
      : [{ pts: [...neckF, ...reversed(mirrored(neckF)).slice(1)], ...neckSeam('neckF') }];
    panels.push({
      name: 'front', part: 'main', zone: 'body', place: ([x, y]) => wall(x, y, false),
      edges: [
        { pts: [[-HEM, -L], [HEM, -L]], ...hemSeam('hemF') }, { pts: side, seam: 'sideL' }, { pts: armF, seam: 'armFL' }, { pts: [[SH, -drop], [NW, 0]], seam: 'shL' },
        ...neckEdges,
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
        name: 'front' + S, part: 'main', zone: 'body',
        place: ([x, y]) => { const q = wall(Math.abs(x), y, false); return [Math.max(0.3, q[0]) * s, q[1], q[2] + 0.8]; },
        edges: s > 0 ? edges : [...edges].reverse().map((e) => ({ ...e, pts: reversed(m(e.pts)), rev: 'seam' in e ? true : undefined })),
      });
    }
  }
  panels.push({
    name: 'back', part: 'main', zone: 'body', flip: true, place: ([x, y]) => wall(x, y, true),
    edges: [
      { pts: [[-HEM, -L], [HEM, -L]], ...hemSeam('hemB') }, { pts: side, seam: 'sideL' }, { pts: armB, seam: 'armBL' }, { pts: [[SH, -drop], [NW, 0]], seam: 'shL' },
      { pts: [...neckB, ...reversed(mirrored(neckB)).slice(1)], ...neckSeam('neckB') },
      { pts: [[-NW, 0], [-SH, -drop]], seam: 'shR', rev: true }, { pts: reversed(mirrored(armB)), seam: 'armBR', rev: true }, { pts: reversed(mirrored(side)), seam: 'sideR', rev: true },
    ],
  });

  // --- sleeves
  if (g.sleeve > 0) {
    // Ribbing that nobody measured hugs the wrist, on a jacket with room for the sleeve under it. The sleeve is gathered into it.
    const B = g.bicep ?? g.chest * 0.36, rib = g.open ? 11.5 : 10, CU = (g.cuff ?? Math.min(B * 0.86, ribCuff ? rib * 1.45 : Infinity)) + (ribCuff ? 1.2 : 0), RW = Math.min(CU * 0.74, rib), hole = (polyLength(armF) + polyLength(armB)) / 2;
    const cap = (h: number) => bezier([B, 0], [B * 0.58, h * 0.04], [B * 0.5, h], [0, h]);
    let h0 = 0.5, h1 = 22;
    for (let i = 0; i < 24; i++) { const m = (h0 + h1) / 2; if (polyLength(cap(m)) < hole) h0 = m; else h1 = m; }
    const CH = h0, SL = Math.max(4, g.sleeve - ribCuff - CH), front = cap(CH), back = reversed(mirrored(front));
    const { s: S0, e: E0, w: W0 } = f.arm, up = Math.hypot(...sub3(E0, S0)), lowLen = Math.hypot(...sub3(W0, E0)), total = up + lowLen;
    const outward = SH - f.shoulderX, end = g.sleeve + Math.max(-3, outward) - 1.5;
    // A cuff that does not fit over the hand stays at the wrist, and what the sleeve is too long lies in folds above it.
    const wrist = total + 1.5, held = end > wrist && 2 * (ribCuff ? RW : CU) < f.hand.round, k = held ? (wrist - up) / (end - up) : 1, fold = held ? (6 / Math.PI) * Math.sqrt(1 / k - 1) : 0;
    const armPoint = (a0: number, th: number, pad: number, side: number): V3 => {
      const a = a0 > up ? up + (a0 - up) * k : a0, beyond = a > total ? f.hand.ring(a - total) : null;
      const c = beyond?.c ?? (a < up ? lerp3(S0, E0, a / up) : lerp3(E0, W0, (a - up) / lowLen)), r = pad + (beyond ? Math.max(beyond.r, f.arm.radius(1)) : f.arm.radius(a / total)) + (a0 > up + 2 ? fold * (1 - Math.cos((2 * Math.PI * (a0 - up - 2)) / 6)) / 2 : 0);
      const d = norm3(a < up ? sub3(E0, S0) : sub3(W0, E0));
      const fr = norm3(cross3(d, norm3(cross3([0, 0, 1], d)))), out = norm3(cross3(fr[2] < 0 ? [-fr[0], -fr[1], -fr[2]] : fr, d));
      const F: V3 = fr[2] < 0 ? [-fr[0], -fr[1], -fr[2]] : fr, O: V3 = out[0] < 0 ? [-out[0], -out[1], -out[2]] : out;
      const p: V3 = [0, 1, 2].map((k) => c[k] + (O[k] * Math.cos(th) + F[k] * Math.sin(th)) * r) as V3;
      return [p[0] * side, p[1], p[2]];
    };
    const place = (side: number) => ([x, y]: V2): V3 => {
      const w = y > 0 ? B : lerp(B, CU, -y / SL), a = Math.max(-2, CH - y + Math.max(-3, outward) - 1.5);
      return armPoint(a, (clamp(x / w, -1, 1) * Math.PI) * 0.97, ease * 0.8, side);
    };
    for (const side of [1, -1]) {
      const S = side > 0 ? 'L' : 'R';
      panels.push({
        name: 'sleeve' + S, part: 'main', zone: side > 0 ? 'sleeveL' : 'sleeveR', flip: side > 0 ? true : false, place: place(side),
        edges: [
          { pts: [[-CU, -SL], [CU, -SL]], ...(ribCuff ? { seam: 'cuff' + S } : {}) }, { pts: [[CU, -SL], [B, 0]], seam: 'under' + S }, { pts: front, seam: 'armF' + S },
          { pts: back, seam: 'armB' + S, rev: true }, { pts: [[-B, 0], [-CU, -SL]], seam: 'under' + S, rev: true },
        ],
      });
      if (ribCuff) {
        const W = RW;
        panels.push({
          name: 'cuff' + S, part: 'rib', zone: side > 0 ? 'sleeveL' : 'sleeveR', flip: side > 0 ? true : false, stretch: 0.25, bend: 2,
          place: ([x, y]) => armPoint(end - ribCuff - y, (x / W) * Math.PI * 0.97, ease * 0.6, side),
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
      name: back ? 'hemB' : 'hemF', part: 'rib', zone: 'body', flip: back, stretch: 0.25, bend: 2, place: ([x, y]) => wall((x / W) * HEM, hemY(y), back),
      edges: [{ pts: [[-W, -ribHem], [W, -ribHem]] }, { pts: [[W, -ribHem], [W, 0]], seam: 'hemvL' }, { pts: [[W, 0], [-W, 0]], seam: back ? 'hemB' : 'hemF', rev: true }, { pts: [[-W, 0], [-W, -ribHem]], seam: 'hemvR', rev: true }],
    });
    else {
      const fl = panels.find((p) => p.name === 'frontL')!.place, fr = panels.find((p) => p.name === 'frontR')!.place;
      panels.push({
        name: 'hemB', part: 'rib', zone: 'body', flip: true, stretch: 0.25, bend: 2, place: ([x, y]) => wall((x / W) * HEM, hemY(y), true),
        edges: [{ pts: [[-W, -ribHem], [W, -ribHem]] }, { pts: [[W, -ribHem], [W, 0]], seam: 'hemvL' }, { pts: [[W, 0], [-W, 0]], seam: 'hemB', rev: true }, { pts: [[-W, 0], [-W, -ribHem]], seam: 'hemvR', rev: true }],
      }, {
        name: 'hemFL', part: 'rib', zone: 'body', stretch: 0.25, bend: 2, place: ([x, y]) => fl([(x / W) * HEM, hemY(y)]),
        edges: [{ pts: [[0, -ribHem], [W, -ribHem]] }, { pts: [[W, -ribHem], [W, 0]], seam: 'hemvL' }, { pts: [[W, 0], [0, 0]], seam: 'hemFL', rev: true }, { pts: [[0, 0], [0, -ribHem]] }],
      }, {
        name: 'hemFR', part: 'rib', zone: 'body', stretch: 0.25, bend: 2, place: ([x, y]) => fr([(x / W) * HEM, hemY(y)]),
        edges: [{ pts: [[-W, -ribHem], [0, -ribHem]] }, { pts: [[0, -ribHem], [0, 0]] }, { pts: [[0, 0], [-W, 0]], seam: 'hemFR', rev: false }, { pts: [[-W, 0], [-W, -ribHem]], seam: 'hemvR', rev: true }],
      });
    }
  }

  // --- neck trims
  if (trimmed) {
    const lf = polyLength(neckF), lb = polyLength(neckB), sf = samplePoly(neckF, 20), sb = samplePoly(neckB, 20);
    const on = (poly: V2[], t: number): V2 => { const i = clamp(t, 0, 1) * 20, k = Math.min(19, Math.floor(i)); return [lerp(poly[k][0], poly[k + 1][0], i - k), lerp(poly[k][1], poly[k + 1][1], i - k)]; };
    const frontOf = (side: number) => panels.find((p) => p.name === (g.open ? (side > 0 ? 'frontL' : 'frontR') : 'front'))!.place;
    const axis: V3 = [0, 0, f.body.joints.neck_01[2] + 2];
    const lean = (p: V3, y: number, k: number): V3 => [lerp(p[0], axis[0], (y * k) / 8), p[1] + y * 0.9, lerp(p[2], axis[2], (y * k) / 8)];
    if (!split) {
      // A closed ring that starts at the left shoulder and runs round the front.
      const hgt = neck === 'crew' ? 2 : 5.5, q = neck === 'crew' ? 0.9 : 0.93, F = 2 * lf * q, T = (2 * lf + 2 * lb) * q;
      const ring = (d: number): V3 => {
        const [p, back, s] = d < lf ? [on(sf, d / lf), false, 1] : d < 2 * lf ? [on(sf, 2 - d / lf), false, -1] : d < 2 * lf + lb ? [on(sb, (d - 2 * lf) / lb), true, -1] : [on(sb, 2 - (d - 2 * lf) / lb), true, 1];
        const w = wall((p as V2)[0], (p as V2)[1], back as boolean);
        return [w[0] * (s as number), w[1], w[2]];
      };
      panels.push({
        name: 'neck', part: 'rib', flip: true, stretch: 0.5, bend: 2, place: ([x, y]) => lean(ring(x / q), y, neck === 'crew' ? 0.35 : 0.3),
        edges: [
          { pts: [[0, 0], [F, 0]], seam: 'neckF' }, { pts: [[F, 0], [T, 0]], seam: 'neckB', rev: true },
          { pts: [[T, 0], [T, hgt]], seam: 'neckv' }, { pts: [[T, hgt], [0, hgt]] }, { pts: [[0, hgt], [0, 0]], seam: 'neckv', rev: true },
        ],
      });
    } else {
      // A strip that starts at the centre of the right front, runs round the back and ends at the centre of the left front.
      const q = 0.97, F = lf * q, B = (lf + 2 * lb) * q, T = (2 * lf + 2 * lb) * q;
      const strip = (d: number): V3 => {
        if (d < lf) { const p = on(sf, 1 - d / lf); return frontOf(-1)([-p[0], p[1]]); }
        if (d < lf + 2 * lb) { const t = (d - lf) / lb, p = on(sb, t < 1 ? t : 2 - t), w = wall(p[0], p[1], true); return [t < 1 ? -w[0] : w[0], w[1], w[2]]; }
        const p = on(sf, (d - lf - 2 * lb) / lf); return frontOf(1)(p);
      };
      const back = (x: number) => Math.sin(clamp(x / T, 0, 1) * Math.PI) ** 1.5; // 0 at the front edges, 1 at the centre back
      const standF = neck === 'stand' ? 5 : neck === 'collar' ? 2.6 : 3.5, standB = neck === 'stand' ? 5 : neck === 'collar' ? 3.4 : 7, tilt = neck === 'hood' ? -0.55 : 0.12;
      const height = (x: number) => lerp(standF, standB, back(x));
      const top = Array.from({ length: 25 }, (_, i): V2 => [T - (T * i) / 24, height(T - (T * i) / 24)]);
      const leafed = neck !== 'stand';
      panels.push({
        name: 'stand', part: neck === 'stand' ? 'rib' : 'main', flip: true, stretch: 0.8, bend: neck === 'hood' ? 1 : 5, place: ([x, y]) => lean(strip(x / q), y, tilt),
        edges: [
          { pts: [[0, 0], [F, 0]], seam: 'neckFR', rev: true }, { pts: [[F, 0], [B, 0]], seam: 'neckB', rev: true }, { pts: [[B, 0], [T, 0]], seam: 'neckFL' },
          { pts: [[T, 0], [T, standF]] }, { pts: top, ...(leafed ? { seam: 'fold', rev: true, hinge: true } : {}) }, { pts: [[0, standF], [0, 0]] },
        ],
      });
      if (leafed) {
        // The part that turns down over the garment: collar points, or the hood lying on the back.
        const collar = neck === 'collar', hF = collar ? 7 : 4, hB = collar ? 4.6 : 25, flare = collar ? 1.4 : -1;
        const outer = Array.from({ length: 33 }, (_, i): V2 => { const t = 1 - i / 32, x = T * t; return [x + flare * (2 * t - 1), lerp(hF, hB, collar ? Math.min(1, back(x) * 1.6) : back(x))]; });
        panels.push({
          name: collar ? 'leaf' : 'hood', part: 'main', stretch: 0.9, bend: collar ? 3 : 1.5,
          lift: ([x, y0]) => { const y = Math.max(0, y0 - height(clamp(x, 0, T))); return collar ? 0.5 : 0.7 + 2.6 * Math.sin(clamp(y / 24, 0, 1) * Math.PI) * back(x); },
          place: ([x, y]) => {
            const c = clamp(x, 0, T), p = lean(strip(c / q), height(c), tilt), o = norm3([p[0] - axis[0], 0, p[2] - axis[2]]), k = collar ? 0.24 : 0.16;
            return [p[0] + o[0] * (0.7 + y * k), p[1] - y * 0.92, p[2] + o[2] * (0.7 + y * k)];
          },
          edges: [{ pts: reversed(top), seam: 'fold', hinge: true }, { pts: [[T, standF], [T + flare, standF + hF]] }, { pts: outer.map(([x, y]): V2 => [x, y + height(clamp(x, 0, T))]) }, { pts: [[-flare, standF + hF], [0, standF]] }],
        });
        const leaf = panels[panels.length - 1], at = leaf.place;
        leaf.place = ([x, y]) => at([x, Math.max(0, y - height(clamp(x, 0, T)))]);
      }
    }
  }
  return panels;
}

export interface TopBuild { mesh: GarmentMesh; swing: Swing[]; guard: SimOptions['guard'] }
export function buildTop(f: BodyFrame, g: TopSpec, h: number): TopBuild {
  const mesh = buildGarment(topPattern(f, g), h), swing: Swing[] = [];
  if (g.open) {
    // Front edges (pattern x = 0) hang a hand's width apart from the chest down.
    const seen = new Set<number>();
    for (let i = 0; i < mesh.rn; i++) {
      const { name } = mesh.panels[mesh.panel[i]], side = /^(front|hemF)L$/.test(name) ? 1 : /^(front|hemF)R$/.test(name) ? -1 : 0, p = mesh.particle[i];
      if (!side || Math.abs(mesh.uv[i * 2]) > 0.05 || seen.has(p)) continue;
      seen.add(p);
      const y = /^hem/.test(name) ? -g.length : mesh.uv[i * 2 + 1];
      swing.push({ i: p, x: side * lerp(1.5, 8, smoothstep(-(g.neckDepth ?? 8.5), -34, y)) });
    }
  }
  return { mesh, swing, guard: armGuard(f, mesh, g.sleeve > 32 ? 1.2 : 0.6) };
}

/** The surface that keeps body panels on the inside of the arm and sleeves on the outside. */
export function armGuard(f: BodyFrame, mesh: GarmentMesh, pad: number): NonNullable<SimOptions['guard']> {
  const H = Math.ceil(f.body.height) + 30, x = new Float32Array(H), z = new Float32Array(H), r = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    const a = f.armRow(y), t = f.torso(Math.max(y, f.crotchY));
    x[y] = a.x; z[y] = a.z;
    // Never narrower than the body itself.
    r[y] = Math.max(0, Math.min(a.r + pad, a.x - t.a - 1));
  }
  return { zone: mesh.zone, top: f.armpitY - 2, x, z, r };
}
