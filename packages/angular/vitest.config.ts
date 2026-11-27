import path from 'node:path';
import { defineConfig } from 'vitest/config';

/**
 * Resolve @eav/core from source so angular package tests do not require a prior
 * core build (CI still builds core for integration confidence).
 */
export default defineConfig({
  test: {
    dir: 'tests',
    environment: 'node',
  },
  resolve: {
    alias: {
      '@eav/core': path.resolve(__dirname, '../core/src/index.ts'),
    },
  },
});
