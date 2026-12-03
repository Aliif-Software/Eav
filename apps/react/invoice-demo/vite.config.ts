import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: [
      {
        find: '@aliifsoftware/eav-core/package.json',
        replacement: fileURLToPath(new URL('../../../packages/core/package.json', import.meta.url)),
      },
      {
        find: /^@aliifsoftware\/eav-core$/,
        replacement: fileURLToPath(new URL('../../../packages/core/src/index.ts', import.meta.url)),
      },
      {
        find: /^@aliifsoftware\/eav-react$/,
        replacement: fileURLToPath(new URL('../../../packages/react/src/index.ts', import.meta.url)),
      },
    ],
  },
  server: {
    port: 4201,
  },
});
