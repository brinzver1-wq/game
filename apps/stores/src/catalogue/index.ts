import { kiosk } from './kiosk.ts';
import { norrvik } from './norrvik.ts';
export type { Item, Colour, Size } from './types.ts';
export const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
export const picture = (productId: string, colour: string) => `/img/${productId}--${slug(colour)}.webp`;
export const CATALOGUE = { norrvik, kiosk };
export type StoreId = keyof typeof CATALOGUE;
