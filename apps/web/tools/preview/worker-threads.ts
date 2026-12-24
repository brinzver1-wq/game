/** Node's `node:worker_threads` as seen from inside a worker. */
export const workerData = { asset: 'body' };
export const parentPort = { on: (_: 'message', fn: (m: unknown) => void) => { addEventListener('message', (e) => fn((e as MessageEvent).data)); }, postMessage: (m: unknown, move: Transferable[] = []) => { (postMessage as (m: unknown, t: Transferable[]) => void)(m, move); } };
