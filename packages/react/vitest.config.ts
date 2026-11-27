import path from 'node:path';
import { defineConfig } from 'vitest/config';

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
