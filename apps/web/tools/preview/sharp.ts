/** The picture functions of `sharp` that the server code uses, drawn on a canvas. */
interface Fit { fit?: 'inside' | 'contain' | 'cover' | 'fill'; position?: 'top'; background?: string; withoutEnlargement?: boolean }
interface Blank { width: number; height: number; channels: number; background: string }
interface Layer { input: Uint8Array; left: number; top: number }
export type OverlayOptions = Layer;
type Source = Uint8Array | { create: Blank };

const canvas = (w: number, h: number) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const picture = (d: Uint8Array) => createImageBitmap(new Blob([d as Uint8Array<ArrayBuffer>])); // turned upright by the browser
class Picture {
  private readonly source: Source; private readonly plain?: { width: number; height: number; channels: number };
  private size?: [number, number, Fit]; private back?: string; private layers: Layer[] = []; private as: [string, number?] | 'raw' = ['image/png'];
  constructor(source: Source, o?: { raw?: { width: number; height: number; channels: number } }) { this.source = source; this.plain = o?.raw; }
  rotate() { return this; } toColourspace(_: string) { return this; }
  resize(w: number, h: number, o: Fit = {}) { this.size = [w, h, o]; return this; }
  flatten(o: { background: string }) { this.back = o.background; return this; }
  composite(l: Layer[]) { this.layers = l; return this; }
  jpeg(o?: { quality: number }) { this.as = ['image/jpeg', (o?.quality ?? 80) / 100]; return this; }
  webp(o?: { quality: number }) { this.as = ['image/webp', (o?.quality ?? 80) / 100]; return this; }
  png() { this.as = ['image/png']; return this; }
  raw() { this.as = 'raw'; return this; }
  private async open(): Promise<HTMLCanvasElement | ImageBitmap> {
    if (!(this.source instanceof Uint8Array)) { const { width, height, background } = this.source.create, c = canvas(width, height), g = c.getContext('2d')!; g.fillStyle = background; g.fillRect(0, 0, width, height); return c; }
    if (!this.plain) return picture(this.source);
    const { width, height, channels } = this.plain, c = canvas(width, height), d = new ImageData(width, height); for (let i = 0; i < width * height; i++) { for (let k = 0; k < 3; k++) d.data[i * 4 + k] = this.source[i * channels + k]; d.data[i * 4 + 3] = 255; } c.getContext('2d')!.putImageData(d, 0, 0); return c;
  }
  private async draw() {
    const from = await this.open(), { width: w, height: h } = from, [W, H, o] = this.size ?? [w, h, {}], fit = o.fit ?? 'cover';
    const k = Math.min(o.withoutEnlargement ? 1 : Infinity, fit === 'cover' ? Math.max(W / w, H / h) : Math.min(W / w, H / h)), dw = fit === 'fill' ? W : Math.round(w * k), dh = fit === 'fill' ? H : Math.round(h * k);
    const c = fit === 'inside' ? canvas(dw, dh) : canvas(W, H), g = c.getContext('2d', { willReadFrequently: this.as === 'raw' })!, back = this.back ?? o.background; if (back) { g.fillStyle = back; g.fillRect(0, 0, c.width, c.height); }
    g.imageSmoothingQuality = 'high'; g.drawImage(from, Math.round((c.width - dw) / 2), o.position === 'top' ? 0 : Math.round((c.height - dh) / 2), dw, dh);
    for (const l of this.layers) g.drawImage(await picture(l.input), l.left, l.top); return { c, g };
  }
  // Same two forms as in sharp: the bytes alone, or with the size of the result.
  toBuffer(): Promise<Uint8Array>; toBuffer(o: { resolveWithObject: true }): Promise<{ data: Uint8Array; info: { width: number; height: number; channels: number } }>;
  async toBuffer(o?: { resolveWithObject: true }): Promise<unknown> {
    const { c, g } = await this.draw(); let data: Uint8Array;
    if (this.as === 'raw') { const p = g.getImageData(0, 0, c.width, c.height).data; data = new Uint8Array(c.width * c.height * 3); for (let i = 0; i < c.width * c.height; i++) for (let k = 0; k < 3; k++) data[i * 3 + k] = p[i * 4 + k]; }
    else { const [type, quality] = this.as, b = await new Promise<Blob | null>((ok) => c.toBlob(ok, type, quality)); if (!b) throw new Error('This picture could not be written'); data = new Uint8Array(await b.arrayBuffer()); }
    return o ? { data, info: { width: c.width, height: c.height, channels: 3 } } : data;
  }
}
export default (source: Source, o?: { raw?: { width: number; height: number; channels: number }; limitInputPixels?: number; failOn?: string }) => new Picture(source, o);
