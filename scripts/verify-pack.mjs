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
const consumerSmokeScript = [
  "const fs = require('node:fs');",
  "const path = require('node:path');",
  "const { EavEngine, EavValidation } = require('@aliifsoftware/eav-core');",
  "const pkg = require('@aliifsoftware/eav-core/package.json');",
  "const changelogPath = path.join(path.dirname(require.resolve('@aliifsoftware/eav-core/package.json')), 'CHANGELOG.md');",
  'const hasChangelog = fs.existsSync(changelogPath) && fs.readFileSync(changelogPath, "utf8").includes(pkg.version);',
  'const engine = new EavEngine();',
  'const validation = new EavValidation(engine);',
  "engine.compile({ a: { value: 2 }, sum: { rule: 'a + 3', validations: [{ rule: 'value > 0', message: 'positive' }] } });",
  "const node = engine.getBlackboard().get('sum');",
  "const valid = validation.validateField('sum').valid;",
  "console.log(pkg.name === '@aliifsoftware/eav-core' && hasChangelog && node?.value === 5 && valid ? 'PASS' : 'FAIL');",
].join(' ');

function assertFileExists(pkgName, label, relPath, pkgDir) {
  const fullPath = path.resolve(pkgDir, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`[verify-pack] ${pkgName}: missing ${label} target "${relPath}" (${fullPath})`);
  }
}

function checkIsolatedCoreConsumer() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), consumerTempPrefix));
  try {
    const tarball = execFileSync('npm', ['pack', '--silent', '--pack-destination', tempDir], {
      cwd: path.resolve(rootDir, 'packages/core'),
      encoding: 'utf8',
    }).trim();
    execFileSync(
      'npm',
      [
        'install',
        '--prefix',
        tempDir,
        path.join(tempDir, tarball),
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--legacy-peer-deps',
      ],
      { cwd: tempDir, stdio: 'pipe' },
    );
    const result = execFileSync('node', ['-e', consumerSmokeScript], {
      cwd: tempDir,
      encoding: 'utf8',
    }).trim();
    if (result !== consumerSmokeOk) {
      throw new Error(`[verify-pack] isolated core consumer smoke returned "${result}"`);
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
              assertFileExists(
                pkg.name,
                `exports["${subpath}"].${condition}`,
                condTarget,
                pkgDir,
              );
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
    if (!node || node.kind !== 'value' || node.value !== 5 || !validation.validateField('sum').valid) {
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
        throw new Error(`[verify-pack] @aliifsoftware/eav-react ${format} missing export "${exportName}"`);
      }
    }
  }

  // Smoke check @aliifsoftware/eav-angular default entrypoint CJS + ESM
  const ngCjs = require(path.resolve(rootDir, 'packages/angular/dist/index.js'));
  const ngEsm = await import(
    pathToFileURL(path.resolve(rootDir, 'packages/angular/dist/index.mjs')).href
  );
  for (const [format, mod] of [
    ['CJS', ngCjs],
    ['ESM', ngEsm],
  ]) {
    if (typeof mod.SchemaTransform !== 'function') {
      throw new Error(`[verify-pack] @aliifsoftware/eav-angular ${format} missing SchemaTransform export`);
    }
    const tx = new mod.SchemaTransform();
    const res = tx.transform({
      version: '1.0',
      fields: { x: { type: 'number', value: 1, visibility: { rule: 'x > 0' } } },
    });
    if (!res.coreSchema.x?.visibility) {
      throw new Error(`[verify-pack] @aliifsoftware/eav-angular ${format} SchemaTransform dropped visibility`);
    }
  }

  checkIsolatedCoreConsumer();

  console.log('[verify-pack] All package exports, CJS/ESM smoke, and isolated consumer checks passed.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
