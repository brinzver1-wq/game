import path from 'node:path';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  resolve: { alias: { 'server-only': path.join(import.meta.dirname, 'test', 'empty.ts'), '@': path.join(import.meta.dirname, 'src') } },
  test: { environment: 'node', testTimeout: 60_000, hookTimeout: 60_000, setupFiles: ['./test/setup.ts'], pool: 'forks' },
});
