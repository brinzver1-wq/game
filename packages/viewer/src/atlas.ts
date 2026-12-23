/**
 * Paints a garment's flat pattern pieces onto one texture. Coordinates are centimetres on the pattern, so a 3 cm placket
 * is 3 cm wide and stripes line up the way a cutter would lay them.
 */
import type { GarmentLook, PanelInfo } from '@bodyid/engine';

type P2 = [number, number];
interface Placed { info: PanelInfo; x0: number; y0: number; w: number; h: number; ox: number; oy: number }
export interface Atlas { colour: HTMLCanvasElement; bump: HTMLCanvasElement; map: (panel: number, x: number, y: number) => P2 }

const outline = (p: PanelInfo): P2[] => p.edges.flatMap((e) => e.pts.slice(0, -1) as P2[]);
const shade = (hex: string, k: number) => { const v = parseInt(hex.slice(1), 16); return '#' + [16, 8, 0].map((s) => Math.max(0, Math.min(255, Math.round(((v >> s) & 255) * (k < 1 ? k : 1) + (k > 1 ? (255 - ((v >> s) & 255)) * (k - 1) : 0)))).toString(16).padStart(2, '0')).join(''); };
const lum = (hex: string) => { const v = parseInt(hex.slice(1), 16); return (((v >> 16) & 255) * 0.3 + ((v >> 8) & 255) * 0.59 + (v & 255) * 0.11) / 255; };

/** Points along a polyline at fraction t. */
function along(p: P2[], t: number): P2 {
  const L = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1])), total = L.reduce((a, b) => a + b, 0);
  let d = t * total; for (let i = 0; i < L.length; i++) { if (d <= L[i] || i === L.length - 1) { const k = L[i] ? d / L[i] : 0; return [p[i][0] + (p[i + 1][0] - p[i][0]) * k, p[i][1] + (p[i + 1][1] - p[i][1]) * k]; } d -= L[i]; }
  return p[p.length - 1];
}
/** Parallel line inside a counter-clockwise outline. */
function inset(p: P2[], d: number): P2[] {
  return p.map((q, i) => { const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [q[0] - ((b[1] - a[1]) / l) * d, q[1] + ((b[0] - a[0]) / l) * d]; });
}

export function paintAtlas(panels: PanelInfo[], look: GarmentLook, size: number, photo?: CanvasImageSource & { width: number; height: number }): Atlas {
  // Shelf packing, tallest first.
  const items: Placed[] = panels.map((info) => { const o = outline(info), xs = o.map((p) => p[0]), ys = o.map((p) => p[1]), x0 = Math.min(...xs), y0 = Math.min(...ys); return { info, x0, y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0, ox: 0, oy: 0 }; });
  const pad = 1.6, order = [...items].sort((a, b) => b.h - a.h);
  let side = Math.sqrt(items.reduce((s, i) => s + (i.w + pad) * (i.h + pad), 0)) * 1.02;
  for (;;) {
    let x = 0, y = 0, row = 0, ok = true;
    for (const i of order) { if (x + i.w + pad > side) { x = 0; y += row; row = 0; } i.ox = x + pad / 2; i.oy = y + pad / 2; x += i.w + pad; row = Math.max(row, i.h + pad); if (y + row > side || i.w + pad > side) ok = false; }
    if (ok) break;
    side *= 1.04;
  }
  const s = size / side, make = () => { const c = document.createElement('canvas'); c.width = c.height = size; return c; };
  const colour = make(), bump = make(), c = colour.getContext('2d')!, b = bump.getContext('2d')!;
  c.fillStyle = look.colour; c.fillRect(0, 0, size, size); b.fillStyle = '#808080'; b.fillRect(0, 0, size, size);
  const both = [c, b], dark = lum(look.colour) < 0.22, line = dark ? shade(look.colour, 1.22) : shade(look.colour, 0.72), thread = look.thread ?? (dark ? shade(look.colour, 1.3) : shade(look.colour, 0.66)), D = new Set(look.details ?? []);
  const trace = (g: CanvasRenderingContext2D, p: P2[], close = false) => { g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (close) g.closePath(); };
  const stroke = (p: P2[], width: number, col: string, alpha = 1, dash?: [number, number]) => { trace(c, p); c.setLineDash(dash ?? []); c.lineWidth = width; c.strokeStyle = col; c.globalAlpha = alpha; c.stroke(); c.globalAlpha = 1; c.setLineDash([]); };
  const groove = (p: P2[], width: number, depth: number) => { trace(b, p); b.lineWidth = width; b.strokeStyle = depth > 0 ? '#000' : '#fff'; b.globalAlpha = Math.abs(depth); b.stroke(); b.globalAlpha = 1; };
  const area = (p: P2[], col: string, alpha: number, height = 0) => { trace(c, p, true); c.fillStyle = col; c.globalAlpha = alpha; c.fill(); c.globalAlpha = 1; if (height) { trace(b, p, true); b.fillStyle = height > 0 ? '#fff' : '#000'; b.globalAlpha = Math.abs(height); b.fill(); b.globalAlpha = 1; } };
  /** A sewn seam: a shallow groove with a soft shadow. */
  const seam = (p: P2[], k = 1) => { stroke(p, 0.55, '#000', 0.05 * k); stroke(p, 0.14, line, 0.55 * k); groove(p, 0.5, 0.22 * k); };
  const stitch = (p: P2[], col = thread) => { stroke(p, 0.09, col, 0.85, [0.3, 0.12]); groove(p, 0.16, 0.16); };
  const button = (x: number, y: number, r = 0.55, col = dark ? '#1b1a19' : '#e9e5da') => { for (const g of both) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = g === c ? col : '#fff'; g.globalAlpha = g === c ? 1 : 0.5; g.fill(); g.globalAlpha = 1; } c.lineWidth = 0.08; c.strokeStyle = 'rgba(0,0,0,.35)'; c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); for (const [dx, dy] of [[-0.14, -0.14], [0.14, -0.14], [-0.14, 0.14], [0.14, 0.14]]) { c.beginPath(); c.arc(x + dx, y + dy, 0.07, 0, 7); c.fillStyle = 'rgba(0,0,0,.6)'; c.fill(); } };
  const rect = (x: number, y: number, w: number, h: number): P2[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
  const loop = (p: P2[]): P2[] => [...p, p[0]];
  let seed = 7; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

  for (const it of items) {
    const { info } = it, o = outline(info), nm = info.name, rib = info.part === 'rib', base = rib || info.part === 'contrast' || nm === 'leaf' && look.trim ? look.trim ?? look.colour : look.colour;
    const x1 = it.x0 + it.w, y1 = it.y0 + it.h, S = it.info.edges;
    for (const g of both) { g.save(); g.setTransform(s, 0, 0, -s, (it.ox - it.x0) * s, (it.oy + y1) * s); g.beginPath(); g.rect(it.x0 - pad / 2, it.y0 - pad / 2, it.w + pad, it.h + pad); g.clip(); g.lineJoin = 'round'; }
    c.fillStyle = base; c.fillRect(it.x0 - pad, it.y0 - pad, it.w + 2 * pad, it.h + 2 * pad);
    // ---- cloth pattern
    if (!rib && look.pattern && look.pattern !== 'solid') {
      const two = look.colour2 ?? shade(look.colour, dark ? 1.35 : 0.7), from = Math.floor(it.x0 / 10) * 10 - 10, low = Math.floor(it.y0 / 10) * 10 - 10;
      c.fillStyle = two;
      if (look.pattern === 'stripe') for (let y = low; y < y1 + 5; y += 2.6) c.fillRect(it.x0 - pad, y, it.w + 2 * pad, 1.05);
      if (look.pattern === 'pinstripe') for (let x = from; x < x1 + 5; x += 1.6) { c.globalAlpha = 0.7; c.fillRect(x, it.y0 - pad, 0.1, it.h + 2 * pad); }
      if (look.pattern === 'check') { c.globalAlpha = 0.42; for (let x = from; x < x1 + 8; x += 8) c.fillRect(x, it.y0 - pad, 3.2, it.h + 2 * pad); for (let y = low; y < y1 + 8; y += 8) c.fillRect(it.x0 - pad, y, it.w + 2 * pad, 3.2); c.globalAlpha = 0.6; c.fillStyle = shade(two, 1.5); for (let x = from + 5.4; x < x1 + 8; x += 8) c.fillRect(x, it.y0 - pad, 0.25, it.h + 2 * pad); for (let y = low + 5.4; y < y1 + 8; y += 8) c.fillRect(it.x0 - pad, y, it.w + 2 * pad, 0.25); }
      if (look.pattern === 'melange') for (let i = 0; i < it.w * it.h * 5; i++) { c.globalAlpha = 0.1 + rnd() * 0.2; c.fillStyle = rnd() < 0.5 ? two : shade(look.colour, 1.35); c.fillRect(it.x0 + rnd() * it.w, it.y0 + rnd() * it.h, 0.07 + rnd() * 0.5, 0.06); }
      c.globalAlpha = 1;
    }
    if (rib || look.surface === 'ribbed') { const step = rib ? 0.42 : 0.6; for (let x = it.x0 - pad; x < x1 + pad; x += step) { c.globalAlpha = 0.16; c.fillStyle = '#000'; c.fillRect(x, it.y0 - pad, step * 0.4, it.h + 2 * pad); c.globalAlpha = 1; b.globalAlpha = 0.5; b.fillStyle = '#000'; b.fillRect(x, it.y0 - pad, step * 0.42, it.h + 2 * pad); b.globalAlpha = 1; } }
    if (D.has('quilted') && !rib && !/leaf|stand/.test(nm)) for (let y = Math.ceil(it.y0 / 8.5) * 8.5; y < y1; y += 8.5) { const L: P2[] = [[it.x0 - 1, y], [x1 + 1, y]]; const gr = b.createLinearGradient(0, y - 4.25, 0, y + 4.25); gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(0.46, 'rgba(60,60,60,.65)'); gr.addColorStop(0.54, 'rgba(60,60,60,.65)'); gr.addColorStop(1, 'rgba(255,255,255,.55)'); b.fillStyle = gr; b.fillRect(it.x0 - 1, y - 4.25, it.w + 2, 8.5); stroke(L, 1.6, '#000', 0.07); stitch(L); }
    // ---- denim and garment-dye shading: lighter where cloth is worn, darker along seams
    if (D.has('jeans') && /^(front|back)[LR]$/.test(nm)) {
      const cx = it.x0 + it.w * 0.5, sp = (x: number, y: number, rx: number, ry: number, a: number) => { c.save(); c.translate(x, y); c.scale(rx, ry); const g = c.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, `rgba(226,234,242,${a})`); g.addColorStop(1, 'rgba(226,234,242,0)'); c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore(); };
      const w = dark ? 0.1 : 0.34; sp(cx, y1 - it.h * 0.3, it.w * 0.4, it.h * 0.24, w); sp(cx, y1 - it.h * 0.62, it.w * 0.3, it.h * 0.1, w * 0.7);
      for (let i = 0; i < 900; i++) { c.globalAlpha = rnd() * 0.07; c.fillStyle = rnd() < 0.5 ? '#fff' : '#06101c'; c.fillRect(it.x0 + rnd() * it.w, it.y0 + rnd() * it.h, 0.05, 1 + rnd() * 7); } c.globalAlpha = 1;
    }
    if (photo && look.photo && /^front/.test(nm)) {
      // Lay the photographed front onto the front panel. Pattern x = 0 is the centre front.
      const [l, t, r, q] = look.photo.box, half = Math.max(Math.abs(it.x0), Math.abs(x1));
      c.save(); trace(c, o, true); c.clip(); c.scale(1, -1); c.drawImage(photo, l * photo.width, t * photo.height, (r - l) * photo.width, (q - t) * photo.height, -half, -y1, half * 2, it.h); c.restore();
    }
    // ---- seams, hems and stitching
    for (const e of S) {
      const p = e.pts as P2[];
      if (e.seam) { seam(p); if (D.has('jeans') && /out|waist/.test(e.seam)) for (const d of [0.35, 0.95]) stitch(inset(p, d)); }
      else {
        // A free edge: fold plus one or two rows of stitching.
        stroke(p, 0.5, '#000', 0.1); const front = Math.abs(p[0][0] - p[p.length - 1][0]) < 0.4 && /^front[LR]$/.test(nm);
        if (!rib && !front) { const d = /leaf|stand|neck/.test(nm) ? [0.5] : D.has('wide-hem') ? [4] : D.has('jeans') ? [1.3] : [2, 2.5]; for (const k of d) stitch(inset(p, k)); if (nm !== 'leaf') groove(inset(p, d[0]), 0.6, 0.1); }
      }
    }
    const isTopFront = nm === 'front' && !S.some((e) => e.seam?.startsWith('waist')), half = /^front[LR]$/.test(nm) && S.some((e) => e.seam?.startsWith('arm')), sgn = nm.endsWith('R') ? -1 : 1;
    // ---- tops
    if (D.has('placket') && (isTopFront || half)) {
      const top = isTopFront ? along(S.find((e) => e.seam === 'neckFL')?.pts as P2[] ?? [[0, y1], [0, y1]], 1)[1] : y1 - 8, xs: [number, number] = half ? (sgn > 0 ? [0, 3] : [-3, 0]) : [-1.6, 1.6];
      area(rect(xs[0], it.y0, xs[1] - xs[0], top - it.y0), '#000', 0.02, 0.1);
      if (isTopFront) { seam([[xs[1], top], [xs[1], it.y0]]); stitch([[xs[0] + 0.3, top], [xs[0] + 0.3, it.y0]]); stitch([[xs[1] - 0.4, top], [xs[1] - 0.4, it.y0]]); } else stitch([[2.7 * sgn, top], [2.7 * sgn, it.y0]]);
      if (isTopFront || sgn < 0) for (let y = top - 1.4; y > it.y0 + 7; y -= 8.6) button((xs[0] + xs[1]) / 2, y);
      else for (let y = top - 1.4; y > it.y0 + 7; y -= 8.6) stroke([[1.5, y - 0.6], [1.5, y + 0.6]], 0.12, thread, 0.9);
    }
    if (D.has('buttons') && half) { stitch([[0.7 * sgn, y1], [0.7 * sgn, it.y0]]); for (let y = y1 - 26; y > it.y0 + 24; y -= 13) if (sgn < 0) button(-3.4, y, 1.05, look.trim ?? '#2c2724'); else stroke([[2.4, y], [4.6, y]], 0.2, '#000', 0.35); }
    if (D.has('zip') && half) { area(rect(sgn > 0 ? 0 : -1.5, it.y0, 1.5, it.h), '#000', 0.2, 0.08); for (let y = it.y0; y < y1; y += 0.34) { c.fillStyle = '#b8b6ae'; c.fillRect(sgn > 0 ? 0 : -0.42, y, 0.42, 0.2); } stitch([[1.8 * sgn, y1], [1.8 * sgn, it.y0]]); }
    if (D.has('kangaroo') && isTopFront) { const w = it.w * 0.31, y = it.y0 + 1, p: P2[] = [[-w, y], [w, y], [w, y + 6], [w * 0.62, y + 19], [-w * 0.62, y + 19], [-w, y + 6]]; area(p, '#000', 0.03, 0.16); seam(loop(p), 1.2); stitch(inset([p[2], p[3]], 0.8)); stitch(inset([p[4], p[5]], 0.8)); stitch(inset([p[3], p[4]], 0.6)); }
    if (D.has('drawstring') && isTopFront) { const e = S.find((q) => q.seam === 'neckFL')?.pts as P2[] | undefined; if (e) for (const g of [-1, 1]) { const [x, y] = along(e, 0.82), cx = Math.abs(x) * g, l = 17 + g; const path: P2[] = [[cx, y], [cx * 1.1, y - l * 0.5], [cx * 1.02, y - l]]; stroke(path, 0.62, '#000', 0.25); stroke(path, 0.44, look.trim ?? shade(look.colour, dark ? 1.5 : 1.35), 1); groove(path, 0.5, -0.7); area(rect(cx * 1.02 - 0.24, y - l - 1.6, 0.48, 1.7), '#8f8d86', 1, 0.6); } }
    if (D.has('chest-pocket') && (isTopFront || (half && sgn > 0))) { const cx = it.w * (half ? 0.45 : 0.22), y = y1 - 25, p: P2[] = [[cx - 5.6, y], [cx - 5.6, y - 11.5], [cx, y - 13.4], [cx + 5.6, y - 11.5], [cx + 5.6, y]]; area(p, '#000', 0.015, 0.1); seam(p); stitch(inset([...p], 0.3)); seam([p[4], p[0]]); stitch([[p[0][0], y - 2.4], [p[4][0], y - 2.4]]); }
    if (D.has('chest-flaps') && half) { const cx = 13.5 * sgn, y = y1 - 23; const f: P2[] = [[cx - 6, y], [cx - 6, y - 4], [cx, y - 6], [cx + 6, y - 4], [cx + 6, y]]; seam([[2.5 * sgn, y], [it.w * sgn, y]]); area(f, '#000', 0.05, 0.22); seam(loop(f), 1.3); stitch(inset(f, 0.5)); button(cx, y - 4.4, 0.75, '#8a8378'); for (const k of [-1, 1]) { const v: P2[] = [[cx + k * 5.5, y - 5], [cx + k * 3.4 - sgn * 1.5, it.y0]]; seam(v); stitch(inset(v, 0.4)); } }
    if ((D.has('patch-pockets') || D.has('flap-pockets')) && (half || isTopFront)) for (const g of half ? [sgn] : [-1, 1]) { const w = 8, cx = Math.min(it.w * (half ? 0.58 : 0.27), 16.5) * g, y = it.y0 + (D.has('flap-pockets') ? Math.min(34, it.h * 0.4) : 24), p = rect(cx - w, y - 18, w * 2, 18); if (D.has('patch-pockets')) { area(p, '#000', 0.02, 0.14); seam(loop(p), 1.2); stitch(inset(loop(p), 0.4)); } const f = rect(cx - w - 0.2, y - 5.5, w * 2 + 0.4, 5.5); if (D.has('flap-pockets')) { area(f, '#000', 0.05, 0.24); seam(loop(f), 1.4); stitch(inset(loop(f), 0.5)); } }
    if (D.has('welt-pockets') && half) { const a: P2 = [it.w * 0.42 * sgn, it.y0 + 20], d: P2 = [it.w * 0.62 * sgn, it.y0 + 6], n: P2 = [0.95 * sgn, 0.5]; const p: P2[] = [a, d, [d[0] + n[0] * 2, d[1] + n[1] * 2], [a[0] + n[0] * 2, a[1] + n[1] * 2]]; area(p, '#000', 0.12, 0.2); seam(loop(p), 1.6); }
    if (D.has('yoke') && nm === 'back') { const y = y1 - 9.5, L: P2[] = [[it.x0, y], [x1, y]]; seam(L); stitch(L.map(([x, q]): P2 => [x, q - 0.4])); if (D.has('placket')) for (const k of [-0.9, 0.9]) stroke([[k, y], [k, y - 24]], 0.12, line, 0.4); }
    if (/^sleeve/.test(nm) && D.has('placket')) { const y = it.y0 + 6.2, L: P2[] = [[it.x0, y], [x1, y]]; seam(L, 1.2); stitch(L.map(([x, q]): P2 => [x, q - 0.4])); button(it.x0 + it.w * 0.32, y - 3, 0.5); seam([[it.x0 + it.w * 0.36, y], [it.x0 + it.w * 0.36, y + 11]]); }
    if (look.print && ((look.print.place === 'back' && nm === 'back') || (look.print.place !== 'back' && isTopFront))) { const pr = look.print; c.save(); c.translate(pr.place === 'chest' ? it.w * 0.2 : 0, y1 - (pr.place === 'chest' ? 21 : pr.place === 'back' ? 20 : 26)); c.scale(1, -1); c.fillStyle = pr.colour; c.textAlign = 'center'; c.font = `700 ${pr.size}px "Archivo", "Helvetica Neue", Arial, sans-serif`; pr.text.split('\n').forEach((q, i) => c.fillText(q, 0, i * pr.size * 1.02)); c.restore(); }
    // ---- trousers
    const waistEdge = S.find((e) => e.seam && /^waist[FB]/.test(e.seam))?.pts as P2[] | undefined, outer = S.find((e) => e.seam?.startsWith('out'))?.pts as P2[] | undefined, legFront = /^front[LR]$/.test(nm) && !!outer, legBack = /^back[LR]$/.test(nm) && !!outer;
    if (waistEdge && outer && (legFront || legBack)) {
      // On left panels the side seam is at large x, on right panels the pattern is mirrored.
      const g = nm.endsWith('L') ? 1 : -1, wo = waistEdge.reduce((m, p) => (p[0] * g > m[0] * g ? p : m)), wi = waistEdge.reduce((m, p) => (p[0] * g < m[0] * g ? p : m)), side = (dy: number): P2 => { let best = outer[0]; for (const p of outer) if (Math.abs(p[1] - (wo[1] - dy)) < Math.abs(best[1] - (wo[1] - dy))) best = p; return best; };
      if (legFront && D.has('jeans')) { const a: P2 = [wo[0] + (wi[0] - wo[0]) * 0.62, wo[1]], e = side(8.5), p: P2[] = Array.from({ length: 13 }, (_, i) => { const t = i / 12, u = 1 - t; return [u * u * a[0] + 2 * u * t * (a[0] + g * 0.4) + t * t * e[0], u * u * a[1] + 2 * u * t * (e[1] + 0.4) + t * t * e[1]]; }); area([...p, side(4), wo], '#000', 0.1, -0.12); seam(p, 1.5); for (const d of [0.4, 1]) stitch(inset(p, -d * g)); for (const [q, dx] of [[a, -0.9], [e, -1]] as const) { c.beginPath(); c.arc(q[0] + dx * g, q[1] - 0.9, 0.38, 0, 7); c.fillStyle = '#a9743c'; c.fill(); } }
      if (legFront && D.has('slant-pockets')) { const a: P2 = [wo[0] - 3.6 * g, wo[1]], e = side(16); seam([a, [e[0] - 0.15 * g, e[1]]], 1.7); stitch([[a[0] - 0.5 * g, a[1]], [e[0] - 0.6 * g, e[1]]]); }
      if (legFront && (D.has('jeans') || D.has('slant-pockets')) && g > 0) { const w = 3.6, h = 15; const f: P2[] = [[wi[0] + w, wi[1]], [wi[0] + w, wi[1] - h * 0.62], [wi[0] + w * 0.75, wi[1] - h * 0.86], [wi[0] + 0.3, wi[1] - h]]; stitch(f); if (D.has('jeans')) stitch(f.map(([x, y]): P2 => [x - 0.6, y])); }
      if (legFront && D.has('drawstring')) for (const k of [0.25]) { const x = wi[0] + 1.6 * g; const p: P2[] = [[x, wi[1] + 0.2], [x + k * g, wi[1] - 9]]; stroke(p, 0.6, '#000', 0.25); stroke(p, 0.42, look.trim ?? shade(look.colour, dark ? 1.6 : 1.3), 1); groove(p, 0.5, -0.7); }
      if (legBack && D.has('jeans')) { const a: P2 = [wi[0], wi[1] - 7.5], e = side(4), y: P2[] = [a, [e[0], e[1]]]; seam(y, 1.4); for (const d of [0.4, 1]) stitch(y.map(([x, q]): P2 => [x, q - d])); const cx = (wi[0] + wo[0]) / 2 + 0.6 * g, t = Math.min(a[1], e[1]) - 4.5, p: P2[] = [[cx - 7.2, t + 0.5], [cx - 6.6, t - 13], [cx, t - 16], [cx + 6.6, t - 13], [cx + 7.2, t + 0.5]]; area(p, '#000', 0.04, 0.16); seam(loop(p), 1.5); for (const d of [0.35, 0.9]) stitch(inset(p, d)); stitch([[p[0][0], t - 1.4], [p[4][0], t - 1.2]]); stitch([[cx - 6.4, t - 6.5], [cx, t - 9], [cx + 6.4, t - 6.5]]); }
      if (legBack && D.has('back-welts')) { const cx = (wi[0] + wo[0]) / 2 + 0.5 * g, y = wo[1] - 7; area(rect(cx - 6.2, y - 0.9, 12.4, 0.9), '#000', 0.12, 0.2); seam(loop(rect(cx - 6.2, y - 0.9, 12.4, 0.9)), 1.4); if (g < 0) button(cx, y - 2, 0.5); }
      if (D.has('crease')) { const cx = it.x0 + it.w * 0.5, foot = S.find((e) => !e.seam)?.pts as P2[] | undefined, fx = foot ? (foot[0][0] + foot[foot.length - 1][0]) / 2 : cx, L: P2[] = [[fx, it.y0], [fx + (cx - fx) * 0.2, it.y0 + it.h * 0.5], [(wi[0] + wo[0]) / 2, wo[1] - 6]]; stroke(L, 0.5, '#000', 0.1); stroke(L.map(([x, y]): P2 => [x + 0.2 * g, y]), 0.25, '#fff', 0.14); groove(L, 0.35, -0.55); }
    }
    if (nm === 'waistband' && !rib) { const h = it.h; stitch([[it.x0, it.y0 + 0.4], [x1, it.y0 + 0.4]]); stitch([[it.x0, y1 - 0.4], [x1, y1 - 0.4]]); if (D.has('jeans') || D.has('slant-pockets')) { for (const t of [0.12, 0.31, 0.5, 0.69, 0.88]) { const x = it.x0 + it.w * t; area(rect(x - 0.6, it.y0 - 0.4, 1.2, h + 0.8), base, 1, 0.5); stroke([[x - 0.6, it.y0], [x - 0.6, y1]], 0.12, '#000', 0.35); stroke([[x + 0.6, it.y0], [x + 0.6, y1]], 0.12, '#000', 0.35); stitch([[x - 0.35, it.y0], [x - 0.35, y1]]); stitch([[x + 0.35, it.y0], [x + 0.35, y1]]); } button(it.x0 + 1.4, it.y0 + h / 2, D.has('jeans') ? 0.85 : 0.65, D.has('jeans') ? '#9a7a4c' : undefined); if (D.has('jeans')) area(rect(it.x0 + it.w * 0.56, it.y0 + 0.3, 5.5, h - 0.6), '#8a5a35', 1, 0.3); } }
    for (const g of both) g.restore();
  }
  return { colour, bump, map: (i, x, y) => { const it = items[i]; return [((it.ox + x - it.x0) * s) / size, 1 - ((it.oy + it.y0 + it.h - y) * s) / size]; } };
}
