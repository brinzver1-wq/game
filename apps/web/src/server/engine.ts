import 'server-only';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { BodySolver, parseBodyAsset, type FitProduct } from '@bodyid/engine';
import type { t } from './db/client.ts';
import { env } from './env.ts';

const store = globalThis as typeof globalThis & { __bodyidSolver?: BodySolver };
export const solver = (): BodySolver => (store.__bodyidSolver ??= new BodySolver(parseBodyAsset(readFileSync(path.join(env.engineDir, 'assets', 'body.bin')))));
export type ProductRow = typeof t.product.$inferSelect;
export const fitProduct = (p: ProductRow): FitProduct => ({ category: p.category, fit: p.fit, fabric: p.fabric, stretchPct: p.stretchPct, construction: p.construction, sizes: p.sizes });
