import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const packageDirs = ['packages/core', 'packages/angular', 'packages/react'];
const expectedRepositoryUrl = 'https://github.com/Aliif-Software/Eav';
const consumerTempPrefix = 'eav-consumer-';
const consumerSmokeOk = 'PASS';

const consumerPeerPackages = [
  'react@19.3.1',
  'react-dom@19.3.1',
  '@types/react@19.3.3',
  '@types/react-dom@19.3.0',
  '@angular/core@22.3.0',
  '@angular/common@22.3.0',
  '@angular/compiler@22.3.0',
  '@angular/forms@22.3.0',
  '@angular/platform-browser@22.3.0',
  'rxjs@7.8.2',
  'typescript@6.0.3',
  'jsdom@31.0.1',
];

const consumerEsmSmokeScript = [
  "import '@angular/compiler';",
  "import { createRequire } from 'node:module';",
  "import fs from 'node:fs';",
  "import path from 'node:path';",
  "import { Injector, runInInjectionContext } from '@angular/core';",
  "import { JSDOM } from 'jsdom';",
  "import React from 'react';",
  "import ReactDOM from 'react-dom';",
  "import { createRoot } from 'react-dom/client';",
  "import * as coreEsm from '@aliifsoftware/eav-core';",
  "import * as reactEsm from '@aliifsoftware/eav-react';",
  "import * as ngEsm from '@aliifsoftware/eav-angular';",
  "import * as ngTransformEsm from '@aliifsoftware/eav-angular/schema-transform';",
  "import * as ngRuntimeEsm from '@aliifsoftware/eav-angular/runtime';",
  '',
  'const require = createRequire(import.meta.url);',
  'const realCwd = fs.realpathSync(process.cwd());',
  "for (const id of ['@aliifsoftware/eav-core/package.json', '@aliifsoftware/eav-react/package.json', '@aliifsoftware/eav-angular/package.json', '@aliifsoftware/eav-angular/runtime']) {",
  '  const resolved = fs.realpathSync(require.resolve(id));',
  '  if (!resolved.startsWith(realCwd)) {',
  "    throw new Error('Resolved ' + id + ' outside isolated consumer dir: ' + resolved);",
  '  }',
  '}',
  "const corePkgPath = fs.realpathSync(require.resolve('@aliifsoftware/eav-core/package.json'));",
  "const corePkg = require('@aliifsoftware/eav-core/package.json');",
  "const changelogPath = path.join(path.dirname(corePkgPath), 'CHANGELOG.md');",
  'const hasChangelog = fs.existsSync(changelogPath) && fs.readFileSync(changelogPath, "utf8").includes(corePkg.version);',
  'if (!hasChangelog) throw new Error("Missing packaged CHANGELOG.md entry for " + corePkg.version);',
  '',
  'const engine = new coreEsm.EavEngine();',
  'const validation = new coreEsm.EavValidation(engine);',
  "engine.compile({ a: { value: 2 }, sum: { rule: 'a + 3', validations: [{ rule: 'value > 0', message: 'positive' }] } });",
  "const sumNode = engine.getBlackboard().get('sum');",
  "if (sumNode?.kind !== 'value' || sumNode.value !== 5 || !validation.validateField('sum').valid) {",
  "  throw new Error('Core ESM check failed');",
  '}',
  'validation.destroy();',
  'engine.destroy();',
  '',
  'for (const mod of [ngEsm, ngTransformEsm]) {',
  '  const tx = new mod.SchemaTransform();',
  "  const res = tx.transform({ version: '1.0', fields: { x: { type: 'number', value: 1, visibility: { rule: 'x > 0' } } } });",
  "  if (!res.coreSchema.x?.visibility) throw new Error('Angular SchemaTransform check failed');",
  '}',
  '',
  'const dom = new JSDOM(\'<!doctype html><html><body><div id="root"></div></body></html>\');',
  'Object.assign(globalThis, { window: dom.window, document: dom.window.document });',
  'const container = document.getElementById("root");',
  'const root = createRoot(container);',
  "const sampleSchema = { version: '1.0', fields: { price: { type: 'number', value: 25 }, qty: { type: 'number', value: 4 }, total: { type: 'computed', rule: 'price * qty' } } };",
  'ReactDOM.flushSync(() => {',
  '  root.render(',
  '    React.createElement(',
  '      reactEsm.EavForm,',
  '      { schema: sampleSchema, onValidSubmit: () => {} },',
  "      React.createElement(reactEsm.EavField, { path: 'price' }),",
  "      React.createElement(reactEsm.EavField, { path: 'total' }),",
  '    ),',
  '  );',
  '});',
  'const renderedTotal = container.querySelector(\'[data-eav-computed="total"]\')?.textContent;',
  "if (renderedTotal !== '100') throw new Error('React ESM runtime check failed: ' + renderedTotal);",
  'root.unmount();',
  '',
  'const injector = Injector.create({',
  '  providers: ngRuntimeEsm.provideEavForm().map((p) => (typeof p === "function" ? { provide: p, useClass: p, deps: [] } : p)),',
  '});',
  'const ngEngine = injector.get(ngRuntimeEsm.EavEngineService);',
  'const ngForm = runInInjectionContext(injector, () => new ngRuntimeEsm.EavFormService());',
  'ngForm.createForm(sampleSchema);',
  "if (ngEngine.getValue('total') !== 100) throw new Error('Angular ESM runtime check failed');",
  'ngForm.ngOnDestroy();',
  'ngEngine.ngOnDestroy();',
  '',
  "console.log('PASS');",
].join('\n');

const consumerCjsSmokeScript = [
  "require('@angular/compiler');",
  "const fs = require('node:fs');",
  "const { Injector, runInInjectionContext } = require('@angular/core');",
  "const { JSDOM } = require('jsdom');",
  "const React = require('react');",
  "const ReactDOM = require('react-dom');",
  "const { createRoot } = require('react-dom/client');",
  "const coreCjs = require('@aliifsoftware/eav-core');",
  "const reactCjs = require('@aliifsoftware/eav-react');",
  "const ngCjs = require('@aliifsoftware/eav-angular');",
  "const ngTransformCjs = require('@aliifsoftware/eav-angular/schema-transform');",
  "const ngRuntimeCjs = require('@aliifsoftware/eav-angular/runtime');",
  '',
  'const realCwd = fs.realpathSync(process.cwd());',
  "for (const id of ['@aliifsoftware/eav-core', '@aliifsoftware/eav-react', '@aliifsoftware/eav-angular', '@aliifsoftware/eav-angular/schema-transform', '@aliifsoftware/eav-angular/runtime']) {",
  '  const resolved = fs.realpathSync(require.resolve(id));',
  '  if (!resolved.startsWith(realCwd)) {',
  "    throw new Error('Resolved ' + id + ' outside isolated consumer dir: ' + resolved);",
  '  }',
  '}',
  '',
  'const engine = new coreCjs.EavEngine();',
  'const validation = new coreCjs.EavValidation(engine);',
  "engine.compile({ a: { value: 2 }, sum: { rule: 'a + 3', validations: [{ rule: 'value > 0', message: 'positive' }] } });",
  "const sumNode = engine.getBlackboard().get('sum');",
  "if (sumNode?.kind !== 'value' || sumNode.value !== 5 || !validation.validateField('sum').valid) {",
  "  throw new Error('Core CJS check failed');",
  '}',
  'validation.destroy();',
  'engine.destroy();',
  '',
  'for (const mod of [ngCjs, ngTransformCjs]) {',
  '  const tx = new mod.SchemaTransform();',
  "  const res = tx.transform({ version: '1.0', fields: { x: { type: 'number', value: 1, visibility: { rule: 'x > 0' } } } });",
  "  if (!res.coreSchema.x?.visibility) throw new Error('Angular CJS SchemaTransform check failed');",
  '}',
  '',
  'const dom = new JSDOM(\'<!doctype html><html><body><div id="root"></div></body></html>\');',
  'Object.assign(globalThis, { window: dom.window, document: dom.window.document });',
  'const container = document.getElementById("root");',
  'const root = createRoot(container);',
  "const sampleSchema = { version: '1.0', fields: { price: { type: 'number', value: 25 }, qty: { type: 'number', value: 4 }, total: { type: 'computed', rule: 'price * qty' } } };",
  'ReactDOM.flushSync(() => {',
  '  root.render(',
  '    React.createElement(',
  '      reactCjs.EavForm,',
  '      { schema: sampleSchema, onValidSubmit: () => {} },',
  "      React.createElement(reactCjs.EavField, { path: 'price' }),",
  "      React.createElement(reactCjs.EavField, { path: 'total' }),",
  '    ),',
  '  );',
  '});',
  'const renderedTotal = container.querySelector(\'[data-eav-computed="total"]\')?.textContent;',
  "if (renderedTotal !== '100') throw new Error('React CJS runtime check failed: ' + renderedTotal);",
  'root.unmount();',
  '',
  'const injector = Injector.create({',
  '  providers: ngRuntimeCjs.provideEavForm().map((p) => (typeof p === "function" ? { provide: p, useClass: p, deps: [] } : p)),',
  '});',
  'const ngEngine = injector.get(ngRuntimeCjs.EavEngineService);',
  'const ngForm = runInInjectionContext(injector, () => new ngRuntimeCjs.EavFormService());',
  'ngForm.createForm(sampleSchema);',
  "if (ngEngine.getValue('total') !== 100) throw new Error('Angular CJS runtime check failed');",
  'ngForm.ngOnDestroy();',
  'ngEngine.ngOnDestroy();',
  '',
  "console.log('PASS');",
].join('\n');

const consumerTsSource = [
  'import {',
  '  CommandOrigin,',
  '  CommandType,',
  '  EavEngine,',
  '  EavValidation,',
  '  ErrorCode,',
  '  type ReadonlyBlackboard,',
  "} from '@aliifsoftware/eav-core';",
  "import { EavField, EavForm, useEavEngine, useEavField } from '@aliifsoftware/eav-react';",
  "import { SchemaTransform, type NgEavSchema } from '@aliifsoftware/eav-angular';",
  "import { SchemaTransform as SubpathSchemaTransform } from '@aliifsoftware/eav-angular/schema-transform';",
  "import { EavEngineService, EavFormService, provideEavForm } from '@aliifsoftware/eav-angular/runtime';",
  '',
  "type AssertNoSet = 'set' extends keyof ReadonlyBlackboard ? never : true;",
  "type AssertEngineReadonly = 'set' extends keyof ReturnType<EavEngine['getBlackboard']> ? never : true;",
  "type AssertNgReadonly = 'set' extends keyof NonNullable<ReturnType<EavEngineService['getBlackboard']>> ? never : true;",
  'const _checks: readonly [AssertNoSet, AssertEngineReadonly, AssertNgReadonly] = [true, true, true];',
  '',
  'const engine = new EavEngine();',
  'const validation = new EavValidation(engine);',
  "engine.compile({ a: { value: 1 }, b: { rule: 'a + 1' } });",
  'engine.dispatch({ type: CommandType.SetValue, path: "a", payload: 2, origin: CommandOrigin.User });',
  'const bb: ReadonlyBlackboard = engine.getBlackboard();',
  'const schema: NgEavSchema = { version: "1.0", fields: { x: { type: "number", value: 1 } } };',
  'const transformed = new SchemaTransform().transform(schema);',
  'const transformed2 = new SubpathSchemaTransform().transform(schema);',
  'export { _checks, bb, validation, transformed, transformed2, ErrorCode, EavField, EavForm, useEavEngine, useEavField, EavEngineService, EavFormService, provideEavForm };',
].join('\n');

function assertFileExists(pkgName, label, relPath, pkgDir) {
  const fullPath = path.resolve(pkgDir, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`[verify-pack] ${pkgName}: missing ${label} target "${relPath}" (${fullPath})`);
  }
}

function packWorkspacePackage(relPkgDir, destDir) {
  const pkgDir = path.resolve(rootDir, relPkgDir);
  const output = execFileSync(
    'pnpm',
    ['--config.verify-deps-before-run=false', 'pack', '--pack-destination', destDir],
    {
      cwd: pkgDir,
      encoding: 'utf8',
    },
  );
  const lines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const lastLine = lines[lines.length - 1];
  if (!lastLine) {
    throw new Error(`[verify-pack] Failed to locate packed tarball for ${relPkgDir}`);
  }
  return path.isAbsolute(lastLine) ? lastLine : path.resolve(pkgDir, lastLine);
}

function checkIsolatedConsumerInstall() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), consumerTempPrefix));
  const cleanEnv = { ...process.env };
  delete cleanEnv.NODE_PATH;
  try {
    const tarballs = packageDirs.map((relPkgDir) => packWorkspacePackage(relPkgDir, tempDir));
    fs.writeFileSync(
      path.join(tempDir, 'package.json'),
      JSON.stringify({ name: 'eav-isolated-consumer', version: '0.0.0', private: true }, null, 2),
      'utf8',
    );

    execFileSync(
      'npm',
      [
        'install',
        '--prefix',
        tempDir,
        ...consumerPeerPackages,
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
      ],
      { cwd: tempDir, stdio: 'pipe', env: cleanEnv },
    );

    execFileSync(
      'npm',
      ['install', '--prefix', tempDir, ...tarballs, '--ignore-scripts', '--no-audit', '--no-fund'],
      { cwd: tempDir, stdio: 'pipe', env: cleanEnv },
    );

    for (const pkgName of ['eav-core', 'eav-react', 'eav-angular']) {
      const installedPath = path.join(tempDir, 'node_modules', '@aliifsoftware', pkgName);
      if (fs.lstatSync(installedPath).isSymbolicLink()) {
        throw new Error(`[verify-pack] Unexpected symlink for @aliifsoftware/${pkgName}`);
      }
    }

    // Type-check strictly against tempDir/node_modules with zero workspace path aliases.
    const consumerEntryPath = path.join(tempDir, 'consumer-check.ts');
    const consumerTsConfigPath = path.join(tempDir, 'tsconfig.json');
    fs.writeFileSync(consumerEntryPath, consumerTsSource, 'utf8');
    fs.writeFileSync(
      consumerTsConfigPath,
      JSON.stringify(
        {
          compilerOptions: {
            target: 'ES2022',
            module: 'ESNext',
            moduleResolution: 'bundler',
            jsx: 'react-jsx',
            strict: true,
            skipLibCheck: true,
            noEmit: true,
          },
          include: ['consumer-check.ts'],
        },
        null,
        2,
      ),
      'utf8',
    );
    const tscBin = path.join(tempDir, 'node_modules', 'typescript', 'bin', 'tsc');
    execFileSync('node', [tscBin, '-p', consumerTsConfigPath, '--noEmit'], {
      cwd: tempDir,
      stdio: 'pipe',
      env: cleanEnv,
    });

    // Run ESM smoke strictly inside tempDir with zero NODE_PATH fallback.
    const esmScriptPath = path.join(tempDir, 'smoke-esm.mjs');
    fs.writeFileSync(esmScriptPath, consumerEsmSmokeScript, 'utf8');
    const esmResult = execFileSync('node', [esmScriptPath], {
      cwd: tempDir,
      encoding: 'utf8',
      env: cleanEnv,
    }).trim();
    if (esmResult !== consumerSmokeOk) {
      throw new Error(`[verify-pack] isolated ESM consumer smoke returned "${esmResult}"`);
    }

    // Run CJS smoke strictly inside tempDir with zero NODE_PATH fallback.
    const cjsScriptPath = path.join(tempDir, 'smoke-cjs.cjs');
    fs.writeFileSync(cjsScriptPath, consumerCjsSmokeScript, 'utf8');
    const cjsResult = execFileSync('node', [cjsScriptPath], {
      cwd: tempDir,
      encoding: 'utf8',
      env: cleanEnv,
    }).trim();
    if (cjsResult !== consumerSmokeOk) {
      throw new Error(`[verify-pack] isolated CJS consumer smoke returned "${cjsResult}"`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function main() {
  for (const relPkgDir of packageDirs) {
    const pkgDir = path.resolve(rootDir, relPkgDir);
    const pkgJsonPath = path.join(pkgDir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));

    if (pkg.repository?.url !== expectedRepositoryUrl) {
      throw new Error(
        `[verify-pack] ${pkg.name}: repository.url must be "${expectedRepositoryUrl}" for npm provenance`,
      );
    }

    if (pkg.main) assertFileExists(pkg.name, 'main', pkg.main, pkgDir);
    if (pkg.module) assertFileExists(pkg.name, 'module', pkg.module, pkgDir);
    if (pkg.types) assertFileExists(pkg.name, 'types', pkg.types, pkgDir);

    if (pkg.exports?.['./package.json'] !== './package.json') {
      throw new Error(
        `[verify-pack] ${pkg.name}: exports["./package.json"] must be "./package.json"`,
      );
    }

    if (pkg.exports && typeof pkg.exports === 'object') {
      for (const [subpath, target] of Object.entries(pkg.exports)) {
        if (typeof target === 'string') {
          assertFileExists(pkg.name, `exports["${subpath}"]`, target, pkgDir);
        } else if (target && typeof target === 'object') {
          for (const [condition, condTarget] of Object.entries(target)) {
            if (typeof condTarget === 'string') {
              assertFileExists(pkg.name, `exports["${subpath}"].${condition}`, condTarget, pkgDir);
            }
          }
        }
      }
    }
  }

  // React styles are self-contained and exported for isolated consumers.
  const reactPkg = JSON.parse(
    fs.readFileSync(path.resolve(rootDir, 'packages/react/package.json'), 'utf8'),
  );
  if (!reactPkg.exports?.['./styles.css']) {
    throw new Error('[verify-pack] @aliifsoftware/eav-react does not export ./styles.css');
  }
  const stylesPath = path.resolve(rootDir, 'packages/react/styles.css');
  if (!fs.existsSync(stylesPath)) {
    throw new Error('[verify-pack] @aliifsoftware/eav-react styles.css is missing');
  }
  const styles = fs.readFileSync(stylesPath, 'utf8');
  if (!styles.includes('--eav-color-danger')) {
    throw new Error('[verify-pack] styles.css does not define --eav-* tokens');
  }
  const angularPkg = JSON.parse(
    fs.readFileSync(path.resolve(rootDir, 'packages/angular/package.json'), 'utf8'),
  );
  if (!angularPkg.exports?.['./styles.css']) {
    throw new Error('[verify-pack] @aliifsoftware/eav-angular does not export ./styles.css');
  }
  const angularStylesPath = path.resolve(rootDir, 'packages/angular/styles.css');
  if (!fs.existsSync(angularStylesPath)) {
    throw new Error('[verify-pack] @aliifsoftware/eav-angular styles.css is missing');
  }
  const angularStyles = fs.readFileSync(angularStylesPath, 'utf8');
  if (!angularStyles.includes('.eav-input') || !angularStyles.includes('.eav-collection-table')) {
    throw new Error(
      '[verify-pack] @aliifsoftware/eav-angular styles.css is missing component classes',
    );
  }
  const reactUiDir = path.resolve(rootDir, 'packages/react/src/ui');
  for (const file of fs.readdirSync(reactUiDir)) {
    if (!file.endsWith('.tsx')) continue;
    const source = fs.readFileSync(path.join(reactUiDir, file), 'utf8');
    if (source.includes('var(--color-')) {
      throw new Error(`[verify-pack] ${file} references unshipped --color-* tokens`);
    }
  }

  // Smoke check @aliifsoftware/eav-core CJS + ESM
  const coreCjs = require(path.resolve(rootDir, 'packages/core/dist/index.js'));
  const coreEsm = await import(
    pathToFileURL(path.resolve(rootDir, 'packages/core/dist/index.mjs')).href
  );
  for (const [format, mod] of [
    ['CJS', coreCjs],
    ['ESM', coreEsm],
  ]) {
    const engine = new mod.EavEngine();
    const validation = new mod.EavValidation(engine);
    engine.compile({
      a: { value: 2 },
      b: { value: 3 },
      sum: { rule: 'a + b', validations: [{ rule: 'value > 0', message: 'positive' }] },
    });
    const node = engine.getBlackboard().get('sum');
    if (
      !node ||
      node.kind !== 'value' ||
      node.value !== 5 ||
      !validation.validateField('sum').valid
    ) {
      throw new Error(`[verify-pack] @aliifsoftware/eav-core ${format} smoke evaluation failed`);
    }
    validation.destroy();
    engine.destroy();
  }

  // Smoke check @aliifsoftware/eav-react CJS + ESM
  const reactCjs = require(path.resolve(rootDir, 'packages/react/dist/index.js'));
  const reactEsm = await import(
    pathToFileURL(path.resolve(rootDir, 'packages/react/dist/index.mjs')).href
  );
  for (const [format, mod] of [
    ['CJS', reactCjs],
    ['ESM', reactEsm],
  ]) {
    for (const exportName of ['useEavEngine', 'useEavField', 'EavForm', 'EavField']) {
      if (typeof mod[exportName] !== 'function') {
        throw new Error(
          `[verify-pack] @aliifsoftware/eav-react ${format} missing export "${exportName}"`,
        );
      }
    }
  }

  // Smoke check @aliifsoftware/eav-angular default + schema-transform + runtime CJS + ESM
  const ngCjs = require(path.resolve(rootDir, 'packages/angular/dist/index.js'));
  const ngEsm = await import(
    pathToFileURL(path.resolve(rootDir, 'packages/angular/dist/index.mjs')).href
  );
  const ngTransformCjs = require(
    path.resolve(rootDir, 'packages/angular/dist/schema-transform.js'),
  );
  const ngTransformEsm = await import(
    pathToFileURL(path.resolve(rootDir, 'packages/angular/dist/schema-transform.mjs')).href
  );
  for (const [format, mod] of [
    ['CJS (default)', ngCjs],
    ['ESM (default)', ngEsm],
    ['CJS (schema-transform)', ngTransformCjs],
    ['ESM (schema-transform)', ngTransformEsm],
  ]) {
    if (typeof mod.SchemaTransform !== 'function') {
      throw new Error(
        `[verify-pack] @aliifsoftware/eav-angular ${format} missing SchemaTransform export`,
      );
    }
    const tx = new mod.SchemaTransform();
    const res = tx.transform({
      version: '1.0',
      fields: { x: { type: 'number', value: 1, visibility: { rule: 'x > 0' } } },
    });
    if (!res.coreSchema.x?.visibility) {
      throw new Error(
        `[verify-pack] @aliifsoftware/eav-angular ${format} SchemaTransform dropped visibility`,
      );
    }
  }

  await import('@angular/compiler');
  const ngRuntimeEsm = await import(
    pathToFileURL(path.resolve(rootDir, 'packages/angular/dist/runtime.mjs')).href
  );
  for (const exportName of ['EavEngineService', 'EavFormService', 'provideEavForm']) {
    if (typeof ngRuntimeEsm[exportName] !== 'function') {
      throw new Error(
        `[verify-pack] @aliifsoftware/eav-angular ESM (runtime) missing export "${exportName}"`,
      );
    }
  }
  execFileSync(
    'node',
    [
      '-e',
      "require('@angular/compiler'); const m = require('./dist/runtime.js'); for (const k of ['EavEngineService', 'EavFormService', 'provideEavForm']) { if (typeof m[k] !== 'function') process.exit(1); }",
    ],
    { cwd: path.resolve(rootDir, 'packages/angular'), stdio: 'pipe' },
  );

  checkIsolatedConsumerInstall();

  console.log(
    '[verify-pack] All package exports, CJS/ESM smoke, and isolated consumer checks passed.',
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
