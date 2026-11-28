import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: {
      '@aliifsoftware/eav-core': fileURLToPath(new URL('../../../packages/core/src/index.ts', import.meta.url)),
      '@aliifsoftware/eav-react': fileURLToPath(new URL('../../../packages/react/src/index.ts', import.meta.url)),
    },
  },
  server: {
    port: 4201,
  },
});
