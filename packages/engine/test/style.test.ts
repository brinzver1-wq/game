import { describe, expect, it } from 'vitest';
import { basicsFor, harmony, suggestOutfits, type Category, type Fit, type Style, type StyleItem } from '../src/index.ts';

const item = (id: string, category: Category, colour: string, styles: Style[], formality: number, fit: Fit = 'regular', seasons: StyleItem['seasons'] = []): StyleItem => ({ id, name: id, category, colour, colourName: id.split('-')[0], styles, seasons, formality, fit });
const pool = [
  item('black-jeans', 'jeans', '#1c1d20', ['casual', 'streetwear'], 2), item('stone-trousers', 'trousers', '#b9ab93', ['smart-casual', 'minimalist', 'classic'], 3.4),
  item('grey-joggers', 'trousers', '#5b5d61', ['sport', 'casual'], 1, 'relaxed'), item('white-sneaker', 'shoes', '#f1efe9', ['casual', 'minimalist'], 2), item('brown-loafer', 'shoes', '#5a3a28', ['classic', 'elegant', 'smart-casual'], 3.8),
  item('red-runner', 'shoes', '#c43a2f', ['sport'], 1), item('navy-coat', 'coat', '#1f2a3d', ['classic', 'elegant', 'minimalist'], 3.8, 'regular', ['autumn', 'winter']), item('green-tee', 't-shirt', '#4d6b4f', ['casual'], 2),
];
const anchor = item('white-shirt', 'shirt', '#f4f4f0', ['classic', 'smart-casual', 'minimalist'], 3.2);

describe('stylist', () => {
  it('only suggests products from the catalogue and never replaces the chosen one', () => {
    const outfits = suggestOutfits({ anchor, pool, season: 'autumn' });
    expect(outfits.length).toBeGreaterThan(0);
    for (const o of outfits) for (const p of o.picks) { expect(pool).toContain(p.item); expect(p.slot).not.toBe('top'); expect(p.reason.length).toBeGreaterThan(20); }
  });
  it('changes with the style direction', () => {
    const top = (preset: Style) => suggestOutfits({ anchor, pool, preset, season: 'autumn' })[0].picks.map((p) => p.item.id);
    expect(top('elegant')).toEqual(expect.arrayContaining(['brown-loafer', 'navy-coat']));
    expect(top('sport')).toEqual(expect.arrayContaining(['grey-joggers', 'red-runner']));
  });
  it('leaves outerwear out in summer and skips outfits that were already shown', () => {
    const a = suggestOutfits({ anchor, pool, season: 'summer', count: 1 })[0];
    expect(a.picks.some((p) => p.slot === 'outer')).toBe(false);
    const b = suggestOutfits({ anchor, pool, season: 'summer', count: 1, seen: [a.picks.map((p) => p.item.id)] })[0];
    expect(b.picks.map((p) => p.item.id)).not.toEqual(a.picks.map((p) => p.item.id));
  });
  it('completes a look without hiding the chosen piece under a jacket', () => {
    expect(basicsFor('shirt')).toEqual(['bottom', 'shoes']); expect(basicsFor('jeans')).toEqual(['top', 'shoes']); expect(basicsFor('coat')).toEqual(['top', 'bottom', 'shoes']); expect(basicsFor('dress')).toEqual(['shoes']);
  });
  it('never suggests what does not come in a size for this person, unless they own it', () => {
    const small = pool.map((i) => (i.category === 'jeans' || i.category === 'trousers' ? { ...i, misfit: 6 } : i)), bottoms = (p: StyleItem[]) => suggestOutfits({ anchor, pool: p, season: 'summer' }).flatMap((o) => o.picks).filter((p) => p.slot === 'bottom').map((p) => p.item.id);
    expect(bottoms(small)).toEqual([]);
    expect(new Set(bottoms(small.map((i) => (i.id === 'black-jeans' ? { ...i, owned: true } : i))))).toEqual(new Set(['black-jeans']));
  });
  it('prefers what someone owns, as long as it goes with the piece', () => {
    const wear = (...more: StyleItem[]) => suggestOutfits({ anchor, pool: [...pool, ...more], season: 'summer', count: 1 })[0].picks.map((q) => q.item.id), chinos = item('navy-chinos', 'trousers', '#262e40', ['smart-casual'], 2.8), loud = item('lime-shorts', 'shorts', '#7dff2a', ['sport'], 1);
    expect(wear(chinos)).toContain('stone-trousers'); expect(wear({ ...chinos, owned: true })).toContain('navy-chinos'); expect(wear({ ...loud, owned: true })).toContain('stone-trousers');
  });
  it('stays in the department someone shops in, and follows the chosen piece where the shop has nothing else', () => {
    const split = pool.map((i): StyleItem => ({ ...i, department: i.id === 'black-jeans' ? 'women' : i.category === 'trousers' ? 'men' : 'unisex' })), bottoms = (p: StyleItem[], a = anchor) => new Set(suggestOutfits({ anchor: a, pool: p, wears: 'women', season: 'summer' }).flatMap((o) => o.picks).filter((p) => p.slot === 'bottom').map((p) => p.item.id));
    expect(bottoms(split)).toEqual(new Set(['black-jeans']));
    expect(bottoms(split.filter((i) => i.id !== 'black-jeans'), { ...anchor, department: 'men' }).size).toBeGreaterThan(0);
    expect(bottoms(split.filter((i) => i.id !== 'black-jeans'), { ...anchor, department: 'women' }).size).toBe(0);
  });
  it('matches new pieces to those already worn', () => {
    const tee = item('grey-tee', 't-shirt', '#9a9a98', ['casual'], 2.4), shoes = [item('white-runners', 'shoes', '#f2f2f0', ['sport'], 1.2), item('black-loafers', 'shoes', '#1b1b1d', ['elegant'], 3.8)];
    const pick = (...wearing: StyleItem[]) => suggestOutfits({ anchor: tee, pool: shoes, slots: ['shoes'], count: 1, wearing })[0].picks.map((p) => p.item.id);
    expect(pick(item('black-shorts', 'shorts', '#1c1c1e', ['sport'], 1))).toEqual(['white-runners']); expect(pick(item('black-trousers', 'trousers', '#1c1c1e', ['elegant'], 4))).toEqual(['black-loafers']);
  });
  it('returns nothing rather than inventing products when the catalogue is empty', () => { expect(suggestOutfits({ anchor, pool: [] })).toEqual([]); });
  it('rates neutrals above clashing brights', () => {
    expect(harmony('#1f2a3d', '#f4f4f0').score).toBeGreaterThan(harmony('#d4352b', '#3fae49').score);
    expect(harmony('#d4352b', '#3fae49').kind).toBe('clash');
  });
});
