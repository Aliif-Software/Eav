import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const packageDirs = ['packages/core', 'packages/angular', 'packages/react'];

function assertFileExists(pkgName, label, relPath, pkgDir) {
  const fullPath = path.resolve(pkgDir, relPath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`[verify-pack] ${pkgName}: missing ${label} target "${relPath}" (${fullPath})`);
  }
}

async function main() {
  for (const relPkgDir of packageDirs) {
    const pkgDir = path.resolve(rootDir, relPkgDir);
    const pkgJsonPath = path.join(pkgDir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));

    if (pkg.main) assertFileExists(pkg.name, 'main', pkg.main, pkgDir);
    if (pkg.module) assertFileExists(pkg.name, 'module', pkg.module, pkgDir);
    if (pkg.types) assertFileExists(pkg.name, 'types', pkg.types, pkgDir);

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

  // Smoke check @aliifsoftware/eav-core CJS + ESM
  const coreCjs = require(path.resolve(rootDir, 'packages/core/dist/index.js'));
  const coreEsm = await import(
    pathToFileURL(path.resolve(rootDir, 'packages/core/dist/index.mjs')).href
  );
  for (const [format, mod] of [
    ['CJS', coreCjs],
    ['ESM', coreEsm],
  ]) {
    const engine = new mod.EavEngineWithValidation();
    engine.compile({
      a: { value: 2 },
      b: { value: 3 },
      sum: { rule: 'a + b' },
    });
    const node = engine.getBlackboard().get('sum');
    if (!node || node.kind !== 'value' || node.value !== 5) {
      throw new Error(`[verify-pack] @aliifsoftware/eav-core ${format} smoke evaluation failed`);
    }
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

  console.log('[verify-pack] All package exports and CJS/ESM smoke checks passed.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
