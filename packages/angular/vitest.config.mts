import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Resolve @aliifsoftware/eav-core from source so angular package tests do not require a prior
 * core build (CI still builds core for integration confidence).
 */
export default defineConfig({
  test: {
    dir: 'tests',
    environment: 'node',
  },
  resolve: {
    alias: {
      '@aliifsoftware/eav-core': fileURLToPath(new URL('../core/src/index.ts', import.meta.url)),
    },
  },
});
