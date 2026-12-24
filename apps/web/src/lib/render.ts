/** Asks the server for a try-on, waits for it and keeps finished files, so going back to a size is instant. */
import type { WornItem } from '@bodyid/viewer/studio';
import type { ItemView } from '@/server/services/pieces';
import type { JobView } from '@/server/services/tryon';
import { api, ApiFailure } from './api.ts';

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); signal.addEventListener('abort', () => { clearTimeout(t); no(new DOMException('Aborted', 'AbortError')); }, { once: true }); });
export async function render(sessionId: string, kind: '3d' | 'photo', on: (j: JobView) => void, signal: AbortSignal, o: { only?: boolean; again?: boolean } = {}): Promise<JobView> {
  let j = await api<JobView>('POST', `/tryons/${sessionId}/render`, { kind, ...o }, { signal }); on(j);
  for (let n = 0; j.status === 'queued' || j.status === 'processing'; n++) { await wait(kind === 'photo' ? 1200 : n < 4 ? 220 : 450, signal); j = await api<JobView>('GET', `/jobs/${j.id}`, undefined, { signal }); on(j); }
  if (j.status === 'failed') throw new ApiFailure(502, 'render_failed', j.error ?? 'This try-on could not be created.');
  return j;
}
const files = new Map<string, Promise<ArrayBuffer>>();
export function resultFile(jobId: string): Promise<ArrayBuffer> {
  let f = files.get(jobId);
  if (!f) {
    f = fetch(`/api/app/jobs/${jobId}/result`).then((r) => { if (!r.ok) throw new ApiFailure(r.status, 'result_missing', 'The finished try-on could not be loaded. Please try again.'); return r.arrayBuffer(); });
    f.catch(() => files.delete(jobId)); files.set(jobId, f); if (files.size > 14) files.delete(files.keys().next().value!);
  }
  return f.then((b) => b.slice(0)); // the viewer changes the numbers in place, so everyone gets a copy
}
export const colourOf = (i: ItemView) => i.product.colours.find((c) => c.name === i.colour) ?? i.product.colours[0];
export const pictureOf = (i: ItemView) => colourOf(i).image ?? i.product.image;
/** What the 3D view needs to paint each piece. */
export const wornItems = (items: ItemView[]): WornItem[] => items.map((i) => { const c = colourOf(i); return { id: i.product.id, look: c.look, fabric: i.product.fabric, legs: i.product.slot === 'bottom' || i.product.slot === 'dress', ...(i.product.category === 'shoes' && { shoe: c.shoe ?? { upper: c.hex } }) }; });
