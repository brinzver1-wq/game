/** Stand-in for a photo try-on service. It runs no model: it puts the product picture next to the photo and says so. */
import 'server-only';
import sharp, { type OverlayOptions } from 'sharp';
import { id } from '../crypto.ts';
import type { ProviderStatus, TryOnProvider } from './types.ts';

const store = globalThis as typeof globalThis & { __bodyidMock?: Map<string, { ready: number; result: { data: Uint8Array; mime: string } }> };
const jobs = (store.__bodyidMock ??= new Map());

export const mockPhotoProvider: TryOnProvider = {
  id: 'mock-photo', kind: 'photo', label: 'Demo picture (no AI)', demo: true, external: false,
  available: () => true,
  async generateTryOn({ photo, productImage }) {
    const W = 900, H = 1200, layers: OverlayOptions[] = [];
    if (productImage) layers.push({ input: await sharp(productImage.data).resize(300, 400, { fit: 'contain', background: '#f4f3ef' }).flatten({ background: '#f4f3ef' }).png().toBuffer(), left: W - 330, top: H - 520 });
    layers.push({ input: Buffer.from(`<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg"><defs><pattern id="p" width="420" height="190" patternUnits="userSpaceOnUse" patternTransform="rotate(-24)"><text x="0" y="90" font-family="sans-serif" font-size="44" font-weight="700" fill="#16181a" fill-opacity=".13">DEMO · NO AI</text></pattern></defs><rect width="${W}" height="${H}" fill="url(#p)"/><rect y="${H - 96}" width="${W}" height="96" fill="#f5c518"/><text x="32" y="${H - 38}" font-family="sans-serif" font-size="29" font-weight="700" fill="#16181a">Demo picture. No AI model was used.</text></svg>`), left: 0, top: 0 });
    const base = photo ? sharp(photo.data).rotate().resize(W, H, { fit: 'cover', position: 'top' }) : sharp({ create: { width: W, height: H, channels: 3, background: '#deded9' } });
    const jobId = id('mock'); jobs.set(jobId, { ready: Date.now() + 1200, result: { data: await base.composite(layers).jpeg({ quality: 84 }).toBuffer(), mime: 'image/jpeg' } });
    return { jobId };
  },
  async getJobStatus(jobId): Promise<ProviderStatus> {
    const j = jobs.get(jobId);
    if (!j) return { status: 'failed', error: 'This demo picture is no longer available. Please try again.' };
    if (Date.now() < j.ready) return { status: 'processing', progress: 0.5 };
    jobs.delete(jobId); return { status: 'completed', progress: 1, result: j.result };
  },
};
