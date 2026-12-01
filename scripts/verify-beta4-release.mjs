#!/usr/bin/env node
/**
 * Release hygiene gate for @aliifsoftware/eav-{core,angular,react} @ 0.1.0-beta.4
 * Usage: node scripts/verify-beta4-release.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const TARGET_VERSION = '0.1.0-beta.4';
const EXPECTED_PUBLISH_TAG = 'beta';
const EXPECTED_ANGULAR_NODE_ENGINE = '>=22.22.3';
const PACKAGES = ['core', 'angular', 'react'];
const FORBIDDEN_CORE_IMPORTS = ['@angular/', 'react', 'react-dom'];

const root = process.cwd();
const errors = [];

function walkTsFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

function collectExportTargets(exportsField) {
  const targets = [];
  if (!exportsField || typeof exportsField !== 'object') return targets;
  for (const [subpath, target] of Object.entries(exportsField)) {
    if (typeof target === 'string') {
      targets.push({ label: `exports["${subpath}"]`, relPath: target });
    } else if (target && typeof target === 'object') {
      for (const [condition, condTarget] of Object.entries(target)) {
        if (typeof condTarget === 'string') {
          targets.push({ label: `exports["${subpath}"].${condition}`, relPath: condTarget });
        }
      }
    }
  }
  return targets;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasForbiddenImport(content, pkgPrefix) {
  const escaped = escapeRegex(pkgPrefix);
  const boundary = pkgPrefix.endsWith('/') ? '' : '(?:/|[\'"])';
  const patterns = [
    new RegExp(`\\bfrom\\s+['"]${escaped}${boundary}`),
    new RegExp(`\\bimport\\s+['"]${escaped}${boundary}`),
    new RegExp(`\\bimport\\s*\\(\\s*['"]${escaped}${boundary}`),
    new RegExp(`\\brequire\\s*\\(\\s*['"]${escaped}${boundary}`),
  ];
  return patterns.some((pattern) => pattern.test(content));
}

function verifyPackedManifest(pkgDir, pkgName, isAdapter) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eav-beta4-pack-'));
  try {
    const output = execFileSync('pnpm', ['pack', '--pack-destination', tempDir], {
      cwd: pkgDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const tarballName = output
      .trim()
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.endsWith('.tgz'));
    if (!tarballName) {
      errors.push(`${pkgName}: failed to locate packed tarball from pnpm pack output`);
      return;
    }
    const tarballPath = path.isAbsolute(tarballName)
      ? tarballName
      : path.join(tempDir, path.basename(tarballName));
    const packedManifestRaw = execFileSync('tar', ['-xOf', tarballPath, 'package/package.json'], {
      encoding: 'utf8',
    });
    const packedManifest = JSON.parse(packedManifestRaw);

    for (const section of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      const deps = packedManifest[section];
      if (!deps || typeof deps !== 'object') continue;
      for (const [depName, spec] of Object.entries(deps)) {
        if (typeof spec === 'string' && spec.includes('workspace:')) {
          errors.push(
            `${pkgName}: packed ${section}["${depName}"] leaked unresolved specifier "${spec}"`,
          );
        }
      }
    }

    if (isAdapter) {
      const resolvedCore =
        packedManifest.dependencies?.['@aliifsoftware/eav-core'] ??
        packedManifest.peerDependencies?.['@aliifsoftware/eav-core'];
      if (resolvedCore !== TARGET_VERSION && resolvedCore !== `^${TARGET_VERSION}`) {
        errors.push(
          `${pkgName}: packed @aliifsoftware/eav-core dependency must resolve to ${TARGET_VERSION} or ^${TARGET_VERSION} (found: ${resolvedCore})`,
        );
      }
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

for (const pkg of PACKAGES) {
  const pkgDir = path.join(root, 'packages', pkg);
  const pkgJsonPath = path.join(pkgDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    errors.push(`Missing ${pkgJsonPath}`);
    continue;
  }

  const manifest = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
  if (manifest.version !== TARGET_VERSION) {
    errors.push(`${manifest.name}: expected version ${TARGET_VERSION}, found ${manifest.version}`);
  }

  if (pkg === 'react') {
    const validReactSideEffects =
      Array.isArray(manifest.sideEffects) &&
      manifest.sideEffects.length > 0 &&
      manifest.sideEffects.every((entry) => typeof entry === 'string' && entry.endsWith('.css'));
    if (!validReactSideEffects) {
      errors.push(
        `${manifest.name}: expected CSS-only "sideEffects" array (e.g. ["*.css"]), found ${JSON.stringify(manifest.sideEffects)}`,
      );
    }
  } else if (manifest.sideEffects !== false) {
    errors.push(`${manifest.name}: expected "sideEffects": false for clean tree-shaking`);
  }

  if (manifest.publishConfig?.tag !== EXPECTED_PUBLISH_TAG) {
    errors.push(
      `${manifest.name}: expected publishConfig.tag "${EXPECTED_PUBLISH_TAG}", found "${manifest.publishConfig?.tag}"`,
    );
  }

  if (!manifest.exports) {
    errors.push(`${manifest.name}: missing "exports" map`);
  } else {
    for (const { label, relPath } of collectExportTargets(manifest.exports)) {
      const fullPath = path.resolve(pkgDir, relPath);
      if (!fs.existsSync(fullPath)) {
        errors.push(`${manifest.name}: missing ${label} target "${relPath}"`);
      }
    }
  }

  if (pkg === 'angular' && manifest.engines?.node !== EXPECTED_ANGULAR_NODE_ENGINE) {
    errors.push(
      `${manifest.name}: expected engines.node "${EXPECTED_ANGULAR_NODE_ENGINE}", found "${manifest.engines?.node}"`,
    );
  }

  if (pkg !== 'core') {
    const depCore = manifest.dependencies?.['@aliifsoftware/eav-core'];
    const peerCore = manifest.peerDependencies?.['@aliifsoftware/eav-core'];
    if (!depCore && !peerCore) {
      errors.push(`${manifest.name}: missing @aliifsoftware/eav-core dependency declaration`);
    }
  }

  verifyPackedManifest(pkgDir, manifest.name, pkg !== 'core');
}

// Strict zero-framework boundary check in packages/core/src
const coreSrcDir = path.join(root, 'packages', 'core', 'src');
for (const file of walkTsFiles(coreSrcDir)) {
  const content = fs.readFileSync(file, 'utf8');
  for (const forbidden of FORBIDDEN_CORE_IMPORTS) {
    if (hasForbiddenImport(content, forbidden)) {
      errors.push(`Framework leak in ${path.relative(root, file)}: references "${forbidden}"`);
    }
  }
}

if (errors.length > 0) {
  console.error('0.1.0-beta.4 release verification failed:\n');
  for (const err of errors) console.error(`  - ${err}`);
  process.exit(1);
}

console.log(`All ${PACKAGES.length} packages passed 0.1.0-beta.4 release hygiene checks.`);
