/**
 * Runs the cloth simulation outside the web server's main thread. Started by Node directly (built-in type stripping),
 * so it imports the engine by relative path and nothing from Next.js.
 */
import { readFileSync } from 'node:fs';
import { parentPort, workerData } from 'node:worker_threads';
import type { BodyShape, GarmentInput, ShoeSpec } from '../../../../../packages/engine/src/index.ts';
import { dress, encodeDressed, parseBodyAsset, poseBody } from '../../../../../packages/engine/src/index.ts';

export interface DrapeTask { id: string; shape: BodyShape; items: GarmentInput[]; shoes: ShoeSpec | null }
export type DrapeMessage = { id: string; type: 'progress'; value: number } | { id: string; type: 'done'; file: Uint8Array; ms: number } | { id: string; type: 'failed'; message: string };

const asset = parseBodyAsset(readFileSync(workerData.asset as string)), port = parentPort!;
port.on('message', (task: DrapeTask) => {
  const t0 = performance.now();
  try {
    let last = 0;
    const d = dress(asset, poseBody(asset, task.shape), task.items, {
      shoes: task.shoes,
      onProgress: (value) => { if (performance.now() - last > 150) { last = performance.now(); port.postMessage({ id: task.id, type: 'progress', value } satisfies DrapeMessage); } },
    });
    for (const g of d.garments) for (const v of g.x) if (!Number.isFinite(v)) throw new Error('The simulation became unstable');
    const file = encodeDressed(d, {});
    port.postMessage({ id: task.id, type: 'done', file, ms: Math.round(performance.now() - t0) } satisfies DrapeMessage, [file.buffer as ArrayBuffer]);
  } catch (e) {
    port.postMessage({ id: task.id, type: 'failed', message: e instanceof Error ? e.message : String(e) } satisfies DrapeMessage);
  }
});
