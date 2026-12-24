/** What BODY ID needs to know about a product. Every retailer's data is mapped to this shape. */
import type { FabricName } from './cloth/fabrics.ts';
import type { Neck } from './garment/top.ts';
import type { ShoeSpec } from './garment/shoes.ts';
import type { MeasureKey } from './body/measure.ts';

export const CATEGORIES = [
  't-shirt', 'shirt', 'sweater', 'hoodie', 'jacket', 'coat', 'trousers', 'jeans', 'shorts', 'skirt', 'dress', 'shoes', 'bag', 'watch', 'glasses', 'hat', 'accessory',
] as const;
export type Category = (typeof CATEGORIES)[number];
export type Slot = 'top' | 'bottom' | 'dress' | 'outer' | 'shoes' | 'accessory';

export interface CategoryInfo {
  label: string;
  slot: Slot;
  /** Order of layers on the body. */
  layer: number;
  /** How the 3D engine treats it. `none` = shown in outfits as a picture only. */
  tryOn: 'drape' | 'shoes' | 'none';
}
export const CATEGORY: Record<Category, CategoryInfo> = {
  't-shirt': { label: 'T-shirt', slot: 'top', layer: 2, tryOn: 'drape' },
  shirt: { label: 'Shirt', slot: 'top', layer: 2, tryOn: 'drape' },
  sweater: { label: 'Sweater', slot: 'top', layer: 2, tryOn: 'drape' },
  hoodie: { label: 'Hoodie', slot: 'top', layer: 2, tryOn: 'drape' },
  jacket: { label: 'Jacket', slot: 'outer', layer: 3, tryOn: 'drape' },
  coat: { label: 'Coat', slot: 'outer', layer: 3, tryOn: 'drape' },
  trousers: { label: 'Trousers', slot: 'bottom', layer: 1, tryOn: 'drape' },
  jeans: { label: 'Jeans', slot: 'bottom', layer: 1, tryOn: 'drape' },
  shorts: { label: 'Shorts', slot: 'bottom', layer: 1, tryOn: 'drape' },
  skirt: { label: 'Skirt', slot: 'bottom', layer: 1, tryOn: 'drape' },
  dress: { label: 'Dress', slot: 'dress', layer: 2, tryOn: 'drape' },
  shoes: { label: 'Shoes', slot: 'shoes', layer: 0, tryOn: 'shoes' },
  bag: { label: 'Bag', slot: 'accessory', layer: 4, tryOn: 'none' },
  watch: { label: 'Watch', slot: 'accessory', layer: 4, tryOn: 'none' },
  glasses: { label: 'Glasses', slot: 'accessory', layer: 4, tryOn: 'none' },
  hat: { label: 'Hat', slot: 'accessory', layer: 4, tryOn: 'none' },
  accessory: { label: 'Accessory', slot: 'accessory', layer: 4, tryOn: 'none' },
};

export const FITS = ['slim', 'regular', 'relaxed', 'oversized'] as const;
export type Fit = (typeof FITS)[number];
export const DEPARTMENTS = ['women', 'men', 'unisex'] as const;
export type Department = (typeof DEPARTMENTS)[number];

/** Flat garment measurements in cm, as printed on a "garment measurements" size chart. */
export const GARMENT_KEYS = ['chest', 'length', 'shoulder', 'sleeve', 'waist', 'hip', 'hem', 'rise', 'inseam', 'thigh', 'knee', 'bicep', 'cuff'] as const;
export type GarmentKey = (typeof GARMENT_KEYS)[number];

export interface SizeRow {
  label: string;
  /** Measured on the garment, lying flat (widths are half the circumference). Best basis for a fit check. */
  garment?: Partial<Record<GarmentKey, number>>;
  /** "Made for a body of ..." ranges. Used when the shop does not publish garment measurements. */
  body?: Partial<Record<MeasureKey, [number, number]>>;
}

/** How the garment is made. Optional: sensible defaults exist for every category. */
export interface Construction {
  neck?: Neck;
  open?: boolean;
  ribHem?: number;
  ribCuff?: number;
  elastic?: boolean;
  neckWidth?: number;
  neckDepth?: number;
  waistband?: number;
  shoe?: ShoeSpec;
  /** Usually worn inside the waistband. */
  tuckable?: boolean;
}
export interface FitProduct {
  category: Category;
  fit: Fit;
  fabric: FabricName;
  /** How much the fabric gives before it feels tight, in percent. */
  stretchPct?: number;
  construction?: Construction;
  sizes: SizeRow[];
}

export const DETAILS = [
  'placket', 'zip', 'buttons', 'kangaroo', 'drawstring', 'jeans', 'slant-pockets', 'back-welts', 'crease', 'patch-pockets', 'welt-pockets', 'flap-pockets', 'chest-pocket', 'chest-flaps', 'yoke', 'quilted', 'wide-hem',
] as const;
export type Detail = (typeof DETAILS)[number];
/** How a garment looks. Drawn onto the flat pattern, so stripes, seams and pockets keep their real size. */
export interface GarmentLook {
  colour: string;
  colour2?: string;
  /** Rib, collar or other contrast parts. */
  trim?: string;
  thread?: string;
  pattern?: 'solid' | 'stripe' | 'pinstripe' | 'check' | 'melange';
  /** Visible surface. Defaults to the physical fabric. */
  surface?: FabricName | 'corduroy' | 'ribbed';
  details?: Detail[];
  print?: { text: string; colour: string; size: number; place: 'chest' | 'centre' | 'back' };
  /** Product photo projected onto the front panel; `box` is the torso area as fractions of the image. */
  photo?: { url: string; box: [number, number, number, number] };
}
