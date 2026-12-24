/** Keeps the integration guide in step with what the API accepts. */
import { CATEGORIES, FABRICS, FITS, GARMENT_KEYS, SEASONS, STYLES } from '@bodyid/engine';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { exampleProducts } from '../src/lib/integration.ts';
import { productInput } from '../src/server/services/products.ts';

const guide = readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'docs', '03-retailer-integration.md'), 'utf8');
describe('integration guide', () => {
  it('names every accepted value', () => { const missing = [...CATEGORIES, ...FITS, ...Object.keys(FABRICS), ...GARMENT_KEYS, ...STYLES, ...SEASONS, ...Object.keys(productInput.shape)].filter((v) => !guide.includes(`\`${v}\``)); expect(missing).toEqual([]); });
  it('shows examples that are accepted', () => {
    const sent = JSON.parse(guide.match(/-d '(\{[\s\S]+?\})'\n```/)![1]); for (const p of [...sent.products, ...exampleProducts('https://www.your-shop.com')]) expect(productInput.safeParse(p).error?.issues).toBeUndefined();
    const sizes = JSON.parse(guide.match(/send ranges: `(\{.+?\})`/)![1]); expect(productInput.safeParse({ ...sent.products[0], sizes: [sizes] }).success).toBe(true);
  });
});
