import 'server-only';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { env } from '../env.ts';
import * as schema from './schema.ts';

export type Db = PgliteDatabase<typeof schema>;
const store = globalThis as typeof globalThis & { __bodyidDb?: Promise<Db> };
const migrationsFolder = path.join(env.root, 'apps', 'web', 'drizzle');

/** Postgres when DATABASE_URL is set, otherwise an embedded Postgres in `.data`, so the app runs without any setup. */
async function open(): Promise<Db> {
  if (env.databaseUrl) {
    const [{ default: postgres }, { drizzle }, { migrate }] = await Promise.all([import('postgres'), import('drizzle-orm/postgres-js'), import('drizzle-orm/postgres-js/migrator')]);
    // Several servers may start at the same moment, so only one of them migrates while the others wait.
    const one = postgres(env.databaseUrl, { max: 1, onnotice: () => {} });
    try { await one`select pg_advisory_lock(727274)`; await migrate(drizzle(one), { migrationsFolder }); } finally { await one.end(); }
    return drizzle(postgres(env.databaseUrl, { max: 10, onnotice: () => {} }), { schema }) as unknown as Db;
  }
  const [{ PGlite }, { drizzle }, { migrate }] = await Promise.all([import('@electric-sql/pglite'), import('drizzle-orm/pglite'), import('drizzle-orm/pglite/migrator')]);
  const memory = process.env.BODYID_DB === 'memory', dir = path.join(env.dataDir, 'postgres');
  if (!memory) mkdirSync(env.dataDir, { recursive: true });
  const db = drizzle(new PGlite(memory ? undefined : dir), { schema });
  await migrate(db, { migrationsFolder });
  return db;
}
export const db = (): Promise<Db> => (store.__bodyidDb ??= open().catch((e) => { store.__bodyidDb = undefined; throw e; }));
export * as t from './schema.ts';
