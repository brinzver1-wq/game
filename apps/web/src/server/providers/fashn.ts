/**
 * FASHN virtual try-on (photo result). Request and response shapes follow the official `fashn` SDK 0.15.
 * Needs FASHN_API_KEY. Not exercised against the live service in this repository: tests use a stand-in server.
 */
import 'server-only';
import { randomInt } from 'node:crypto';
import { CATEGORY, type Category } from '@bodyid/engine';
import { env } from '../env.ts';
import type { ProviderStatus, TryOnProvider } from './types.ts';

const BASE = process.env.FASHN_BASE_URL ?? 'https://api.fashn.ai';
const TYPE = (c: Category): 'tops' | 'bottoms' | 'one-pieces' => (CATEGORY[c].slot === 'bottom' ? 'bottoms' : CATEGORY[c].slot === 'dress' ? 'one-pieces' : 'tops');
const dataUrl = (f: { data: Uint8Array; mime: string }) => `data:${f.mime};base64,${Buffer.from(f.data).toString('base64')}`;
const call = async (path: string, init: RequestInit = {}) => {
  const r = await fetch(BASE + path, { ...init, headers: { authorization: `Bearer ${env.fashnKey}`, 'content-type': 'application/json' }, signal: AbortSignal.timeout(30_000) });
  const body = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (!r.ok || !body) throw new Error(`FASHN answered ${r.status}`);
  return body;
};
/** Vendor error names -> sentences a shopper can act on. */
const MESSAGE: Record<string, string> = {
  ImageLoadError: 'The photo could not be read. Please use another one.',
  ContentModerationError: 'The photo was refused by the image service. Please use a fully clothed, full-body photo.',
  PoseError: 'No clear body position was found. Stand facing the camera with your whole body in view.',
  InputValidationError: 'The image service did not accept this photo or product image.',
};

export const fashnProvider: TryOnProvider = {
  id: 'fashn', kind: 'photo', label: 'FASHN', demo: false, external: true,
  available: () => !!env.fashnKey,
  async generateTryOn({ items, photo, productImage }) {
    if (!photo || !productImage) throw new Error('A photo and a product image are required');
    const r = await call('/v1/run', { method: 'POST', body: JSON.stringify({ model_name: 'tryon-v1.6', inputs: { model_image: dataUrl(photo), garment_image: dataUrl(productImage), category: TYPE(items[0].product.category), mode: 'balanced', moderation_level: 'conservative', output_format: 'jpeg', return_base64: true, seed: randomInt(2 ** 32) } }) });
    if (typeof r.id !== 'string') throw new Error('FASHN did not return a job id');
    return { jobId: r.id };
  },
  async getJobStatus(jobId): Promise<ProviderStatus> {
    const r = await call(`/v1/status/${encodeURIComponent(jobId)}`), s = r.status as string;
    if (s === 'completed') {
      const out = (r.output as string[] | null)?.[0];
      const m = out?.match(/^data:(image\/\w+);base64,(.+)$/s);
      if (m) return { status: 'completed', progress: 1, result: { data: Buffer.from(m[2], 'base64'), mime: m[1] } };
      if (out?.startsWith('https://')) { const f = await fetch(out, { signal: AbortSignal.timeout(30_000) }); if (f.ok) return { status: 'completed', progress: 1, result: { data: new Uint8Array(await f.arrayBuffer()), mime: f.headers.get('content-type') ?? 'image/jpeg' } }; }
      return { status: 'failed', error: 'The image service returned no picture.' };
    }
    if (s === 'failed' || s === 'canceled' || s === 'time_out') return { status: 'failed', error: MESSAGE[(r.error as { name?: string } | null)?.name ?? ''] ?? 'The image service could not create this picture. Please try again.' };
    return { status: s === 'processing' ? 'processing' : 'queued', progress: s === 'processing' ? 0.5 : 0.1 };
  },
};
