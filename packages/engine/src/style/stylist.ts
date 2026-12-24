/**
 * Builds complete outfits around one product, using only products that really exist in the given catalogue.
 * The rules are explicit (size, colour, formality, silhouette, season, shop tags), so every pick can explain itself.
 */
import { CATEGORY, type Category, type Department, type Fit, type Slot } from '../product.ts';
import { harmony, isNeutral, toLch } from './color.ts';

export const STYLES = ['casual', 'streetwear', 'minimalist', 'smart-casual', 'sport', 'elegant', 'oversized', 'modern', 'classic'] as const;
export type Style = (typeof STYLES)[number];
export const STYLE_LABEL: Record<Style, string> = { casual: 'Casual', streetwear: 'Streetwear', minimalist: 'Minimalist', 'smart-casual': 'Smart casual', sport: 'Sport', elegant: 'Elegant', oversized: 'Oversized', modern: 'Modern', classic: 'Classic' };
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'] as const;
export type Season = (typeof SEASONS)[number];
export const OCCASIONS = ['everyday', 'work', 'evening', 'active'] as const;
export type Occasion = (typeof OCCASIONS)[number];

export interface StyleItem {
  id: string;
  name: string;
  category: Category;
  colour: string;
  colourName: string;
  styles: Style[];
  seasons: Season[];
  /** 1 = gym or beach, 3 = office, 5 = black tie. */
  formality: number;
  fit: Fit;
  department?: Department | null;
  /** How far the best size is from fitting this person, see `misfit` in fit/report.ts. */
  misfit?: number;
  owned?: boolean;
}
export interface StyleRequest {
  anchor: StyleItem;
  pool: StyleItem[];
  preset?: Style;
  liked?: Style[];
  /** The department this person shops in. Empty when they use both. */
  wears?: 'women' | 'men';
  season?: Season;
  occasion?: Occasion;
  count?: number;
  /** Outfits (as sorted id lists) the shopper has already seen. */
  seen?: string[][];
  /** Slots to fill. Default depends on the anchor and the season. */
  slots?: Slot[];
  /** Pieces the outfit already has besides the anchor. New ones are matched to them. */
  wearing?: StyleItem[];
}
export interface Pick { slot: Slot; item: StyleItem; reason: string }
export interface Outfit { picks: Pick[]; score: number; summary: string }

const TARGET_FORMALITY: Record<Occasion, number> = { everyday: 2, work: 3.2, evening: 3.8, active: 1 };
const PRESET_FORMALITY: Partial<Record<Style, number>> = { sport: 1, streetwear: 1.7, casual: 2, minimalist: 2.8, 'smart-casual': 3.2, elegant: 4, classic: 3.2 };
const BULK: Record<Fit, number> = { slim: 0, regular: 1, relaxed: 2, oversized: 3 };

export function currentSeason(d = new Date(), southern = false): Season {
  const m = (d.getMonth() + (southern ? 6 : 0)) % 12;
  return m < 2 || m === 11 ? 'winter' : m < 5 ? 'spring' : m < 8 ? 'summer' : 'autumn';
}

/** Which slots complete an outfit around this item. */
export function slotsFor(anchor: Category, season: Season, preset?: Style): Slot[] {
  const slot = CATEGORY[anchor].slot, cool = season !== 'summer';
  const all: Slot[] = slot === 'dress' ? ['dress', 'outer', 'shoes'] : ['top', 'bottom', 'outer', 'shoes'];
  return all.filter((s) => s !== slot && (s !== 'outer' || (cool && preset !== 'sport')));
}

/** What makes someone look dressed with only this one piece chosen. No jacket over a chosen top, because it would hide it. */
export function basicsFor(anchor: Category): Slot[] {
  return ({ outer: ['top', 'bottom', 'shoes'], dress: ['shoes'], top: ['bottom', 'shoes'], bottom: ['top', 'shoes'], shoes: ['top', 'bottom'], accessory: ['top', 'bottom', 'shoes'] } satisfies Record<Slot, Slot[]>)[CATEGORY[anchor].slot];
}

/** Pieces for one place on the body: only what comes in a size for this person, from the department they shop in.
 *  A shop that has nothing there for them is asked for the department of the chosen piece. */
function candidates(slot: Slot, r: StyleRequest): StyleItem[] {
  const all = r.pool.filter((i) => i.id !== r.anchor.id && CATEGORY[i.category].slot === slot && (i.owned || (i.misfit ?? 0) < 4));
  const mine = all.filter((i) => i.owned || !r.wears || !i.department || i.department === 'unisex' || i.department === r.wears);
  return mine.length ? mine : all.filter((i) => i.department === r.anchor.department);
}

function single(i: StyleItem, r: StyleRequest, season: Season): number {
  let s = i.owned ? 0 : -Math.min(1.5, Math.max(0, (i.misfit ?? 0) - 0.5) * 0.5);
  if (r.preset) s += i.styles.includes(r.preset) ? 1.1 : r.preset === 'oversized' && BULK[i.fit] >= 2 ? 0.8 : -0.5;
  if (r.liked?.length) s += Math.min(0.5, i.styles.filter((t) => r.liked!.includes(t)).length * 0.25);
  s += i.seasons.length === 0 || i.seasons.includes(season) ? 0.35 : -0.9;
  const want = r.occasion ? TARGET_FORMALITY[r.occasion] : r.preset ? PRESET_FORMALITY[r.preset] : undefined;
  if (want !== undefined) s -= Math.abs(i.formality - want) * 0.3;
  if (r.preset === 'minimalist' && !isNeutral(toLch(i.colour))) s -= 0.4;
  if (i.owned) s += 0.7; // nobody has to buy trousers they already have
  return s;
}
function pair(a: StyleItem, b: StyleItem): number {
  const c = harmony(a.colour, b.colour), sa = CATEGORY[a.category].slot, sb = CATEGORY[b.category].slot;
  let s = (c.score - 0.6) * 2.2 - Math.max(0, Math.abs(a.formality - b.formality) - 0.6) * 0.55;
  s += Math.min(0.5, a.styles.filter((t) => b.styles.includes(t)).length * 0.22);
  const shapes = new Set([sa, sb]);
  if (shapes.has('bottom') && (shapes.has('top') || shapes.has('outer'))) {
    const [upper, lower] = sa === 'bottom' ? [b, a] : [a, b], d = BULK[upper.fit] - BULK[lower.fit];
    s += Math.abs(d) >= 1 && Math.abs(d) <= 2 ? 0.2 : Math.abs(d) === 3 ? -0.05 : 0.08;
    if (a.colour.toLowerCase() === b.colour.toLowerCase() && a.category !== 'jeans') s -= 0.15;
    if (a.category === 'jeans' && b.colourName.toLowerCase().includes('denim')) s -= 0.6;
  }
  return s;
}

function reason(i: StyleItem, r: StyleRequest, season: Season): string {
  const a = r.anchor, c = harmony(a.colour, i.colour), low = (s: string) => s.toLowerCase(), slot = CATEGORY[i.category].slot, anchorSlot = CATEGORY[a.category].slot;
  const noun = low(CATEGORY[a.category].label), parts: string[] = [];
  if (c.kind === 'neutral') parts.push(isNeutral(toLch(i.colour)) ? `${i.colourName} is neutral, so the ${noun} stays the focus` : `${i.colourName} adds colour next to a neutral ${noun}`);
  else if (c.kind === 'tonal') parts.push(`${i.colourName} and ${low(a.colourName)} are shades of the same family`);
  else if (c.kind === 'contrast') parts.push(`${i.colourName} is a deliberate contrast to ${low(a.colourName)}`);
  else parts.push(`${i.colourName} sits close to ${low(a.colourName)} on the colour wheel`);
  const d = BULK[a.fit] - BULK[i.fit];
  if ((slot === 'bottom' && (anchorSlot === 'top' || anchorSlot === 'outer')) || (anchorSlot === 'bottom' && slot === 'top')) {
    if (d >= 1) parts.push(`the ${i.fit} cut balances a ${a.fit} ${noun}`);
    else if (d <= -1) parts.push(`the ${i.fit} shape gives the ${a.fit} ${noun} some contrast`);
  } else if (slot === 'outer') parts.push(season === 'winter' ? 'adds a warm layer' : 'adds a light layer');
  else if (slot === 'shoes' && Math.abs(a.formality - i.formality) <= 1) parts.push('matches how dressed-up the rest is');
  return parts.join('; ') + '.';
}

export function suggestOutfits(r: StyleRequest): Outfit[] {
  const season = r.season ?? currentSeason(), slots = r.slots ?? slotsFor(r.anchor.category, season, r.preset), count = r.count ?? 3;
  type Beam = { items: { slot: Slot; item: StyleItem }[]; score: number };
  let beams: Beam[] = [{ items: [], score: 0 }];
  for (const slot of slots) {
    const options = candidates(slot, r);
    if (!options.length) continue;
    const next: Beam[] = [];
    for (const b of beams) for (const item of options) {
      let s = b.score + single(item, r, season) + pair(r.anchor, item) * 1.4;
      for (const o of [...(r.wearing ?? []), ...b.items.map((i) => i.item)]) s += pair(o, item) * 0.7;
      next.push({ items: [...b.items, { slot, item }], score: s });
    }
    beams = next.sort((a, b) => b.score - a.score || key(a).localeCompare(key(b))).slice(0, 60);
  }
  const out: Beam[] = [], seen = new Set((r.seen ?? []).map((s) => [...s].sort().join()));
  // Prefer outfits that differ in at least two pieces; relax that when the catalogue is small.
  for (const differ of [2, 1]) for (const b of beams) {
    if (out.length >= count || !b.items.length) break;
    if (out.includes(b) || seen.has(key(b))) continue;
    if (out.every((o) => b.items.filter((i) => !o.items.some((q) => q.item.id === i.item.id)).length >= Math.min(differ, b.items.length))) out.push(b);
  }
  return out.map((b) => ({
    score: Math.round((b.score / Math.max(1, b.items.length)) * 100) / 100,
    picks: b.items.map(({ slot, item }) => ({ slot, item, reason: reason(item, r, season) })),
    summary: `${r.preset ? STYLE_LABEL[r.preset] + ' ' : ''}look around the ${r.anchor.name}`.replace(/^./, (c) => c.toUpperCase()),
  }));
}
const key = (b: { items: { item: StyleItem }[] }) => b.items.map((i) => i.item.id).sort().join();
