/** @type {import('rolldown').Config} */
export default {
  input: 'src/index.ts',
  treeshake: true,
  platform: 'neutral',
  output: {
    dir: 'dist',
    format: 'esm',
    entryFileNames: '[name].mjs',
  },
};
