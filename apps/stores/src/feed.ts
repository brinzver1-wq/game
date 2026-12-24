/** Sends a shop's catalogue to BODY ID, exactly as a real retailer's server would: public API, secret key. */
import { picture, type Item } from './catalogue/index.ts';

export const toBodyId = (i: Item, brand: string, site: string) => ({
  id: i.id, name: i.name, brand, category: i.category, description: i.blurb, url: `${site}/p/${i.id}`, price: { amount: i.price, currency: 'EUR' }, images: [site + picture(i.id, i.colours[0].name)],
  colours: i.colours.map((c) => ({ name: c.name, hex: c.hex, image: site + picture(i.id, c.name), ...(c.look && { look: c.look }), ...(c.shoe && { shoe: c.shoe }) })),
  sizes: i.sizes, department: i.for === 'all' ? 'unisex' : i.for, ...(i.fit && { fit: i.fit }), ...(i.fabric && { fabric: i.fabric }), ...(i.stretchPct !== undefined && { stretchPct: i.stretchPct }), ...(i.construction && { construction: i.construction }), ...(i.look && { look: i.look }),
  styles: i.styles, seasons: i.seasons, formality: i.formality,
});
export async function sendCatalogue(o: { app: string; secret: string; brand: string; site: string; items: Item[]; tries?: number }): Promise<string> {
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(`${o.app}/api/v1/products`, { method: 'POST', headers: { authorization: `Bearer ${o.secret}`, 'content-type': 'application/json' }, body: JSON.stringify({ products: o.items.map((i) => toBodyId(i, o.brand, o.site)) }), signal: AbortSignal.timeout(20_000) });
      const j = (await r.json()) as { created?: number; updated?: number; error?: { message: string } };
      if (r.ok) return `${o.brand}: ${j.created} new and ${j.updated} updated products in BODY ID`;
      if (r.status < 500 && r.status !== 401) throw Object.assign(new Error(`BODY ID refused the ${o.brand} catalogue: ${j.error?.message}`), { final: true });
      throw new Error(`${r.status}`);
    } catch (e) { if ((e as { final?: boolean }).final || n >= (o.tries ?? 60)) throw e; await new Promise((res) => setTimeout(res, Math.min(60_000, 2000 * 1.2 ** n))); }
  }
}
