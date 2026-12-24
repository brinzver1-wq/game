/** The 3D engine's thread: the real worker file, once the body model has arrived. */
import { files } from './node.ts';

addEventListener('message', (e: MessageEvent<Uint8Array>) => { files.set('body', e.data); void import('../../src/server/worker/drape-worker.ts'); }, { once: true });
