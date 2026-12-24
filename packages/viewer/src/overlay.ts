/** Lines and labels drawn over the 3D picture: a ruler in real centimetres, the sweep line and the fit notes. */
import type { LoopName } from '@bodyid/engine/body/asset';
import type { BodyMesh } from '@bodyid/engine/body/model';

export type Tone = 'tight' | 'good' | 'loose';
export interface Callout { title: string; text: string; tone: Tone; at: LoopName | 'shoulder' | 'wrist' | 'leg'; side: -1 | 1 }
export interface View {
  /** Left edge and size of the picture of one body. */
  x: number; w: number; h: number; dpr: number;
  /** Pixels per centimetre at the avatar. */
  scale: number;
  project(x: number, y: number, z: number): [number, number];
  yaw: number; lift: number;
  /** Height of the tape line in cm, or null. */
  line: number | null;
  body: BodyMesh | null; insets: { top: number; right: number; bottom: number; left: number };
}
export const TONE: Record<Tone, string> = { tight: '#d9622a', good: '#8d9291', loose: '#2f7fb6' };
const INK = '22,24,26', TAPE = '#f2c200';

export class Overlay {
  readonly canvas = document.createElement('canvas');
  ruler = false;
  callouts: Callout[] = [];
  calloutAlpha = 0;
  font = "'Archivo Variable', Archivo, system-ui, sans-serif";
  constructor() { this.canvas.setAttribute('aria-hidden', 'true'); Object.assign(this.canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none' }); }

  /** Draws over one body, or over two next to each other. */
  draw(views: View[]) {
    const { h, dpr } = views[0], w = views.reduce((n, v) => n + v.w, 0), c = this.canvas, W = Math.round(w * dpr), H = Math.round(h * dpr); if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
    const g = c.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    for (const v of views) {
      if (this.ruler && v.body && !v.x) this.drawRuler(g, v); // two bodies share one floor and one height
      if (v.line !== null) { const [, y] = v.project(0, v.line, 0); g.fillStyle = TAPE; g.fillRect(v.x + v.insets.left, y - 1.25, v.w - v.insets.left - v.insets.right, 2.5); }
      if (this.calloutAlpha > 0.01 && v.body) this.drawCallouts(g, v);
    }
  }
  private drawRuler(g: CanvasRenderingContext2D, v: View) {
    const x0 = v.x + v.insets.left, px = v.scale, fine = px > 6.5 ? 1 : px > 1.9 ? 5 : 10, label = v.w < 260 ? 1e3 : px > 5 ? 10 : 50, top = v.body!.height + v.lift;
    g.font = `500 12px ${this.font}`; g.textBaseline = 'middle'; g.textAlign = 'left';
    for (let cm = 0; cm <= 230; cm += fine) {
      const [, y] = v.project(0, cm, 0); if (y < v.insets.top - 2 || y > v.h - v.insets.bottom + 2) continue;
      const long = cm % 10 === 0, half = cm % 5 === 0; g.fillStyle = `rgba(${INK},${long ? 0.62 : 0.32})`; g.fillRect(x0, y - 0.5, long ? 14 : half ? 9 : 5, 1);
      if (cm % label === 0 && cm && Math.abs(cm - top) * px > 16) { g.fillStyle = `rgba(${INK},.66)`; g.fillText(String(cm), x0 + 19, y + 0.5); }
    }
    // The person's own height, marked on the tape.
    const [, y] = v.project(0, top, 0);
    if (y > v.insets.top - 10 && y < v.h - v.insets.bottom) {
      const text = `${Math.round(v.body!.height)} cm`; g.font = `600 13px ${this.font}`; const w = g.measureText(text).width + 16;
      g.fillStyle = TAPE; g.beginPath(); g.moveTo(x0, y - 11); g.lineTo(x0 + w, y - 11); g.lineTo(x0 + w + 8, y); g.lineTo(x0 + w, y + 11); g.lineTo(x0, y + 11); g.closePath(); g.fill();
      g.fillStyle = '#16181a'; g.fillText(text, x0 + 8, y + 0.5);
    }
  }
  /** The point of the outline that lies furthest to one side, seen from the camera. */
  private anchor(v: View, c: Callout): [number, number] {
    const b = v.body!, cos = Math.cos(v.yaw), sin = Math.sin(v.yaw), turn = (x: number, y: number, z: number): [number, number, number] => [x * cos + z * sin, y + v.lift, z * cos - x * sin];
    if (c.at === 'shoulder' || c.at === 'wrist' || c.at === 'leg') {
      const pick = c.at === 'shoulder' ? [b.landmarks.shoulderL, b.landmarks.shoulderR] : c.at === 'wrist' ? [b.joints.hand_l, b.joints.hand_r] : [b.joints.foot_l, b.joints.foot_r], p = pick.map((q) => turn(q[0], q[1] + (c.at === 'leg' ? 3 : 0), q[2])).sort((a, q) => (a[0] - q[0]) * -c.side)[0]; return v.project(...p);
    }
    const l = b.loops[c.at]; let best: [number, number, number] | null = null;
    for (let i = 0; i < l.length; i += 3) for (const m of c.at === 'thigh' ? [1, -1] : [1]) { const p = turn(l[i] * m, l[i + 1], l[i + 2]); if (!best || p[0] * c.side > best[0] * c.side) best = p; }
    return v.project(...best!);
  }
  private drawCallouts(g: CanvasRenderingContext2D, v: View) {
    g.globalAlpha = this.calloutAlpha; g.textBaseline = 'alphabetic';
    for (const side of [-1, 1] as const) {
      const list = this.callouts.filter((c) => c.side === side).map((c) => ({ c, p: this.anchor(v, c), y: 0 })).filter(({ p }) => p[1] > v.insets.top + 8 && p[1] < v.h - v.insets.bottom - 8).sort((a, b) => a.p[1] - b.p[1]);
      let y = v.insets.top + 14; for (const i of list) { i.y = Math.max(i.p[1], y); y = i.y + 46; }
      const edge = v.x + (side < 0 ? v.insets.left + (this.ruler ? 50 : 14) : v.w - v.insets.right - 14);
      for (const { c, p, y: ly } of list) {
        g.font = `600 13px ${this.font}`; const w1 = g.measureText(c.title).width; g.font = `500 13px ${this.font}`; const w = Math.max(w1, g.measureText(c.text).width) + 14, x = side < 0 ? edge : edge - w, from = side < 0 ? x + w : x;
        g.strokeStyle = `rgba(${INK},.55)`; g.lineWidth = 1; g.beginPath(); g.moveTo(p[0], p[1]); if (side < 0 ? from < p[0] - 6 : from > p[0] + 6) { g.lineTo(from + side * -6, ly); g.lineTo(from, ly); } g.stroke();
        g.fillStyle = '#fff'; g.beginPath(); g.arc(p[0], p[1], 6, 0, 7); g.fill(); g.fillStyle = TONE[c.tone]; g.beginPath(); g.arc(p[0], p[1], 4, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,.94)'; g.beginPath(); g.roundRect(x, ly - 19, w, 38, 6); g.fill();
        g.fillStyle = '#16181a'; g.textAlign = 'left'; g.font = `600 13px ${this.font}`; g.fillText(c.title, x + 7, ly - 3.5); g.fillStyle = '#4b5053'; g.font = `500 13px ${this.font}`; g.fillText(c.text, x + 7, ly + 12.5);
      }
    }
    g.globalAlpha = 1;
  }
}
