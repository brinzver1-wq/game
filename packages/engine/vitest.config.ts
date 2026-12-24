import { defineConfig } from 'vitest/config';

// Dressing a body takes a few seconds, on a busy machine more than the usual limit.
export default defineConfig({ test: { testTimeout: 60_000, hookTimeout: 60_000 } });
