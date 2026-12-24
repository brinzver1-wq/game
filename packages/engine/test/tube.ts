import { dot3, sub3 } from '../src/math.ts';
import type { Hand } from '../src/garment/hand.ts';

/** Where a sleeve lies around the wrist and hand: how far its cloth is from the line of the forearm, by position and direction. */
export class Tube {
  private static readonly A = 20;
  private readonly rows: Float32Array[] = [];
  private readonly h: Hand;
  private end = -Infinity;
  static readonly START = -5;
  constructor(h: Hand, x: Float32Array, zone: Uint8Array, side: 2 | 3) {
    this.h = h;
    for (let i = 0; i < zone.length; i++) {
      if (zone[i] !== side) continue; const { t, a, r } = this.at(x[i * 3] * (side === 2 ? 1 : -1), x[i * 3 + 1], x[i * 3 + 2]); if (t < Tube.START - 2 || t > 30) continue;
      const row = (this.rows[Math.round((t - Tube.START + 2) / 1.5)] ??= new Float32Array(Tube.A).fill(Infinity)), k = Math.floor(a); row[k] = Math.min(row[k], r); this.end = Math.max(this.end, t);
    }
  }
  /** Position along the forearm (0 at the wrist), direction in steps around it, distance from it. */
  at(x: number, y: number, z: number) { const h = this.h, p = sub3([x, y, z], h.wrist), t = dot3(p, h.along), f = dot3(p, h.front), o = dot3(p, h.out); return { t, r: Math.hypot(f, o), a: ((Math.atan2(o, f) / (2 * Math.PI) + 1) % 1) * Tube.A, f, o }; }
  /** Distance from the line of the forearm to this sleeve, null where it does not reach. Just beyond its end, cloth from inside may widen slowly. */
  radius(t: number, a: number): number | null {
    if (t < Tube.START || t > this.end + 3) return null;
    const k = Math.round((Math.min(t, this.end - 0.5) - Tube.START + 2) / 1.5), c = Math.floor(a); let s = 0, w = 0;
    for (let i = -1; i <= 1; i++) for (let j = -2; j <= 2; j++) { const v = this.rows[k + i]?.[(c + j + Tube.A) % Tube.A] ?? Infinity; if (v < Infinity) { const q = Math.exp(-(i * i + j * j)); s += v * q; w += q; } }
    return w ? s / w + Math.max(0, t - this.end) * 0.3 : null;
  }
}
