import type { Raw } from './html.ts';
import type { Item } from './catalogue/index.ts';

export interface PageData { title: string; body: Raw; product?: Item }
export interface Theme {
  name: string; brand: string; fonts: { family: string; file: string; weight: string }[]; css: string;
  frame(body: Raw): Raw;
  home(items: Item[], group: string | null): Raw;
  product(i: Item, button: Raw, related: Item[]): Raw;
}
export const NOTICE = 'This is a fictional demo shop. Nothing here is for sale.';
export const GROUPS: Record<string, (i: Item) => boolean> = {
  tops: (i) => ['t-shirt', 'shirt', 'sweater', 'hoodie'].includes(i.category), outerwear: (i) => ['jacket', 'coat'].includes(i.category), bottoms: (i) => ['trousers', 'jeans', 'shorts', 'skirt'].includes(i.category), dresses: (i) => i.category === 'dress', 'shoes-and-extras': (i) => ['shoes', 'bag', 'hat'].includes(i.category),
};
export const price = (n: number) => `€${n}`;
