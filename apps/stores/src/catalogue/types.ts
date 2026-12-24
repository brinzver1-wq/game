/** What the demo shops keep about a product. The same object is sent to BODY ID through the public product API. */
export interface Size { label: string; garment?: Record<string, number>; body?: Record<string, [number, number]> }
export interface Colour { name: string; hex: string; look?: Record<string, unknown>; shoe?: { upper: string; sole?: string; laces?: string; leather?: boolean } }
export interface Item {
  id: string; name: string; category: string; for: 'women' | 'men' | 'all'; price: number; blurb: string; material: string; care: string;
  fit?: string; fabric?: string; stretchPct?: number; construction?: Record<string, unknown>; look?: Record<string, unknown>; colours: Colour[]; sizes: Size[]; styles: string[]; seasons: string[]; formality: number;
  /** Mannequin and size used for the product picture. */
  shot?: { size?: string; tucked?: boolean; tall?: number };
}
/** Builds a size run from one size and the step between sizes, the way pattern makers grade. */
export function grade(labels: string[], at: number, base: Record<string, number>, step: Record<string, number>): Size[] {
  return labels.map((label, i) => ({ label, garment: Object.fromEntries(Object.entries(base).map(([k, v]) => [k, Math.round((v + (i - at) * (step[k] ?? 0)) * 2) / 2])) }));
}
export const LETTERS = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
export const TOP = { chest: 3, length: 1.5, shoulder: 1.3, sleeve: 0.8, bicep: 0.8, waist: 3, hem: 3 };
export const LEG = { waist: 2.5, hip: 2.5, rise: 0.5, inseam: 0.5, thigh: 1.5, knee: 0.7, hem: 0.5, length: 1 };
