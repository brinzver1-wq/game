/** Colour maths for styling: hex -> OKLCH (a perceptual lightness / chroma / hue space). */
export interface Lch { L: number; C: number; h: number }

export function toLch(hex: string): Lch {
  const v = parseInt(hex.replace('#', ''), 16), lin = (c: number) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  const r = lin((v >> 16) & 255), g = lin((v >> 8) & 255), b = lin(v & 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, q = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(a, q), h: ((Math.atan2(q, a) * 180) / Math.PI + 360) % 360 };
}
export const isNeutral = (c: Lch) => c.C < 0.035 || (c.L < 0.3 && c.C < 0.06);
export const hueGap = (a: Lch, b: Lch) => { const d = Math.abs(a.h - b.h) % 360; return d > 180 ? 360 - d : d; };

export interface Harmony { score: number; kind: 'neutral' | 'tonal' | 'related' | 'contrast' | 'clash' }
/** How well two garment colours sit next to each other, 0-1. */
export function harmony(x: string, y: string): Harmony {
  const a = toLch(x), b = toLch(y), step = Math.abs(a.L - b.L), light = Math.min(1, step / 0.3);
  if (isNeutral(a) || isNeutral(b)) return { score: 0.72 + 0.24 * light, kind: 'neutral' };
  const d = hueGap(a, b), loud = Math.min(1, Math.min(a.C, b.C) / 0.14);
  if (d < 28) return { score: 0.62 + 0.26 * light, kind: 'tonal' };
  if (d < 65) return { score: 0.66 - 0.16 * loud + 0.1 * light, kind: 'related' };
  if (d > 140) return { score: 0.66 - 0.2 * loud + 0.1 * light, kind: 'contrast' };
  return { score: 0.5 - 0.3 * loud + 0.08 * light, kind: 'clash' };
}
