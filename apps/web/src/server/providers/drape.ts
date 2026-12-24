import 'server-only';
import path from 'node:path';
import type { Worker } from 'node:worker_threads';
import { id } from '../crypto.ts';
import { env } from '../env.ts';
import type { DrapeMessage, DrapeTask } from '../worker/drape-worker.ts';
import type { ProviderStatus, TryOnInput, TryOnProvider } from './types.ts';

type Job = ProviderStatus & { task: DrapeTask; at: number };
interface Slot { worker: Worker; job: string | null; /** What it worked on last: body and pieces of each task. */ recent: string[][] }
interface State { jobs: Map<string, Job>; queue: string[]; slots: Slot[] }
const store = globalThis as typeof globalThis & { __bodyidDrape?: State };
const state = (): State => (store.__bodyidDrape ??= { jobs: new Map(), queue: [], slots: [] });

/** Threads keep the garments they calculated last. The one that knows most pieces of a look needs the least time for it. */
const signature = (t: DrapeTask) => t.items.map((i) => `${i.id} ${JSON.stringify(t.shape)}`);
const knows = (s: Slot, sig: string[]) => Math.max(0, ...s.recent.map((r) => r.filter((k) => sig.includes(k)).length));
function spawn(): Slot {
  const file = path.join(env.root, 'apps', 'web', 'src', 'server', 'worker', 'drape-worker.ts');
  // Node runs this file directly. Loading the class this way keeps the bundler from trying to package the worker.
  const Thread = process.getBuiltinModule('node:worker_threads').Worker;
  const slot: Slot = { worker: new Thread(file, { workerData: { asset: path.join(env.engineDir, 'assets', 'body.bin') } }), job: null, recent: [] };
  slot.worker.unref();
  slot.worker.on('message', (m: DrapeMessage) => {
    const s = state(), j = s.jobs.get(m.id);
    if (m.type === 'progress') { if (j) j.progress = m.value; return; }
    if (j) Object.assign(j, m.type === 'done' ? { status: 'completed', progress: 1, result: { data: m.file, mime: 'model/gltf-binary' }, ms: m.ms } : { status: 'failed', error: 'The 3D simulation could not finish. Please try again.' });
    if (m.type === 'failed') console.error('[drape]', m.message);
    slot.job = null; pump();
  });
  slot.worker.on('error', (e) => { console.error('[drape] worker stopped', e); const s = state(), j = slot.job && s.jobs.get(slot.job); if (j) Object.assign(j, { status: 'failed', error: 'The 3D simulation stopped unexpectedly. Please try again.' }); s.slots = s.slots.filter((x) => x !== slot); pump(); });
  return slot;
}
function pump() {
  const s = state();
  while (s.queue.length) {
    const j = s.jobs.get(s.queue[0]); if (!j) { s.queue.shift(); continue; }
    const sig = signature(j.task), free = s.slots.filter((x) => !x.job);
    let slot = free.sort((a, b) => knows(b, sig) - knows(a, sig))[0];
    if (!slot && s.slots.length < env.workers) { slot = spawn(); s.slots.push(slot); }
    if (!slot) return;
    slot.job = s.queue.shift()!; slot.recent = [sig, ...slot.recent].slice(0, 8); j.status = 'processing'; slot.worker.postMessage(j.task);
  }
}

/** Our own cloth simulation. Real physics on real size-chart numbers, but an approximation of fabric and body. */
export const drapeProvider: TryOnProvider = {
  id: 'drape-3d', kind: '3d', label: 'BODY ID 3D fit engine', demo: false, external: false,
  available: () => true,
  async generateTryOn(input: TryOnInput) {
    const s = state(), jobId = id('drp');
    for (const [k, j] of s.jobs) if (Date.now() - j.at > 10 * 60_000) s.jobs.delete(k);
    s.jobs.set(jobId, { status: 'queued', progress: 0, at: Date.now(), task: { id: jobId, shape: input.body.shape, items: input.garments, shoes: input.shoes } });
    s.queue.push(jobId); pump();
    return { jobId };
  },
  async getJobStatus(jobId) {
    const j = state().jobs.get(jobId);
    if (!j) return { status: 'failed', error: 'The server restarted while this was being prepared. Please try again.' };
    if (j.status === 'completed' || j.status === 'failed') state().jobs.delete(jobId);
    return j;
  },
  cancelJob(jobId) {
    const s = state(), i = s.queue.indexOf(jobId); if (i < 0) return false;
    s.queue.splice(i, 1); s.jobs.delete(jobId); return true;
  },
};
