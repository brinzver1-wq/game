/** Every test file gets its own Postgres database and its own folder for files.
 *  The database is embedded, or on a real server with TEST_DATABASE_URL=postgres://user:password@localhost:5432/postgres */
import { randomBytes } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
Object.assign(process.env, {
  BODYID_ROOT: path.resolve(import.meta.dirname, '..', '..', '..'), BODYID_DB: 'memory', BODYID_DATA_DIR: mkdtempSync(path.join(tmpdir(), 'bodyid-test-')), BODYID_RATE_LIMIT: '0', APP_URL: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret-1', BODYID_ENCRYPTION_KEY: 'test-key-test-key-test-key-test-key-1', DEMO_NORRVIK_SECRET: 'sk_test_norrvik_0000000000000000', DEMO_KIOSK_SECRET: 'sk_test_kiosk66_0000000000000000',
});
if (process.env.TEST_DATABASE_URL) {
  const { default: postgres } = await import('postgres'), { afterAll } = await import('vitest'), name = `bodyid_test_${randomBytes(6).toString('hex')}`, own = new URL(process.env.TEST_DATABASE_URL); own.pathname = `/${name}`;
  const admin = async (sql: string) => { const c = postgres(process.env.TEST_DATABASE_URL!, { max: 1, onnotice: () => {} }); try { await c.unsafe(sql); } finally { await c.end(); } };
  await admin(`create database ${name}`); process.env.DATABASE_URL = own.toString(); afterAll(() => admin(`drop database ${name} with (force)`));
}
