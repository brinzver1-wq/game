/** Every test file gets its own in-memory Postgres and its own folder for files. */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
Object.assign(process.env, {
  BODYID_ROOT: path.resolve(import.meta.dirname, '..', '..', '..'), BODYID_DB: 'memory', BODYID_DATA_DIR: mkdtempSync(path.join(tmpdir(), 'bodyid-test-')), BODYID_RATE_LIMIT: '0', APP_URL: 'http://localhost:3000',
  BETTER_AUTH_SECRET: 'test-secret-test-secret-test-secret-1', BODYID_ENCRYPTION_KEY: 'test-key-test-key-test-key-test-key-1', DEMO_NORRVIK_SECRET: 'sk_test_norrvik_0000000000000000', DEMO_KIOSK_SECRET: 'sk_test_kiosk66_0000000000000000',
});
