/** @type {import('rolldown').Config} */
module.exports = {
  input: 'src/index.ts',
  treeshake: true,
  output: [
    {
      dir: 'dist',
      format: 'cjs',
      entryFileNames: '[name].js',
      sourcemap: true,
    },
    {
      dir: 'dist',
      format: 'esm',
      entryFileNames: '[name].mjs',
      sourcemap: true,
    },
  ],
  platform: 'node',
  external: ['node:fs', 'node:path', 'node:util'],
  target: 'es2022',
};
