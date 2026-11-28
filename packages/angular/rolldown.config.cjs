/** @type {import('rolldown').Config} */
module.exports = {
  input: {
    index: 'src/index.ts',
    runtime: 'src/runtime.ts',
    'schema-transform': 'src/schema-transform.ts',
  },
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
  platform: 'neutral',
  external: [
    '@aliifsoftware/eav-core',
    '@angular/core',
    '@angular/core/rxjs-interop',
    '@angular/common',
    '@angular/forms',
    '@angular/forms/signals',
    '@angular/platform-browser',
    'rxjs',
    'rxjs/operators',
  ],
  target: 'es2022',
};
