/** Invented addresses. Everything on them is answered inside the page, so keys, origins and links behave as on the internet. */
export const APP = 'https://bodyid.example';
export const SHOPS = { norrvik: 'https://norrvik.example', kiosk: 'https://kiosk66.example' } as const;
export type ShopId = keyof typeof SHOPS;

/** The file behind an address of a shop: `https://norrvik.example/p/x?bodyid=1` is `shop/norrvik/p-x.html?bodyid=1`. */
export function shopFile(url: string): { shop: ShopId; file: string } | null {
  const u = URL.parse(url), shop = (Object.keys(SHOPS) as ShopId[]).find((s) => SHOPS[s] === u?.origin); if (!u || !shop) return null;
  const p = u.pathname.slice(1), show = u.searchParams.get('show');
  return { shop, file: `shop/${shop}/${show ? `show-${show}.html` : p === '' ? 'index.html' : p.startsWith('p/') ? `${p.replace('/', '-')}.html` : p === 'bag' ? 'bag.html' : p}${show ? '' : u.search}` };
}
/** What the page around the app and the shops offers to them. All of it is one origin, so they call each other directly. */
export interface Host {
  app: { open(path: string): void; widget(path: string, body: string, shop: ShopId): Promise<{ status: number; body: string }> } | null;
  progress(done: number, total: number): void;
  ready(known: boolean): void;
  failed(): void;
  openApp(path: string): void;
  openShop(shop: ShopId, file: string): void;
  save(name: string, base64: string): void;
}
export const host = () => (window.parent as Window & { preview?: Host }).preview!;
